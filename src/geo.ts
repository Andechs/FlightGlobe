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

/** Kreis mit dem Radius km auf der Erdoberfläche. Die Längengrade laufen wie bei greatCircle fortlaufend weiter. */
export function geoCircle({ lon, lat }: LonLat, km: number, steps = 180): Position[] {
  const angle = km / EARTH_RADIUS_KM;
  const points: Position[] = [];
  let previous = lon;
  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 2 * Math.PI;
    const sinLat = Math.sin(lat * RAD) * Math.cos(angle) + Math.cos(lat * RAD) * Math.sin(angle) * Math.cos(bearing);
    const x = Math.cos(angle) - Math.sin(lat * RAD) * sinLat;
    const y = Math.sin(bearing) * Math.sin(angle) * Math.cos(lat * RAD);
    let pointLon = lon + Math.atan2(y, x) / RAD;
    pointLon += 360 * Math.round((previous - pointLon) / 360);
    points.push([pointLon, Math.asin(Math.max(-1, Math.min(1, sinLat))) / RAD]);
    previous = pointLon;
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

/** Fasst zwei Funde zum selben Ziel zusammen. Ganzjährig schlägt saisonal, falls eine Airline beides nennt. */
export function mergeRoutes(known: Route | undefined, found: Route): Route {
  const airlines = new Map((known?.airlines ?? []).map((a) => [a.name, a]));
  for (const { name, seasonal } of found.airlines) {
    airlines.set(name, { name, seasonal: seasonal && (airlines.get(name)?.seasonal ?? true) });
  }
  return { ...found, airlines: [...airlines.values()] };
}

/** Strecke mit fertig berechneter Linie. Die Punkte liegen in gleichen Abständen auf dem Großkreis. */
export interface RoutePath {
  route: Route;
  km: number;
  points: Position[];
}

/** Strecken mit unbekanntem Flughafen werden ausgelassen. */
export function routePaths(routes: Route[], airports: Map<string, Airport>): RoutePath[] {
  return routes.flatMap((route) => {
    const from = airports.get(route.from);
    const to = airports.get(route.to);
    return from && to ? [{ route, km: distanceKm(from, to), points: greatCircle(from, to) }] : [];
  });
}

/** Die ersten km Kilometer einer Linie. */
export function partialLine({ km: total, points }: RoutePath, km: number): Position[] {
  if (km >= total) return points;
  const position = (Math.max(0, km) / total) * (points.length - 1);
  const index = Math.floor(position);
  const [[x1, y1], [x2, y2]] = [points[index], points[index + 1]];
  const rest = position - index;
  return [...points.slice(0, index + 1), [x1 + (x2 - x1) * rest, y1 + (y2 - y1) * rest]];
}

/** Ohne Angabe zur Airline gilt eine Strecke als ganzjährig. */
const isSeasonal = ({ airlines }: Route) => airlines.length > 0 && airlines.every((a) => a.seasonal);

/** Linien, so weit wie sie gezeichnet sind: drawnKm nennt die Kilometer ab dem Start. */
export function routeFeatures(paths: RoutePath[], drawnKm: (path: RoutePath) => number = () => Infinity): FeatureCollection<LineString> {
  return {
    type: 'FeatureCollection',
    features: paths.map((path) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: partialLine(path, drawnKm(path)) },
      properties: { to: path.route.to, seasonal: isSeasonal(path.route) },
    })),
  };
}

type Pixel = { x: number; y: number };

/** Abstand eines Bildpunkts zu einer Linie aus Bildpunkten. */
export function pixelDistance(point: Pixel, polyline: Pixel[]): number {
  let best = Infinity;
  for (let i = 1; i < polyline.length; i++) {
    const a = polyline[i - 1];
    const dx = polyline[i].x - a.x;
    const dy = polyline[i].y - a.y;
    const t = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
  }
  return best;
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
