import { BusyError } from './routeStore.mjs';

const PATH = /^\/api\/routes\/([A-Z0-9]{3})(\/refresh)?$/;

/**
 * GET  /api/routes/FRA          Strecken aus dem Zwischenspeicher, sonst aus Wikipedia
 * POST /api/routes/FRA/refresh  neu aus Wikipedia einlesen
 */
export function createApi(store) {
  return async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    const match = PATH.exec(new URL(request.url, 'http://localhost').pathname);
    if (!match) return send(404, { error: 'Unbekannte Adresse.' });
    const [, iata, refresh] = match;
    if (request.method !== (refresh ? 'POST' : 'GET')) return send(405, { error: 'Methode nicht erlaubt.' });
    if (!store.has(iata)) return send(404, { error: 'Zu diesem Flughafen ist kein Wikipedia-Artikel bekannt.' });
    try {
      send(200, await (refresh ? store.refresh(iata) : store.get(iata)));
    } catch (error) {
      console.error(`${iata}: ${error.message}`);
      send(error instanceof BusyError ? 503 : 502, { error: 'Die Ziele konnten gerade nicht gelesen werden. Bitte später erneut versuchen.' });
    }
  };
}
