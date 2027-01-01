// Erzeugt public/data/names/<Sprache>.json aus Wikidata (CC0): Namen von Flughäfen und Städten.
// Eine Datei enthält nur, was von public/data/airports.json abweicht: { "MUC": { "name": …, "city": … } }
// Aufruf: npm run update-names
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

/** Englisch ist die Sprache von airports.json; dort weichen nur die Städte ab. */
const TRANSLATED = ['de', 'fr', 'es'];

/** Namen und Städte getrennt und je Sprache, denn eine gemeinsame Abfrage überschreitet die Zeitgrenze von Wikidata. */
const nameQuery = (language) => `SELECT ?iata ?name WHERE {
  ?a wdt:P238 ?iata . ?a rdfs:label ?name FILTER(LANG(?name) = "${language}")
}`;
const cityQuery = (language) => `SELECT ?iata ?en ?city WHERE {
  ?a wdt:P238 ?iata ; wdt:P931 ?c . ?c rdfs:label ?en FILTER(LANG(?en) = "en")
  OPTIONAL { ?c rdfs:label ?city FILTER(LANG(?city) = "${language}") }
}`;

/** Zeilen je Flughafen, ohne den Code. */
async function download(query) {
  const response = await fetch(WIKIDATA, {
    method: 'POST',
    headers: { Accept: 'text/csv', 'User-Agent': 'airport-data-build/1.0' },
    body: new URLSearchParams({ query }),
  });
  if (!response.ok) throw new Error(`${WIKIDATA}: HTTP ${response.status}`);
  return Map.groupBy(parseCsv(await response.text()).slice(1), ([iata]) => iata);
}

const airports = JSON.parse(await readFile(new URL('../public/data/airports.json', import.meta.url), 'utf8'));
/** Die Stadt in allen Sprachen; undefined, wenn Wikidata sie nicht eindeutig nennt. */
function findCity({ iata, city, pax }, found) {
  const cities = [...new Map(found.filter((row) => row.en && !AREA.test(row.en)).map((row) => [row.en, row])).values()];
  const parts = [city.replace(/\s*\(.*/, ''), ...city.split(/[(),/]/)].map((part) => part.trim());
  const match = [SERVED_CITY[iata], ...parts].map((name) => cities.find(({ en }) => en === name)).find(Boolean);
  if (match || cities.length !== 1 || !(pax >= SERVED_CITY_PASSENGERS)) return match;
  // "New York" ist besser als "New York City", "Chennai" besser als "Chennai metropolitan area".
  return cities[0].en.toLowerCase().startsWith(parts[0].toLowerCase()) ? undefined : cities[0];
}

/** Name und Stadt, soweit sie von der Anzeige aus airports.json abweichen. */
function difference(airport, label, city) {
  // Auf Französisch und Spanisch beginnen viele Bezeichnungen klein: "aéroport de Genève".
  const name = label && label[0].toUpperCase() + label.slice(1);
  const shown = airport.city.replace(/\s*\(.*\)/, '');
  return {
    ...(name && name !== airport.name ? { name } : {}),
    ...(city && city !== shown ? { city } : {}),
  };
}

const names = { en: {} };
// Erst die Namen, dann die Städte, weil Wikidata höchstens fünf Abfragen gleichzeitig erlaubt.
const allNames = await Promise.all(TRANSLATED.map((language) => download(nameQuery(language))));
const allCities = await Promise.all(TRANSLATED.map((language) => download(cityQuery(language))));
for (const [index, language] of TRANSLATED.entries()) {
  names[language] = {};
  for (const airport of airports) {
    const cities = (allCities[index].get(airport.iata) ?? []).map(([, en, city]) => ({ en, city }));
    const city = findCity(airport, cities);
    const airportNames = [...new Set((allNames[index].get(airport.iata) ?? []).map(([, name]) => name))];
    names[language][airport.iata] = difference(airport, airportNames.length === 1 ? airportNames[0] : undefined, city?.city || city?.en);
    names.en[airport.iata] = difference(airport, undefined, city?.en);
  }
}
for (const [language, entries] of Object.entries(names)) {
  for (const [iata, entry] of Object.entries(entries)) if (!Object.keys(entry).length) delete entries[iata];
  if (language !== 'en' && Object.keys(entries).length < 1000) throw new Error('Zu wenige Namen gefunden, Dateien bleiben unverändert.');
}
await mkdir(TARGET, { recursive: true });
for (const [language, entries] of Object.entries(names)) {
  await writeFile(new URL(`${language}.json`, TARGET), `${JSON.stringify(entries).replaceAll('},"', '},\n"')}\n`);
  console.log(`${language}: ${Object.keys(entries).length} Flughäfen mit abweichenden Namen.`);
}
