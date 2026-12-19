// Production quota-safe RailRadar API v1 client
// Features: Persistent disk cache, long TTLs for static data, in-flight dedup,
// monthly budget guard (500/mo free tier), stale-cache fallback on errors, timeouts.
// Reference: https://railradar.in/docs

import {
  TTL,
  canSpendApiCall,
  getCache,
  indexStations,
  indexTrain,
  recordApiCall,
  recordCacheHit,
  recordStaleFallback,
  setCache,
} from './cacheStore.js';

const DEFAULT_BASE_URL = 'https://api.railradar.in/v1';
const inFlightRequests = new Map();

export function getApiKey() {
  return (process.env.RAILRADAR_API_KEY || '').trim();
}

export function isConfigured() {
  return getApiKey().length > 0;
}

export function getBaseUrl() {
  return (process.env.RAILRADAR_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

async function fetchRailRadar(pathname, query = {}, options = {}) {
  const { ttlMs = 0, category = 'general', forceFresh = false } = options;

  const url = new URL(`${getBaseUrl()}${pathname}`);
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }
  const cacheKey = url.toString();

  // 1. Serve fresh disk-cached response (0 API cost!)
  if (!forceFresh && ttlMs > 0) {
    const cached = getCache(cacheKey, { allowStale: false });
    if (cached) {
      recordCacheHit();
      return {
        data: cached.value,
        fromCache: true,
        stale: false,
        savedAt: cached.savedAt,
        expiresAt: cached.expiresAt,
      };
    }
  }

  // 2. Helper to gracefully return stale cached data instead of failing
  const staleEntry = getCache(cacheKey, { allowStale: true });
  const fallbackOrThrow = (err) => {
    if (staleEntry) {
      recordStaleFallback();
      return {
        data: staleEntry.value,
        fromCache: true,
        stale: true,
        savedAt: staleEntry.savedAt,
        expiresAt: staleEntry.expiresAt,
        warning: err?.message,
      };
    }
    throw err;
  };

  // 3. Check API key
  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error(
      'RailRadar API key not configured. Add RAILRADAR_API_KEY=rg_... to server/.env (https://railradar.in/docs).'
    );
    err.status = 503;
    err.code = 'API_KEY_MISSING';
    return fallbackOrThrow(err);
  }

  // 4. Monthly quota safety guard (preserves emergency reserve out of 500/mo)
  if (!canSpendApiCall()) {
    const err = new Error(
      'Monthly safety API budget reached to protect your 500 req/month quota. Serving cached data only.'
    );
    err.status = 429;
    err.code = 'BUDGET_GUARD';
    return fallbackOrThrow(err);
  }

  // 5. Deduplicate concurrent identical requests into 1 upstream call
  if (inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const requestPromise = (async () => {
    try {
      const res = await fetch(cacheKey, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(9000),
      });

      let payload = null;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        payload = await res.json();
      } else {
        payload = { message: await res.text() };
      }

      if (!res.ok || payload?.success === false) {
        // Count requests that actually hit the upstream API (except 401/403 misconfig)
        if (res.status !== 401 && res.status !== 403) recordApiCall();
        const err = new Error(
          payload?.error?.message ||
            payload?.message ||
            `RailRadar API responded with HTTP ${res.status}`
        );
        err.status = res.status >= 400 ? res.status : 502;
        err.code = payload?.error?.code || 'RAILRADAR_ERROR';
        return fallbackOrThrow(err);
      }

      recordApiCall();
      const data = payload?.data !== undefined ? payload.data : payload;
      if (ttlMs > 0) {
        setCache(cacheKey, data, ttlMs, category);
      }
      return {
        data,
        fromCache: false,
        stale: false,
        savedAt: Date.now(),
        expiresAt: Date.now() + ttlMs,
      };
    } catch (err) {
      const wrapped = err?.name === 'TimeoutError'
        ? Object.assign(new Error('RailRadar API timed out after 9s'), { status: 504, code: 'TIMEOUT' })
        : err;
      return fallbackOrThrow(wrapped);
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, requestPromise);
  return requestPromise;
}

export function pickTrainColor(typeOrName = '') {
  const s = String(typeOrName).toLowerCase();
  if (s.includes('vande')) return '#f59e0b';
  if (s.includes('rajdhani')) return '#ff4d6d';
  if (s.includes('shatabdi')) return '#facc15';
  if (s.includes('duronto')) return '#a78bfa';
  if (s.includes('garib')) return '#34d399';
  if (s.includes('tejas')) return '#fb923c';
  if (s.includes('superfast') || s.includes('sf')) return '#38bdf8';
  return '#22d3ee';
}

export function normalizeStop(raw, index = 0) {
  const st = raw?.station || raw;
  const code = String(raw?.stationCode || st?.code || '').toUpperCase();
  const name = String(raw?.stationName || st?.name || code);
  const lat = Number(st?.lat ?? raw?.lat ?? NaN);
  const lon = Number(st?.lng ?? raw?.lng ?? st?.lon ?? raw?.lon ?? NaN);
  const dist = Number(raw?.distance ?? raw?.distanceKm ?? 0);
  const platform = raw?.platform ?? null;
  const haltMin = raw?.haltMinutes ?? raw?.halt ?? null;
  const isHalt = raw?.isHalt !== undefined ? Boolean(raw.isHalt) : true;

  return {
    code,
    name,
    city: st?.city || raw?.city || name,
    state: st?.state || raw?.state || null,
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    arrivalTime: raw?.arrival || raw?.arrivalTime || raw?.scheduledArrival || null,
    departureTime: raw?.departure || raw?.departureTime || raw?.scheduledDeparture || null,
    haltMin: Number.isFinite(Number(haltMin)) ? Number(haltMin) : null,
    day: Number(raw?.departureDay ?? raw?.arrivalDay ?? raw?.day ?? 1),
    distanceKm: Number.isFinite(dist) ? Math.round(dist * 10) / 10 : 0,
    platform: platform ? String(platform) : null,
    sequence: Number(raw?.sequence ?? index + 1),
    isHalt,
    tier:
      index === 0
        ? 'origin'
        : raw?.isReversal || Number(haltMin) >= 5 || Boolean(platform && Number(platform) >= 4)
        ? 'major'
        : 'minor',
  };
}

function inferTypeFromName(type, name = '') {
  if (type) return String(type);
  const n = name.toLowerCase();
  if (n.includes('vande bharat')) return 'Vande Bharat';
  if (n.includes('rajdhani')) return 'Rajdhani';
  if (n.includes('shatabdi')) return 'Shatabdi';
  if (n.includes('duronto')) return 'Duronto';
  if (n.includes('sf') || n.includes('superfast')) return 'Superfast';
  return 'Express';
}

export async function searchStations(q, limit = 15) {
  const query = String(q || '').trim().toUpperCase();
  if (!query) return { stations: [], fromCache: true };

  const res = await fetchRailRadar(
    '/lookup/search/stations',
    { q: query, limit },
    { ttlMs: TTL.STATIONS, category: 'stations' }
  );

  const arr = Array.isArray(res.data) ? res.data : res.data?.stations || [];
  const stations = arr.map((s) => ({
    code: String(s?.code || '').toUpperCase(),
    name: String(s?.name || ''),
    city: s?.city || s?.name || '',
    state: s?.state || '',
    lat: Number.isFinite(Number(s?.lat)) ? Number(s.lat) : null,
    lon: Number.isFinite(Number(s?.lng ?? s?.lon)) ? Number(s?.lng ?? s?.lon) : null,
    zone: s?.zone || '',
    cached: res.fromCache,
  }));

  indexStations(arr);
  return { stations, fromCache: res.fromCache, stale: res.stale };
}

export async function searchTrains(q, limit = 15) {
  const query = String(q || '').trim().toLowerCase();
  if (!query) return { trains: [], fromCache: true };

  const res = await fetchRailRadar(
    '/lookup/search/trains',
    { q: query, limit },
    { ttlMs: TTL.TRAIN_SEARCH, category: 'train_search' }
  );

  const arr = Array.isArray(res.data) ? res.data : res.data?.trains || [];
  const trains = arr.map((t) => {
    const number = String(t?.number || '');
    const name = String(t?.name || number);
    const type = inferTypeFromName(t?.type, name);
    const summary = {
      number,
      name,
      type,
      color: pickTrainColor(`${type} ${name}`),
      fromCode: t?.source ? String(t.source).toUpperCase() : undefined,
      fromName: t?.sourceName || undefined,
      toCode: t?.dest ? String(t.dest).toUpperCase() : undefined,
      toName: t?.destName || t?.destination || undefined,
      runsOn: Array.isArray(t?.runDays) ? t.runDays.join(', ') : undefined,
      cached: res.fromCache,
    };
    indexTrain(summary);
    return summary;
  });

  return { trains, fromCache: res.fromCache, stale: res.stale };
}

export async function trainsBetween(from, to, date) {
  const f = String(from || '').trim().toUpperCase();
  const t = String(to || '').trim().toUpperCase();
  if (!f || !t) return { trains: [], fromCache: true };

  const res = await fetchRailRadar(
    `/trains/between/${encodeURIComponent(f)}/${encodeURIComponent(t)}`,
    { date: date || undefined, live: 'false' },
    { ttlMs: TTL.BETWEEN, category: 'between' }
  );

  const arr = Array.isArray(res.data?.trains) ? res.data.trains : Array.isArray(res.data) ? res.data : [];
  const trains = arr.map((item) => {
    const tr = item?.train || item;
    const number = String(tr?.number || item?.number || '');
    const name = String(tr?.name || item?.name || number);
    const type = inferTypeFromName(tr?.type, name);
    const summary = {
      number,
      name,
      type,
      color: pickTrainColor(`${type} ${name}`),
      fromCode: String(item?.from?.code || f).toUpperCase(),
      fromName: item?.from?.name || f,
      toCode: String(item?.to?.code || t).toUpperCase(),
      toName: item?.to?.name || t,
      departureTime: item?.from?.departure || null,
      arrivalTime: item?.to?.arrival || null,
      runsOn: Array.isArray(tr?.runDays) ? tr.runDays.join(', ') : undefined,
      totalDistanceKm: Number(item?.distance ?? 0) ? Math.round(Number(item.distance)) : undefined,
      totalDurationMin: Number(item?.duration ?? 0) || undefined,
      totalHaltsBetween: item?.totalHaltsBetween ?? undefined,
      cached: res.fromCache,
    };
    indexTrain(summary);
    return summary;
  });

  return { trains, fromCache: res.fromCache, stale: res.stale };
}

export async function getTrainRoute(number) {
  const num = String(number).trim();
  const res = await fetchRailRadar(
    `/trains/${encodeURIComponent(num)}/route`,
    { format: 'geojson', stops: 'true' },
    { ttlMs: TTL.ROUTE, category: 'route' }
  );

  const data = res.data;
  let trackCoordinates = [];
  const geo =
    data?.geojson?.geometry ||
    data?.geometry ||
    (data?.geojson?.type === 'LineString' ? data.geojson : null);

  if (geo?.type === 'LineString' && Array.isArray(geo.coordinates)) {
    trackCoordinates = geo.coordinates
      .filter((p) => Array.isArray(p) && p.length >= 2)
      .map(([lon, lat]) => [Number(lon), Number(lat)]);
  } else if (geo?.type === 'MultiLineString' && Array.isArray(geo.coordinates)) {
    trackCoordinates = geo.coordinates
      .flat()
      .filter((p) => Array.isArray(p) && p.length >= 2)
      .map(([lon, lat]) => [Number(lon), Number(lat)]);
  }

  const allPoints = Array.isArray(data?.stops)
    ? data.stops
        .map((s, idx) => normalizeStop(s, idx))
        .filter((s) => s.lat !== null && s.lon !== null)
    : [];

  return {
    trackCoordinates,
    allPoints,
    fromCache: res.fromCache,
    stale: res.stale,
    meta: { number: String(data?.trainNumber || num) },
  };
}

export async function getTrainDetails(number) {
  const num = String(number).trim();
  const res = await fetchRailRadar(
    `/trains/${encodeURIComponent(num)}`,
    {},
    { ttlMs: TTL.DETAILS, category: 'details' }
  );

  // Index passenger halt stations for zero-cost future local lookup
  const route = Array.isArray(res.data?.route) ? res.data.route : [];
  indexStations(
    route
      .filter((r) => r?.isHalt !== false && r?.station?.code)
      .map((r) => ({
        code: r.station.code,
        name: r.station.name,
        lat: r.station.lat,
        lng: r.station.lng,
      }))
  );
  if (res.data?.train?.number) {
    indexTrain({
      number: String(res.data.train.number),
      name: res.data.train.name,
      type: res.data.train.type,
      source: res.data.train.source?.code,
      sourceName: res.data.train.source?.name,
      dest: res.data.train.destination?.code,
      destName: res.data.train.destination?.name,
    });
  }

  return res;
}

export async function getTrainLive(number, forceFresh = false) {
  const num = String(number).trim();
  const res = await fetchRailRadar(
    `/trains/${encodeURIComponent(num)}/live`,
    {},
    { ttlMs: TTL.LIVE, category: 'live', forceFresh }
  );

  const data = res.data;
  const loc = data?.currentLocation || {};
  const prevHalt = data?.previousHalt || null;
  const nextHalt = data?.nextHalt || null;
  const totalDistance = Number(data?.train?.distance ?? 0) || 0;
  const distFromOrigin = Number(loc?.distanceFromOriginKm ?? 0) || 0;

  return {
    trainNumber: String(data?.trainNumber || num),
    trainName: data?.trainName || data?.train?.name || null,
    status: String(data?.status || 'running'),
    isLive: Boolean(data?.isLive),
    trackingMode: data?.trackingMode || 'real-time',
    currentStationCode: loc?.stationCode ? String(loc.stationCode).toUpperCase() : null,
    currentStationName: loc?.stationName || null,
    currentLocationStatus: loc?.status || null,
    distanceCoveredKm: Math.round(distFromOrigin * 10) / 10,
    totalDistanceKm: totalDistance,
    progressRatio:
      totalDistance > 0 ? Math.max(0, Math.min(1, distFromOrigin / totalDistance)) : null,
    speedKmh: Number(loc?.speedKmh ?? 0) || 0,
    bearing: Number(loc?.bearingDegrees ?? 0) || 0,
    delayMin: Number(data?.delayMinutes ?? loc?.delayMinutes ?? 0) || 0,
    previousHaltCode: prevHalt?.stationCode ? String(prevHalt.stationCode).toUpperCase() : null,
    previousHaltName: prevHalt?.stationName || null,
    nextHaltCode: nextHalt?.stationCode ? String(nextHalt.stationCode).toUpperCase() : null,
    nextHaltName: nextHalt?.stationName || null,
    nextHaltDistanceKm: Number(nextHalt?.distance ?? 0) || null,
    updatedAt: data?.lastUpdatedAt || new Date().toISOString(),
    fromCache: res.fromCache,
    stale: res.stale,
    cacheExpiresAt: res.expiresAt,
  };
}
