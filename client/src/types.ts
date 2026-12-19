export interface StationSearchResult {
  code: string;
  name: string;
  city: string;
  state: string;
  lat: number | null;
  lon: number | null;
  zone?: string;
  cached?: boolean;
}

export interface TrainStop {
  code: string;
  name: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  arrivalTime: string | null;
  departureTime: string | null;
  haltMin: number | null;
  day: number;
  distanceKm: number;
  platform: string | null;
  sequence: number;
  isHalt: boolean;
  tier: 'origin' | 'destination' | 'major' | 'minor';
}

export interface TrainSearchResult {
  number: string;
  name: string;
  type: string;
  color: string;
  fromCode?: string;
  fromName?: string;
  toCode?: string;
  toName?: string;
  departureTime?: string | null;
  arrivalTime?: string | null;
  runsOn?: string;
  totalDistanceKm?: number;
  totalDurationMin?: number;
  cached?: boolean;
  savedAt?: number;
}

export interface TrainDetail {
  number: string;
  name: string;
  type: string;
  color: string;
  runsOn?: string;
  from: TrainStop | null;
  to: TrainStop | null;
  totalDistanceKm: number;
  totalDurationMin?: number;
  stopsCount: number;
  stops: TrainStop[];
  trackCoordinates: [number, number][]; // [lon, lat]
  statesTraversed: string[];
  coaches?: string[];
  source: 'railradar';
  fromCache?: boolean;
  stale?: boolean;
  quota?: QuotaStatus;
}

export interface LiveTelemetry {
  trainNumber: string;
  lat: number | null;
  lon: number | null;
  progress: number;
  currentState: string;
  previousStation: TrainStop | null;
  nextStation: TrainStop | null;
  currentStationCode?: string | null;
  nextStationCode?: string | null;
  distanceCoveredKm: number | null;
  speedKmh: number;
  bearing?: number;
  delayMin: number;
  etaNextMin: number | null;
  status: string;
  source: 'railradar' | 'interpolated';
  fromCache?: boolean;
  stale?: boolean;
  cacheExpiresAt?: number;
  updatedAt: string;
}

export interface QuotaStatus {
  monthKey: string;
  usedThisMonth: number;
  monthlyLimit: number;
  safetyBudget: number;
  remainingBudget: number;
  remainingTotal: number;
  cacheHits: number;
  staleFallbacks: number;
  cachedRoutesCount: number;
  cachedStationsCount: number;
  lastRequestAt: string | null;
}

export interface ApiStatus {
  provider: string;
  configured: boolean;
  baseUrl?: string;
  docsUrl: string;
  quota?: QuotaStatus;
}

export interface GeoJsonFeature {
  type: 'Feature';
  properties: {
    name: string;
    code: string;
  };
  geometry:
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] };
}

export interface GeoJsonCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

// Compact tuple from client/public/india-stations.json: [code, name, lon, lat, state, tier]
export type NetworkStationTuple = [string, string, number, number, string, number];

// Compact tuple from client/public/india-rail-network.json: [lon1, lat1, lon2, lat2, weight]
export type RailEdgeTuple = [number, number, number, number, number];

export interface ActiveTrainItem {
  number: string;
  name: string;
  type: string;
  color: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  departure: string;
  arrival: string;
  durationMin: number;
  distanceKm: number;
  progress: number;
  lon: number;
  lat: number;
  currentState: string;
  speedKmh: number;
  delayMin: number;
  status: string;
  source: 'railradar' | 'schedule';
  updatedAt: string;
  coords: [number, number][];
}

export interface ActiveTrainsSnapshot {
  count: number;
  liveVerifiedCount: number;
  refreshIntervalMin: number;
  generatedAt: string;
  nextRefreshAt: string;
  fromCache?: boolean;
  trains: ActiveTrainItem[];
}

export type HoverPayload =
  | {
      kind: 'train';
      x: number;
      y: number;
      train: ActiveTrainItem;
    }
  | {
      kind: 'station';
      x: number;
      y: number;
      code: string;
      name: string;
      state: string;
      tier: number;
    };
