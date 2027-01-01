import { describe, expect, it } from 'vitest';
import airportList from '../public/data/airports.json';
import { distanceKm, geoCircle, greatCircle, mergeRoutes, partialLine, pixelDistance, routeFeatures, routePaths, unwrapPolygons } from '../src/geo';
import type { Airport } from '../src/model';

const airports = new Map((airportList as Airport[]).map((a) => [a.iata, a]));
const get = (iata: string) => airports.get(iata)!;

describe('greatCircle', () => {
  it('verbindet Start und Ziel und führt FRA–LAX weit nach Norden', () => {
    const line = greatCircle(get('FRA'), get('LAX'));
    expect(line[0][0]).toBeCloseTo(get('FRA').lon);
    expect(line.at(-1)![1]).toBeCloseTo(get('LAX').lat);
    expect(Math.max(...line.map((p) => p[1]))).toBeGreaterThan(60);
  });

  it('springt an der Datumsgrenze nicht', () => {
    const line = greatCircle(get('SYD'), get('LAX'));
    for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][0] - line[i - 1][0])).toBeLessThan(10);
    expect(line.at(-1)![0]).toBeCloseTo(get('LAX').lon + 360);
  });

  it('kommt mit identischen Punkten zurecht', () => {
    expect(greatCircle(get('FRA'), get('FRA')).flat().every(Number.isFinite)).toBe(true);
  });
});

it('berechnet die Entfernung FRA–JFK', () => {
  expect(distanceKm(get('FRA'), get('JFK'))).toBeGreaterThan(6150);
  expect(distanceKm(get('FRA'), get('JFK'))).toBeLessThan(6250);
});

it('lässt Strecken zu unbekannten Flughäfen aus', () => {
  const airlines = [{ name: 'Lufthansa', seasonal: true }];
  const paths = routePaths([{ from: 'FRA', to: 'JFK', airlines }, { from: 'FRA', to: '???', airlines }], airports);
  expect(routeFeatures(paths).features.map((f) => f.properties)).toEqual([{ to: 'JFK', seasonal: true }]);
});

it('zeichnet Linien nur bis zur angegebenen Entfernung', () => {
  const [path] = routePaths([{ from: 'FRA', to: 'JFK', airlines: [] }], airports);
  const end = (km: number) => {
    const [lon, lat] = partialLine(path, km).at(-1)!;
    return distanceKm(get('FRA'), { lon, lat });
  };
  expect(end(0)).toBeCloseTo(0);
  expect(end(1000)).toBeCloseTo(1000, -1);
  expect(end(3500)).toBeCloseTo(3500, -1);
  expect(partialLine(path, 99_999)).toBe(path.points);
});

it('misst den Abstand zu einer Linie auf dem Bildschirm', () => {
  const polyline = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
  expect(pixelDistance({ x: 5, y: 3 }, polyline)).toBe(3);
  expect(pixelDistance({ x: 13, y: 14 }, polyline)).toBe(5);
});

it('schneidet Flächen an der Datumsgrenze nicht quer über die Karte', () => {
  const ring = [[170, 60], [180, 60], [-170, 65], [170, 70], [170, 60]];
  const result = unwrapPolygons({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }],
  });
  expect(result.features[0].geometry.coordinates[0]).toEqual([[170, 60], [180, 60], [190, 65], [170, 70], [170, 60]]);
});

it('fasst mehrere Funde zum selben Ziel zusammen', () => {
  const found = (name: string, seasonal: boolean) => ({ from: 'DTM', to: 'PMI', airlines: [{ name, seasonal }] });
  const merged = mergeRoutes(mergeRoutes(found('Condor', true), found('Eurowings', true)), found('Condor', false));
  expect(merged.airlines).toEqual([{ name: 'Condor', seasonal: false }, { name: 'Eurowings', seasonal: true }]);
});

it('zeichnet Kreise mit gleichem Abstand auf der Erdoberfläche, auch über Pol und Datumsgrenze', () => {
  for (const [iata, km] of [['DTM', 1000], ['DTM', 8000], ['AKL', 3000]] as const) {
    const ring = geoCircle(get(iata), km);
    for (const [lon, lat] of ring) expect(distanceKm(get(iata), { lon, lat })).toBeCloseTo(km, 3);
    for (let i = 1; i < ring.length; i++) expect(Math.abs(ring[i][0] - ring[i - 1][0])).toBeLessThan(180);
  }
});
