import { locale, t, tCount } from './i18n';

/** Anonyme Zugriffszahlen, siehe server/usageStore.mjs. */
interface Usage {
  since: string;
  total: number;
  /** Die letzten 30 Tage, der älteste zuerst. */
  days: { day: string; visits: number }[];
  airports: { iata: string; count: number }[];
}

const URL_BASE = `${import.meta.env.BASE_URL}api/usage`;

/** Zählt einen Aufruf der App oder den Klick auf einen Flughafen. Scheitert das, merkt der Nutzer nichts. */
export function count(iata?: string): void {
  fetch(iata ? `${URL_BASE}/${iata}` : URL_BASE, { method: 'POST' }).catch(console.error);
}

const element = (id: string) => document.getElementById(id)!;
const dialog = element('usage') as HTMLDialogElement;
const content = element('usage-content');
const number = (value: number) => value.toLocaleString(locale);
const dayText = (day: string, month: 'short' | 'long' = 'short') =>
  new Date(`${day}T12:00`).toLocaleDateString(locale, { day: 'numeric', month, year: month === 'long' ? 'numeric' : undefined });

export function node(tag: string, className = '', ...children: (Node | string)[]): HTMLElement {
  const result = document.createElement(tag);
  result.className = className;
  result.append(...children);
  return result;
}

function table(head: [string, string], rows: [string, string][]): HTMLElement {
  return node('table', '',
    node('thead', '', node('tr', '', ...head.map((text) => node('th', '', text)))),
    node('tbody', '', ...rows.map((row) => node('tr', '', ...row.map((text) => node('td', '', text))))));
}

/** Säulen für die Aufrufe je Tag; Zeigen oder Antippen nennt den Wert, die Tabelle darunter alle. */
function chart(days: Usage['days']): HTMLElement[] {
  const max = Math.max(1, ...days.map((d) => d.visits));
  const readout = node('p', 'readout');
  const reset = () => { readout.textContent = t('busiestDay', { visits: tCount('visits', Math.max(...days.map((d) => d.visits))) }); };
  reset();
  const columns = days.map(({ day, visits }) => {
    const bar = node('i');
    bar.style.height = `${(visits / max) * 100}%`;
    const column = node('span', '', bar);
    column.addEventListener('pointerenter', () => { readout.textContent = `${dayText(day)}: ${tCount('visits', visits)}`; });
    return column;
  });
  const bars = node('div', 'bars', ...columns);
  bars.setAttribute('aria-hidden', 'true');
  bars.addEventListener('pointerleave', reset);
  return [
    readout, bars,
    node('p', 'axis source', node('span', '', dayText(days[0].day)), node('span', '', t('today'))),
    node('details', '', node('summary', '', t('asTable')),
      table([t('day'), t('visitsColumn')], [...days].reverse().map(({ day, visits }) => [dayText(day), number(visits)]))),
  ];
}

export async function openUsage(airportName: (iata: string) => string): Promise<void> {
  content.replaceChildren(node('p', '', t('statsLoading')));
  dialog.showModal();
  try {
    const response = await fetch(URL_BASE);
    if (!response.ok) throw new Error(`Statistik: HTTP ${response.status}`);
    const { since, total, days, airports } = (await response.json()) as Usage;
    const tile = (label: string, value: number) => node('div', '', node('strong', '', number(value)), label);
    content.replaceChildren(
      node('div', 'tiles',
        tile(t('today'), days.at(-1)!.visits), tile(t('last30Days'), days.reduce((sum, d) => sum + d.visits, 0)), tile(t('total'), total)),
      node('h3', '', t('visitsPerDay')),
      ...chart(days),
      node('h3', '', t('topAirports')),
      airports.length
        ? table([t('airport'), t('clicks')], airports.map(({ iata, count: clicks }) => [airportName(iata), number(clicks)]))
        : node('p', '', t('noClicks')),
      node('p', 'source', t('statsNote', { date: dayText(since, 'long') })),
    );
  } catch (error) {
    console.error(error);
    content.replaceChildren(node('p', '', t('statsFailed')));
  }
}
