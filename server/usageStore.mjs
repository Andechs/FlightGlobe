// Zugriffszähler: nur Summen je Tag, keine IP-Adressen oder andere Angaben über Besucher.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readJson, writeJson } from './jsonFile.mjs';

const DAYS = 30;
const TOP_AIRPORTS = 10;
const DAY_MS = 86_400_000;

/** Die letzten 30 Tage in deutscher Zeit, der älteste zuerst, als "2027-01-31". */
function recentDays(now) {
  const today = Date.parse(now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }));
  return Array.from({ length: DAYS }, (_, i) => new Date(today - (DAYS - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

/** Datei: { since, total, days: { "2027-01-31": { visits, airports: { FRA: 3 } } } }; ältere Tage stecken nur noch in total. */
export async function createUsageStore(dir, now = () => new Date()) {
  await mkdir(dir, { recursive: true });
  const file = join(dir, 'usage.json');
  const data = (await readJson(file)) ?? { since: recentDays(now()).at(-1), total: 0, days: {} };
  let waiting = false;
  let queue = Promise.resolve();

  /** Was während eines Schreibvorgangs dazukommt, landet gesammelt im nächsten. */
  function save() {
    if (waiting) return queue;
    waiting = true;
    queue = queue.then(() => {
      waiting = false;
      return writeJson(file, data);
    }).catch((error) => console.error(`Zähler: ${error.message}`));
    return queue;
  }

  function today() {
    const days = recentDays(now());
    for (const day of Object.keys(data.days)) if (day < days[0]) delete data.days[day];
    return (data.days[days.at(-1)] ??= { visits: 0, airports: {} });
  }

  return {
    countVisit() {
      today().visits++;
      data.total++;
      return save();
    },
    countAirport(iata) {
      const { airports } = today();
      airports[iata] = (airports[iata] ?? 0) + 1;
      return save();
    },
    summary() {
      const days = recentDays(now()).map((day) => ({ day, visits: data.days[day]?.visits ?? 0, airports: data.days[day]?.airports ?? {} }));
      const clicks = {};
      for (const { airports } of days) for (const [iata, count] of Object.entries(airports)) clicks[iata] = (clicks[iata] ?? 0) + count;
      return {
        since: data.since,
        total: data.total,
        days: days.map(({ day, visits }) => ({ day, visits })),
        airports: Object.entries(clicks).map(([iata, count]) => ({ iata, count }))
          .sort((a, b) => b.count - a.count || a.iata.localeCompare(b.iata)).slice(0, TOP_AIRPORTS),
      };
    },
  };
}
