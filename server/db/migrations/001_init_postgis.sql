-- RailRadar India — Reference PostgreSQL + PostGIS Migration (001_init_postgis.sql)
-- Supports zoom-based spatial filtering (GIST) and progressive cache-aside enrichment.
-- Note: The live runtime currently persists to MongoDB Atlas via Mongoose (`server/db/models.js`),
-- keeping this schema ready as a drop-in relational/PostGIS deployment target.

CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Stations Catalog (progressively enriched & auto-tiered as routes are discovered)
CREATE TABLE IF NOT EXISTS stations (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(12) UNIQUE NOT NULL,
  name VARCHAR(160) NOT NULL,
  city VARCHAR(120),
  state VARCHAR(80),
  zone VARCHAR(16),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  geom GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (
    ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography
  ) STORED,
  tier SMALLINT NOT NULL DEFAULT 3 CHECK (tier IN (1, 2, 3)),
  route_count INTEGER NOT NULL DEFAULT 0,
  source VARCHAR(40) NOT NULL DEFAULT 'seed',
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stations_geom ON stations USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_stations_tier_lat_lng ON stations (tier, lat, lng);
CREATE INDEX IF NOT EXISTS idx_stations_name_trgm ON stations (LOWER(name));

-- 2. Trains Master Table (persistent schedules; refreshed only when stale)
CREATE TABLE IF NOT EXISTS trains (
  id BIGSERIAL PRIMARY KEY,
  train_number VARCHAR(10) UNIQUE NOT NULL,
  name VARCHAR(180) NOT NULL,
  type VARCHAR(60) DEFAULT 'Express',
  source_code VARCHAR(12) REFERENCES stations(code),
  dest_code VARCHAR(12) REFERENCES stations(code),
  total_distance_km DOUBLE PRECISION DEFAULT 0,
  duration_min INTEGER,
  run_days TEXT[],
  route_geom GEOGRAPHY(LINESTRING, 4326),
  source VARCHAR(40) NOT NULL DEFAULT 'api',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Ordered Train Stops
CREATE TABLE IF NOT EXISTS train_stops (
  id BIGSERIAL PRIMARY KEY,
  train_id BIGINT NOT NULL REFERENCES trains(id) ON DELETE CASCADE,
  station_code VARCHAR(12) NOT NULL REFERENCES stations(code),
  seq INTEGER NOT NULL,
  scheduled_arr VARCHAR(16),
  scheduled_dep VARCHAR(16),
  day_count SMALLINT NOT NULL DEFAULT 1,
  distance_km DOUBLE PRECISION DEFAULT 0,
  platform VARCHAR(12),
  halt_min INTEGER,
  UNIQUE (train_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_train_stops_station ON train_stops (station_code);

-- 4. Railway Track Network Segments
CREATE TABLE IF NOT EXISTS track_segments (
  id BIGSERIAL PRIMARY KEY,
  from_station_code VARCHAR(12) REFERENCES stations(code),
  to_station_code VARCHAR(12) REFERENCES stations(code),
  weight SMALLINT NOT NULL DEFAULT 0,
  geom GEOGRAPHY(LINESTRING, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_track_segments_geom ON track_segments USING GIST (geom);

-- 5. Daily API Cache & Progressive Accumulation Metrics
CREATE TABLE IF NOT EXISTS api_cache_logs (
  date_key DATE PRIMARY KEY,
  cache_hits INTEGER NOT NULL DEFAULT 0,
  api_calls_made INTEGER NOT NULL DEFAULT 0,
  api_calls_saved INTEGER NOT NULL DEFAULT 0,
  newly_discovered_stations INTEGER NOT NULL DEFAULT 0,
  stale_fallbacks INTEGER NOT NULL DEFAULT 0,
  mock_calls INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helper function: recompute station tier automatically from route_count
CREATE OR REPLACE FUNCTION recompute_station_tier(p_route_count INTEGER)
RETURNS SMALLINT LANGUAGE SQL IMMUTABLE AS $$
  SELECT CASE
    WHEN p_route_count >= 25 THEN 1::SMALLINT
    WHEN p_route_count >= 5  THEN 2::SMALLINT
    ELSE 3::SMALLINT
  END;
$$;
