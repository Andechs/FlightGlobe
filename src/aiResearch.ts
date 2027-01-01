import { AI_PROVIDERS, type AiPart, type AiProviderId } from './aiProviders';
import type { AiUsage } from './aiUsage';
import { t } from './i18n';
import type { Airport, Route } from './model';

export interface AiAccess {
  provider: AiProviderId;
  key: string;
  model: string;
}

/** Fehler mit einem Text für die Anzeige. */
export class ResearchError extends Error {}

export function researchPrompt({ iata, name, city, country, website }: Airport, today: Date, seconds: number): string {
  const start = website
    ? `Start with the airport's own website: open ${website} and go to its destinations or flight schedule page.`
    : `Find the airport's own website and open its destinations or flight schedule page.`;
  return `List the destinations with nonstop passenger flights from ${name} (${iata}), ${city}, ${country}, operating now or in the next six months. Today is ${today.toISOString().slice(0, 10)}.
${start} If that page is unreadable or incomplete, look for the same list elsewhere on that website, for example as a timetable PDF. Only then search the web for other current sources, such as flight schedule sites or the route pages of airlines.
Do not use Wikipedia or copies of it.
The list should be complete: large airports have hundreds of destinations. If a page covers only some of them, read another one.
You have only about ${seconds - 5} seconds in total: make at most ${Math.max(3, Math.round(seconds / 9))} tool calls, and write the list as soon as it looks complete.
Use only what you find on these pages, never your memory. Leave out destinations you did not find there.
Write nothing except one line per destination and airline, in this format:
IATA code of the destination|airline|yes if seasonal or charter only, otherwise no
Example: PMI|Eurowings|no
If the airline is not stated, leave it empty: PMI||no`;
}

/** Liest "PMI|Eurowings|no". Alles andere, etwa Begleittext, ergibt undefined. */
export function parseRouteLine(line: string, from: string): Route | undefined {
  const match = /^[\s*`-]*([A-Z]{3})\s*\|([^|]*)\|\s*(yes|no)\b/i.exec(line);
  const to = match?.[1].toUpperCase();
  if (!match || !to || to === from) return undefined;
  const name = match[2].trim().slice(0, 80);
  return { from, to, airlines: name ? [{ name, seasonal: match[3].toLowerCase() === 'yes' }] : [] };
}

/** Die JSON-Daten eines Ereignisstroms (text/event-stream), sobald sie eintreffen. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      const lines = (rest + (done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true }))).split('\n');
      rest = lines.pop()!;
      for (const line of lines) {
        const data = line.startsWith('data:') ? line.slice(5).trim() : '';
        if (data && data !== '[DONE]') yield JSON.parse(data);
      }
      if (done) return;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function httpError(response: Response): Promise<ResearchError> {
  const detail = await response.json().then((json) => json?.error?.message, () => undefined);
  if (response.status === 401 || response.status === 403 || /api key not valid/i.test(detail ?? '')) {
    return new ResearchError(t('keyRejected'));
  }
  if (response.status === 429) return new ResearchError(t('quotaUsed'));
  return new ResearchError([t('providerStatus', { status: String(response.status) }), detail].filter(Boolean).join(' '));
}

export interface ResearchListener {
  route(route: Route): void;
  source(url: string): void;
  suggestions(html: string): void;
  /** Bisher bekannter Verbrauch. */
  usage(usage: AiUsage): void;
}

/**
 * Lässt die KI aktuelle Ziele suchen und meldet jede Strecke sofort. Ergebnis: ob die Antwort
 * vollständig ist oder nach der Höchstdauer abgebrochen wurde. Wirft ResearchError bei Fehlern.
 */
export async function researchRoutes(
  airport: Airport, access: AiAccess, cancel: AbortSignal, listener: ResearchListener, seconds: number,
): Promise<'done' | 'incomplete' | 'timeout'> {
  const provider = AI_PROVIDERS[access.provider];
  const limit = AbortSignal.timeout(seconds * 1000);
  const { url, headers, body } = provider.request(access.key, access.model, researchPrompt(airport, new Date(), seconds), seconds);
  let text = '';
  const readLines = (final = false) => {
    const lines = text.split('\n');
    text = final ? '' : lines.pop()!;
    for (const line of lines) {
      const route = parseRouteLine(line, airport.iata);
      if (route) listener.route(route);
    }
  };
  const usage: AiUsage = { searches: 0, final: false };
  const handle = (part: AiPart) => {
    if (part.tokens || part.searches || part.end) {
      usage.tokens = part.tokens ?? usage.tokens;
      usage.searches += part.searches ?? 0;
      usage.final ||= part.end !== undefined;
      listener.usage({ ...usage });
    }
    if (part.error) throw new ResearchError(t('providerError', { detail: part.error }));
    if (part.source) listener.source(part.source);
    if (part.suggestions) listener.suggestions(part.suggestions);
    if (part.text) {
      text += part.text;
      readLines();
    }
  };
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.any([cancel, limit]),
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok || !response.body) throw await httpError(response);
    let complete = false;
    for await (const event of events(response.body)) {
      for (const part of provider.parts(event)) {
        handle(part);
        if (part.end) complete = part.end.complete;
      }
    }
    readLines(true);
    return complete ? 'done' : 'incomplete';
  } catch (error) {
    if (limit.aborted) return 'timeout';
    if (error instanceof ResearchError || cancel.aborted) throw error;
    console.error(error);
    // Lehnt OpenAI den Schlüssel ab, verbirgt der Browser den Grund: Die Antwort trägt keine CORS-Freigabe.
    throw new ResearchError(t('providerUnreachable'));
  }
}
