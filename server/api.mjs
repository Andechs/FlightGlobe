import { InvalidError, LimitError } from './researchStore.mjs';
import { BusyError } from './routeStore.mjs';

const PATH = /^\/api\/(routes|research)\/([A-Z0-9]{3})(\/refresh)?$/;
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
 */
export function createApi(store, research) {
  return async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    const match = PATH.exec(new URL(request.url, 'http://localhost').pathname);
    if (!match || (match[1] === 'research' && match[3])) return send(404, { error: 'Unbekannte Adresse.' });
    const [, kind, iata, refresh] = match;
    const methods = kind === 'research' ? ['GET', 'PUT'] : [refresh ? 'POST' : 'GET'];
    if (!methods.includes(request.method)) return send(405, { error: 'Methode nicht erlaubt.' });
    if (!store.has(iata)) return send(404, { error: 'Zu diesem Flughafen ist kein Wikipedia-Artikel bekannt.' });
    try {
      if (kind === 'routes') return send(200, await (refresh ? store.refresh(iata) : store.get(iata)));
      if (request.method === 'GET') return send(200, (await research.get(iata)) ?? null);
      // Fremde Webseiten sollen den Browser eines Besuchers nicht zum Speichern benutzen.
      if (!['same-origin', undefined].includes(request.headers['sec-fetch-site'])) return send(403, { error: 'Nicht erlaubt.' });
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
