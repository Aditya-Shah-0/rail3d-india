// Cache-Aside + Progressive Enrichment Pipeline
// Read path: MongoDB (persistent schedules/stations + 60s live cache) -> Paid API fallback -> Deduplicate & Upsert

import { getMongoStatus } from '../db/connection.js';
import {
  ApiCacheLogModel,
  RailEdgeModel,
  StationModel,
  TrainModel,
  TrainStopModel,
} from '../db/models.js';
import { findStateAt } from '../geo.js';
import { getProviderStatus, providerFetchLive, providerFetchTrainFull } from '../providers/trainProvider.js';
import { getQuotaStatus } from './cacheStore.js';
import { pickTrainColor } from './railradar.js';

export const LIVE_TTL_MS = 60_000; // 60 seconds short-lived cache for live GPS telemetry
const TRAIN_SCHEDULE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days persistent schedule/geometry

// Pinned Tier-1 major zonal hubs (low-zoom India view) & Tier-2 metro stations (medium-zoom city view)
export const PINNED_TIER_1 = new Set([
  'NDLS', 'CSTM', 'CSMT', 'MMCT', 'BCT', 'HWH', 'MAS', 'SBC', 'SC', 'ADI',
  'GHY', 'DBRG', 'PNBE', 'LKO', 'JP', 'BPL', 'NGP', 'BZA', 'BBS', 'VSKP',
  'TVC', 'ERS', 'CBE', 'MDU', 'PUNE', 'BSB', 'CNB', 'PRYJ', 'JAT', 'SVDK',
  'ASR', 'CDG', 'DDN', 'RNC', 'NJP', 'INDB', 'R', 'UJN', 'KOTA', 'ST', 'BRC',
]);

export const PINNED_TIER_2 = new Set([
  'SDAH', 'KOAA', 'SHM', 'SRC', 'DLI', 'NZM', 'ANVT', 'DEE', 'GZB', 'LTT',
  'BDTS', 'DR', 'PNVL', 'HYB', 'KCG', 'YPR', 'MS', 'TBM', 'NTSK', 'MXN',
  'DMV', 'LMG', 'KIR', 'BJU', 'GKP', 'DDU', 'DHN', 'GAYA', 'ASN', 'BWN',
  'KGP', 'TATA', 'HW', 'MB', 'BE', 'AYC', 'JHS', 'GWL', 'AGC', 'MTJ',
  'JU', 'AII', 'UDZ', 'RJT', 'BSL', 'NK', 'SUR', 'MAO', 'UBL', 'MYS',
]);

export function computeTier(code, routeCount = 0) {
  const c = String(code || '').toUpperCase();
  if (PINNED_TIER_1.has(c) || routeCount >= 25) return 1;
  if (PINNED_TIER_2.has(c) || routeCount >= 5) return 2;
  return 3;
}

export function tierToCategory(tier) {
  if (tier === 1) return 'mega';
  if (tier === 2) return 'major';
  return 'small';
}

function todayKey() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

// Non-blocking daily cache telemetry recorder
export function recordMetric({
  cacheHits = 0,
  apiCallsMade = 0,
  apiCallsSaved = 0,
  newlyDiscoveredStations = 0,
  staleFallbacks = 0,
  mockCalls = 0,
} = {}) {
  if (!getMongoStatus().connected) return;
  const inc = {};
  if (cacheHits) inc.cacheHits = cacheHits;
  if (apiCallsMade) inc.apiCallsMade = apiCallsMade;
  if (apiCallsSaved) inc.apiCallsSaved = apiCallsSaved;
  if (newlyDiscoveredStations) inc.newlyDiscoveredStations = newlyDiscoveredStations;
  if (staleFallbacks) inc.staleFallbacks = staleFallbacks;
  if (mockCalls) inc.mockCalls = mockCalls;
  if (Object.keys(inc).length === 0) return;

  ApiCacheLogModel.updateOne(
    { dateKey: todayKey() },
    { $inc: inc },
    { upsert: true }
  ).catch(() => {});
}

