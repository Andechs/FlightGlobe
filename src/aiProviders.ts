import type { AiTokens } from './aiUsage';
import { t } from './i18n';

/** Teil einer laufenden KI-Antwort. */
export interface AiPart {
  text?: string;
  /** Seite, auf die sich die Antwort stützt. */
  source?: string;
  /** Suchvorschläge als HTML; Google verlangt, sie mit anzuzeigen. */
  suggestions?: string;
  /** Die Antwort ist zu Ende; complete: false, wenn sie vorzeitig aufhörte. */
  end?: { complete: boolean };
  /** Bisher verbrauchte Tokens, ersetzt frühere Angaben. */
  tokens?: AiTokens;
  /** Weitere berechnete Websuchen. */
  searches?: number;
  error?: string;
}

/** Obergrenze für die Ausgabe samt Nachdenken. */
const MAX_OUTPUT = 16_000;
/** Obergrenze für gelesene Seiten, verteilt auf die erlaubten Abrufe. */
const MAX_PAGE_TOKENS = 100_000;
const PAGES = 4;
/** Wikipedia zeigt die App ohnehin; die Recherche soll aktuellere Quellen finden. Google kennt keine solche Sperre. */
const BLOCKED = ['wikipedia.org', 'wikiwand.com'];
/** Modelle, die bei geringem Aufwand zu früh aufhören zu lesen. */
const THOROUGH = ['gpt-6.2-sol', 'gemini-3.8-flash'];

/** Mehr Zeit erlaubt mehr Seitenabrufe und Suchen; die Grundmenge gilt für 20 Sekunden. */
const uses = (base: number, seconds: number) => Math.round(base * Math.max(1, seconds / 20));

function openaiTokens(event: any): AiTokens | undefined {
  const usage = event.response?.usage;
  if (!usage) return undefined;
  const { cached_tokens: cacheRead = 0, cache_write_tokens: cacheWrite = 0 } = usage.input_tokens_details ?? {};
  return { input: usage.input_tokens - cacheRead - cacheWrite, cacheWrite, cacheRead, output: usage.output_tokens };
}

function googleTokens(usage: any): AiTokens | undefined {
  if (!usage) return undefined;
  const cacheRead = usage.cachedContentTokenCount ?? 0;
  return {
    input: (usage.promptTokenCount ?? 0) + (usage.toolUsePromptTokenCount ?? 0) - cacheRead, cacheWrite: 0, cacheRead,
    output: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
  };
}

/** KI-Anbieter mit Websuche. Der Browser ruft ihn direkt auf, der Schlüssel geht an niemanden sonst. */
export interface AiProvider {
  label: string;
  /** Vorgabe: mittlere Größe. Kleinere Modelle finden zu wenig, größere sind zu teuer. */
  model: string;
  keyUrl: string;
  note: string;
  request(key: string, model: string, prompt: string, seconds: number): { url: string; headers: Record<string, string>; body: unknown };
  /** Übersetzt ein Ereignis des Anbieters. */
  parts(event: any): AiPart[];
}

export type AiProviderId = 'anthropic' | 'openai' | 'google';

