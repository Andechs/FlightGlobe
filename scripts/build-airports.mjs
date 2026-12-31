// Erzeugt public/data/airports.json aus den gemeinfreien OurAirports-Daten.
// Aufruf: npm run update-airports              (lädt die aktuelle CSV)
//         npm run update-airports -- datei.csv (nimmt eine lokale CSV)
import { readFile, writeFile } from 'node:fs/promises';

const SOURCE = 'https://davidmegginson.github.io/ourairports-data/airports.csv';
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

async function load(path) {
  if (path) return readFile(path, 'utf8');
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`${SOURCE}: HTTP ${response.status}`);
  return response.text();
}

const [header, ...rows] = parseCsv(await load(process.argv[2]));
const col = Object.fromEntries(header.map((name, i) => [name, i]));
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
  }))
  .sort((a, b) => (a.iata < b.iata ? -1 : 1));

if (airports.length < 1000) throw new Error(`Nur ${airports.length} Flughäfen gefunden, Datei bleibt unverändert.`);
await writeFile(TARGET, '[\n' + airports.map((a) => JSON.stringify(a)).join(',\n') + '\n]\n');
console.log(`${airports.length} Flughäfen geschrieben.`);
