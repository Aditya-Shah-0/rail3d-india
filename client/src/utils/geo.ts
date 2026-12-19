import type { GeoJsonCollection } from '../types';

export const CENTER_LON = 82.5;
export const CENTER_LAT = 22.0;
export const MAP_SCALE = 1.05;
const COS_LAT = Math.cos((CENTER_LAT * Math.PI) / 180);

// World XZ plane coordinates (Y is height)
export function lonLatToWorld(lon: number, lat: number): [number, number] {
  const x = (lon - CENTER_LON) * COS_LAT * MAP_SCALE;
  const z = -(lat - CENTER_LAT) * MAP_SCALE;
  return [x, z];
}

// Inverse from world XZ back to lon/lat (for live point-in-polygon state lookup)
export function worldToLonLat(x: number, z: number): [number, number] {
  const lon = x / (COS_LAT * MAP_SCALE) + CENTER_LON;
  const lat = -z / MAP_SCALE + CENTER_LAT;
  return [lon, lat];
}

// Shape XY coordinates before rotating [-Math.PI/2, 0, 0]
export function lonLatToShape(lon: number, lat: number): [number, number] {
  const x = (lon - CENTER_LON) * COS_LAT * MAP_SCALE;
  const y = (lat - CENTER_LAT) * MAP_SCALE;
  return [x, y];
}

function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0],
      yi = ring[i][1];
    const xj = ring[j][0],
      yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findStateAt(
  lon: number,
  lat: number,
  geojson: GeoJsonCollection | null
): string | null {
  if (!geojson) return null;
  for (const feat of geojson.features) {
    const geom = feat.geometry;
    if (geom.type === 'Polygon') {
      if (pointInRing(lon, lat, geom.coordinates[0])) {
        const inHole = geom.coordinates.slice(1).some((h) => pointInRing(lon, lat, h));
        if (!inHole) return feat.properties.name;
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        if (pointInRing(lon, lat, poly[0])) {
          const inHole = poly.slice(1).some((h) => pointInRing(lon, lat, h));
          if (!inHole) return feat.properties.name;
        }
      }
    }
  }
  return null;
}

export const MAP_BASE_HEIGHT = 0.42;
export const ACTIVE_STATE_LIFT = 0.34;
export const ROUTE_STATE_LIFT = 0.1;
