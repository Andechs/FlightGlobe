import { afterEach, expect, it, vi } from 'vitest';
import { parseRouteLine, researchPrompt, researchRoutes, type AiAccess } from '../src/aiResearch';
import { t } from '../src/i18n';
import type { Airport } from '../src/model';

const DTM: Airport = { iata: 'DTM', name: 'Dortmund Airport', city: 'Dortmund', country: 'DE', lon: 7.6, lat: 51.5, size: 2, website: 'https://www.dortmund-airport.de' };
const access = (provider: AiAccess['provider']): AiAccess => ({ provider, key: 'geheim', model: 'modell' });

/** Antwort als Ereignisstrom, in kleine Stücke zerlegt wie im echten Netz. */
function stream(events: unknown[], newline = '\n') {
  const bytes = new TextEncoder().encode(events.map((e) => `event: x${newline}data: ${JSON.stringify(e)}${newline}${newline}`).join(''));
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
      controller.close();
    },
  }));
}

async function run(provider: AiAccess['provider'], response: Response) {
  const fetchMock = vi.fn<typeof fetch>(async () => response);
  vi.stubGlobal('fetch', fetchMock);
  const found: string[] = [];
  const sources: string[] = [];
  const suggestions: string[] = [];
  const result = await researchRoutes(DTM, access(provider), new AbortController().signal, {
    route: ({ to, airlines }) => found.push(`${to} ${airlines.map((a) => `${a.name}${a.seasonal ? ' (S)' : ''}`)}`),
    source: (url) => sources.push(url),
    suggestions: (html) => suggestions.push(html),
  }, 20);
  return { result, found, sources, suggestions, call: fetchMock.mock.calls[0] };
}
afterEach(() => vi.unstubAllGlobals());

it('liest nur Zeilen im vereinbarten Format', () => {
  expect(parseRouteLine('- PMI | Eurowings | yes', 'DTM')).toEqual({ from: 'DTM', to: 'PMI', airlines: [{ name: 'Eurowings', seasonal: true }] });
  expect(parseRouteLine('PMI||no', 'DTM')?.airlines).toEqual([]);
  for (const line of ['Ich suche nun.', 'DTM|Wizz Air|no', 'PALMA|Eurowings|no', 'PMI|Eurowings|', '']) {
    expect(parseRouteLine(line, 'DTM')).toBeUndefined();
  }
});

it('nennt der KI die Webseite des Flughafens', () => {
  expect(researchPrompt(DTM, new Date('2027-01-05'), 20)).toContain('open https://www.dortmund-airport.de');
  expect(researchPrompt({ ...DTM, website: undefined }, new Date(), 20)).toContain("Find the airport's own website");
});

it('versteht Anthropic', async () => {
  const delta = (text: string) => ({ type: 'content_block_delta', delta: { type: 'text_delta', text } });
  const { result, found, sources, call } = await run('anthropic', stream([
    { type: 'message_start', message: {} },
    { type: 'content_block_start', content_block: { type: 'text', text: '' } }, delta('Ich sehe nach.'),
    { type: 'content_block_start', content_block: { type: 'server_tool_use', name: 'web_fetch' } },
    { type: 'content_block_start', content_block: { type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'https://www.dortmund-airport.de/ziele' } } },
    { type: 'content_block_start', content_block: { type: 'text', text: '' } }, delta('PMI|Euro'), delta('wings|no\nKTW|Wizz Air|no\nAYT|SunExp'), delta('ress|yes'),
    { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' },
  ]));
  expect({ result, found, sources }).toEqual({
    result: 'done', found: ['PMI Eurowings', 'KTW Wizz Air', 'AYT SunExpress (S)'], sources: ['https://www.dortmund-airport.de/ziele'],
  });
  expect(call[0]).toBe('https://api.anthropic.com/v1/messages');
  expect((call[1]!.headers as Record<string, string>)['x-api-key']).toBe('geheim');
});

it('versteht OpenAI', async () => {
  const { result, found, sources } = await run('openai', stream([
    { type: 'response.output_item.done', item: { type: 'web_search_call', action: { type: 'open_page', url: 'https://www.dortmund-airport.de' } } },
    { type: 'response.output_text.delta', delta: 'PMI|Eurowings|no\n' }, { type: 'response.output_text.delta', delta: 'KTW|Wizz Air|no' },
    { type: 'response.output_text.annotation.added', annotation: { type: 'url_citation', url: 'https://example.org' } },
    { type: 'response.incomplete', response: {} },
  ]));
  expect({ result, found, sources }).toEqual({
    result: 'incomplete', found: ['PMI Eurowings', 'KTW Wizz Air'], sources: ['https://www.dortmund-airport.de', 'https://example.org'],
  });
});

it('versteht Google', async () => {
  const { result, found, sources, suggestions } = await run('google', stream([
    { candidates: [{ content: { parts: [{ text: 'XXX|nur gedacht|no\n', thought: true }, { text: 'PMI|Eurowings|no\n' }] } }] },
    { candidates: [{
      content: { parts: [{ text: 'KTW||no' }] }, finishReason: 'STOP',
      groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.org' } }], searchEntryPoint: { renderedContent: '<b>x</b>' } },
      urlContextMetadata: { urlMetadata: [{ retrievedUrl: 'https://www.dortmund-airport.de' }] },
    }] },
  ], '\r\n'));
  expect({ result, found, sources, suggestions }).toEqual({
    result: 'done', found: ['PMI Eurowings', 'KTW '], sources: ['https://www.dortmund-airport.de', 'https://example.org'], suggestions: ['<b>x</b>'],
  });
});

it('erklärt abgelehnte Schlüssel und Fehler mitten im Strom', async () => {
  await expect(run('anthropic', Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 }))).rejects.toThrow(t('keyRejected'));
  await expect(run('google', Response.json({ error: { message: 'API key not valid.' } }, { status: 400 }))).rejects.toThrow(t('keyRejected'));
  await expect(run('openai', Response.json({ error: { message: 'x' } }, { status: 429 }))).rejects.toThrow(t('quotaUsed'));
  await expect(run('anthropic', stream([{ type: 'error', error: { message: 'Overloaded' } }]))).rejects.toThrow('Overloaded');
});

it('hört nach der Höchstdauer auf und behält, was schon gefunden ist', async () => {
  vi.stubGlobal('fetch', async (_: string, { signal }: RequestInit) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'PMI|Eurowings|no\n' })}\n\n`));
      signal!.addEventListener('abort', () => controller.error(signal!.reason));
    },
  })));
  const found: string[] = [];
  const result = await researchRoutes(DTM, access('openai'), new AbortController().signal, {
    route: ({ to }) => found.push(to), source: () => {}, suggestions: () => {},
  }, 0.2);
  expect({ result, found }).toEqual({ result: 'timeout', found: ['PMI'] });
});