export const AI_PROVIDERS: Record<AiProviderId, AiProvider> = {
  // https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool
  anthropic: {
    label: 'Anthropic (Claude)',
    model: 'claude-sonnet-5-6',
    keyUrl: 'https://platform.claude.com/settings/keys',
    note: t('noteSearchCost'),
    request: (key, model, prompt, seconds) => ({
      url: 'https://api.anthropic.com/v1/messages',
      headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: {
        model, stream: true, max_tokens: MAX_OUTPUT, output_config: { effort: 'low' },
        // Damit legt Anthropic auch jede gelesene Seite im Cache ab, und weitere Schritte derselben Anfrage lesen sie günstiger:
        // https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-use-with-prompt-caching
        cache_control: { type: 'ephemeral' },
        // "direct": ohne den Umweg über Programmcode, der die Ergebnisse filtert. Das spart Zeit.
        tools: [
          { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: PAGES, max_content_tokens: MAX_PAGE_TOKENS / PAGES, blocked_domains: BLOCKED, allowed_callers: ['direct'] },
          { type: 'web_search_20260318', name: 'web_search', max_uses: uses(3, seconds), blocked_domains: BLOCKED, allowed_callers: ['direct'] },
        ],
        messages: [{ role: 'user', content: prompt }],
      },
    }),
    parts(event) {
      switch (event.type) {
        case 'content_block_start':
          // Text vor und nach einem Werkzeugaufruf gehört nicht in dieselbe Zeile.
          if (event.content_block.type === 'text') return [];
          return [
            { text: '\n' }, { source: event.content_block.content?.url },
            // Ohne Trefferliste ist die Suche gescheitert und kostet nichts.
            { searches: event.content_block.type === 'web_search_tool_result' && Array.isArray(event.content_block.content) ? 1 : 0 },
          ];
        case 'content_block_delta':
          return [{ text: event.delta.text, source: event.delta.citation?.url }];
        case 'message_delta': {
          const { usage, delta: { stop_reason: reason } } = event;
          // Erst diese Angabe umfasst alle Schritte; message_start kennt nur den ersten.
          const tokens = usage?.input_tokens === undefined ? undefined : {
            input: usage.input_tokens, cacheWrite: usage.cache_creation_input_tokens ?? 0,
            cacheRead: usage.cache_read_input_tokens ?? 0, output: usage.output_tokens,
          };
          if (reason === 'refusal') return [{ tokens }, { error: t('modelRefused') }];
          return [{ tokens }, ...(reason ? [{ end: { complete: reason === 'end_turn' } }] : [])];
        }
        case 'error':
          return [{ error: event.error?.message ?? t('unknownError') }];
        default:
          return [];
      }
    },
  },

  // https://developers.openai.com/api/docs/guides/tools-web-search
  openai: {
    label: 'OpenAI (ChatGPT)',
    model: 'gpt-6.2-sol',
    keyUrl: 'https://platform.openai.com/api-keys',
    note: t('noteSearchCost'),
    request: (key, model, prompt, seconds) => ({
      url: 'https://api.openai.com/v1/responses',
      headers: { Authorization: `Bearer ${key}` },
      body: {
        // Seiten lassen sich hier nicht kürzen, nur Ausgabe und Zahl der Aufrufe. Den Cache nutzt OpenAI von selbst.
        model, stream: true, store: false, max_output_tokens: MAX_OUTPUT, input: prompt,
        reasoning: { effort: THOROUGH.includes(model) ? 'medium' : 'low' },
        tools: [{
          type: 'web_search', search_context_size: THOROUGH.includes(model) ? 'medium' : 'low', filters: { blocked_domains: BLOCKED },
        }],
        tool_choice: 'required', max_tool_calls: uses(5, seconds),
      },
    }),
    parts(event) {
      switch (event.type) {
        case 'response.output_text.delta':
          return [{ text: event.delta }];
        case 'response.output_text.annotation.added':
          return [{ source: event.annotation?.url }];
        case 'response.output_item.done':
          // Nur Suchen kosten extra, das Öffnen einer Seite nicht.
          return [
            { text: '\n' }, { source: event.item?.action?.url },
            { searches: event.item?.type === 'web_search_call' && event.item.action?.type === 'search' ? 1 : 0 },
          ];
        case 'response.completed':
          return [{ tokens: openaiTokens(event) }, { end: { complete: true } }];
        case 'response.incomplete':
          return [{ tokens: openaiTokens(event) }, { end: { complete: false } }];
        case 'response.failed':
          return [{ tokens: openaiTokens(event) }, { error: event.response?.error?.message ?? t('unknownError') }];
        case 'error':
          return [{ error: event.message ?? event.error?.message ?? t('unknownError') }];
        default:
          return [];
      }
    },
  },

  // https://ai.google.dev/gemini-api/docs/generate-content/google-search
  google: {
    label: 'Google (Gemini)',
    model: 'gemini-3.8-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
    note: t('noteGoogle'),
    request: (key, model, prompt) => ({
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      headers: { 'x-goog-api-key': key },
      body: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }, { url_context: {} }],
        generationConfig: { maxOutputTokens: MAX_OUTPUT, thinkingConfig: { thinkingLevel: THOROUGH.includes(model) ? 'medium' : 'low' } },
      },
    }),
    parts(event) {
      if (event.error) return [{ error: event.error.message }];
      const candidate = event.candidates?.[0];
      const tokens = { tokens: googleTokens(event.usageMetadata) };
      if (!candidate) return [tokens, ...(event.promptFeedback?.blockReason ? [{ error: t('modelRefused') }] : [])];
      const grounding = candidate.groundingMetadata;
      const pages = (candidate.urlContextMetadata?.urlMetadata ?? [])
        .filter((p: any) => (p.urlRetrievalStatus ?? 'URL_RETRIEVAL_STATUS_SUCCESS') === 'URL_RETRIEVAL_STATUS_SUCCESS');
      return [
        ...(candidate.content?.parts ?? []).filter((p: any) => p.text && !p.thought).map((p: any) => ({ text: p.text })),
        ...pages.map((p: any) => ({ source: p.retrievedUrl })),
        ...(grounding?.groundingChunks ?? []).map((c: any) => ({ source: c.web?.uri })),
        { suggestions: grounding?.searchEntryPoint?.renderedContent },
        tokens, { searches: grounding?.webSearchQueries?.length },
        ...(candidate.finishReason ? [{ end: { complete: candidate.finishReason === 'STOP' } }] : []),
      ];
    },
  },
};
