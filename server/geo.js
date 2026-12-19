import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const geojsonPath = path.join(__dirname, 'data', 'india-states.geojson');

export const INDIA_GEOJSON = JSON.parse(fs.readFileSync(geojsonPath, 'utf-8'));

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > lat) !== (yj > lat)) &&
      (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findStateAt(lon, lat) {
  for (const feat of INDIA_GEOJSON.features) {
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
