import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const CACHE_FILE = path.join(DATA_DIR, 'railradar_cache.json');
const QUOTA_FILE = path.join(DATA_DIR, 'railradar_quota.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Long TTLs for immutable/rarely-changing railway data
export const TTL = {
  ROUTE: 1000 * 60 * 60 * 24 * 30,      // 30 days (tracks & stops rarely change)
  DETAILS: 1000 * 60 * 60 * 24 * 30,    // 30 days (timetables rarely change)
  STATIONS: 1000 * 60 * 60 * 24 * 30,   // 30 days (station names/coords never change)
  TRAIN_SEARCH: 1000 * 60 * 60 * 24 * 14, // 14 days
  BETWEEN: 1000 * 60 * 60 * 24 * 7,     // 7 days
  LIVE: 1000 * 60 * 3,                  // 3 minutes (prevents burning quota on refresh)
};

function currentMonthKey() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function safeReadJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return fallback;
  }
}

let writeTimerCache = null;
let writeTimerQuota = null;

function scheduleWrite(filePath, data, isCache) {
  const run = () => {
    try {
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
      fs.renameSync(tmp, filePath);
    } catch {
      // Ignore transient disk write errors
    }
  };
  if (isCache) {
    if (writeTimerCache) clearTimeout(writeTimerCache);
    writeTimerCache = setTimeout(run, 250);
  } else {
    if (writeTimerQuota) clearTimeout(writeTimerQuota);
    writeTimerQuota = setTimeout(run, 200);
  }
}

// Persistent Cache Map: key -> { value, expiresAt, savedAt, category }
const rawCache = safeReadJson(CACHE_FILE, {});
const cacheEntries = rawCache && typeof rawCache === 'object' ? rawCache : {};

// Local Indexed Stations & Saved Trains (zero-cost local search!)
const localStations = new Map();
const localTrains = new Map();

// Seed localStations with open DataMeet index (8,697 real Indian stations with exact coordinates!)
const seedStationsPath = path.join(DATA_DIR, 'stations_index.json');
if (fs.existsSync(seedStationsPath)) {
  const seeded = safeReadJson(seedStationsPath, {});
  for (const [code, s] of Object.entries(seeded)) {
    if (s && code) {
      localStations.set(code.toUpperCase(), {
        code: code.toUpperCase(),
        name: s.name || code,
        state: s.state || '',
        lat: s.lat ?? null,
        lng: s.lon ?? null,
        tier: s.tier ?? 4,
      });
    }
  }
}

export function getCachedLiveMap() {
  const map = new Map();
  for (const entry of Object.values(cacheEntries)) {
    if (entry?.category === 'live' && entry?.value?.trainNumber) {
      map.set(String(entry.value.trainNumber), {
        data: entry.value,
        savedAt: entry.savedAt,
      });
    }
  }
  return map;
}

function loadIndexFromCache() {
  for (const [key, entry] of Object.entries(cacheEntries)) {
    if (!entry?.value) continue;
    if (entry.category === 'stations' && Array.isArray(entry.value)) {
      for (const s of entry.value) {
        if (s?.code) localStations.set(String(s.code).toUpperCase(), s);
      }
    }
    if ((entry.category === 'train_search' || entry.category === 'between') && Array.isArray(entry.value)) {
      for (const t of entry.value) {
        const num = String(t?.number || t?.train?.number || '');
        if (num) localTrains.set(num, t);
      }
    }
    if (entry.category === 'details' && entry.value?.train?.number) {
      const tr = entry.value.train;
      localTrains.set(String(tr.number), {
        number: String(tr.number),
        name: tr.name,
        type: tr.type,
        source: tr.source?.code,
        sourceName: tr.source?.name,
        dest: tr.destination?.code,
        destName: tr.destination?.name,
        runDays: tr.runDays,
      });
      if (Array.isArray(entry.value.route)) {
        for (const r of entry.value.route) {
          if (r?.isHalt !== false && r?.station?.code) {
            localStations.set(String(r.station.code).toUpperCase(), {
              code: String(r.station.code).toUpperCase(),
              name: r.station.name || r.station.code,
              lat: r.station.lat ?? null,
              lng: r.station.lng ?? null,
            });
          }
        }
      }
    }
  }
}

