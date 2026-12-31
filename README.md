# FlightGlobe
Find and visualize flight connections all over the world

FlightGlobe zeigt Flughäfen und Flugverbindungen auf einem 3D-Globus oder einer 2D-Karte, wahlweise über
Satellitenbildern oder einer Straßenkarte. Ein Klick auf einen Flughafen zeigt dessen Verbindungen.

> Die Strecken sind derzeit Beispiele und kein echter Flugplan.

## Starten

Voraussetzung ist [Node.js](https://nodejs.org) 22.12 oder neuer. API-Schlüssel sind nicht nötig.

```
npm install
npm run dev
```

Danach http://localhost:5173 öffnen.

| Befehl | Zweck |
| --- | --- |
| `npm test` | Tests |
| `npm run build` | Typprüfung und fertige Dateien in `dist/` |
| `npm run update-airports` | Flughafenliste und Passagierzahlen neu laden |

## Welche Flughäfen wann erscheinen

Maßgeblich sind die Passagiere pro Jahr und die Anzeige der Maßstabsleiste (`src/tiers.ts`):

| Maßstabsleiste | Sichtbare Flughäfen |
| --- | --- |
| 1000 km und mehr | die 30 größten der Welt |
| 500 und 300 km | zusätzlich ab 5 Mio. Passagieren |
| 200 und 100 km | zusätzlich ab 1 Mio. (etwa wie Dortmund) oder groß ohne bekannte Zahl |
| 50 km und weniger | alle |

Korrekturen und Ergänzungen zu Wikidata stehen mit Quelle in `data/passengers.csv`.

## Streckenquelle austauschen

Eine Quelle implementiert `RouteProvider` aus `src/model.ts` und wird in `src/main.ts` als `provider` eingesetzt.
Jede Strecke trennt die durchführende Airline (`operating`) von den verkaufenden Airlines (`marketing`).
API-Schlüssel gehören nicht in den Browser-Code und nicht ins Repository, sondern hinter einen eigenen Server.

## Logo

Das Logo liegt als SVG in `assets/logo/`: Symbol in Blau, Schwarz und Weiß sowie mit Schriftzug für hellen und dunklen
Hintergrund. `public/favicon.svg` ist eine vereinfachte Fassung für kleine Größen. Der Schriftzug beruht auf der
Schrift [Outfit](https://github.com/Outfitio/Outfit-Fonts) (SIL Open Font License) und ist in Pfade umgewandelt.

## Daten und Lizenzen

Der Code steht unter der MIT-Lizenz. Für die Daten gelten eigene Bedingungen:

| Daten | Quelle | Bedingungen |
| --- | --- | --- |
| Flughäfen | [OurAirports](https://ourairports.com/data/) | gemeinfrei |
| Passagierzahlen | [Wikidata](https://www.wikidata.org), ergänzt aus Wikipedia (`data/passengers.csv`) | CC0; Einzelwerte aus Wikipedia |
| Satellitenbilder | [EOxCloudless 2025](https://cloudless.eox.at) | CC BY-NC-SA 4.0, **nur nichtkommerziell** |
| Straßenkarte, Ortsnamen | [OpenFreeMap](https://openfreemap.org), OpenMapTiles, OpenStreetMap | Quellenangabe nötig |
| Umrisse (Rückfallebene) | [Natural Earth](https://www.naturalearthdata.com) | gemeinfrei |
