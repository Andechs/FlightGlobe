// Liest die Direktziele eines Flughafens aus der englischen Wikipedia (CC BY-SA 4.0).
import { setTimeout as sleep } from 'node:timers/promises';
import { parseDestinations } from './wikitext.mjs';

const API = 'https://en.wikipedia.org/w/api.php';
const USER_AGENT = process.env.WIKIPEDIA_USER_AGENT || 'airport-route-cache/1.0';
const TITLES_PER_REQUEST = 50;
const TIMEOUT_MS = 20_000;

async function request(params) {
  const body = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', redirects: '1', ...params });
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(API, { method: 'POST', body, headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) {
      const json = await response.json();
      if (json.query) return json;
      throw new Error(`Wikipedia: ${json.error?.code ?? 'unerwartete Antwort'}`);
    }
    await response.body?.cancel();
    if (response.status !== 429 || attempt === 4) throw new Error(`Wikipedia: HTTP ${response.status}`);
    // Zu viele Anfragen: wie verlangt warten, bei jedem Versuch länger.
    await sleep(Math.max(Number(response.headers.get('retry-after')) || 0, 5 * attempt) * 1000);
  }
}

/** Verfolgt Normalisierung und Weiterleitungen, die Wikipedia zu einem Titel meldet. */
function follower(query) {
  const next = new Map([...(query.normalized ?? []), ...(query.redirects ?? [])].map(({ from, to }) => [from, to]));
  return (title) => {
    for (let hop = 0; next.has(title) && hop < 5; hop++) title = next.get(title);
    return title;
  };
}

const canonical = (title) => title.replaceAll('_', ' ').replace(/^./u, (c) => c.toUpperCase());

/**
 * airports: { article: IATA -> Titel, airportByTitle: Titel -> IATA }
 * aliases:  Titel -> IATA oder null (kein Flughafen); wird ergänzt, damit bekannte
 *           Weiterleitungen nicht erneut abgefragt werden.
 */
export async function fetchRoutes(iata, airports, aliases) {
  const retrieved = new Date().toISOString();
  const asked = airports.article[iata];
  if (!asked) return { iata, retrieved, article: null, routes: [] };

  const { query } = await request({ titles: asked, prop: 'revisions', rvprop: 'content', rvslots: 'main' });
  const page = query.pages[0];
  const text = page.revisions?.[0].slots.main.content;
  if (text === undefined) return { iata, retrieved, article: null, routes: [] };
  const rows = (parseDestinations(text) ?? []).map((row) => ({ ...row, target: canonical(row.target) }));

  const lookup = (title) => airports.airportByTitle[title] ?? aliases[title];
  const unknown = [...new Set(rows.map((r) => r.target))].filter((title) => title && lookup(title) === undefined);
  for (let i = 0; i < unknown.length; i += TITLES_PER_REQUEST) {
    const block = unknown.slice(i, i + TITLES_PER_REQUEST);
    const follow = follower((await request({ titles: block.join('|') })).query);
    for (const title of block) aliases[title] = airports.airportByTitle[follow(title)] ?? null;
  }

  const targets = new Map();
  for (const { airline, target, seasonal } of rows) {
    const to = lookup(target);
    if (!to || to === iata) continue;
    const airlines = targets.get(to) ?? targets.set(to, new Map()).get(to);
    // Ganzjährig schlägt saisonal, falls eine Airline beides nennt.
    airlines.set(airline, (airlines.get(airline) ?? true) && seasonal);
  }
  const routes = [...targets].map(([to, airlines]) => ({
    to,
    airlines: [...airlines].map(([name, seasonal]) => ({ name, seasonal })),
  }));
  return { iata, retrieved, article: page.title, routes };
}
