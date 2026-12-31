// Liest die Ziele der 30 größten Flughäfen vorab nach data/routes. Aufruf: npm run prefetch-routes
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fetchRoutes } from '../server/wikipedia.mjs';

const DATA = new URL('../data/', import.meta.url);
const json = async (url, fallback) => JSON.parse(await readFile(url, 'utf8').catch((e) => { if (fallback) return fallback; throw e; }));
const airports = await json(new URL('../public/data/airports.json', import.meta.url));
const articles = await json(new URL('articles.json', DATA));
const aliases = await json(new URL('aliases.json', DATA), '{}');
await mkdir(new URL('routes/', DATA), { recursive: true });

const top = airports.filter((a) => a.pax).sort((a, b) => b.pax - a.pax).slice(0, 30);
for (const { iata } of top) {
  const result = await fetchRoutes(iata, articles, aliases);
  if (!result.routes.length) throw new Error(`${iata}: keine Ziele gefunden.`);
  await writeFile(new URL(`routes/${iata}.json`, DATA), `${JSON.stringify(result)}\n`);
  const sorted = Object.fromEntries(Object.entries(aliases).sort(([a], [b]) => (a < b ? -1 : 1)));
  await writeFile(new URL('aliases.json', DATA), `${JSON.stringify(sorted).replaceAll(',"', ',\n"')}\n`);
  console.log(iata, result.article, result.routes.length);
  await sleep(3000);
}
