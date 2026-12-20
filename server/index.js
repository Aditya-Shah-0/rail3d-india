import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import { INDIA_GEOJSON, findStateAt } from './geo.js';
import { connectMongo, getMongoStatus } from './db/connection.js';
import { ActiveTrainModel, StationModel, TrainModel } from './db/models.js';
import {
  getAdminMetrics,
  getLiveWithShortTtl,
  getTrainWithCacheAside,
} from './services/enrichmentPipeline.js';
import {
  getProviderStatus,
  providerSearchStations,
  providerSearchTrains,
  providerTrainsBetween,
} from './providers/trainProvider.js';
import { mockSearchTrains } from './providers/mockAdapter.js';
import {
  getCachedLiveMap,
  getQuotaStatus,
  listSavedTrains,
  searchLocalStations,
  searchLocalTrains,
} from './services/cacheStore.js';
import {
  getTrainDetails,
  getTrainLive,
  getTrainRoute,
  isConfigured,
  normalizeStop,
  pickTrainColor,
  searchStations,
  searchTrains,
  trainsBetween,
} from './services/railradar.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Lightweight .env loader (no extra dependency required)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(cors());
app.use(express.json());

function sendError(res, err) {
  const status = err?.status || 500;
  res.status(status).json({
    error: err?.message || 'Unexpected server error',
    code: err?.code || 'INTERNAL_ERROR',
    docsUrl: status === 503 || status === 401 ? 'https://railradar.in/docs' : undefined,
  });
}

function computeStatesFromPath(coords, stops) {
  const states = [];
  const seen = new Set();
  const samplePoints = coords.length >= 2 ? coords : stops.map((s) => [s.lon, s.lat]);
  const stride = Math.max(1, Math.floor(samplePoints.length / 60));

  for (let i = 0; i < samplePoints.length; i += stride) {
    const [lon, lat] = samplePoints[i];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const st = findStateAt(lon, lat);
    if (st && !seen.has(st)) {
      seen.add(st);
      states.push(st);
    }
  }
  for (const stop of stops) {
    if (stop.state && !seen.has(stop.state)) {
      seen.add(stop.state);
      states.push(stop.state);
    }
  }
  return states;
}

function findProgressAlongPath(lon, lat, coords) {
  if (!coords || coords.length < 2 || !Number.isFinite(lon) || !Number.isFinite(lat)) {
    return null;
  }
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const dx = coords[i][0] - lon;
    const dy = coords[i][1] - lat;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  return bestIdx / (coords.length - 1);
}

function enrichStopState(stop) {
  const state =
    stop.state || (stop.lon !== null && stop.lat !== null ? findStateAt(stop.lon, stop.lat) : null);
  return { ...stop, state: state || 'India' };
}

// Health & Quota Status
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'RailRadar India API',
    provider: getProviderStatus(),
    configured: isConfigured(),
    mongo: getMongoStatus(),
    states: INDIA_GEOJSON.features.length,
    quota: getQuotaStatus(),
  });
});

app.get('/api/config/status', (_req, res) => {
  res.json({
    provider: 'railradar',
    providerStatus: getProviderStatus(),
    configured: isConfigured(),
    mongo: getMongoStatus(),
    baseUrl: process.env.RAILRADAR_BASE_URL || 'https://api.railradar.in/v1',
    docsUrl: 'https://railradar.in/docs',
    quota: getQuotaStatus(),
  });
});

