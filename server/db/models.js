import mongoose from 'mongoose';

const stationSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    state: { type: String, default: '', index: true },
    zone: { type: String, default: '' },
    tier: { type: Number, required: true, min: 1, max: 4, index: true },
    category: {
      type: String,
      enum: ['mega', 'major', 'medium', 'small'],
      default: 'small',
      index: true,
    },
    lon: { type: Number, required: true, index: true },
    lat: { type: Number, required: true, index: true },
    location: {
      type: { type: String, enum: ['Point'], required: true, default: 'Point' },
      coordinates: { type: [Number], required: true }, // [lon, lat]
    },
    source: { type: String, default: 'datameet-osm' },
  },
  { versionKey: false, timestamps: true }
);

// Geospatial index for Google Maps-style viewport & proximity queries
stationSchema.index({ location: '2dsphere' });
// Compound index for ultra-fast bounding-box + tier queries
stationSchema.index({ tier: 1, lat: 1, lon: 1 });
// Fast prefix/name search index
stationSchema.index({ name: 1 });

const railEdgeSchema = new mongoose.Schema(
  {
    aLon: { type: Number, required: true },
    aLat: { type: Number, required: true },
    bLon: { type: Number, required: true },
    bLat: { type: Number, required: true },
    weight: { type: Number, default: 0, index: true },
  },
  { versionKey: false }
);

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

export const StationModel =
  mongoose.models.Station || mongoose.model('Station', stationSchema);
export const RailEdgeModel =
  mongoose.models.RailEdge || mongoose.model('RailEdge', railEdgeSchema);
export const ActiveTrainModel =
  mongoose.models.ActiveTrain || mongoose.model('ActiveTrain', activeTrainSchema);
