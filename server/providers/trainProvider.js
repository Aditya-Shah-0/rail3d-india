// Unified Train Data Provider Abstraction + Rate-Limit Guard
// Supports modes via RAIL_API_MODE env var:
//   - "mock": ₹0 / $0 offline development adapter
//   - "live": RailRadar API v1 only
//   - "auto": Live RailRadar when configured & within budget, falling back cleanly to mock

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
} from '../services/railradar.js';
import { canSpendApiCall } from '../services/cacheStore.js';
import { mockGetLive, mockGetTrain, mockSearchTrains } from './mockAdapter.js';

// Simple per-minute sliding-window rate limiter to protect against accidental loops/bursts
const MAX_CALLS_PER_MINUTE = Number(process.env.RAIL_RATE_LIMIT_PER_MIN || 12);
const recentTimestamps = [];

export function checkRateLimit() {
  const cutoff = Date.now() - 60_000;
  while (recentTimestamps.length > 0 && recentTimestamps[0] < cutoff) {
    recentTimestamps.shift();
  }
  return {
    allowed: recentTimestamps.length < MAX_CALLS_PER_MINUTE,
    usedLastMinute: recentTimestamps.length,
    maxPerMinute: MAX_CALLS_PER_MINUTE,
  };
}

function recordUpstreamAttempt() {
  recentTimestamps.push(Date.now());
}

export function getProviderMode() {
  const mode = String(process.env.RAIL_API_MODE || 'auto').toLowerCase();
  if (mode === 'mock' || mode === 'live' || mode === 'auto') return mode;
  return 'auto';
}

export function getProviderStatus() {
  return {
    mode: getProviderMode(),
    railRadarConfigured: isConfigured(),
    rateLimit: checkRateLimit(),
    budgetAvailable: canSpendApiCall(),
  };
}

export async function providerSearchTrains(q, limit = 15) {
  const mode = getProviderMode();
  if (mode === 'mock') {
    return { trains: mockSearchTrains(q), provider: 'mock', fromCache: false };
  }
  if (isConfigured() && (mode === 'live' || (canSpendApiCall() && checkRateLimit().allowed))) {
    try {
      recordUpstreamAttempt();
      const res = await searchTrains(q, limit);
      return { trains: res.trains, provider: 'railradar', fromCache: res.fromCache, stale: res.stale };
    } catch (err) {
      if (mode === 'live') throw err;
    }
  }
  // Safe zero-cost fallback in auto mode
  return { trains: mockSearchTrains(q), provider: 'mock', fromCache: false };
}

export async function providerSearchStations(q, limit = 12) {
  const mode = getProviderMode();
  if (mode === 'mock' || !isConfigured() || !checkRateLimit().allowed) {
    return { stations: [], provider: 'mock', fromCache: false };
  }
  recordUpstreamAttempt();
  const res = await searchStations(q, limit);
  return { ...res, provider: 'railradar' };
}

export async function providerTrainsBetween(from, to, date) {
  const mode = getProviderMode();
  if (mode === 'mock' || !isConfigured() || !checkRateLimit().allowed) {
    return { trains: [], provider: 'mock', fromCache: false };
  }
  recordUpstreamAttempt();
  const res = await trainsBetween(from, to, date);
  return { ...res, provider: 'railradar' };
}

