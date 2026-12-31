import type { RouteAirline, RouteProvider } from './model';

/** Antwort des Serverdienstes, siehe server/api.mjs. */
interface RouteResponse {
  iata: string;
  /** Zeitpunkt des Einlesens. */
  retrieved: string;
  /** Titel des Wikipedia-Artikels oder null, wenn es keinen gibt. */
  article: string | null;
  routes: { to: string; airlines: RouteAirline[] }[];
}

export const routeApi: RouteProvider = {
  async routesFrom(iata, refresh = false) {
    const url = `${import.meta.env.BASE_URL}api/routes/${iata}`;
    const response = await (refresh ? fetch(`${url}/refresh`, { method: 'POST' }) : fetch(url));
    if (response.status === 404) return { routes: [] };
    if (!response.ok) throw new Error(`Strecken: HTTP ${response.status}`);
    const { retrieved, article, routes } = (await response.json()) as RouteResponse;
    const date = new Date(retrieved).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
    return {
      routes: routes.map((route) => ({ from: iata, ...route })),
      source: article
        ? {
            label: `Wikipedia: ${article}`,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replaceAll(' ', '_'))}`,
            retrieved: date,
          }
        : undefined,
    };
  },
};
