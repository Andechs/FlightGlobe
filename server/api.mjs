import { BusyError } from './routeStore.mjs';

const PATH = /^\/api\/routes\/([A-Z0-9]{3})(\/refresh|\/research)?$/;

/**
 * GET  /api/features            { research: true }, wenn eine Quelle für die Recherche eingerichtet ist
 * GET  /api/routes/FRA          Strecken aus dem Zwischenspeicher, sonst aus Wikipedia
 * POST /api/routes/FRA/refresh  neu aus Wikipedia einlesen
 * POST /api/routes/FRA/research aktuelle Ziele recherchieren; jedes Ergebnis kommt sofort als Ereignis
 */
export function createApi(store, research) {
  return async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    const { pathname } = new URL(request.url, 'http://localhost');
    if (pathname === '/api/features' && request.method === 'GET') return send(200, { research: Boolean(research) });
    const match = PATH.exec(pathname);
    if (!match) return send(404, { error: 'Unbekannte Adresse.' });
    const [, iata, action] = match;
    if (request.method !== (action ? 'POST' : 'GET')) return send(405, { error: 'Methode nicht erlaubt.' });
    if (!store.has(iata)) return send(404, { error: 'Zu diesem Flughafen ist kein Wikipedia-Artikel bekannt.' });
    if (action === '/research') {
      if (!research) return send(404, { error: 'Die Recherche ist nicht eingerichtet.' });
      // Als Ereignisstrom reichen Webserver wie Caddy jede Zeile sofort weiter.
      response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' });
      response.flushHeaders();
      const stop = research.run(iata, (event) => {
        response.write(`data: ${JSON.stringify(event)}\n\n`);
        if (event.end) response.end();
      });
      response.on('close', stop);
      return;
    }
    try {
      send(200, await (action ? store.refresh(iata) : store.get(iata)));
    } catch (error) {
      console.error(`${iata}: ${error.message}`);
      send(error instanceof BusyError ? 503 : 502, { error: 'Die Ziele konnten gerade nicht gelesen werden. Bitte später erneut versuchen.' });
    }
  };
}
