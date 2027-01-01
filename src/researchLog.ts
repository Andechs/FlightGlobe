import type { AiProviderId } from './aiProviders';
import { cost, totalInput, type AiUsage } from './aiUsage';
import { formatDateTime, locale, t } from './i18n';
import { node } from './usage';

/** Verbrauch einer KI-Recherche. Bleibt in diesem Browser und dient dem Vergleich der Modelle. */
export interface ResearchRun {
  iata: string;
  provider: AiProviderId;
  model: string;
  date: string;
  seconds: number;
  result: 'done' | 'incomplete' | 'timeout' | 'cancelled' | 'error';
  routes: number;
  usage: AiUsage;
  /** false: Die KI hat keine gelesene Quelle gemeldet. Fehlt bei Recherchen vor 1.10. */
  sourced?: boolean;
}

const STORAGE_KEY = 'flightglobe.researchLog';
const MAX_RUNS = 100;

function load(): ResearchRun[] {
  try {
    return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') ?? []) as ResearchRun[];
  } catch (error) {
    console.error(error);
    return [];
  }
}

export function logRun(run: ResearchRun): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([run, ...load()].slice(0, MAX_RUNS)));
  } catch (error) {
    console.error(error); // Der Verlauf ist verzichtbar.
  }
}

const number = (value: number) => value.toLocaleString(locale);
const RESULTS = {
  done: t('runDone'), incomplete: t('runIncomplete'), timeout: t('runTimeout'), cancelled: t('runCancelled'), error: t('runError'),
};

function costText({ provider, model, usage }: ResearchRun): string {
  const result = cost(provider, model, usage);
  if (!result) return t(usage.tokens ? 'priceUnknown' : 'notReported');
  const amount = result.usd.toLocaleString(locale, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 3 });
  return t(result.atLeast ? 'costAtLeast' : 'costAbout', { amount });
}

/** Verbrauch in einem Satz, etwa für das Ergebnis einer Recherche. */
export function runText(run: ResearchRun): string {
  const { tokens, searches } = run.usage;
  return tokens
    ? t('runUsage', { tokens: totalInput(tokens) + tokens.output, searches, cost: costText(run) })
    : t('runUsageUnknown', { searches });
}

const dialog = document.getElementById('runs') as HTMLDialogElement;
const content = document.getElementById('runs-content')!;

function row(run: ResearchRun): HTMLElement {
  const { iata, model, date, seconds, result, routes, sourced, usage: { tokens, searches } } = run;
  return node('tr', '',
    node('td', '', iata),
    node('td', '', model, node('small', '', `${formatDateTime(date)}, ${RESULTS[result]}${sourced === false ? `, ${t('runUnsourced')}` : ''}`)),
    node('td', '', number(routes)),
    node('td', '', costText(run)),
    node('td', '', `${Math.round(seconds)} s`),
    node('td', '', number(searches)),
    tokens
      ? node('td', '', number(totalInput(tokens) + tokens.output), node('small', '',
        t('tokenDetails', { input: totalInput(tokens), cached: tokens.cacheRead, output: tokens.output })))
      : node('td', '', '–'));
}

/** Alle Recherchen dieses Browsers, je Flughafen untereinander. */
export function openRuns(): void {
  const runs = load().sort((a, b) => a.iata.localeCompare(b.iata) || b.date.localeCompare(a.date));
  const head = [t('airport'), t('model'), t('runRoutes'), t('runCost'), t('runDuration'), t('runSearches'), t('runTokens')];
  content.replaceChildren(...(runs.length
    ? [node('div', 'scroll', node('table', '',
      node('thead', '', node('tr', '', ...head.map((text) => node('th', '', text)))),
      node('tbody', '', ...runs.map(row))))]
    : [node('p', '', t('noRuns'))]));
  if (!dialog.open) dialog.showModal();
}

document.getElementById('runs-clear')!.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  openRuns();
});
document.getElementById('runs-open')!.addEventListener('click', openRuns);
