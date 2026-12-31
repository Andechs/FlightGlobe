import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { Map as MapLibreMap, NavigationControl, Popup, ScaleControl, setWorkerUrl, type LngLat, type Point } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { loadBasemap, type BasemapId } from './basemap';
import {
  addFlightLayers, AIRPORT_LABEL_LAYER, AIRPORT_LAYER, highlightRoute, ROUTE_AIRPORT_LABEL_LAYER, ROUTE_HIT_LAYER, setAirports,
  setRoutes, showAirports,
} from './flightLayers';
import { airportFeatures, distanceKm, pixelDistance, routeFeatures, routePaths, type RoutePath } from './geo';
import type { Airport, Route, RouteProvider, RouteSource } from './model';
import { routeApi } from './routeApi';
import { visibleTier, type Tier } from './tiers';

type View = 'globe' | 'mercator';

setWorkerUrl(new URL(workerUrl, document.baseURI).href);

const provider: RouteProvider = routeApi;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const info = element('info');
const notice = element('notice');
const legend = element('legend');

const SCALE_PIXELS = 100;
/** So schnell wachsen die Linien vom angeklickten Flughafen aus. */
const DRAW_KM_PER_SECOND = 1000;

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
let paths: RoutePath[] = [];
/** Ziel der angeklickten Strecke. */
let activeTarget: string | undefined;
let routePopup: Popup | undefined;
let animationFrame = 0;
let drawnKm = Infinity;
let selected: string | undefined;
let selectRequest = 0;
let tier: Tier = 1;

/** Der angeklickte Flughafen und seine Ziele bleiben in jedem Maßstab sichtbar. */
function updateAirportFilter(): void {
  if (!map.getLayer(AIRPORT_LAYER)) return;
  showAirports(map, tier, selected, paths.map((p) => p.route.to));
}

/** Misst wie die Maßstabsleiste, damit die Stufen genau zu ihrer Anzeige passen. */
function updateTier(): void {
  const { clientWidth, clientHeight } = map.getContainer();
  const left = map.unproject([(clientWidth - SCALE_PIXELS) / 2, clientHeight / 2]);
  const right = map.unproject([(clientWidth + SCALE_PIXELS) / 2, clientHeight / 2]);
  if (!left || !right) return;
  const next = visibleTier(left.distanceTo(right) / 1000);
  if (next === tier) return;
  tier = next;
  updateAirportFilter();
}
map.on('move', updateTier);
map.on('projectiontransition', updateTier);

function applyView(): void {
  map.setProjection({ type: view });
  map.setSky({ 'atmosphere-blend': view === 'globe' ? ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0] : 0 });
}

/** Zeichnet die Linien ab dem Flughafen Stück für Stück, alle gleichzeitig und gleich schnell. */
function drawRoutes(newPaths: RoutePath[]): void {
  cancelAnimationFrame(animationFrame);
  paths = newPaths;
  updateAirportFilter();
  const longest = Math.max(0, ...paths.map((p) => p.km));
  // Wer im Betriebssystem Animationen abgeschaltet hat, sieht die Linien sofort.
  const speed = matchMedia('(prefers-reduced-motion: reduce)').matches ? Infinity : DRAW_KM_PER_SECOND;
  const start = performance.now();
  drawnKm = 0;
  const step = (now: number) => {
    drawnKm = speed === Infinity ? Infinity : (Math.max(0, now - start) / 1000) * speed;
    setRoutes(map, routeFeatures(paths, drawnKm));
    if (drawnKm < longest) animationFrame = requestAnimationFrame(step);
  };
  step(start);
}

function setActiveRoute(route: Route | undefined): void {
  activeTarget = route?.to;
  highlightRoute(map, activeTarget);
  const old = routePopup;
  routePopup = undefined;
  old?.remove();
}

