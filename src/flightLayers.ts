import type { FeatureCollection, LineString, Point } from 'geojson';
import type { FilterSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { Tier } from './tiers';

export const AIRPORT_LAYER = 'airports';
export const AIRPORT_LABEL_LAYER = 'airport-labels';
export const ROUTE_HIT_LAYER = 'routes-hit';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const LABEL_FONT = ['Noto Sans Regular'];

const upTo = (tier: Tier): FilterSpecification => ['<=', ['get', 'tier'], tier];

/** Blendet Flughäfen bis zur angegebenen Größenstufe ein. */
export function showAirportsUpTo(map: MapLibreMap, tier: Tier): void {
  map.setFilter(AIRPORT_LAYER, upTo(tier));
  map.setFilter(AIRPORT_LABEL_LAYER, upTo(tier));
}

/** Legt Quellen und Ebenen an. Nach jedem Wechsel des Kartenstils erneut nötig. */
export function addFlightLayers(map: MapLibreMap, tier: Tier): void {
  map.addSource('routes', { type: 'geojson', data: EMPTY });
  map.addSource('airports', { type: 'geojson', data: EMPTY });

  map.addLayer({
    id: 'routes-casing', type: 'line', source: 'routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#1a1204', 'line-width': 4, 'line-opacity': 0.45 },
  });
  map.addLayer({
    id: 'routes', type: 'line', source: 'routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['case', ['get', 'codeshare'], '#5fd4ff', '#ffb52e'], 'line-width': 2 },
  });
  // Unsichtbar und breit, damit sich dünne Linien gut anklicken lassen.
  map.addLayer({
    id: ROUTE_HIT_LAYER, type: 'line', source: 'routes',
    paint: { 'line-width': 14, 'line-opacity': 0 },
  });
  map.addLayer({
    id: AIRPORT_LAYER, type: 'circle', source: 'airports', filter: upTo(tier),
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3, 5, 4, 10, 8],
      'circle-color': '#ffffff',
      'circle-stroke-color': '#c2410c',
      'circle-stroke-width': 1.5,
    },
  });
  map.addLayer({
    id: AIRPORT_LABEL_LAYER, type: 'symbol', source: 'airports', filter: upTo(tier),
    layout: {
      'text-field': ['get', 'iata'],
      'text-font': LABEL_FONT,
      'text-size': 12,
      'text-offset': [0, 0.9],
      'text-anchor': 'top',
      'symbol-sort-key': ['get', 'tier'],
    },
    paint: { 'text-color': '#ffffff', 'text-halo-color': '#7c2d12', 'text-halo-width': 1.5 },
  });
}

export function setFlightData(
  map: MapLibreMap,
  airports: FeatureCollection<Point>,
  routes: FeatureCollection<LineString>,
): void {
  map.getSource<GeoJSONSource>('airports')?.setData(airports);
  map.getSource<GeoJSONSource>('routes')?.setData(routes);
}
