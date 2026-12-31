import type { ResearchEnd, RouteAirline, RouteProvider } from './model';

/** Antwort des Serverdienstes, siehe server/api.mjs. */
interface RouteResponse {
  iata: string;
  /** Zeitpunkt des Einlesens. */
  retrieved: string;
  /** Titel des Wikipedia-Artikels oder null, wenn es keinen gibt. */
  article: string | null;
  routes: { to: string; airlines: RouteAirline[] }[];
}

type FoundRoute = RouteResponse['routes'][number];

/** Die Zeilen "data: {...}" eines Ereignisstroms, sobald sie eintreffen. */
async function* events<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (let part; !(part = await reader.read()).done; ) {
      const blocks = (rest + decoder.decode(part.value, { stream: true })).split('\n\n');
      rest = blocks.pop()!;
      for (const block of blocks) yield JSON.parse(block.slice('data: '.length)) as T;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

const RESEARCH_LIMIT_MS = 20_000;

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

  async canResearch() {
    const response = await fetch(`${import.meta.env.BASE_URL}api/features`);
    return response.ok && ((await response.json()) as { research: boolean }).research;
  },

  async research(iata, signal, onRoute) {
    const limit = AbortSignal.timeout(RESEARCH_LIMIT_MS);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}api/routes/${iata}/research`, {
        method: 'POST', signal: AbortSignal.any([signal, limit]),
      });
      if (!response.ok || !response.body) return 'error';
      for await (const event of events<{ route?: FoundRoute; end?: ResearchEnd }>(response.body)) {
        if (event.route) onRoute({ from: iata, ...event.route });
        if (event.end) return event.end;
      }
      return 'error';
    } catch (error) {
      if (limit.aborted) return 'timeout';
      if (!signal.aborted) console.error(error);
      return 'error';
    }
  },
};
