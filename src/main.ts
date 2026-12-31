import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { Map as MapLibreMap, NavigationControl, Popup, ScaleControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { loadBasemap, type BasemapId } from './basemap';
import {
  addFlightLayers, AIRPORT_LABEL_LAYER, AIRPORT_LAYER, ROUTE_HIT_LAYER, setFlightData, showAirportsUpTo,
} from './flightLayers';
import { airportFeatures, distanceKm, routeFeatures } from './geo';
import type { Airport, Route, RouteProvider } from './model';
import { sampleRoutes } from './sampleRoutes';
import { visibleTier, type Tier } from './tiers';

type View = 'globe' | 'mercator';

setWorkerUrl(new URL(workerUrl, document.baseURI).href);

// Hier eine echte Streckenquelle einsetzen, sobald sie feststeht.
const provider: RouteProvider = sampleRoutes;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const info = element('info');
const notice = element('notice');

const SCALE_PIXELS = 100;

const map = new MapLibreMap({
  container: 'map',
  style: { version: 8, sources: {}, layers: [] },
  center: [10, 35],
  zoom: 2,
  hash: true,
  attributionControl: { compact: true },
});
map.addControl(new NavigationControl({ visualizePitch: true }), 'bottom-right');
map.addControl(new ScaleControl({ unit: 'metric', maxWidth: SCALE_PIXELS }), 'bottom-left');

let view: View = 'globe';
let basemapRequest = 0;
let airports = new Map<string, Airport>();
let routes: Route[] = [];
let selected: string | undefined;
let tier: Tier = 1;

/** Misst wie die Maßstabsleiste, damit die Stufen genau zu ihrer Anzeige passen. */
function updateTier(): void {
  const { clientWidth, clientHeight } = map.getContainer();
  const left = map.unproject([(clientWidth - SCALE_PIXELS) / 2, clientHeight / 2]);
  const right = map.unproject([(clientWidth + SCALE_PIXELS) / 2, clientHeight / 2]);
  if (!left || !right) return;
  const next = visibleTier(left.distanceTo(right) / 1000);
  if (next === tier) return;
  tier = next;
  if (map.getLayer(AIRPORT_LAYER)) showAirportsUpTo(map, tier);
}
map.on('move', updateTier);
map.on('projectiontransition', updateTier);

function applyView(): void {
  map.setProjection({ type: view });
  map.setSky({ 'atmosphere-blend': view === 'globe' ? ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0] : 0 });
}

function drawFlights(): void {
  const visible = selected ? routes.filter((r) => r.from === selected || r.to === selected) : routes;
  setFlightData(map, airportFeatures(airports.values()), routeFeatures(visible, airports));
}

async function showBasemap(id: BasemapId): Promise<void> {
  const request = ++basemapRequest;
  const { style, complete } = await loadBasemap(id);
  if (request !== basemapRequest) return; // inzwischen wurde erneut umgeschaltet
  map.once('style.load', () => {
    applyView();
    updateTier();
    addFlightLayers(map, tier);
    drawFlights();
  });
  map.setStyle(style, { diff: false });
  notice.hidden = complete;
  notice.textContent = 'Der Kartendienst ist nicht erreichbar. Du siehst eine vereinfachte Karte.';
}

function line(tag: 'h2' | 'p' | 'li', text: string): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function airlines(route: Route): string {
  const codeshare = route.marketing.length ? `, auch verkauft von ${route.marketing.join(', ')}` : '';
  return `durchgeführt von ${route.operating}${codeshare}`;
}

function kilometres(from: Airport, to: Airport): string {
  return `${Math.round(distanceKm(from, to)).toLocaleString('de-DE')} km`;
}

function passengers({ pax, paxYear }: Airport): string {
  return pax === undefined ? 'Passagierzahl unbekannt' : `${pax.toLocaleString('de-DE')} Passagiere (${paxYear})`;
}

function showInfo(...content: HTMLElement[]): void {
  info.replaceChildren(...content);
  info.hidden = content.length === 0;
}