// Admin / Debug Overlay Metrics: DB station count, Tier 1/2/3 breakdown, cache hit ratio & API calls avoided
app.get('/api/admin/metrics', async (_req, res) => {
  try {
    const metrics = await getAdminMetrics();
    res.json(metrics);
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/config/quota', (_req, res) => {
  res.json(getQuotaStatus());
});

// Load open DataMeet active fleet (140 real scheduled long-distance Indian trains)
const fleetPath = path.join(__dirname, 'data', 'active_fleet.json');
const ACTIVE_FLEET = fs.existsSync(fleetPath)
  ? JSON.parse(fs.readFileSync(fleetPath, 'utf-8'))
  : [];

const ACTIVE_SNAPSHOT_TTL_MS = 30 * 60 * 1000; // 30 minutes
let activeSnapshot = {
  generatedAt: 0,
  expiresAt: 0,
  payload: null,
};

function getCurrentIstMinutes() {
  const now = new Date();
  // Convert UTC to IST (+05:30 = +330 min)
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (utcMin + 330) % 1440;
}

function parseHm(hm = '00:00') {
  const [h, m] = String(hm).split(':').map(Number);
  return ((Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)) % 1440;
}

function buildActiveTrainsSnapshot() {
  const nowMs = Date.now();
  const istNowMin = getCurrentIstMinutes();
  const liveCache = getCachedLiveMap();
  const active = [];

  for (const tr of ACTIVE_FLEET) {
    if (!tr?.coords || tr.coords.length < 2) continue;
    const depMin = parseHm(tr.departure);
    const durMin = Math.max(60, Number(tr.durationMin) || 720);

    // Check if train is currently en route in IST (handles multi-day overnight runs!)
    let elapsed = (istNowMin - depMin + 1440) % 1440;
    let isRunningNow = false;
    while (elapsed < durMin) {
      isRunningNow = true;
      break;
    }
    // Include trains whose duration exceeds 24h (always running daily) + currently active runs
    if (!isRunningNow && durMin < 1440) continue;

    let progress = Math.max(0.02, Math.min(0.98, elapsed / durMin));
    let speedKmh = Math.round((Number(tr.distanceKm || 900) / (durMin / 60)) * 1.15);
    let delayMin = 0;
    let source = 'schedule';
    let updatedAt = new Date(nowMs).toISOString();

    // Overlay real RailRadar live telemetry if already cached (0 extra API calls!)
    const cachedLive = liveCache.get(String(tr.number));
    if (cachedLive?.data) {
      const ld = cachedLive.data;
      const totD = Number(ld?.train?.distance ?? tr.distanceKm ?? 0) || 1;
      const covD = Number(ld?.currentLocation?.distanceFromOriginKm ?? -1);
      if (covD >= 0 && totD > 0) {
        progress = Math.max(0.01, Math.min(0.99, covD / totD));
      }
      speedKmh = Number(ld?.currentLocation?.speedKmh ?? speedKmh) || speedKmh;
      delayMin = Number(ld?.delayMinutes ?? 0) || 0;
      source = 'railradar';
      updatedAt = ld?.lastUpdatedAt || new Date(cachedLive.savedAt).toISOString();
    }

    // Interpolate current coordinate along real route polyline
    const fIdx = progress * (tr.coords.length - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(tr.coords.length - 1, i0 + 1);
    const frac = fIdx - i0;
    const lon = tr.coords[i0][0] + (tr.coords[i1][0] - tr.coords[i0][0]) * frac;
    const lat = tr.coords[i0][1] + (tr.coords[i1][1] - tr.coords[i0][1]) * frac;
    const currentState = findStateAt(lon, lat) || 'India';

    active.push({
      number: String(tr.number),
      name: tr.name,
      type: tr.type || 'EXP',
      color: pickTrainColor(`${tr.type} ${tr.name}`),
      fromCode: tr.fromCode,
      fromName: tr.fromName,
      toCode: tr.toCode,
      toName: tr.toName,
      departure: tr.departure,
      arrival: tr.arrival,
      durationMin: durMin,
      distanceKm: tr.distanceKm,
      progress: Math.round(progress * 10000) / 10000,
      lon: Math.round(lon * 10000) / 10000,
      lat: Math.round(lat * 10000) / 10000,
      currentState,
      speedKmh: Math.min(130, Math.max(45, speedKmh)),
      delayMin,
      status: delayMin > 5 ? 'Delayed' : 'On Time',
      source,
      updatedAt,
      coords: tr.coords,
    });
  }

  return {
    count: active.length,
    liveVerifiedCount: active.filter((t) => t.source === 'railradar').length,
    refreshIntervalMin: 30,
    generatedAt: new Date(nowMs).toISOString(),
    nextRefreshAt: new Date(nowMs + ACTIVE_SNAPSHOT_TTL_MS).toISOString(),
    trains: active,
  };
}

// Default landing page endpoint: all currently active Indian trains (30-min server cache, 0 API quota burn!)
app.get('/api/active-trains', (req, res) => {
  const force = req.query.refresh === 'true';
  const now = Date.now();
  if (!force && activeSnapshot.payload && now < activeSnapshot.expiresAt) {
    return res.json({
      ...activeSnapshot.payload,
      fromCache: true,
    });
  }
  const payload = buildActiveTrainsSnapshot();
  activeSnapshot = {
    generatedAt: now,
    expiresAt: now + ACTIVE_SNAPSHOT_TTL_MS,
    payload,
  };
  res.json({
    ...payload,
    fromCache: false,
  });
});

app.get('/api/india-map', (_req, res) => {
  res.json(INDIA_GEOJSON);
});

// Zero-API-Cost Local Cache Endpoints (instant search over already-saved data!)
app.get('/api/trains/saved', (_req, res) => {
  const trains = listSavedTrains().map((t) => ({
    ...t,
    color: pickTrainColor(`${t.type} ${t.name}`),
  }));
  res.json({ count: trains.length, trains });
});

// Google Maps-style Geospatial Viewport Station Query (backed by MongoDB 2dsphere index!)
app.get('/api/map/stations', async (req, res) => {
  const minLon = Number(req.query.minLon ?? 67.5);
  const minLat = Number(req.query.minLat ?? 6.5);
  const maxLon = Number(req.query.maxLon ?? 98.0);
  const maxLat = Number(req.query.maxLat ?? 37.5);
  const maxTier = Math.min(3, Math.max(1, Number(req.query.maxTier ?? 2)));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 80)));

  if (!getMongoStatus().connected) {
    return res.json({ count: 0, stations: [], source: 'offline-fallback' });
  }

  try {
    const docs = await StationModel.find(
      {
        tier: { $lte: maxTier },
        lat: { $gte: minLat, $lte: maxLat },
        lon: { $gte: minLon, $lte: maxLon },
      },
      { _id: 0, code: 1, name: 1, state: 1, tier: 1, category: 1, lon: 1, lat: 1 }
    )
      .sort({ tier: 1, code: 1 })
      .limit(limit)
      .lean();

    res.json({
      count: docs.length,
      stations: docs,
      source: 'mongodb',
    });
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/map/stations/stats', async (_req, res) => {
  if (!getMongoStatus().connected) {
    return res.json({ connected: false, total: 0, byCategory: {} });
  }
  try {
    const rows = await StationModel.aggregate([
      { $group: { _id: '$category', count: { $sum: 1 } } },
    ]);
    const byCategory = {};
    let total = 0;
    for (const r of rows) {
      byCategory[r._id] = r.count;
      total += r.count;
    }
    res.json({
      connected: true,
      dbName: getMongoStatus().dbName,
      total,
      byCategory,
    });
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/local/stations', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(20, Math.max(1, Number(req.query.limit || 12)));

  // Query MongoDB Atlas first (0 RailRadar API cost, ALL 8,697 Indian stations with exact coords!)
  if (getMongoStatus().connected && q.length >= 1) {
    try {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const docs = await StationModel.find(
        { $or: [{ code: regex }, { name: regex }] },
        { _id: 0, code: 1, name: 1, state: 1, zone: 1, lat: 1, lon: 1, tier: 1, category: 1 }
      )
        .sort({ tier: 1, code: 1 })
        .limit(limit * 3)
        .lean();

      const ql = q.toLowerCase();
      docs.sort((a, b) => {
        const ac = a.code.toLowerCase();
        const bc = b.code.toLowerCase();
        const an = a.name.toLowerCase();
        const bn = b.name.toLowerCase();
        const as = ac === ql ? 0 : ac.startsWith(ql) ? 1 : an.startsWith(ql) ? 2 : 3;
        const bs = bc === ql ? 0 : bc.startsWith(ql) ? 1 : bn.startsWith(ql) ? 2 : 3;
        return as - bs || a.tier - b.tier;
      });

      const stations = docs.slice(0, limit).map((d) => ({
        ...d,
        city: d.name,
        cached: true,
        source: 'mongodb',
      }));
      return res.json({ count: stations.length, stations, fromCache: true, source: 'mongodb' });
    } catch {
      // Fall through cleanly to local in-memory index
    }
  }

  const stations = searchLocalStations(q, limit);
  res.json({ count: stations.length, stations, fromCache: true, source: 'local-index' });
});

app.get('/api/local/trains', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const seen = new Map();

  // 1. Check MongoDB enriched trains first (0 paid API cost!)
  if (getMongoStatus().connected && q.length >= 1) {
    try {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const dbTrains = await TrainModel.find(
        { $or: [{ trainNumber: regex }, { name: regex }, { sourceCode: regex }, { destCode: regex }] },
        { _id: 0, trainNumber: 1, name: 1, type: 1, sourceCode: 1, destCode: 1, totalDistanceKm: 1, durationMin: 1 }
      )
        .limit(12)
        .lean();
      for (const dt of dbTrains) {
        seen.set(dt.trainNumber, {
          number: dt.trainNumber,
          name: dt.name,
          type: dt.type,
          fromCode: dt.sourceCode,
          toCode: dt.destCode,
          totalDistanceKm: dt.totalDistanceKm,
          totalDurationMin: dt.durationMin,
          color: pickTrainColor(`${dt.type} ${dt.name}`),
          cached: true,
          source: 'mongodb',
        });
      }
    } catch {
      // Fallback below
    }
  }

  // 2. Include local disk-cached trains
  for (const t of searchLocalTrains(q, 12)) {
    if (!seen.has(t.number)) {
      seen.set(t.number, { ...t, color: pickTrainColor(`${t.type} ${t.name}`), cached: true });
    }
  }

  // 3. Include zero-cost mock adapter matches (Doon Express, 1590x Assam routes, etc.)
  for (const m of mockSearchTrains(q)) {
    if (!seen.has(m.number)) {
      seen.set(m.number, { ...m, color: pickTrainColor(`${m.type} ${m.name}`), cached: false });
    }
  }

  const trains = Array.from(seen.values()).slice(0, 15);
  res.json({ count: trains.length, trains, fromCache: true });
});