loadIndexFromCache();

export function indexStations(stations = []) {
  for (const s of stations) {
    if (s?.code) {
      localStations.set(String(s.code).toUpperCase(), s);
    }
  }
}

export function indexTrain(summary) {
  if (summary?.number) {
    localTrains.set(String(summary.number), {
      ...(localTrains.get(String(summary.number)) || {}),
      ...summary,
    });
  }
}

export function getCache(key, { allowStale = false } = {}) {
  const entry = cacheEntries[key];
  if (!entry) return null;
  const expired = Date.now() > entry.expiresAt;
  if (expired && !allowStale) return null;
  return {
    value: entry.value,
    expired,
    savedAt: entry.savedAt,
    expiresAt: entry.expiresAt,
  };
}

export function setCache(key, value, ttlMs, category = 'general') {
  cacheEntries[key] = {
    value,
    savedAt: Date.now(),
    expiresAt: Date.now() + ttlMs,
    category,
  };
  // Keep file size reasonable: evict oldest non-route entries if > 400 keys
  const keys = Object.keys(cacheEntries);
  if (keys.length > 400) {
    const sorted = keys
      .filter((k) => cacheEntries[k]?.category !== 'route')
      .sort((a, b) => (cacheEntries[a]?.savedAt || 0) - (cacheEntries[b]?.savedAt || 0));
    while (Object.keys(cacheEntries).length > 380 && sorted.length > 0) {
      delete cacheEntries[sorted.shift()];
    }
  }
  scheduleWrite(CACHE_FILE, cacheEntries, true);
}

// Local zero-API-cost search helpers (ranks exact code matches & major hubs first!)
export function searchLocalStations(q, limit = 12) {
  const query = String(q || '').trim().toLowerCase();
  const matches = [];
  for (const s of localStations.values()) {
    const codeL = String(s.code || '').toLowerCase();
    const nameL = String(s.name || '').toLowerCase();
    if (!query || codeL.includes(query) || nameL.includes(query)) {
      const score =
        codeL === query ? 0 : codeL.startsWith(query) ? 1 : nameL.startsWith(query) ? 2 : 3;
      matches.push({ s, score, tier: s.tier ?? 4 });
    }
  }
  matches.sort((a, b) => a.score - b.score || a.tier - b.tier);
  return matches.slice(0, limit).map(({ s }) => ({
    code: String(s.code).toUpperCase(),
    name: String(s.name || s.code),
    city: s.city || s.name || '',
    state: s.state || '',
    lat: Number.isFinite(Number(s.lat)) ? Number(s.lat) : null,
    lon: Number.isFinite(Number(s.lng ?? s.lon)) ? Number(s.lng ?? s.lon) : null,
    zone: s.zone || '',
    cached: true,
  }));
}