// Compute ordered unique states crossed by a polyline
function computeStatesTraversed(coords, stops) {
  const states = [];
  const seen = new Set();
  const pts = coords.length >= 2 ? coords : stops.map((s) => [s.lon, s.lat]);
  const stride = Math.max(1, Math.floor(pts.length / 60));
  for (let i = 0; i < pts.length; i += stride) {
    const [lon, lat] = pts[i];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const st = findStateAt(lon, lat);
    if (st && !seen.has(st)) {
      seen.add(st);
      states.push(st);
    }
  }
  for (const s of stops) {
    if (s.state && !seen.has(s.state)) {
      seen.add(s.state);
      states.push(s.state);
    }
  }
  return states;
}

// Enrich MongoDB permanently with newly discovered stations, updated route_count, tier, train, and stops
async function persistEnrichedTrain(payload) {
  if (!getMongoStatus().connected) return { newlyDiscovered: 0 };
  const num = String(payload.number);
  const stops = Array.isArray(payload.stops) ? payload.stops : [];
  let newlyDiscovered = 0;

  // 1. Upsert unique stations & increment route_count atomically in ONE fast bulkWrite!
  const seenCodes = new Set();
  const uniqueStops = [];
  for (const s of stops) {
    const code = String(s.code || '').toUpperCase();
    if (!code || seenCodes.has(code) || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    seenCodes.add(code);
    uniqueStops.push({ ...s, code });
  }

  const existingDocs = await StationModel.find(
    { code: { $in: uniqueStops.map((s) => s.code) } },
    { code: 1, tier: 1, routeCount: 1, state: 1 }
  ).lean();
  const existingMap = new Map(existingDocs.map((d) => [d.code, d]));

  const stationOps = [];
  for (const s of uniqueStops) {
    const existing = existingMap.get(s.code);
    const nextRouteCount = (existing?.routeCount || 0) + 1;
    const nextTier = Math.min(existing?.tier || 3, computeTier(s.code, nextRouteCount));
    const state = existing?.state || s.state || findStateAt(s.lon, s.lat) || '';
    if (!existing) newlyDiscovered += 1;

    stationOps.push({
      updateOne: {
        filter: { code: s.code },
        update: {
          $setOnInsert: {
            code: s.code,
            name: s.name || s.code,
            city: s.city || s.name || s.code,
            lat: s.lat,
            lon: s.lon,
            location: { type: 'Point', coordinates: [s.lon, s.lat] },
            source: payload.provider || 'api-enriched',
          },
          $set: {
            state,
            tier: nextTier,
            category: tierToCategory(nextTier),
            routeCount: nextRouteCount,
            verifiedAt: new Date(),
          },
        },
        upsert: true,
      },
    });
  }

  if (stationOps.length > 0) {
    await StationModel.bulkWrite(stationOps, { ordered: false });
  }

  // 2. Upsert master train record
  await TrainModel.updateOne(
    { trainNumber: num },
    {
      $set: {
        trainNumber: num,
        name: payload.name,
        type: payload.type || 'Express',
        sourceCode: stops[0]?.code || '',
        destCode: stops[stops.length - 1]?.code || '',
        totalDistanceKm: payload.totalDistanceKm || 0,
        durationMin: payload.totalDurationMin || null,
        runDays: payload.runDays || [],
        trackCoordinates: payload.trackCoordinates || [],
        statesTraversed: payload.statesTraversed || [],
        coaches: payload.coaches || [],
        source: payload.provider || 'railradar',
        fetchedAt: new Date(),
      },
    },
    { upsert: true }
  );

  // 3. Replace normalized ordered train_stops
  if (stops.length > 0) {
    await TrainStopModel.deleteMany({ trainNumber: num });
    await TrainStopModel.insertMany(
      stops.map((s, idx) => ({
        trainNumber: num,
        stationCode: String(s.code).toUpperCase(),
        stationName: s.name || s.code,
        state: s.state || '',
        seq: idx + 1,
        scheduledArr: s.arrivalTime || null,
        scheduledDep: s.departureTime || null,
        dayCount: Number(s.day || 1),
        distanceKm: Number(s.distanceKm || 0),
        platform: s.platform || null,
        haltMin: s.haltMin ?? null,
        isHalt: s.isHalt !== false,
        lat: s.lat,
        lng: s.lon,
      })),
      { ordered: false }
    );
  }

  return { newlyDiscovered };
}

// Primary Cache-Aside Read Path for a Train Route
export async function getTrainWithCacheAside(number) {
  const num = String(number).trim();

  // 1. Check MongoDB FIRST (0 paid API cost!)
  if (getMongoStatus().connected) {
    const existing = await TrainModel.findOne({ trainNumber: num }).lean();
    if (existing && Date.now() - new Date(existing.fetchedAt).getTime() < TRAIN_SCHEDULE_TTL_MS) {
      const dbStops = await TrainStopModel.find({ trainNumber: num }).sort({ seq: 1 }).lean();
      if (dbStops.length > 0) {
        recordMetric({ cacheHits: 1, apiCallsSaved: 1 });
        const stops = dbStops.map((ds, idx) => ({
          code: ds.stationCode,
          name: ds.stationName,
          city: ds.stationName,
          state: ds.state || 'India',
          lat: ds.lat,
          lon: ds.lng,
          arrivalTime: ds.scheduledArr,
          departureTime: ds.scheduledDep,
          haltMin: ds.haltMin,
          day: ds.dayCount,
          distanceKm: ds.distanceKm,
          platform: ds.platform,
          sequence: ds.seq,
          isHalt: ds.isHalt,
          tier:
            idx === 0
              ? 'origin'
              : idx === dbStops.length - 1
              ? 'destination'
              : (ds.haltMin || 0) >= 5
              ? 'major'
              : 'minor',
        }));

        return {
          number: existing.trainNumber,
          name: existing.name,
          type: existing.type,
          color: pickTrainColor(`${existing.type} ${existing.name}`),
          runsOn: existing.runDays?.join(', ') || undefined,
          from: stops[0] || null,
          to: stops[stops.length - 1] || null,
          totalDistanceKm: existing.totalDistanceKm,
          totalDurationMin: existing.durationMin || undefined,
          stopsCount: stops.length,
          stops,
          trackCoordinates: existing.trackCoordinates || [],
          statesTraversed: existing.statesTraversed || [],
          coaches: existing.coaches?.length ? existing.coaches : undefined,
          source: existing.source,
          fromCache: true,
          cacheLayer: 'mongodb',
        };
      }
    }
  }

  // 2. Cache/DB miss -> Call Provider Abstraction ONCE
  const fetched = await providerFetchTrainFull(num);
  const enrichedStops = (fetched.stops || []).map((s, idx) => ({
    ...s,
    state: s.state || (Number.isFinite(s.lon) && Number.isFinite(s.lat) ? findStateAt(s.lon, s.lat) : null) || 'India',
    tier:
      idx === 0
        ? 'origin'
        : idx === fetched.stops.length - 1
        ? 'destination'
        : s.tier || 'minor',
  }));
  const statesTraversed = computeStatesTraversed(fetched.trackCoordinates || [], enrichedStops);

  const normalized = {
    number: num,
    name: fetched.name,
    type: fetched.type,
    color: fetched.color || pickTrainColor(`${fetched.type} ${fetched.name}`),
    runsOn: Array.isArray(fetched.runDays) ? fetched.runDays.join(', ') : undefined,
    from: enrichedStops[0] || null,
    to: enrichedStops[enrichedStops.length - 1] || null,
    totalDistanceKm: Math.round((fetched.totalDistanceKm || 0) * 10) / 10,
    totalDurationMin: fetched.totalDurationMin || undefined,
    stopsCount: enrichedStops.length,
    stops: enrichedStops,
    trackCoordinates: fetched.trackCoordinates || [],
    statesTraversed,
    coaches: fetched.coaches?.length ? fetched.coaches : undefined,
    source: fetched.provider,
    fromCache: Boolean(fetched.fromCache),
    stale: Boolean(fetched.stale),
    cacheLayer: fetched.fromCache ? 'disk-cache' : fetched.provider,
  };

  // 3. Persist progressively into MongoDB via fast bulkWrite (grows stations + auto-tiers!)
  try {
    const { newlyDiscovered } = await persistEnrichedTrain({
      ...normalized,
      runDays: fetched.runDays,
      provider: fetched.provider,
    });
    recordMetric({
      apiCallsMade: fetched.provider === 'railradar' && !fetched.fromCache ? 1 : 0,
      mockCalls: fetched.provider === 'mock' ? 1 : 0,
      cacheHits: fetched.fromCache ? 1 : 0,
      apiCallsSaved: fetched.fromCache ? 1 : 0,
      staleFallbacks: fetched.stale ? 1 : 0,
      newlyDiscoveredStations: newlyDiscovered,
    });
  } catch (err) {
    console.error(`[enrichment] failed to persist train ${num}:`, err?.message || err);
  }

  return normalized;
}

// Short-lived 60-second in-memory live running-status cache
const liveCache60s = new Map();

export async function getLiveWithShortTtl(number, forceFresh = false) {
  const num = String(number).trim();
  const cached = liveCache60s.get(num);
  if (!forceFresh && cached && Date.now() - cached.savedAt < LIVE_TTL_MS) {
    recordMetric({ cacheHits: 1, apiCallsSaved: 1 });
    return {
      ...cached.data,
      fromCache: true,
      cacheTtlSec: Math.max(0, Math.round((LIVE_TTL_MS - (Date.now() - cached.savedAt)) / 1000)),
    };
  }

  const live = await providerFetchLive(num, forceFresh);
  const currentState =
    Number.isFinite(live.lat) && Number.isFinite(live.lon)
      ? findStateAt(live.lon, live.lat) || 'India'
      : 'India';

  const result = {
    ...live,
    currentState,
    cacheTtlSec: 60,
  };

  liveCache60s.set(num, { data: result, savedAt: Date.now() });
  recordMetric({
    apiCallsMade: live.provider === 'railradar' && !live.fromCache ? 1 : 0,
    mockCalls: live.provider === 'mock' ? 1 : 0,
    cacheHits: live.fromCache ? 1 : 0,
    apiCallsSaved: live.fromCache ? 1 : 0,
  });

  return result;
}

// Admin / Debug Metrics Snapshot
export async function getAdminMetrics() {
  const provider = getProviderStatus();
  const quota = getQuotaStatus();
  const mongo = getMongoStatus();

  if (!mongo.connected) {
    return {
      mongo,
      provider,
      quota,
      dbCounts: { stations: 0, tiers: { 1: 0, 2: 0, 3: 0 }, trains: 0, trainStops: 0, trackSegments: 0 },
      todayMetrics: { cacheHits: 0, apiCallsMade: 0, apiCallsSaved: 0, newlyDiscoveredStations: 0, mockCalls: 0, hitRatioPct: 0 },
    };
  }

  const [tierAgg, trainsCount, stopsCount, edgesCount, logs] = await Promise.all([
    StationModel.aggregate([{ $group: { _id: '$tier', count: { $sum: 1 } } }]),
    TrainModel.countDocuments(),
    TrainStopModel.countDocuments(),
    RailEdgeModel.countDocuments(),
    ApiCacheLogModel.findOne({ dateKey: todayKey() }).lean(),
  ]);

  const tiers = { 1: 0, 2: 0, 3: 0 };
  let totalStations = 0;
  for (const t of tierAgg) {
    if (t._id === 1 || t._id === 2 || t._id === 3) tiers[t._id] = t.count;
    totalStations += t.count;
  }

  const today = {
    dateKey: todayKey(),
    cacheHits: logs?.cacheHits || 0,
    apiCallsMade: logs?.apiCallsMade || 0,
    apiCallsSaved: logs?.apiCallsSaved || 0,
    newlyDiscoveredStations: logs?.newlyDiscoveredStations || 0,
    staleFallbacks: logs?.staleFallbacks || 0,
    mockCalls: logs?.mockCalls || 0,
  };
  const denom = today.cacheHits + today.apiCallsMade;
  const hitRatioPct = denom > 0 ? Math.round((today.cacheHits / denom) * 100) : 100;

  return {
    mongo,
    provider,
    quota,
    dbCounts: {
      stations: totalStations,
      tiers,
      trains: trainsCount,
      trainStops: stopsCount,
      trackSegments: edgesCount,
    },
    todayMetrics: {
      ...today,
      hitRatioPct,
    },
    liveTtlSec: LIVE_TTL_MS / 1000,
  };
}
