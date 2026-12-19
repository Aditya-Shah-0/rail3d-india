import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { findStateAt } from '../geo.js';
import { ActiveTrainModel, RailEdgeModel, StationModel } from '../db/models.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.join(__dirname, '..');

// Load server/.env cleanly
const envPath = path.join(serverDir, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && process.env[key] === undefined) process.env[key] = val;
  }
}

const TIER_CATEGORY = { 1: 'mega', 2: 'major', 3: 'medium', 4: 'small' };

function toTitleCase(str = '') {
  const abbr = new Set(['JN', 'JN.', 'CNTT', 'CANT', 'CANTT', 'TERM', 'T', 'RD', 'H', 'PH', 'SMVD', 'CST', 'CSMT', 'KSR', 'MGR']);
  return String(str)
    .toLowerCase()
    .split(/\s+/)
    .map((w) => {
      const up = w.toUpperCase();
      if (up === 'JN' || up === 'JN.') return 'Jn';
      if (up === 'TERM') return 'Terminus';
      if (abbr.has(up) && up.length <= 4) return up;
      return w.replace(/(^|[-(/])([a-z])/g, (_, p, c) => p + c.toUpperCase());
    })
    .join(' ')
    .trim();
}

async function run() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    console.error('MONGODB_URI missing in server/.env');
    process.exit(1);
  }

  console.log('Connecting to MongoDB Atlas...');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 12000 });
  console.log('Connected to DB:', mongoose.connection.name);

  // 1. Load & enrich ALL 8,697+ Indian Railways stations (exact coordinates + backfilled state names + clean Title Case)
  const stIndexPath = path.join(serverDir, 'data', 'stations_index.json');
  const rawStations = JSON.parse(fs.readFileSync(stIndexPath, 'utf-8'));

  // Optional enrichment from RailRadar's cached directory (0 extra API calls!)
  const cachePath = path.join(serverDir, 'data', 'railradar_cache.json');
  const rrStationNames = new Map();
  if (fs.existsSync(cachePath)) {
    try {
      const cache = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
      for (const entry of Object.values(cache)) {
        if (entry?.category === 'details' && Array.isArray(entry?.value?.route)) {
          for (const r of entry.value.route) {
            if (r?.station?.code && r?.station?.name) {
              rrStationNames.set(String(r.station.code).toUpperCase(), String(r.station.name).trim());
            }
          }
        }
      }
    } catch {
      // Ignore cache read error
    }
  }

  let backfilledStates = 0;
  const stationDocs = [];
  const publicTuples = [];
  const updatedIndex = {};

  for (const s of Object.values(rawStations)) {
    if (!s?.code || !Number.isFinite(s.lon) || !Number.isFinite(s.lat)) continue;
    const code = String(s.code).toUpperCase();
    const lon = Number(s.lon);
    const lat = Number(s.lat);
    const tier = Math.min(4, Math.max(1, Number(s.tier || 4)));

    // Prefer RailRadar's polished casing if available, otherwise clean Title Case
    const name = rrStationNames.get(code) || toTitleCase(s.name || code);

    // Backfill missing Indian state accurately via point-in-polygon against india-states.geojson
    let state = String(s.state || '').trim();
    if (!state) {
      state = findStateAt(lon, lat) || '';
      if (state) backfilledStates++;
    }

    stationDocs.push({
      updateOne: {
        filter: { code },
        update: {
          $set: {
            code,
            name,
            state,
            zone: String(s.zone || ''),
            tier,
            category: TIER_CATEGORY[tier] || 'small',
            lon,
            lat,
            location: { type: 'Point', coordinates: [lon, lat] },
            source: rrStationNames.has(code) ? 'datameet+railradar' : 'datameet-osm',
          },
        },
        upsert: true,
      },
    });

    publicTuples.push([code, name, lon, lat, state, tier]);
    updatedIndex[code] = { code, name, lon, lat, state, tier };
  }

  console.log(`Seeding ${stationDocs.length} stations (backfilled ${backfilledStates} missing states via GeoJSON)...`);
  const BATCH = 1000;
  for (let i = 0; i < stationDocs.length; i += BATCH) {
    await StationModel.bulkWrite(stationDocs.slice(i, i + BATCH), { ordered: false });
    process.stdout.write(`  stations: ${Math.min(i + BATCH, stationDocs.length)}/${stationDocs.length}\r`);
  }
  console.log(`\nStations seeded successfully!`);

  // Keep local JSON copies synced with cleaned Title Case names & backfilled states
  publicTuples.sort((a, b) => a[5] - b[5] || a[0].localeCompare(b[0]));
  fs.writeFileSync(
    path.join(serverDir, '..', 'client', 'public', 'india-stations.json'),
    JSON.stringify(publicTuples)
  );
  fs.writeFileSync(stIndexPath, JSON.stringify(updatedIndex));

  // 2. Seed Rail Network Corridors (9,537 edges)
  const edgesPath = path.join(serverDir, '..', 'client', 'public', 'india-rail-network.json');
  const rawEdges = JSON.parse(fs.readFileSync(edgesPath, 'utf-8'));
  const existingEdges = await RailEdgeModel.countDocuments();
  if (existingEdges !== rawEdges.length) {
    console.log(`Seeding ${rawEdges.length} rail network edges...`);
    await RailEdgeModel.deleteMany({});
    const edgeDocs = rawEdges.map(([aLon, aLat, bLon, bLat, weight]) => ({
      aLon,
      aLat,
      bLon,
      bLat,
      weight,
    }));
    for (let i = 0; i < edgeDocs.length; i += 2000) {
      await RailEdgeModel.insertMany(edgeDocs.slice(i, i + 2000), { ordered: false });
    }
    console.log('Rail network edges seeded!');
  } else {
    console.log(`Rail network edges already seeded (${existingEdges}).`);
  }

  // 3. Seed Active Scheduled Fleet Trains (140 real long-distance Indian trains)
  const fleetPath = path.join(serverDir, 'data', 'active_fleet.json');
  const rawFleet = JSON.parse(fs.readFileSync(fleetPath, 'utf-8'));
  const fleetOps = rawFleet.map((t) => ({
    updateOne: {
      filter: { number: String(t.number) },
      update: {
        $set: {
          ...t,
          number: String(t.number),
          fromName: toTitleCase(t.fromName || t.fromCode),
          toName: toTitleCase(t.toName || t.toCode),
        },
      },
      upsert: true,
    },
  }));
  await ActiveTrainModel.bulkWrite(fleetOps, { ordered: false });
  console.log(`Seeded ${fleetOps.length} active fleet trains!`);

  // Verify final counts by category
  const counts = await StationModel.aggregate([
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);
  const totalStations = await StationModel.countDocuments();
  const totalEdges = await RailEdgeModel.countDocuments();
  const totalTrains = await ActiveTrainModel.countDocuments();

  console.log('\n=== MONGODB ATLAS SUMMARY ===');
  console.log('Total Stations:', totalStations);
  for (const c of counts) console.log(`  - ${c._id}: ${c.count}`);
  console.log('Total Rail Edges:', totalEdges);
  console.log('Total Active Fleet Trains:', totalTrains);

  // Quick spatial sanity check around New Delhi
  const ndls = await StationModel.findOne({ code: 'NDLS' }).lean();
  console.log('Sample NDLS:', ndls ? { code: ndls.code, name: ndls.name, state: ndls.state, lat: ndls.lat, lon: ndls.lon, tier: ndls.tier } : 'NOT FOUND');

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
