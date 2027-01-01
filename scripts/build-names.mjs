// Erzeugt public/data/names/<Sprache>.json aus Wikidata (CC0): Namen von Flughäfen und Städten.
// Eine Datei enthält nur, was von public/data/airports.json abweicht: { "MUC": { "name": …, "city": … } }
// Aufruf: npm run update-names                 (lädt aktuelle Daten)
//         npm run update-names -- namen.csv    (lokale Datei)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseCsv } from './csv.mjs';

const WIKIDATA = 'https://query.wikidata.org/sparql';
const TARGET = new URL('../public/data/names/', import.meta.url);
/** Ab so vielen Passagieren ersetzt die bediente Großstadt den Vorort, etwa Athen statt Spata. */
const SERVED_CITY_PASSENGERS = 1_000_000;
/** Verwaltungsgebiete sind keine Städte. */
const AREA = /district|province|region|county|prefecture/i;
/** Mehrere bediente Orte, hier ist die Stadt gemeint. */
const SERVED_CITY = { BRU: 'Brussels', MXP: 'Milan' };

const QUERY = `SELECT ?iata ?name ?cityEn ?cityDe WHERE {
  ?a wdt:P238 ?iata .
  OPTIONAL { ?a rdfs:label ?name FILTER(LANG(?name) = "de") }
  OPTIONAL {
    ?a wdt:P931 ?c . ?c rdfs:label ?cityEn FILTER(LANG(?cityEn) = "en")
    OPTIONAL { ?c rdfs:label ?cityDe FILTER(LANG(?cityDe) = "de") }
  }
}`;

async function download() {
  const response = await fetch(WIKIDATA, {
    method: 'POST',
    headers: { Accept: 'text/csv', 'User-Agent': 'airport-data-build/1.0' },
    body: new URLSearchParams({ query: QUERY }),
  });
  if (!response.ok) throw new Error(`${WIKIDATA}: HTTP ${response.status}`);
  return response.text();
}

const airports = JSON.parse(await readFile(new URL('../public/data/airports.json', import.meta.url), 'utf8'));
const csv = process.argv[2] ? await readFile(process.argv[2], 'utf8') : await download();
const rows = Map.groupBy(parseCsv(csv).slice(1).map(([iata, name, en, de]) => ({ iata, name, en, de })), (row) => row.iata);

/** Die Stadt in beiden Sprachen; undefined, wenn Wikidata sie nicht eindeutig nennt. */
function findCity({ iata, city, pax }, found) {
  const cities = [...new Map(found.filter((row) => row.en && !AREA.test(row.en)).map((row) => [row.en, row])).values()];
  const parts = [city.replace(/\s*\(.*/, ''), ...city.split(/[(),/]/)].map((part) => part.trim());
  const match = cities.find(({ en }) => en === SERVED_CITY[iata]) ?? cities.find(({ en }) => parts.includes(en));
  if (match || cities.length !== 1 || !(pax >= SERVED_CITY_PASSENGERS)) return match;
  // "New York" ist besser als "New York City", "Chennai" besser als "Chennai metropolitan area".
  return cities[0].en.toLowerCase().startsWith(parts[0].toLowerCase()) ? undefined : cities[0];
}

const names = { de: {}, en: {} };
for (const airport of airports) {
  const found = rows.get(airport.iata) ?? [];
  const city = findCity(airport, found);
  const airportNames = [...new Set(found.map((row) => row.name).filter(Boolean))];
  const shown = airport.city.replace(/\s*\(.*\)/, '');
  const add = (language, name, cityName) => {
    const entry = {
      ...(name && name !== airport.name ? { name } : {}),
      ...(cityName && cityName !== shown ? { city: cityName } : {}),
    };
    if (Object.keys(entry).length) names[language][airport.iata] = entry;
  };
  add('de', airportNames.length === 1 ? airportNames[0] : undefined, city?.de || city?.en);
  add('en', undefined, city?.en);
}
if (Object.keys(names.de).length < 1000) throw new Error('Zu wenige Namen gefunden, Dateien bleiben unverändert.');
await mkdir(TARGET, { recursive: true });
for (const [language, entries] of Object.entries(names)) {
  await writeFile(new URL(`${language}.json`, TARGET), `${JSON.stringify(entries).replaceAll('},"', '},\n"')}\n`);
  console.log(`${language}: ${Object.keys(entries).length} Flughäfen mit abweichenden Namen.`);
}
