import mongoose from 'mongoose';

// 1. Stations (code unique, GeoJSON Point 2dsphere, 3-tier hierarchy: 1=Hub, 2=City/Jn, 3=Local/Halt)
const stationSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    city: { type: String, default: '' },
    state: { type: String, default: '', index: true },
    zone: { type: String, default: '' },
    tier: { type: Number, required: true, min: 1, max: 3, default: 3, index: true },
    category: {
      type: String,
      enum: ['mega', 'major', 'medium', 'small'],
      default: 'small',
      index: true,
    },
    routeCount: { type: Number, default: 0, index: true },
    lon: { type: Number, required: true, index: true },
    lat: { type: Number, required: true, index: true },
    location: {
      type: { type: String, enum: ['Point'], required: true, default: 'Point' },
      coordinates: { type: [Number], required: true }, // [lon, lat]
    },
    source: { type: String, default: 'datameet-osm' },
    verifiedAt: { type: Date, default: null },
  },
  { versionKey: false, timestamps: true }
);

stationSchema.index({ location: '2dsphere' });
stationSchema.index({ tier: 1, lat: 1, lon: 1 });
stationSchema.index({ name: 1 });

// 2. Trains Master Table (persistent schedules & route geometries)
const trainSchema = new mongoose.Schema(
  {
    trainNumber: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, default: 'Express' },
    sourceCode: { type: String, default: '', uppercase: true },
    destCode: { type: String, default: '', uppercase: true },
    totalDistanceKm: { type: Number, default: 0 },
    durationMin: { type: Number, default: null },
    runDays: { type: [String], default: [] },
    trackCoordinates: { type: [[Number]], default: [] }, // [[lon, lat], ...]
    statesTraversed: { type: [String], default: [] },
    coaches: { type: [String], default: [] },
    source: { type: String, default: 'railradar' },
    fetchedAt: { type: Date, default: Date.now },
  },
  { versionKey: false, timestamps: true }
);

// 3. Ordered Train Stops (normalized relational-style collection for enrichment & queries)
const trainStopSchema = new mongoose.Schema(
  {
    trainNumber: { type: String, required: true, trim: true, index: true },
    stationCode: { type: String, required: true, uppercase: true, index: true },
    stationName: { type: String, default: '' },
    state: { type: String, default: '' },
    seq: { type: Number, required: true },
    scheduledArr: { type: String, default: null },
    scheduledDep: { type: String, default: null },
    dayCount: { type: Number, default: 1 },
    distanceKm: { type: Number, default: 0 },
    platform: { type: String, default: null },
    haltMin: { type: Number, default: null },
    isHalt: { type: Boolean, default: true },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
  },
  { versionKey: false }
);
trainStopSchema.index({ trainNumber: 1, seq: 1 }, { unique: true });

// 4. Railway Track Segments (network corridors connecting stations)
const railEdgeSchema = new mongoose.Schema(
  {
    fromStationCode: { type: String, default: '' },
    toStationCode: { type: String, default: '' },
    aLon: { type: Number, required: true },
    aLat: { type: Number, required: true },
    bLon: { type: Number, required: true },
    bLat: { type: Number, required: true },
    weight: { type: Number, default: 0, index: true },
  },
  { versionKey: false }
);

// 5. Active Fleet Trains (for default India live map view)
const activeTrainSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    type: { type: String, default: 'EXP' },
    fromCode: { type: String, required: true, uppercase: true },
    fromName: { type: String, default: '' },
    toCode: { type: String, required: true, uppercase: true },
    toName: { type: String, default: '' },
    departure: { type: String, default: '06:00' },
    arrival: { type: String, default: '18:00' },
    durationMin: { type: Number, default: 720 },
    distanceKm: { type: Number, default: 0 },
    priority: { type: Number, default: 0, index: true },
    coords: { type: [[Number]], default: [] },
  },
  { versionKey: false, timestamps: true }
);

// 6. Daily API Cache & Progressive Accumulation Logs
const apiCacheLogSchema = new mongoose.Schema(
  {
    dateKey: { type: String, required: true, unique: true }, // YYYY-MM-DD
    cacheHits: { type: Number, default: 0 },
    apiCallsMade: { type: Number, default: 0 },
    apiCallsSaved: { type: Number, default: 0 },
    newlyDiscoveredStations: { type: Number, default: 0 },
    staleFallbacks: { type: Number, default: 0 },
    mockCalls: { type: Number, default: 0 },
  },
  { versionKey: false, timestamps: true }
);

export const StationModel =
  mongoose.models.Station || mongoose.model('Station', stationSchema);
export const TrainModel =
  mongoose.models.Train || mongoose.model('Train', trainSchema);
export const TrainStopModel =
  mongoose.models.TrainStop || mongoose.model('TrainStop', trainStopSchema);
export const RailEdgeModel =
  mongoose.models.RailEdge || mongoose.model('RailEdge', railEdgeSchema);
export const ActiveTrainModel =
  mongoose.models.ActiveTrain || mongoose.model('ActiveTrain', activeTrainSchema);
export const ApiCacheLogModel =
  mongoose.models.ApiCacheLog || mongoose.model('ApiCacheLog', apiCacheLogSchema);
