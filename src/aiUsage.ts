import type { AiProviderId } from './aiProviders';

/** Abgerechnete Tokens; die vier Gruppen überschneiden sich nicht. */
export interface AiTokens {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export interface AiUsage {
  /** Fehlt, solange der Anbieter nichts gemeldet hat, etwa nach einem Abbruch. */
  tokens?: AiTokens;
  searches: number;
  /** false: Die Antwort brach ab, der tatsächliche Verbrauch kann höher sein. */
  final: boolean;
}

interface Price extends AiTokens {
  /** Ab so vielen Eingabe-Tokens je Anfrage gilt ein höherer Preis, den cost() nicht kennt. */
  longFrom?: number;
}

/** Listenpreise in US-Dollar je Million Tokens, Stand 1. Januar 2027. Quellen: siehe README. */
const PRICES: Record<AiProviderId, { search: number; models: Record<string, Price> }> = {
  anthropic: {
    search: 0.01,
    models: {
      'claude-haiku-5-5': { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5, longFrom: 100_000 },
      'claude-sonnet-5-6': { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
      'claude-opus-5-6': { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
      'claude-fable-5-2': { input: 8, cacheWrite: 10, cacheRead: 0.2, output: 40 },
    },
  },
  openai: {
    search: 0.01,
    models: {
      'gpt-6-luna': { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5, longFrom: 272_000 },
      'gpt-6.1-terra': { input: 1, cacheWrite: 1.25, cacheRead: 0.05, output: 5, longFrom: 272_000 },
      'gpt-6.2-sol': { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10, longFrom: 272_000 },
      'gpt-6.3-astra': { input: 8, cacheWrite: 10, cacheRead: 0.4, output: 40, longFrom: 272_000 },
    },
  },
  google: {
    search: 0.014,
    models: { 'gemini-3.8-flash': { input: 1.5, cacheWrite: 1.5, cacheRead: 0.15, output: 7.5 } },
  },
};

/** Modelle mit bekanntem Preis, zur Auswahl in den Einstellungen. */
export const knownModels = (provider: AiProviderId) => Object.keys(PRICES[provider].models);

export const totalInput = ({ input, cacheWrite, cacheRead }: AiTokens) => input + cacheWrite + cacheRead;

/** Kosten nach Listenpreis; undefined, wenn Verbrauch oder Preis unbekannt ist. atLeast: Es kann mehr sein. */
export function cost(provider: AiProviderId, model: string, { tokens, searches, final }: AiUsage): { usd: number; atLeast: boolean } | undefined {
  const { search, models } = PRICES[provider];
  const price = Object.hasOwn(models, model) ? models[model] : undefined;
  if (!tokens || !price) return undefined;
  const perMillion = tokens.input * price.input + tokens.cacheWrite * price.cacheWrite + tokens.cacheRead * price.cacheRead + tokens.output * price.output;
  return { usd: perMillion / 1e6 + searches * search, atLeast: !final || totalInput(tokens) > (price.longFrom ?? Infinity) };
}
