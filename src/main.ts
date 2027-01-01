import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { Map as MapLibreMap, NavigationControl, Popup, ScaleControl, setWorkerUrl, type LngLat, type Point } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { researchRoutes, type AiAccess } from './aiResearch';
import { loadBasemap, type BasemapId } from './basemap';
import {
  addFlightLayers, AIRPORT_LABEL_LAYER, AIRPORT_LAYER, highlightRoute, ROUTE_AIRPORT_LABEL_LAYER, ROUTE_HIT_LAYER, setAirports,
  setRoutes, setSonar, showAirports,
} from './flightLayers';
import { airportFeatures, distanceKm, geoCircle, mergeRoutes, pixelDistance, routeFeatures, routePaths, type RoutePath } from './geo';
import type { Airport, Route, RouteProvider, RouteSource } from './model';
import { formatDate, loadResearch, saveResearch, type StoredResearch } from './researchStore';
import { routeApi } from './routeApi';
import { isRecent } from '../server/recent.mjs';
import { aiAccess, openSettings, researchSeconds } from './settings';
import { visibleTier, type Tier } from './tiers';
import { count, openUsage } from './usage';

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
/** Welle während der KI-Recherche: Sie verblasst unterwegs, dann startet die nächste. */
const SONAR_KM_PER_SECOND = 2000;
const SONAR_SECONDS = 4;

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
let sonarFrame = 0;
/** Wann jede Strecke zu wachsen beginnt, nach Ziel. */
let drawStart = new Map<string, number>();
let researchCancel: AbortController | undefined;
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

/** Wer im Betriebssystem Animationen abgeschaltet hat, sieht keine Welle und die Linien sofort. */
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function drawnKm({ route }: RoutePath): number {
  if (reducedMotion()) return Infinity;
  return (Math.max(0, performance.now() - (drawStart.get(route.to) ?? 0)) / 1000) * DRAW_KM_PER_SECOND;
}

/** Zeichnet die Linien ab dem Flughafen Stück für Stück und gleich schnell. Schon gezeigte bleiben, wie sie sind. */
function drawRoutes(newPaths: RoutePath[]): void {
  cancelAnimationFrame(animationFrame);
  paths = newPaths;
  const now = performance.now();
  drawStart = new Map(paths.map(({ route }) => [route.to, drawStart.get(route.to) ?? now]));
  updateAirportFilter();
  const step = () => {
    setRoutes(map, routeFeatures(paths, drawnKm));
    if (paths.some((path) => drawnKm(path) < path.km)) animationFrame = requestAnimationFrame(step);
  };
  step();
}

function stopSonar(): void {
  cancelAnimationFrame(sonarFrame);
  setSonar(map);
}

/** Sendet vom Flughafen aus Wellen über die Erdoberfläche, bis stopSonar sie beendet. */
function startSonar(airport: Airport): void {
  stopSonar();
  if (reducedMotion()) return;
  const start = performance.now();
  const step = () => {
    const seconds = Math.max(0, (performance.now() - start) / 1000) % SONAR_SECONDS;
    setSonar(map, geoCircle(airport, seconds * SONAR_KM_PER_SECOND), 1 - seconds / SONAR_SECONDS);
    sonarFrame = requestAnimationFrame(step);
  };
  step();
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

/** Wechselt zwischen KI-Recherche und Wikipedia. */
function switchButton(text: string, action: () => void): HTMLElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'switch';
  button.textContent = text;
  button.addEventListener('click', action);
  return button;
}

function showInfo(...content: HTMLElement[]): void {
  info.replaceChildren(...content);
  info.hidden = content.length === 0;
}

/** Räumt die bisherige Auswahl ab und wählt den Flughafen. Eine laufende Recherche endet. */
function startSelection(airport: Airport | undefined): number {
  researchCancel?.abort();
  stopSonar();
  selected = airport?.iata;
  setActiveRoute(undefined);
  drawRoutes([]);
  legend.hidden = true;
  return ++selectRequest;
}

function airportHeading(airport: Airport): HTMLElement[] {
  const country = new Intl.DisplayNames('de', { type: 'region' }).of(airport.country) ?? airport.country;
  return [
    line('h2', `${airport.name} (${airport.iata})`),
    line('p', [airport.city, country].filter(Boolean).join(', ')),
    line('p', passengers(airport)),
  ];
}