export async function providerFetchTrainFull(number) {
  const mode = getProviderMode();

  if (mode === 'mock') {
    const m = mockGetTrain(number);
    if (!m) {
      const err = new Error(`Train ${number} not available in mock dataset.`);
      err.status = 404;
      throw err;
    }
    return { ...m, color: pickTrainColor(`${m.type} ${m.name}`), provider: 'mock', fromCache: false };
  }

  if (isConfigured() && (mode === 'live' || (canSpendApiCall() && checkRateLimit().allowed))) {
    try {
      recordUpstreamAttempt();
      const [routeRes, detailsRes] = await Promise.allSettled([
        getTrainRoute(number),
        getTrainDetails(number),
      ]);

      if (routeRes.status === 'fulfilled' || detailsRes.status === 'fulfilled') {
        const routeData =
          routeRes.status === 'fulfilled'
            ? routeRes.value
            : { trackCoordinates: [], allPoints: [], fromCache: false, stale: false };
        const detailsEnvelope =
          detailsRes.status === 'fulfilled'
            ? detailsRes.value
            : { data: {}, fromCache: false, stale: false };
        const detailsData = detailsEnvelope.data || {};
        const trainInfo = detailsData?.train || detailsData || {};

        const rawDetailRoute = Array.isArray(detailsData?.route) ? detailsData.route : [];
        const coordByCode = new Map();
        for (const pt of routeData.allPoints || []) {
          if (pt.code && pt.lat !== null && pt.lon !== null) {
            coordByCode.set(pt.code, { lat: pt.lat, lon: pt.lon });
          }
        }

        let stops = [];
        if (rawDetailRoute.length > 0) {
          stops = rawDetailRoute
            .filter((r) => r.isHalt !== false)
            .map((r, idx) => {
              const norm = normalizeStop(r, idx);
              if ((norm.lat === null || norm.lon === null) && coordByCode.has(norm.code)) {
                const c = coordByCode.get(norm.code);
                norm.lat = c.lat;
                norm.lon = c.lon;
              }
              return norm;
            })
            .filter((s) => s.lat !== null && s.lon !== null);
        } else {
          stops = routeData.allPoints || [];
        }

        const name = String(trainInfo?.name || trainInfo?.trainName || `Train ${number}`);
        const type = String(trainInfo?.type || trainInfo?.category || 'Express');
        const trackCoordinates =
          routeData.trackCoordinates.length >= 2
            ? routeData.trackCoordinates
            : stops.map((s) => [s.lon, s.lat]);

        return {
          number: String(number),
          name,
          type,
          color: pickTrainColor(`${type} ${name}`),
          runDays: Array.isArray(trainInfo?.runDays) ? trainInfo.runDays : [],
          totalDistanceKm:
            Number(trainInfo?.distance ?? stops[stops.length - 1]?.distanceKm ?? 0) || 0,
          totalDurationMin: Number(trainInfo?.duration ?? 0) || null,
          stops,
          trackCoordinates,
          coaches:
            typeof trainInfo?.coachPosition === 'string'
              ? trainInfo.coachPosition.split('-').filter(Boolean)
              : [],
          provider: 'railradar',
          fromCache: Boolean(routeData.fromCache && detailsEnvelope.fromCache),
          stale: Boolean(routeData.stale || detailsEnvelope.stale),
        };
      }
      if (mode === 'live' && routeRes.status === 'rejected') throw routeRes.reason;
    } catch (err) {
      if (mode === 'live') throw err;
    }
  }

  // Fallback to mock adapter for zero-cost offline dev
  const m = mockGetTrain(number);
  if (m) {
    return { ...m, color: pickTrainColor(`${m.type} ${m.name}`), provider: 'mock', fromCache: false };
  }
  const err = new Error(`Train ${number} not found in DB or provider.`);
  err.status = 404;
  throw err;
}

export async function providerFetchLive(number, forceFresh = false) {
  const mode = getProviderMode();
  if (mode === 'mock') {
    const ml = mockGetLive(number);
    if (!ml) {
      const err = new Error(`Live mock unavailable for train ${number}`);
      err.status = 404;
      throw err;
    }
    return { ...ml, provider: 'mock', fromCache: false };
  }

  if (isConfigured() && (mode === 'live' || (canSpendApiCall() && checkRateLimit().allowed))) {
    try {
      recordUpstreamAttempt();
      const [live, routeRes] = await Promise.all([
        getTrainLive(number, forceFresh),
        getTrainRoute(number).catch(() => null),
      ]);
      const coords = routeRes?.trackCoordinates || [];
      const allPoints = routeRes?.allPoints || [];
      let lat = null;
      let lon = null;
      let progress = live.progressRatio;

      if (live.currentStationCode && allPoints.length > 0) {
        const matched = allPoints.find((s) => s.code === live.currentStationCode);
        if (matched) {
          lat = matched.lat;
          lon = matched.lon;
        }
      }
      if ((lat === null || lon === null) && live.previousHaltCode && allPoints.length > 0) {
        const prev = allPoints.find((s) => s.code === live.previousHaltCode);
        if (prev) {
          lat = prev.lat;
          lon = prev.lon;
        }
      }
      if (lat !== null && lon !== null && coords.length >= 2) {
        let bestIdx = 0;
        let bestD2 = Infinity;
        for (let i = 0; i < coords.length; i++) {
          const d2 = (coords[i][0] - lon) ** 2 + (coords[i][1] - lat) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = i;
          }
        }
        progress = bestIdx / (coords.length - 1);
      }

      return {
        ...live,
        lat,
        lon,
        progress: progress !== null ? Math.max(0, Math.min(1, progress)) : 0,
        provider: 'railradar',
      };
    } catch (err) {
      if (mode === 'live') throw err;
    }
  }

  const ml = mockGetLive(number);
  if (ml) return { ...ml, provider: 'mock', fromCache: false };
  const err = new Error(`Live telemetry unavailable for ${number}`);
  err.status = 404;
  throw err;
}
