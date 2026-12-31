// Zwischenspeicher für Strecken: eine JSON-Datei je Flughafen.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchRoutes } from './wikipedia.mjs';

const DATA = fileURLToPath(new URL('../data/', import.meta.url));
/** So lange liefert "neu einlesen" den vorhandenen Stand, damit niemand Wikipedia überlastet. */
const REFRESH_INTERVAL_MS = 10 * 60_000;
const MAX_WAITING = 20;

export class BusyError extends Error {}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** Erst vollständig schreiben, dann umbenennen: Ein Abbruch hinterlässt keine halbe Datei. */
async function writeJson(path, value) {
  await writeFile(`${path}.tmp`, JSON.stringify(value));
  await rename(`${path}.tmp`, path);
}

/**
 * cacheDir: beschreibbares Verzeichnis. Fehlt dort ein Flughafen, gelten die mitgelieferten
 * Dateien aus data/routes, sonst wird Wikipedia gefragt.
 */
export async function createRouteStore(cacheDir, load = fetchRoutes) {
  await mkdir(cacheDir, { recursive: true });
  const airports = await readJson(join(DATA, 'articles.json'));
  const aliasFile = join(cacheDir, 'aliases.json');
  const aliases = { ...(await readJson(join(DATA, 'aliases.json'))), ...(await readJson(aliasFile)) };
  const running = new Map();
  let queue = Promise.resolve();

  const cached = async (iata) =>
    (await readJson(join(cacheDir, `${iata}.json`))) ?? (await readJson(join(DATA, 'routes', `${iata}.json`)));

  /** Fragt Wikipedia nacheinander ab; gleichzeitige Wünsche zum selben Flughafen teilen sich eine Abfrage. */
  function fetchAndStore(iata) {
    const existing = running.get(iata);
    if (existing) return existing;
    if (running.size >= MAX_WAITING) return Promise.reject(new BusyError('Zu viele Abfragen gleichzeitig.'));
    const job = queue.then(async () => {
      const known = Object.keys(aliases).length;
      const result = await load(iata, airports, aliases);
      await writeJson(join(cacheDir, `${iata}.json`), result);
      if (Object.keys(aliases).length !== known) await writeJson(aliasFile, aliases);
      return result;
    }).finally(() => running.delete(iata));
    running.set(iata, job);
    queue = job.catch(() => {});
    return job;
  }

  return {
    has: (iata) => Object.hasOwn(airports.article, iata),
    get: async (iata) => (await cached(iata)) ?? fetchAndStore(iata),
    refresh: async (iata) => {
      const old = await cached(iata);
      if (old && Date.now() - Date.parse(old.retrieved) < REFRESH_INTERVAL_MS) return old;
      return fetchAndStore(iata);
    },
  };
}
