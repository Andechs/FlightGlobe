/** Teil einer laufenden KI-Antwort. */
export interface AiPart {
  text?: string;
  /** Seite, auf die sich die Antwort stützt. */
  source?: string;
  /** Suchvorschläge als HTML; Google verlangt, sie mit anzuzeigen. */
  suggestions?: string;
  /** Die Antwort ist zu Ende; complete: false, wenn sie vorzeitig aufhörte. */
  end?: { complete: boolean };
  error?: string;
}

/** Mehr Zeit erlaubt mehr Seitenabrufe und Suchen; die Grundmenge gilt für 20 Sekunden. */
const uses = (base: number, seconds: number) => Math.round(base * Math.max(1, seconds / 20));

/** KI-Anbieter mit Websuche. Der Browser ruft ihn direkt auf, der Schlüssel geht an niemanden sonst. */
export interface AiProvider {
  label: string;
  /** Vorgabe, auf Tempo ausgelegt: Die Recherche hat höchstens 60 Sekunden. */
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
    model: 'claude-haiku-5-5',
    keyUrl: 'https://platform.claude.com/settings/keys',
    note: 'Etwa 1 Cent je Websuche plus Token.',
    request: (key, model, prompt, seconds) => ({
      url: 'https://api.anthropic.com/v1/messages',
      headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: {
        model, stream: true, max_tokens: 16_000, output_config: { effort: 'low' },
        // "direct": ohne den Umweg über Programmcode, der die Ergebnisse filtert. Das spart Zeit.
        tools: [
          { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: uses(4, seconds), max_content_tokens: 40_000, allowed_callers: ['direct'] },
          { type: 'web_search_20260318', name: 'web_search', max_uses: uses(3, seconds), allowed_callers: ['direct'] },
        ],
        messages: [{ role: 'user', content: prompt }],
      },
    }),
    parts(event) {
      switch (event.type) {
        case 'content_block_start':
          // Text vor und nach einem Werkzeugaufruf gehört nicht in dieselbe Zeile.
          if (event.content_block.type === 'text') return [];
          return [{ text: '\n' }, { source: event.content_block.content?.url }];
        case 'content_block_delta':
          return [{ text: event.delta.text, source: event.delta.citation?.url }];
        case 'message_delta': {
          const reason = event.delta.stop_reason;
          if (reason === 'refusal') return [{ error: 'Das Modell hat die Anfrage abgelehnt.' }];
          return reason ? [{ end: { complete: reason === 'end_turn' } }] : [];
        }
        case 'error':
          return [{ error: event.error?.message ?? 'Unbekannter Fehler' }];
        default:
          return [];
      }
    },
  },

  // https://developers.openai.com/api/docs/guides/tools-web-search
  openai: {
    label: 'OpenAI (ChatGPT)',
    model: 'gpt-6-luna',
    keyUrl: 'https://platform.openai.com/api-keys',
    note: 'Etwa 1 Cent je Websuche plus Token.',
    request: (key, model, prompt, seconds) => ({
      url: 'https://api.openai.com/v1/responses',
      headers: { Authorization: `Bearer ${key}` },
      body: {
        model, stream: true, store: false, input: prompt, reasoning: { effort: 'low' },
        tools: [{ type: 'web_search', search_context_size: 'low' }], tool_choice: 'required', max_tool_calls: uses(5, seconds),
      },
    }),
    parts(event) {
      switch (event.type) {
        case 'response.output_text.delta':
          return [{ text: event.delta }];
        case 'response.output_text.annotation.added':
          return [{ source: event.annotation?.url }];
        case 'response.output_item.done':
          return [{ text: '\n' }, { source: event.item?.action?.url }];
        case 'response.completed':
          return [{ end: { complete: true } }];
        case 'response.incomplete':
          return [{ end: { complete: false } }];
        case 'response.failed':
          return [{ error: event.response?.error?.message ?? 'Unbekannter Fehler' }];
        case 'error':
          return [{ error: event.message ?? event.error?.message ?? 'Unbekannter Fehler' }];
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
    note: 'Die Websuche braucht ein Projekt mit Abrechnung. 5.000 Suchen im Monat sind frei, danach 1,4 Cent je Suche.',
    request: (key, model, prompt) => ({
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      headers: { 'x-goog-api-key': key },
      body: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }, { url_context: {} }],
        generationConfig: { thinkingConfig: { thinkingLevel: 'low' } },
      },
    }),
    parts(event) {
      if (event.error) return [{ error: event.error.message }];
      const candidate = event.candidates?.[0];
      if (!candidate) return event.promptFeedback?.blockReason ? [{ error: 'Das Modell hat die Anfrage abgelehnt.' }] : [];
      const grounding = candidate.groundingMetadata;
      const pages = candidate.urlContextMetadata?.urlMetadata ?? [];
      return [
        ...(candidate.content?.parts ?? []).filter((p: any) => p.text && !p.thought).map((p: any) => ({ text: p.text })),
        ...pages.map((p: any) => ({ source: p.retrievedUrl })),
        ...(grounding?.groundingChunks ?? []).map((c: any) => ({ source: c.web?.uri })),
        { suggestions: grounding?.searchEntryPoint?.renderedContent },
        ...(candidate.finishReason ? [{ end: { complete: candidate.finishReason === 'STOP' } }] : []),
      ];
    },
  },
};
