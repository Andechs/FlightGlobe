import type { AiProviderId } from './aiProviders';
import { formatDate, t } from './i18n';
import type { RouteAirline } from './model';

/** Gespeichertes Ergebnis einer KI-Recherche, siehe server/researchStore.mjs. */
export interface StoredResearch {
  iata: string;
  retrieved: string;
  provider: AiProviderId;
  model: string;
  complete: boolean;
  routes: { to: string; airlines: RouteAirline[] }[];
  sources: string[];
}

const url = (iata: string) => `${import.meta.env.BASE_URL}api/research/${iata}`;

/**
 * Ergebnisse von Google bleiben in diesem Browser: Dessen Bedingungen erlauben es nur, sie dem
 * Nutzer zu zeigen, der gesucht hat (https://ai.google.dev/gemini-api/terms).
 */
const LOCAL_KEY = 'flightglobe.research';

function loadLocal(): Record<string, StoredResearch> {
  try {
    return (JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}') ?? {}) as Record<string, StoredResearch>;
  } catch (error) {
    console.error(error);
    return {};
  }
}

/** Letzte KI-Recherche zu einem Flughafen, die auf dem Server oder in diesem Browser liegt. */
export async function loadResearch(iata: string): Promise<StoredResearch | undefined> {
  const local = loadLocal()[iata];
  let shared: StoredResearch | null = null;
  try {
    const response = await fetch(url(iata));
    if (response.ok) shared = (await response.json()) as StoredResearch | null;
  } catch (error) {
    console.error(error);
  }
  return local && (!shared || local.retrieved > shared.retrieved) ? local : shared ?? undefined;
}

/** Speichert ein Ergebnis. Rückgabe: Hinweis für den Nutzer. */
export async function saveResearch(result: Omit<StoredResearch, 'retrieved'>): Promise<string> {
  const { iata, ...body } = result;
  try {
    if (result.provider === 'google') {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ ...loadLocal(), [iata]: { ...result, retrieved: new Date().toISOString() } }));
      return t('savedLocal');
    }
    const response = await fetch(url(iata), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Speichern: HTTP ${response.status}`);
    const stored = (await response.json()) as StoredResearch;
    return stored.routes.length > result.routes.length
      ? t('savedKeptOld', { date: formatDate(stored.retrieved) })
      : t('savedShared');
  } catch (error) {
    console.error(error);
    return t('saveFailed');
  }
}