export function listSavedTrains() {
  const saved = [];
  for (const key of Object.keys(cacheEntries)) {
    const e = cacheEntries[key];
    if (e?.category === 'details' && e?.value?.train?.number) {
      const tr = e.value.train;
      saved.push({
        number: String(tr.number),
        name: String(tr.name || tr.number),
        type: String(tr.type || tr.category || 'Express'),
        fromCode: tr.source?.code ? String(tr.source.code).toUpperCase() : undefined,
        fromName: tr.source?.name || undefined,
        toCode: tr.destination?.code ? String(tr.destination.code).toUpperCase() : undefined,
        toName: tr.destination?.name || undefined,
        totalDistanceKm: tr.distance ? Math.round(Number(tr.distance)) : undefined,
        totalDurationMin: tr.duration ? Number(tr.duration) : undefined,
        cached: true,
        savedAt: e.savedAt,
      });
    }
  }
  return saved.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

export function searchLocalTrains(q, limit = 15) {
  const query = String(q || '').trim().toLowerCase();
  const out = [];
  for (const t of localTrains.values()) {
    const num = String(t.number || '').toLowerCase();
    const name = String(t.name || '').toLowerCase();
    const src = String(t.source || t.fromCode || '').toLowerCase();
    const dst = String(t.dest || t.toCode || '').toLowerCase();
    if (!query || num.includes(query) || name.includes(query) || src.includes(query) || dst.includes(query)) {
      out.push({
        number: String(t.number),
        name: String(t.name || t.number),
        type: String(t.type || 'Express'),
        fromCode: (t.source || t.fromCode || '') ? String(t.source || t.fromCode).toUpperCase() : undefined,
        fromName: t.sourceName || t.fromName || undefined,
        toCode: (t.dest || t.toCode || '') ? String(t.dest || t.toCode).toUpperCase() : undefined,
        toName: t.destName || t.toName || undefined,
        cached: true,
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function hasCachedTrain(number) {
  const num = String(number).trim();
  const keys = Object.keys(cacheEntries);
  return keys.some((k) => cacheEntries[k]?.category === 'details' && k.endsWith(`/trains/${encodeURIComponent(num)}`));
}

// Persistent Monthly Quota Tracker & Safety Budget Guard
const defaultQuota = {
  monthKey: currentMonthKey(),
  usedThisMonth: 0,
  monthlyLimit: Number(process.env.RAILRADAR_MONTHLY_LIMIT || 500),
  safetyBudget: Number(process.env.RAILRADAR_MONTHLY_BUDGET || 460), // Reserve 40 calls as emergency buffer
  cacheHits: 0,
  staleFallbacks: 0,
  lastRequestAt: null,
};

let quota = { ...defaultQuota, ...safeReadJson(QUOTA_FILE, defaultQuota) };
if (quota.monthKey !== currentMonthKey()) {
  quota = { ...defaultQuota, monthKey: currentMonthKey() };
  scheduleWrite(QUOTA_FILE, quota, false);
}

export function recordApiCall() {
  if (quota.monthKey !== currentMonthKey()) {
    quota.monthKey = currentMonthKey();
    quota.usedThisMonth = 0;
    quota.cacheHits = 0;
    quota.staleFallbacks = 0;
  }
  quota.usedThisMonth += 1;
  quota.lastRequestAt = new Date().toISOString();
  scheduleWrite(QUOTA_FILE, quota, false);
}

export function recordCacheHit() {
  quota.cacheHits += 1;
  scheduleWrite(QUOTA_FILE, quota, false);
}

export function recordStaleFallback() {
  quota.staleFallbacks += 1;
  scheduleWrite(QUOTA_FILE, quota, false);
}

export function canSpendApiCall() {
  const limit = Number(process.env.RAILRADAR_MONTHLY_BUDGET || quota.safetyBudget || 460);
  return quota.usedThisMonth < limit;
}

export function getQuotaStatus() {
  const monthlyLimit = Number(process.env.RAILRADAR_MONTHLY_LIMIT || 500);
  const safetyBudget = Number(process.env.RAILRADAR_MONTHLY_BUDGET || 460);
  return {
    monthKey: quota.monthKey,
    usedThisMonth: quota.usedThisMonth,
    monthlyLimit,
    safetyBudget,
    remainingBudget: Math.max(0, safetyBudget - quota.usedThisMonth),
    remainingTotal: Math.max(0, monthlyLimit - quota.usedThisMonth),
    cacheHits: quota.cacheHits,
    staleFallbacks: quota.staleFallbacks,
    cachedRoutesCount: Object.values(cacheEntries).filter((e) => e?.category === 'details').length,
    cachedStationsCount: localStations.size,
    lastRequestAt: quota.lastRequestAt,
  };
}

