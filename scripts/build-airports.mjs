// Erzeugt public/data/airports.json aus OurAirports (Flughäfen, gemeinfrei) und
// Wikidata (Passagiere pro Jahr, CC0). data/passengers.csv hat Vorrang vor Wikidata.
// Aufruf: npm run update-airports                                (lädt aktuelle Daten)
//         npm run update-airports -- airports.csv passagiere.csv titel.csv webseiten.csv   (lokale Dateien)
import { readFile, writeFile } from 'node:fs/promises';

const SOURCE = 'https://davidmegginson.github.io/ourairports-data/airports.csv';
const WIKIDATA = 'https://query.wikidata.org/sparql';
const OVERRIDES = new URL('../data/passengers.csv', import.meta.url);
const ARTICLES = new URL('../data/articles.json', import.meta.url);
const TARGET = new URL('../public/data/airports.json', import.meta.url);

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Nur Jahreswerte (Genauigkeit 9) des ganzen Flughafens; Wikidata enthält auch Monatswerte.
const QUERY = `SELECT ?iata ?value ?date WHERE {
  ?a wdt:P238 ?iata ; p:P3872 ?st .
  ?st psv:P3872/wikibase:quantityAmount ?value ; wikibase:rank ?rank ; pqv:P585 ?t .
  ?t wikibase:timeValue ?date ; wikibase:timePrecision 9 .
  FILTER(?rank != wikibase:DeprecatedRank)
  FILTER(?date >= "2015-01-01T00:00:00Z"^^xsd:dateTime)
  FILTER NOT EXISTS { ?st pq:P518 ?part }
}`;

const TITLES_QUERY = `SELECT ?iata ?title WHERE {
  ?a wdt:P238 ?iata .
  ?s schema:about ?a ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title .
}`;
const WEBSITES_QUERY = `SELECT ?iata ?url WHERE {
  ?a wdt:P238 ?iata ; p:P856 ?st .
  ?st ps:P856 ?url ; a wikibase:BestRank .
  FILTER NOT EXISTS { ?st pq:P582 ?end }
}`;
// Umbenannt am 18.08.2026, in Wikidata noch unter dem alten Code PBI.
const ARTICLE_FIXES = { DJT: 'President Donald J. Trump International Airport' };

const wikidata = (query) => ({
  method: 'POST',
  headers: { Accept: 'text/csv', 'User-Agent': 'airport-data-build/1.0' },
  body: new URLSearchParams({ query }),
});

async function load(path, url, options) {
  if (path) return readFile(path, 'utf8');
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

/** Neuester Jahreswert je Flughafen; die Pandemiejahre zählen nur, wenn es nichts anderes gibt. */
function latestPassengers(rows) {
  const best = new Map();
  const currentYear = new Date().getFullYear();
  for (const [iata, value, date] of rows) {
    const year = Number(date.slice(0, 4));
    const pax = Math.round(Number(value));
    if (!(pax >= 0) || year >= currentYear) continue;
    const priority = year === 2020 || year === 2021 ? year - 100 : year;
    const old = best.get(iata);
    if (!old || priority > old.priority || (priority === old.priority && pax > old.pax)) {
      best.set(iata, { pax, paxYear: year, priority });
    }
  }
  return best;
}

const [airportsCsv, wikidataCsv, titlesCsv, websitesCsv, overridesCsv] = await Promise.all([
  load(process.argv[2], SOURCE),
  load(process.argv[3], WIKIDATA, wikidata(QUERY)),
  load(process.argv[4], WIKIDATA, wikidata(TITLES_QUERY)),
  load(process.argv[5], WIKIDATA, wikidata(WEBSITES_QUERY)),
  readFile(OVERRIDES, 'utf8'),
]);
const passengers = latestPassengers(parseCsv(wikidataCsv).slice(1));
for (const [iata, pax, year] of parseCsv(overridesCsv).slice(1)) {
  passengers.set(iata, { pax: Number(pax), paxYear: Number(year) });
}

/** Webseite je Flughafen; bei mehreren die kürzeste Adresse, das ist in der Regel die Startseite. */
const websites = new Map();
for (const [iata, url] of parseCsv(websitesCsv).slice(1)) {
  if (/^https?:/.test(url) && url.length < (websites.get(iata)?.length ?? Infinity)) websites.set(iata, url);
}

const [header, ...rows] = parseCsv(airportsCsv);
const col = Object.fromEntries(header.map((name, i) => [name, i]));
/** Titel des englischen Wikipedia-Artikels, auf den OurAirports verweist. */
function linkedArticle(link) {
  const match = /en\.(?:m\.)?wikipedia\.org\/wiki\/([^#?]+)/.exec(link);
  return match ? decodeURIComponent(match[1]).replaceAll('_', ' ') : undefined;
}

const SIZES = { large_airport: 3, medium_airport: 2, small_airport: 1, seaplane_base: 1 };

const airports = rows
  .filter((r) => r[col.scheduled_service] === 'yes' && /^[A-Z0-9]{3}$/.test(r[col.iata_code]) && SIZES[r[col.type]])
  .map((r) => ({
    iata: r[col.iata_code],
    name: r[col.name],
    city: r[col.municipality],
    country: r[col.iso_country],
    lon: Number(Number(r[col.longitude_deg]).toFixed(4)),
    lat: Number(Number(r[col.latitude_deg]).toFixed(4)),
    size: SIZES[r[col.type]],
    pax: passengers.get(r[col.iata_code])?.pax,
    paxYear: passengers.get(r[col.iata_code])?.paxYear,
    website: websites.get(r[col.iata_code]),
  }))
  .sort((a, b) => (a.iata < b.iata ? -1 : 1));

if (airports.length < 1000) throw new Error(`Nur ${airports.length} Flughäfen gefunden, Datei bleibt unverändert.`);
await writeFile(TARGET, '[\n' + airports.map((a) => JSON.stringify(a)).join(',\n') + '\n]\n');
// Zuordnung Flughafen <-> Wikipedia-Artikel für den Server, nicht Teil der Web-App.
// Wikidata ist genauer als die Verweise von OurAirports, solange ihr IATA-Code eindeutig ist.
const links = new Map(rows.filter((r) => r[col.scheduled_service] === 'yes').map((r) => [r[col.iata_code], linkedArticle(r[col.wikipedia_link])]));
const wikidataTitles = Map.groupBy(parseCsv(titlesCsv).slice(1), ([iata]) => iata);
const article = {};
const airportByTitle = {};
for (const { iata } of airports) {
  const titles = [...new Set((wikidataTitles.get(iata) ?? []).map((row) => row[1]))];
  const link = links.get(iata);
  const title = ARTICLE_FIXES[iata] ?? (titles.length === 1 ? titles[0] : link ?? titles.find((t) => t.includes('Airport')));
  if (!title) continue;
  article[iata] = title;
  airportByTitle[title] = iata;
  for (const other of titles) airportByTitle[other] ??= iata;
}
await writeFile(ARTICLES, `${JSON.stringify({ article, airportByTitle }).replaceAll('","', '",\n"')}\n`);
console.log(`${airports.length} Flughäfen geschrieben, ${airports.filter((a) => a.pax !== undefined).length} mit Passagierzahl.`);
