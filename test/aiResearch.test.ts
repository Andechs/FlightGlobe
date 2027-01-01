import { afterEach, expect, it, vi } from 'vitest';
import { AI_PROVIDERS } from '../src/aiProviders';
import { parseRouteLine, researchPrompt, researchRoutes, type AiAccess } from '../src/aiResearch';
import { cost, type AiUsage } from '../src/aiUsage';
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
  let usage: AiUsage | undefined;
  const result = await researchRoutes(DTM, access(provider), new AbortController().signal, {
    route: ({ to, airlines }) => found.push(`${to} ${airlines.map((a) => `${a.name}${a.seasonal ? ' (S)' : ''}`)}`),
    source: (url) => sources.push(url),
    suggestions: (html) => suggestions.push(html),
    usage: (value) => { usage = value; },
  }, 20);
  return { result, found, sources, suggestions, usage, call: fetchMock.mock.calls[0] };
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
    route: ({ to }) => found.push(to), source: () => {}, suggestions: () => {}, usage: () => {},
  }, 0.2);
  expect({ result, found }).toEqual({ result: 'timeout', found: ['PMI'] });
});

it('misst Tokens und berechnete Websuchen', async () => {
  const search = (content: unknown) => ({ type: 'content_block_start', content_block: { type: 'web_search_tool_result', content } });
  const anthropic = await run('anthropic', stream([
    { type: 'message_start', message: { usage: { input_tokens: 900, output_tokens: 1 } } },
    search([{ type: 'web_search_result', url: 'https://example.org' }]), search({ type: 'web_search_tool_result_error' }),
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30, output_tokens: 40 } },
  ]));
  const tokens = { input: 10, cacheWrite: 20, cacheRead: 30, output: 40 };
  expect(anthropic.usage).toEqual({ tokens, searches: 1, final: true });
  expect(JSON.parse(anthropic.call[1]!.body as string).cache_control).toEqual({ type: 'ephemeral' });

  const openai = await run('openai', stream([
    { type: 'response.output_item.done', item: { type: 'web_search_call', action: { type: 'search' } } },
    { type: 'response.output_item.done', item: { type: 'web_search_call', action: { type: 'open_page', url: 'https://example.org' } } },
    { type: 'response.completed', response: { usage: { input_tokens: 60, input_tokens_details: { cached_tokens: 30, cache_write_tokens: 20 }, output_tokens: 40 } } },
  ]));
  expect(openai.usage).toEqual({ tokens, searches: 1, final: true });

  const google = await run('google', stream([
    { candidates: [{ finishReason: 'STOP', groundingMetadata: { webSearchQueries: ['a', 'b'] } }],
      usageMetadata: { promptTokenCount: 50, toolUsePromptTokenCount: 10, cachedContentTokenCount: 30, candidatesTokenCount: 25, thoughtsTokenCount: 15 } },
  ]));
  expect(google.usage).toEqual({ tokens: { input: 30, cacheWrite: 0, cacheRead: 30, output: 40 }, searches: 2, final: true });
});

it('rechnet Kosten nur mit bekanntem Preis und Verbrauch aus', () => {
  const usage: AiUsage = { tokens: { input: 1e4, cacheWrite: 1e5, cacheRead: 1e5, output: 1e4 }, searches: 2, final: true };
  expect(cost('anthropic', 'claude-sonnet-5-6', usage)!.usd).toBeCloseTo(0.02 + 0.25 + 0.01 + 0.1 + 0.02);
  expect(cost('anthropic', 'claude-sonnet-5-6', usage)!.atLeast).toBe(false);
  expect(cost('anthropic', 'claude-haiku-5-5', usage)!.atLeast).toBe(true); // über 100.000 Tokens gilt ein höherer Preis
  expect(cost('openai', 'gpt-6.2-sol', { ...usage, final: false })!.atLeast).toBe(true);
  expect(cost('openai', 'neues-modell', usage)).toBeUndefined();
  expect(cost('openai', 'gpt-6.2-sol', { searches: 2, final: false })).toBeUndefined();
});

it('schließt Wikipedia aus und lässt Sol und Flash gründlicher lesen', () => {
  const body = (provider: AiAccess['provider'], model: string) => AI_PROVIDERS[provider].request('k', model, 'p', 45).body as any;
  for (const tool of body('anthropic', 'claude-sonnet-5-6').tools) expect(tool.blocked_domains).toContain('wikipedia.org');
  const sol = body('openai', 'gpt-6.2-sol');
  expect(sol.tools[0].filters.blocked_domains).toContain('wikipedia.org');
  expect([sol.reasoning.effort, body('openai', 'gpt-6.3-astra').reasoning.effort]).toEqual(['medium', 'low']);
  expect(body('google', 'gemini-3.8-flash').generationConfig.thinkingConfig.thinkingLevel).toBe('medium');
});

it('zählt bei Google nur gelesene Seiten als Quelle', async () => {
  const { sources } = await run('google', stream([{ candidates: [{ finishReason: 'STOP', urlContextMetadata: { urlMetadata: [
    { retrievedUrl: 'https://example.org/a', urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS' },
    { retrievedUrl: 'https://example.org/b', urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_ERROR' },
  ] } }] }]));
  expect(sources).toEqual(['https://example.org/a']);
});
