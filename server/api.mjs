import { InvalidError, LimitError } from './researchStore.mjs';
import { BusyError } from './routeStore.mjs';

const PATH = /^\/api\/(routes|research)\/([A-Z0-9]{3})(\/refresh)?$/;
const USAGE_PATH = /^\/api\/usage(?:\/([A-Z0-9]{3}))?$/;
const MAX_BODY = 200_000;

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    // Zu großes weiter lesen, aber verwerfen: Sonst bricht die Verbindung vor der Antwort ab.
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  if (size > MAX_BODY) throw new InvalidError('Das Ergebnis ist zu groß.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new InvalidError('Kein gültiges JSON.');
  }
}

/**
 * GET  /api/routes/FRA          Strecken aus dem Zwischenspeicher, sonst aus Wikipedia
 * POST /api/routes/FRA/refresh  neu aus Wikipedia einlesen
 * GET  /api/research/FRA        gespeicherte KI-Recherche oder null
 * PUT  /api/research/FRA        Ergebnis einer KI-Recherche speichern
 * GET  /api/usage               Zugriffszahlen der letzten 30 Tage
 * POST /api/usage               Aufruf der App zählen
 * POST /api/usage/FRA           Klick auf einen Flughafen zählen
 */
export function createApi(store, research, usage) {
  return async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    // Fremde Webseiten sollen den Browser eines Besuchers nicht zum Speichern oder Zählen benutzen.
    const foreign = !['same-origin', undefined].includes(request.headers['sec-fetch-site']);
    const { pathname } = new URL(request.url, 'http://localhost');

    const counted = USAGE_PATH.exec(pathname);
    if (counted) {
      const [, airport] = counted;
      if (request.method === 'GET' && !airport) return send(200, usage.summary());
      if (request.method !== 'POST') return send(405, { error: 'Methode nicht erlaubt.' });
      if (foreign) return send(403, { error: 'Nicht erlaubt.' });
      if (airport && !store.has(airport)) return send(404, { error: 'Unbekannter Flughafen.' });
      await (airport ? usage.countAirport(airport) : usage.countVisit());
      return send(200, null);
    }

    const match = PATH.exec(pathname);
    if (!match || (match[1] === 'research' && match[3])) return send(404, { error: 'Unbekannte Adresse.' });
    const [, kind, iata, refresh] = match;
    const methods = kind === 'research' ? ['GET', 'PUT'] : [refresh ? 'POST' : 'GET'];
    if (!methods.includes(request.method)) return send(405, { error: 'Methode nicht erlaubt.' });
    if (!store.has(iata)) return send(404, { error: 'Zu diesem Flughafen ist kein Wikipedia-Artikel bekannt.' });
    try {
      if (kind === 'routes') return send(200, await (refresh ? store.refresh(iata) : store.get(iata)));
      if (request.method === 'GET') return send(200, (await research.get(iata)) ?? null);
      if (foreign) return send(403, { error: 'Nicht erlaubt.' });
      send(200, await research.put(iata, await readBody(request)));
    } catch (error) {
      if (error instanceof InvalidError) return send(400, { error: error.message });
      if (error instanceof LimitError) return send(429, { error: error.message });
      console.error(`${iata}: ${error.message}`);
      if (kind === 'research') return send(500, { error: 'Die KI-Recherche konnte nicht gelesen oder gespeichert werden.' });
      send(error instanceof BusyError ? 503 : 502, { error: 'Die Ziele konnten gerade nicht gelesen werden. Bitte später erneut versuchen.' });
    }
  };
}
