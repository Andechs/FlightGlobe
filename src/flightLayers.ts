import type { FeatureCollection, LineString, Point, Position } from 'geojson';
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap, SymbolLayerSpecification } from 'maplibre-gl';
import type { Tier } from './tiers';

export const AIRPORT_LAYER = 'airports';
export const AIRPORT_LABEL_LAYER = 'airport-labels';
export const ROUTE_AIRPORT_LABEL_LAYER = 'route-airport-labels';
export const ROUTE_HIT_LAYER = 'routes-hit';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
type SymbolLayout = SymbolLayerSpecification['layout'];
const LABEL_FONT = ['Noto Sans Regular'];

/** Blendet Flughäfen bis zur Größenstufe ein, dazu den gewählten und seine Ziele in jedem Maßstab. */
export function showAirports(map: MapLibreMap, tier: Tier, selected: string | undefined, targets: string[]): void {
  const isSelected: ExpressionSpecification = ['==', ['get', 'iata'], selected ?? ''];
  const onRoute: ExpressionSpecification = ['in', ['get', 'iata'], ['literal', selected ? [selected, ...targets] : []]];
  const inTier: ExpressionSpecification = ['<=', ['get', 'tier'], tier];
  const sortKey: ExpressionSpecification = ['case', isSelected, 0, ['get', 'tier']];
  map.setPaintProperty(AIRPORT_LAYER, 'circle-color', ['case', isSelected, '#ffb52e', '#ffffff']);
  map.setLayoutProperty(ROUTE_AIRPORT_LABEL_LAYER, 'symbol-sort-key', sortKey);
  map.setFilter(AIRPORT_LAYER, ['any', inTier, onRoute]);
  map.setFilter(AIRPORT_LABEL_LAYER, ['all', inTier, ['!', onRoute]]);
  map.setFilter(ROUTE_AIRPORT_LABEL_LAYER, onRoute);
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
  // Welle der laufenden KI-Recherche: ein klarer Ring in einem weichen Schein.
  map.addSource('sonar', { type: 'geojson', data: EMPTY });
  for (const [id, width, blur, opacity] of [['sonar-glow', 18, 14, 0.7], ['sonar', 2.5, 0.5, 1]] as const) {
    map.addLayer({
      id, type: 'line', source: 'sonar', layout,
      paint: { 'line-color': '#1fb6ff', 'line-width': width, 'line-blur': blur, 'line-opacity': ['*', opacity, ['get', 'strength']] },
    });
  }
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
  const text = { 'text-field': ['get', 'iata'], 'text-font': LABEL_FONT, 'text-size': 12 } satisfies SymbolLayout;
  const paint = { 'text-color': '#ffffff', 'text-halo-color': '#7c2d12', 'text-halo-width': 1.5 };
  map.addLayer({
    id: AIRPORT_LABEL_LAYER, type: 'symbol', source: 'airports', paint,
    layout: { ...text, 'text-offset': [0, 0.9], 'text-anchor': 'top', 'symbol-sort-key': ['get', 'tier'] },
  });
  // Codes an den Linien fallen nie weg: Sie suchen sich einen freien Platz um den Punkt und überlappen sonst.
  map.addLayer({
    id: ROUTE_AIRPORT_LABEL_LAYER, type: 'symbol', source: 'airports', paint, filter: ['literal', false],
    layout: {
      ...text,
      'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
      'text-radial-offset': 0.7,
      'text-overlap': 'always',
    },
  });
}

export function setAirports(map: MapLibreMap, airports: FeatureCollection<Point>): void {
  map.getSource<GeoJSONSource>('airports')?.setData(airports);
}

export function setRoutes(map: MapLibreMap, routes: FeatureCollection<LineString>): void {
  map.getSource<GeoJSONSource>('routes')?.setData(routes);
}

/** Zeigt die Welle der KI-Recherche; strength läuft beim Verblassen von 1 bis 0. Ohne Angaben verschwindet sie. */
export function setSonar(map: MapLibreMap, ring?: Position[], strength = 0): void {
  map.getSource<GeoJSONSource>('sonar')?.setData(ring
    ? { type: 'Feature', geometry: { type: 'LineString', coordinates: ring }, properties: { strength } }
    : EMPTY);
}