/**
 * Zeigt die Ziele eines Flughafens. Gespeicherte KI-Recherchen haben Vorrang vor Wikipedia.
 * "wikipedia" zeigt ausdrücklich die Wikipedia-Ziele, "refresh" liest sie dafür neu ein.
 */
async function select(iata: string | undefined, source: 'best' | 'wikipedia' | 'refresh' = 'best'): Promise<void> {
  const airport = iata ? airports.get(iata) : undefined;
  const request = startSelection(airport);
  if (!airport) return showInfo();
  const heading = airportHeading(airport);
  showInfo(...heading, line('p', source === 'refresh' ? 'Ziele werden neu eingelesen …' : 'Ziele werden geladen …'));
  const stored = await loadResearch(airport.iata);
  if (request !== selectRequest) return;
  if (stored && source === 'best') return showStored(airport, stored);
  try {
    const result = await provider.routesFrom(airport.iata, source === 'refresh');
    if (request !== selectRequest) return; // inzwischen wurde etwas anderes gewählt
    drawRoutes(routePaths(result.routes, airports));
    legend.hidden = paths.length === 0;
    showInfo(
      ...heading,
      ...(stored ? [switchButton(`KI-Recherche vom ${formatDate(stored.retrieved)} anzeigen`, () => showStored(airport, stored))] : []),
      ...routeList(airport, result.source),
    );
  } catch (error) {
    console.error(error);
    if (request === selectRequest) {
      showInfo(...heading, line('p', 'Die Ziele konnten gerade nicht geladen werden. Bitte später erneut versuchen.'));
    }
  }
}

const RESEARCH_RESULT = {
  done: 'Recherche abgeschlossen.',
  incomplete: 'Die KI hat vorzeitig aufgehört, die Liste kann unvollständig sein.',
  timeout: 'Die Suchzeit ist abgelaufen, die Liste kann unvollständig sein.',
};

const repeatDialog = element<HTMLDialogElement>('repeat');

/** Fragt, ob trotz gespeicherter Recherche neu gesucht werden soll. */
function askRepeat(airport: Airport, stored: StoredResearch): Promise<string> {
  const count = stored.routes.length === 1 ? '1 Ziel' : `${stored.routes.length} Ziele`;
  element('repeat-text').textContent = `Die letzte KI-Suche für ${cityName(airport)} (${airport.iata}) war am `
    + `${formatDate(stored.retrieved)} mit dem Modell ${stored.model}. Sie fand ${count}${stored.complete ? '' : ' und ist möglicherweise unvollständig'}. `
    + 'Eine neue Suche kostet wieder Geld bei deinem KI-Anbieter.';
  repeatDialog.returnValue = '';
  repeatDialog.showModal();
  return new Promise((resolve) => {
    repeatDialog.addEventListener('close', () => resolve(repeatDialog.returnValue), { once: true });
  });
}

/** Zeigt die gespeicherte Recherche oder sucht neu; bei einer jüngeren Suche entscheidet der Nutzer. */
async function requestResearch(iata: string): Promise<void> {
  const airport = airports.get(iata);
  if (!airport) return;
  const stored = await loadResearch(iata);
  if (stored && (isRecent(stored.retrieved) || !aiAccess())) {
    const answer = await askRepeat(airport, stored);
    if (answer === 'stored') return showStored(airport, stored);
    if (answer !== 'search') return;
  }
  const access = aiAccess();
  if (!access) return openSettings('Für die Recherche brauchst du einen API-Schlüssel.');
  await research(airport, access);
}

function showStored(airport: Airport, stored: StoredResearch): void {
  startSelection(airport);
  drawRoutes(routePaths(stored.routes.map((route) => ({ from: airport.iata, ...route })), airports));
  legend.hidden = paths.length === 0;
  showInfo(
    ...airportHeading(airport),
    line('p', `Gespeicherte KI-Recherche vom ${formatDate(stored.retrieved)}${stored.complete ? '.' : ', möglicherweise unvollständig.'}`),
    ...researchNote(stored.model, stored.sources),
    switchButton('Ziele aus Wikipedia anzeigen', () => void select(airport.iata, 'wikipedia')),
    ...routeList(airport, undefined),
  );
}