function select(iata: string | undefined): void {
  selected = iata;
  drawFlights();
  const airport = iata ? airports.get(iata) : undefined;
  if (!airport) return showInfo();
  const country = new Intl.DisplayNames('de', { type: 'region' }).of(airport.country) ?? airport.country;
  const list = document.createElement('ul');
  for (const route of routes) {
    const other = airports.get(route.from === iata ? route.to : route.from);
    if (!other || (route.from !== iata && route.to !== iata)) continue;
    list.append(line('li', `${other.city} (${other.iata}), ${kilometres(airport, other)}, ${airlines(route)}`));
  }
  showInfo(
    line('h2', `${airport.name} (${airport.iata})`),
    line('p', [airport.city, country].filter(Boolean).join(', ')),
    line('p', passengers(airport)),
    list.childElementCount ? list : line('p', 'Für diesen Flughafen gibt es keine Beispielstrecke.'),
  );
}

function showRoute(route: Route): void {
  const from = airports.get(route.from)!;
  const to = airports.get(route.to)!;
  showInfo(
    line('h2', `${from.city} (${from.iata}) – ${to.city} (${to.iata})`),
    line('p', `${kilometres(from, to)}, ${airlines(route)}`),
  );
}

const AIRPORT_LAYERS = [AIRPORT_LAYER, AIRPORT_LABEL_LAYER];

map.on('click', (event) => {
  if (!map.getLayer(AIRPORT_LAYER)) return;
  const { x, y } = event.point;
  const airport = map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: AIRPORT_LAYERS })[0];
  if (airport) return select(airport.properties.iata as string);
  const hit = map.queryRenderedFeatures(event.point, { layers: [ROUTE_HIT_LAYER] })[0];
  if (hit) {
    const { from, to } = hit.properties;
    const route = routes.find((r) => r.from === from && r.to === to);
    if (route) return showRoute(route);
  }
  select(undefined);
});

function cityLabel({ city, name }: Airport): HTMLElement {
  const label = document.createElement('div');
  const title = document.createElement('strong');
  // OurAirports ergänzt oft Gemeinde oder Übersetzung in Klammern: "Paris (Roissy-en-France)".
  title.textContent = city.replace(/\s*\(.*\)/, '') || name;
  label.append(title, line('p', name));
  return label;
}

const cityPopup = new Popup({ closeButton: false, closeOnClick: false, offset: 12, className: 'city' });
map.on('mousemove', (event) => {
  if (!map.getLayer(AIRPORT_LAYER)) return;
  const airport = map.queryRenderedFeatures(event.point, { layers: AIRPORT_LAYERS })[0];
  const route = airport ?? map.queryRenderedFeatures(event.point, { layers: [ROUTE_HIT_LAYER] })[0];
  map.getCanvas().style.cursor = route ? 'pointer' : '';
  const position = airport && airports.get(airport.properties.iata as string);
  if (!position) {
    cityPopup.remove();
    return;
  }
  cityPopup.setLngLat([position.lon, position.lat]).setDOMContent(cityLabel(position)).addTo(map);
});
map.on('mouseout', () => cityPopup.remove());
map.on('movestart', () => cityPopup.remove());

element('view').addEventListener('change', (event) => {
  view = (event.target as HTMLInputElement).value as View;
  document.body.dataset.view = view;
  if (map.isStyleLoaded() || map.getLayer(AIRPORT_LAYER)) applyView();
  if (view === 'mercator') map.easeTo({ pitch: 0, bearing: 0 });
});
element('basemap').addEventListener('change', (event) => {
  void showBasemap((event.target as HTMLInputElement).value as BasemapId);
});

element('source').textContent = provider.label;
void showBasemap('satellite');

try {
  const response = await fetch(`${import.meta.env.BASE_URL}data/airports.json`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const list = (await response.json()) as Airport[];
  airports = new Map(list.map((a) => [a.iata, a]));
  routes = await provider.loadRoutes();
  drawFlights();
} catch (error) {
  console.error(error);
  showInfo(line('p', 'Flughäfen und Strecken konnten nicht geladen werden.'));
}
