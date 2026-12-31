import type { Feature, FeatureCollection, LineString, MultiPolygon, Point, Polygon, Position } from 'geojson';
import type { Airport, Route } from './model';
import { airportTiers } from './tiers';

const RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;

type LonLat = Pick<Airport, 'lon' | 'lat'>;

function centralAngle(a: LonLat, b: LonLat): number {
  const sinLat = Math.sin(((b.lat - a.lat) * RAD) / 2);
  const sinLon = Math.sin(((b.lon - a.lon) * RAD) / 2);
  const h = sinLat ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * sinLon ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function distanceKm(a: LonLat, b: LonLat): number {
  return centralAngle(a, b) * EARTH_RADIUS_KM;
}

/**
 * Punkte auf dem Großkreis von a nach b. Die Längengrade laufen über ±180° hinaus
 * weiter, damit Linien über die Datumsgrenze nicht quer über die Karte springen.
 */
export function greatCircle(a: LonLat, b: LonLat, stepDegrees = 2): Position[] {
  const angle = centralAngle(a, b);
  // Gleicher oder genau gegenüberliegender Punkt: kein eindeutiger Großkreis.
  if (Math.sin(angle) < 1e-9) return [[a.lon, a.lat], [b.lon, b.lat]];
  const steps = Math.max(2, Math.ceil(angle / RAD / stepDegrees));
  const points: Position[] = [];
  let previous = a.lon;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const wa = Math.sin((1 - f) * angle) / Math.sin(angle);
    const wb = Math.sin(f * angle) / Math.sin(angle);
    const ca = wa * Math.cos(a.lat * RAD);
    const cb = wb * Math.cos(b.lat * RAD);
    const x = ca * Math.cos(a.lon * RAD) + cb * Math.cos(b.lon * RAD);
    const y = ca * Math.sin(a.lon * RAD) + cb * Math.sin(b.lon * RAD);
    const z = wa * Math.sin(a.lat * RAD) + wb * Math.sin(b.lat * RAD);
    let lon = Math.atan2(y, x) / RAD;
    lon += 360 * Math.round((previous - lon) / 360);
    points.push([lon, Math.atan2(z, Math.hypot(x, y)) / RAD]);
    previous = lon;
  }
  return points;
}

export function airportFeatures(airports: Iterable<Airport>): FeatureCollection<Point> {
  const list = [...airports];
  const tiers = airportTiers(list);
  const features: Feature<Point>[] = [];
  for (const { lon, lat, iata } of list) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { iata, tier: tiers.get(iata) },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Strecken mit unbekanntem Flughafen werden ausgelassen. */
export function routeFeatures(routes: Route[], airports: Map<string, Airport>): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = [];
  routes.forEach((route, index) => {
    const from = airports.get(route.from);
    const to = airports.get(route.to);
    if (!from || !to) return;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: greatCircle(from, to) },
      properties: { index, from: route.from, to: route.to, codeshare: route.marketing.length > 0 },
    });
  });
  return { type: 'FeatureCollection', features };
}

/**
 * Macht einen Ring, der die Datumsgrenze kreuzt, fortlaufend (über ±180° hinaus).
 * Umrundet er einen Pol (Antarktis), wird er über den Südpol geschlossen.
 */
function unwrapRing(ring: Position[]): Position[] {
  const result: Position[] = [];
  let previous = ring[0][0];
  for (const [x, lat] of ring) {
    const lon = x + 360 * Math.round((previous - x) / 360);
    result.push([lon, lat]);
    previous = lon;
  }
  const start = result[0];
  if (Math.abs(previous - start[0]) > 180) result.push([previous, -90], [start[0], -90], start);
  return result;
}

export function unwrapPolygons<P>(
  collection: FeatureCollection<Polygon | MultiPolygon, P>,
): FeatureCollection<Polygon | MultiPolygon, P> {
  return {
    ...collection,
    features: collection.features.map((f) => ({
      ...f,
      geometry:
        f.geometry.type === 'Polygon'
          ? { ...f.geometry, coordinates: f.geometry.coordinates.map(unwrapRing) }
          : { ...f.geometry, coordinates: f.geometry.coordinates.map((polygon) => polygon.map(unwrapRing)) },
    })),
  };
}