/** Sucht per KI nach aktuellen Zielen und zeichnet jede Strecke ein, sobald sie gefunden ist. */
async function research(airport: Airport, access: AiAccess): Promise<void> {
  const { iata } = airport;
  const request = startSelection(airport);
  const heading = airportHeading(airport);
  const found = new Map<string, Route>();
  const sources = new Set<string>();
  let suggestions = '';
  const show = (status: string) => {
    legend.hidden = paths.length === 0;
    showInfo(
      ...heading, line('p', status),
      ...(paths.length ? [...researchNote(access.model, [...sources], suggestions), ...routeList(airport, undefined)] : []),
    );
  };
  const seconds = researchSeconds(airport);
  const running = `Aktuelle Flugziele werden recherchiert, höchstens ${seconds} Sekunden …`;
  show(running);
  const controller = new AbortController();
  researchCancel = controller;
  startSonar(airport);
  let status: string;
  let complete = false;
  try {
    const result = await researchRoutes(airport, access, controller.signal, {
      route(route) {
        if (request !== selectRequest || !airports.has(route.to)) return;
        stopSonar();
        found.set(route.to, mergeRoutes(found.get(route.to), route));
        drawRoutes(routePaths([...found.values()], airports));
        show(running);
      },
      source: (url) => { if (/^https?:/.test(url) && URL.canParse(url) && sources.size < MAX_SOURCES) sources.add(url); },
      suggestions: (html) => { suggestions = html; },
    }, seconds);
    complete = result === 'done';
    status = complete && !paths.length ? 'Die Recherche hat keine Flugziele gefunden.' : RESEARCH_RESULT[result];
  } catch (error) {
    status = (error as Error).message;
  }
  if (request !== selectRequest) return; // inzwischen wurde etwas anderes gewählt
  stopSonar();
  show(status);
  if (!found.size) return;
  const routes = [...found.values()].map(({ to, airlines }) => ({ to, airlines }));
  const saved = await saveResearch({ iata, provider: access.provider, model: access.model, complete, routes, sources: [...sources] });
  if (request === selectRequest) show(`${status} ${saved}`);
}

const MAX_SOURCES = 5;

function researchNote(model: string, sources: string[], suggestions = ''): HTMLElement[] {
  const note = line('p', `Von einer KI zusammengestellt (${model}), kann Fehler enthalten.`);
  note.className = 'source';
  sources.forEach((url, i) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = new URL(url).hostname.replace(/^www\./, '');
    note.append(i ? ', ' : ' Quellen: ', link);
  });
  if (!suggestions) return [note];
  // Fremdes HTML: abgeschottet und ohne Skripte.
  const frame = document.createElement('iframe');
  frame.className = 'suggestions';
  frame.title = 'Suchvorschläge von Google';
  frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
  frame.srcdoc = suggestions;
  return [note, frame];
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
    if (route.airlines.length) item.append(line('p', airlines(route)));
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
      [kilometres(from, to), airlines(route)].filter(Boolean).join(', '),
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
  if (iata) {
    count(iata);
    void select(iata);
  }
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
  const access = aiAccess();
  element('menu-model').textContent = access ? `KI-Modell: ${access.model}` : 'Mit eigenem API-Schlüssel, noch keiner hinterlegt';
  element('menu-last').textContent = '';
  menu.hidden = false;
  // Am Rand so verschieben, dass das Menü ganz im Fenster bleibt.
  const place = () => {
    menu.style.left = `${Math.max(8, Math.min(event.point.x, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.point.y, window.innerHeight - menu.offsetHeight - 8))}px`;
  };
  place();
  menuItem.focus();
  void loadResearch(airport.iata).then((stored) => {
    if (!stored || menu.hidden || menuAirport !== airport.iata) return;
    element('menu-last').textContent = `Zuletzt am ${formatDate(stored.retrieved)} mit ${stored.model}`;
    place();
  });
});
element('menu-research').addEventListener('click', () => {
  closeMenu();
  if (menuAirport) void requestResearch(menuAirport);
});
menuItem.addEventListener('click', () => {
  closeMenu();
  void select(menuAirport, 'refresh');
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

element('usage-open').addEventListener('click', () => void openUsage((iata) => {
  const airport = airports.get(iata);
  return airport ? `${cityName(airport)} (${iata})` : iata;
}));

count();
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