// Cached Station Search via Provider Abstraction
app.get('/api/stations', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const limit = Math.min(30, Math.max(1, Number(req.query.limit || 12)));
    if (q.length < 2) return res.json({ count: 0, stations: [], fromCache: true });
    const result = await providerSearchStations(q, limit);
    res.json({
      count: result.stations.length,
      stations: result.stations,
      provider: result.provider,
      fromCache: result.fromCache,
      stale: result.stale,
      quota: getQuotaStatus(),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// Cached Train Search via Provider Abstraction (supports mock / live / auto modes!)
app.get('/api/trains/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const limit = Math.min(30, Math.max(1, Number(req.query.limit || 15)));
    if (q.length < 2) return res.json({ count: 0, trains: [], fromCache: true });
    const result = await providerSearchTrains(q, limit);
    res.json({
      count: result.trains.length,
      trains: result.trains.map((t) => ({
        ...t,
        color: t.color || pickTrainColor(`${t.type} ${t.name}`),
      })),
      provider: result.provider,
      fromCache: result.fromCache,
      stale: result.stale,
      quota: getQuotaStatus(),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// Cached Trains Between Two Stations via Provider Abstraction
app.get('/api/trains/between', async (req, res) => {
  try {
    const from = String(req.query.from || '').trim().toUpperCase();
    const to = String(req.query.to || '').trim().toUpperCase();
    const date = req.query.date ? String(req.query.date).trim() : undefined;
    if (!from || !to) {
      return res.status(400).json({ error: 'Both from and to station codes are required.' });
    }
    const result = await providerTrainsBetween(from, to, date);
    res.json({
      count: result.trains.length,
      trains: result.trains,
      provider: result.provider,
      fromCache: result.fromCache,
      stale: result.stale,
      quota: getQuotaStatus(),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// Progressive Cache-Aside Train Details + Route Geometry + Auto Station Enrichment
app.get('/api/trains/:number', async (req, res) => {
  try {
    const number = String(req.params.number).trim();
    const train = await getTrainWithCacheAside(number);
    res.json({
      ...train,
      quota: getQuotaStatus(),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// Live Train Position with 60s Short-Lived Cache TTL
app.get('/api/trains/:number/live', async (req, res) => {
  try {
    const number = String(req.params.number).trim();
    const forceFresh = req.query.fresh === 'true';
    const live = await getLiveWithShortTtl(number, forceFresh);
    res.json({
      ...live,
      quota: getQuotaStatus(),
    });
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/api/geo/state', (req, res) => {
  const lon = Number(req.query.lon);
  const lat = Number(req.query.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return res.status(400).json({ error: 'Invalid lon/lat' });
  }
  res.json({ lon, lat, state: findStateAt(lon, lat) });
});

app.listen(PORT, async () => {
  const mongoOk = await connectMongo();
  const q = getQuotaStatus();
  const rrStatus = isConfigured()
    ? `CONNECTED (Quota: ${q.usedThisMonth}/${q.monthlyLimit} used, ${q.cachedRoutesCount} routes cached)`
    : 'KEY MISSING';
  const dbStatus = mongoOk
    ? `CONNECTED (${getMongoStatus().dbName})`
    : `OFFLINE (${getMongoStatus().error || 'fallback active'})`;
  console.log(`Rail3D India API on http://localhost:${PORT} | MongoDB: ${dbStatus} | RailRadar: ${rrStatus}`);

  // Refresh active fleet snapshot from MongoDB Atlas once connected
  if (mongoOk) {
    try {
      const dbFleet = await ActiveTrainModel.find({}, { _id: 0 }).sort({ priority: -1, distanceKm: -1 }).lean();
      if (dbFleet.length > 0) {
        ACTIVE_FLEET.length = 0;
        ACTIVE_FLEET.push(...dbFleet);
        activeSnapshot.expiresAt = 0;
      }
    } catch {
      // Keep local fleet JSON fallback
    }
  }
});