async function showBasemap(id: BasemapId): Promise<void> {
  const request = ++basemapRequest;
  const { style, complete } = await loadBasemap(id);
  if (request !== basemapRequest) return; // inzwischen wurde erneut umgeschaltet
  map.once('style.load', () => {
    applyView();
    updateTier();
    addFlightLayers(map);
    setAirports(map, airportFeatures(airports.values()));
    setRoutes(map, routeFeatures(paths, drawnKm));
    updateAirportFilter();
    highlightRoute(map, activeTarget);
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
  return route.airlines.map((a) => (a.seasonal ? `${a.name} (saisonal)` : a.name)).join(', ');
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

async function select(iata: string | undefined, refresh = false): Promise<void> {
  const request = ++selectRequest;
  selected = iata;
  setActiveRoute(undefined);
  drawRoutes([]);
  const airport = iata ? airports.get(iata) : undefined;
  legend.hidden = true;
  if (!airport) return showInfo();
  const country = new Intl.DisplayNames('de', { type: 'region' }).of(airport.country) ?? airport.country;
  const heading = [
    line('h2', `${airport.name} (${airport.iata})`),
    line('p', [airport.city, country].filter(Boolean).join(', ')),
    line('p', passengers(airport)),
  ];
  showInfo(...heading, line('p', refresh ? 'Ziele werden neu eingelesen …' : 'Ziele werden geladen …'));
  try {
    const result = await provider.routesFrom(airport.iata, refresh);
    if (request !== selectRequest) return; // inzwischen wurde etwas anderes gewählt
    drawRoutes(routePaths(result.routes, airports));
    legend.hidden = paths.length === 0;
    showInfo(...heading, ...routeList(airport, result.source));
  } catch (error) {
    console.error(error);
    if (request === selectRequest) {
      showInfo(...heading, line('p', 'Die Ziele konnten gerade nicht geladen werden. Bitte später erneut versuchen.'));
    }
  }
}

function routeList(airport: Airport, source: RouteSource | undefined): HTMLElement[] {
  const note = sourceNote(source);
  if (!paths.length) return [line('p', 'Für diesen Flughafen sind keine Direktziele bekannt.'), ...note];
  const list = document.createElement('ul');
  const targets = paths
    .map(({ route }) => ({ route, to: airports.get(route.to)! }))
    .sort((a, b) => cityName(a.to).localeCompare(cityName(b.to), 'de'));
  for (const { route, to } of targets) {
    const item = line('li', `${cityName(to)} (${to.iata}), ${kilometres(airport, to)}`);
    item.append(line('p', airlines(route)));
    list.append(item);
  }
  return [line('p', paths.length === 1 ? '1 Direktziel' : `${paths.length} Direktziele`), ...note, list];
}

function sourceNote(source: RouteSource | undefined): HTMLElement[] {
  if (!source) return [];
  const link = document.createElement('a');
  link.href = source.url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = source.label;
  const note = line('p', 'Quelle: ');
  note.className = 'source';
  note.append(link, ` (CC BY-SA 4.0), eingelesen am ${source.retrieved}. Angaben ohne Gewähr.`);
  return [note];
}

function showRoute(route: Route, position: LngLat): void {
  const from = airports.get(route.from)!;
  const to = airports.get(route.to)!;
  cityPopup.remove();
  setActiveRoute(route);
  const popup = new Popup({ className: 'city route', closeOnClick: false })
    .setLngLat(position)
    .setDOMContent(popupContent(
      `${cityName(from)} (${from.iata}) – ${cityName(to)} (${to.iata})`,
      `${kilometres(from, to)}, ${airlines(route)}`,
    ))
    .addTo(map);
  routePopup = popup;
  // Das Schließkreuz hebt auch die Hervorhebung auf.
  popup.on('close', () => {
    if (routePopup === popup) setActiveRoute(undefined);
  });
}

/** Die Strecke, die dem angeklickten Punkt am nächsten liegt. */
function routeAt(point: Point): Route | undefined {
  const hits = new Set(map.queryRenderedFeatures(point, { layers: [ROUTE_HIT_LAYER] }).map((f) => f.properties.to as string));
  const candidates = paths.filter((p) => hits.has(p.route.to));
  if (candidates.length < 2) return candidates[0]?.route;
  return candidates
    .map(({ route, points }) => ({ route, distance: pixelDistance(point, points.map(([lon, lat]) => map.project([lon, lat]))) }))
    .reduce((a, b) => (b.distance < a.distance ? b : a)).route;
}

const AIRPORT_LAYERS = [AIRPORT_LAYER, AIRPORT_LABEL_LAYER, ROUTE_AIRPORT_LABEL_LAYER];

/** Flughafen an dieser Bildschirmstelle; bei dicht liegenden der mit dem nächsten Punkt. */
function airportAt({ x, y }: Point, margin = 6): string | undefined {
  const box: [[number, number], [number, number]] = [[x - margin, y - margin], [x + margin, y + margin]];
  let nearest: { iata: string; distance: number } | undefined;
  for (const { properties } of map.queryRenderedFeatures(box, { layers: AIRPORT_LAYERS })) {
    const airport = airports.get(properties.iata as string);
    if (!airport) continue;
    const dot = map.project([airport.lon, airport.lat]);
    const distance = Math.hypot(dot.x - x, dot.y - y);
    if (!nearest || distance < nearest.distance) nearest = { iata: airport.iata, distance };
  }
  return nearest?.iata;
}

map.on('click', (event) => {
  if (!map.getLayer(AIRPORT_LAYER)) return;
  const iata = airportAt(event.point);
  const route = iata ? undefined : routeAt(event.point);
  if (iata) void select(iata);
  else if (route) showRoute(route, event.lngLat);
  // Der erste Klick ins Leere hebt nur die Hervorhebung auf, der nächste schließt den Flughafen.
  else if (activeTarget) setActiveRoute(undefined);
  else void select(undefined);
});

/** OurAirports ergänzt oft Gemeinde oder Übersetzung in Klammern: "Paris (Roissy-en-France)". */
function cityName({ city, name }: Airport): string {
  return city.replace(/\s*\(.*\)/, '') || name;
}

function popupContent(title: string, text: string): HTMLElement {
  const content = document.createElement('div');
  const strong = document.createElement('strong');
  strong.textContent = title;
  content.append(strong, line('p', text));
  return content;
}

const cityPopup = new Popup({ closeButton: false, closeOnClick: false, offset: 12, className: 'city' });
map.on('mousemove', (event) => {
  if (!map.getLayer(AIRPORT_LAYER)) return;
  const iata = airportAt(event.point, 0);
  const route = iata ?? map.queryRenderedFeatures(event.point, { layers: [ROUTE_HIT_LAYER] })[0];
  map.getCanvas().style.cursor = route ? 'pointer' : '';
  const position = iata && airports.get(iata);
  if (!position) {
    cityPopup.remove();
    return;
  }
  cityPopup.setLngLat([position.lon, position.lat]).setDOMContent(popupContent(cityName(position), position.name)).addTo(map);
});
map.on('mouseout', () => cityPopup.remove());
map.on('movestart', () => cityPopup.remove());

const menu = element('menu');
const menuItem = element<HTMLButtonElement>('menu-refresh');
let menuAirport: string | undefined;

function closeMenu(): void {
  menu.hidden = true;
}

map.on('contextmenu', (event) => {
  closeMenu();
  menuAirport = map.getLayer(AIRPORT_LAYER) && airportAt(event.point);
  const airport = menuAirport && airports.get(menuAirport);
  if (!airport) return;
  cityPopup.remove();
  element('menu-title').textContent = `${cityName(airport)} (${airport.iata})`;
  menu.hidden = false;
  // Am Rand so verschieben, dass das Menü ganz im Fenster bleibt.
  menu.style.left = `${Math.min(event.point.x, window.innerWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${Math.min(event.point.y, window.innerHeight - menu.offsetHeight - 8)}px`;
  menuItem.focus();
});
menuItem.addEventListener('click', () => {
  closeMenu();
  void select(menuAirport, true);
});
map.on('movestart', closeMenu);
document.addEventListener('pointerdown', (event) => {
  if (!menu.contains(event.target as Node)) closeMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMenu();
});

element('view').addEventListener('change', (event) => {
  view = (event.target as HTMLInputElement).value as View;
  document.body.dataset.view = view;
  if (map.isStyleLoaded() || map.getLayer(AIRPORT_LAYER)) applyView();
  if (view === 'mercator') map.easeTo({ pitch: 0, bearing: 0 });
});
element('basemap').addEventListener('change', (event) => {
  void showBasemap((event.target as HTMLInputElement).value as BasemapId);
});

void showBasemap('satellite');

try {
  const response = await fetch(`${import.meta.env.BASE_URL}data/airports.json`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const list = (await response.json()) as Airport[];
  airports = new Map(list.map((a) => [a.iata, a]));
  setAirports(map, airportFeatures(airports.values()));
  updateAirportFilter();
} catch (error) {
  console.error(error);
  showInfo(line('p', 'Die Flughäfen konnten nicht geladen werden.'));
}
