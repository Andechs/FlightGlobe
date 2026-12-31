import type { FeatureCollection, LineString, Point } from 'geojson';
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { Tier } from './tiers';

export const AIRPORT_LAYER = 'airports';
export const AIRPORT_LABEL_LAYER = 'airport-labels';
export const ROUTE_HIT_LAYER = 'routes-hit';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const LABEL_FONT = ['Noto Sans Regular'];

const airportFilter = (tier: Tier, always: string[]): FilterSpecification =>
  ['any', ['<=', ['get', 'tier'], tier], ['in', ['get', 'iata'], ['literal', always]]];

/** Blendet Flughäfen bis zur Größenstufe ein, dazu den gewählten und seine Ziele in jedem Maßstab. */
export function showAirports(map: MapLibreMap, tier: Tier, selected: string | undefined, targets: string[]): void {
  const filter = airportFilter(tier, selected ? [selected, ...targets] : []);
  const isSelected: ExpressionSpecification = ['==', ['get', 'iata'], selected ?? ''];
  map.setPaintProperty(AIRPORT_LAYER, 'circle-color', ['case', isSelected, '#ffb52e', '#ffffff']);
  map.setLayoutProperty(AIRPORT_LABEL_LAYER, 'symbol-sort-key', ['case', isSelected, 0, ['get', 'tier']]);
  map.setFilter(AIRPORT_LAYER, filter);
  map.setFilter(AIRPORT_LABEL_LAYER, filter);
}

const CASING_OPACITY = 0.45;
/** Deckkraft der übrigen Linien, wenn eine angeklickt ist: 60 % transparent. */
const DIMMED = 0.4;

const routeFilter = (operator: '==' | '!=', to: string | undefined): FilterSpecification =>
  [operator, ['get', 'to'], to ?? ''];

/** Hebt die Strecke zum Ziel to hervor und blendet die anderen ab; undefined hebt das auf. */
export function highlightRoute(map: MapLibreMap, to: string | undefined): void {
  if (!map.getLayer('routes')) return;
  const factor = to ? DIMMED : 1;
  for (const id of ['routes', 'routes-casing']) map.setFilter(id, routeFilter('!=', to));
  for (const id of ['route-active', 'route-active-casing']) map.setFilter(id, routeFilter('==', to));
  map.setPaintProperty('routes', 'line-opacity', factor);
  map.setPaintProperty('routes-casing', 'line-opacity', CASING_OPACITY * factor);
}

/** Legt Quellen und Ebenen an. Nach jedem Wechsel des Kartenstils erneut nötig. */
export function addFlightLayers(map: MapLibreMap): void {
  map.addSource('routes', { type: 'geojson', data: EMPTY });
  map.addSource('airports', { type: 'geojson', data: EMPTY });

  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const color: ExpressionSpecification = ['case', ['get', 'seasonal'], '#5fd4ff', '#ffb52e'];
  const nothing = routeFilter('==', undefined);
  // Der dunkle Rand liegt unter der Linie und steht auf jeder Seite 1 Pixel über.
  map.addLayer({
    id: 'routes-casing', type: 'line', source: 'routes', layout,
    paint: { 'line-color': '#1a1204', 'line-width': 3, 'line-opacity': CASING_OPACITY },
  });
  map.addLayer({
    id: 'routes', type: 'line', source: 'routes', layout,
    paint: { 'line-color': color, 'line-width': 1 },
  });
  map.addLayer({
    id: 'route-active-casing', type: 'line', source: 'routes', layout, filter: nothing,
    paint: { 'line-color': '#1a1204', 'line-width': 4, 'line-opacity': CASING_OPACITY },
  });
  map.addLayer({
    id: 'route-active', type: 'line', source: 'routes', layout, filter: nothing,
    paint: { 'line-color': color, 'line-width': 2 },
  });
  // Unsichtbar und breit, damit sich dünne Linien gut anklicken lassen.
  map.addLayer({
    id: ROUTE_HIT_LAYER, type: 'line', source: 'routes',
    paint: { 'line-width': 14, 'line-opacity': 0 },
  });
  map.addLayer({
    id: AIRPORT_LAYER, type: 'circle', source: 'airports',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3, 5, 4, 10, 8],
      'circle-color': '#ffffff',
      'circle-stroke-color': '#c2410c',
      'circle-stroke-width': 1.5,
    },
  });
  map.addLayer({
    id: AIRPORT_LABEL_LAYER, type: 'symbol', source: 'airports',
    layout: {
      'text-field': ['get', 'iata'],
      'text-font': LABEL_FONT,
      'text-size': 12,
      'text-offset': [0, 0.9],
      'text-anchor': 'top',
    },
    paint: { 'text-color': '#ffffff', 'text-halo-color': '#7c2d12', 'text-halo-width': 1.5 },
  });
}

export function setAirports(map: MapLibreMap, airports: FeatureCollection<Point>): void {
  map.getSource<GeoJSONSource>('airports')?.setData(airports);
}

export function setRoutes(map: MapLibreMap, routes: FeatureCollection<LineString>): void {
  map.getSource<GeoJSONSource>('routes')?.setData(routes);
}
