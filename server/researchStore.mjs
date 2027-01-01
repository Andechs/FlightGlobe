// Ergebnisse der KI-Recherche, eine JSON-Datei je Flughafen. Sie kommen aus den Browsern der Nutzer
// und sind deshalb nicht vertrauenswürdig: Alles wird geprüft, und nur bekannte Felder werden übernommen.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readJson, writeJson } from './jsonFile.mjs';
import { isRecent } from './recent.mjs';

/** Google erlaubt es nicht, Ergebnisse seiner Suche anderen Nutzern zu zeigen; sie bleiben im Browser. */
const PROVIDERS = ['anthropic', 'openai'];
const MAX_ROUTES = 600;
const MAX_AIRLINES = 40;
const MAX_SOURCES = 5;
const HOUR_MS = 3_600_000;

export class InvalidError extends Error {}
export class LimitError extends Error {}

function check(condition, text) {
  if (!condition) throw new InvalidError(text);
}

const isText = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\p{Cc}<>]/u.test(value);
const isLink = (value) => isText(value, 500) && URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);

function clean(iata, input) {
  check(input && typeof input === 'object', 'Kein Ergebnis.');
  const { provider, model, complete, routes, sources } = input;
  check(PROVIDERS.includes(provider), 'Unbekannter Anbieter.');
  check(isText(model, 80), 'Ungültiges Modell.');
  check(typeof complete === 'boolean', 'Angabe zur Vollständigkeit fehlt.');
  check(Array.isArray(routes) && routes.length > 0 && routes.length <= MAX_ROUTES, 'Ungültige Anzahl an Zielen.');
  check(Array.isArray(sources) && sources.length <= MAX_SOURCES && sources.every(isLink), 'Ungültige Quellen.');
  const targets = new Set();
  const cleanRoutes = routes.map((route) => {
    check(/^[A-Z0-9]{3}$/.test(route?.to) && route.to !== iata && !targets.has(route.to), 'Ungültiges Ziel.');
    targets.add(route.to);
    check(Array.isArray(route.airlines) && route.airlines.length <= MAX_AIRLINES, 'Ungültige Airlines.');
    const airlines = route.airlines.map((airline) => {
      check(isText(airline?.name, 80) && typeof airline.seasonal === 'boolean', 'Ungültige Airline.');
      return { name: airline.name, seasonal: airline.seasonal };
    });
    return { to: route.to, airlines };
  });
  return { provider, model, complete, routes: cleanRoutes, sources };
}

export async function createResearchStore(dir, { maxPerHour = 60 } = {}) {
  await mkdir(dir, { recursive: true });
  const file = (iata) => join(dir, `${iata}.json`);
  let saved = [];
  let queue = Promise.resolve();

  async function store(iata, result) {
    const old = await readJson(file(iata));
    // Ein abgebrochener Lauf soll kein umfangreicheres Ergebnis verdrängen.
    if (old && !result.complete && isRecent(old.retrieved) && old.routes.length > result.routes.length) return old;
    saved = saved.filter((time) => Date.now() - time < HOUR_MS);
    if (saved.length >= maxPerHour) throw new LimitError('Zu viele Ergebnisse in kurzer Zeit.');
    saved.push(Date.now());
    const entry = { iata, retrieved: new Date().toISOString(), ...result };
    await writeJson(file(iata), entry);
    return entry;
  }

  return {
    get: (iata) => readJson(file(iata)),
    /** Speichert das Ergebnis und gibt zurück, was danach gespeichert ist. Das Datum setzt der Server. */
    async put(iata, input) {
      const result = clean(iata, input);
      const job = queue.then(() => store(iata, result));
      queue = job.catch(() => {});
      return job;
    },
  };
}
