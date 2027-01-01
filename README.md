# FlightGlobe
Find and visualize flight connections all over the world

FlightGlobe zeigt Flughäfen und Flugverbindungen auf einem 3D-Globus oder einer 2D-Karte, wahlweise über
Satellitenbildern oder einer dunklen, blaugrauen oder hellen Karte (Dark, Fiord, Positron). Ein Klick auf einen Flughafen zeigt dessen Direktziele und die Airlines.

> Die Strecken stammen aus Wikipedia. Sie sind kein Flugplan, können veraltet oder unvollständig sein und
> enthalten keine Codeshares.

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
| `npm run update-names` | Flughafen- und Städtenamen in allen Sprachen neu laden |
| `npm run prefetch-routes` | Ziele der 30 größten Flughäfen neu aus Wikipedia vorab einlesen |
| `npm start` | Serverdienst für die Strecken (siehe unten) |

## Welche Flughäfen wann erscheinen

Maßgeblich sind die Passagiere pro Jahr und die Anzeige der Maßstabsleiste (`src/tiers.ts`):

| Maßstabsleiste | Sichtbare Flughäfen |
| --- | --- |
| 1000 km und mehr | die 30 größten der Welt |
| 500 und 300 km | zusätzlich ab 5 Mio. Passagieren |
| 200 km | zusätzlich ab 1 Mio. (etwa wie Dortmund) oder groß ohne bekannte Zahl |
| 100 km und weniger | alle |

Korrekturen und Ergänzungen zu Wikidata stehen mit Quelle in `data/passengers.csv`.

Der angeklickte Flughafen und seine Direktziele sind samt Code in jedem Maßstab sichtbar, solange die
Linien zu sehen sind. Die Linien wachsen mit 1000 km pro
Sekunde vom Flughafen aus; sind Animationen im Betriebssystem abgeschaltet, erscheinen sie sofort.

## Sprachen

Die App gibt es auf Deutsch, Englisch, Französisch und Spanisch. Sie nimmt die erste unterstützte Sprache des Browsers, sonst Englisch; in den
Einstellungen lässt sich die Sprache fest wählen. Die Texte stehen in `src/i18n/`, abweichende
Flughafen- und Städtenamen in `public/data/names/`. Fehlt dort ein Name, gilt der aus `airports.json`. Gespeicherte
Recherchen enthalten nur Codes und Airlines und gelten für alle Sprachen. Eine weitere Sprache braucht eine Textdatei samt
Eintrag in `src/i18n.ts`, eine Namensdatei aus `scripts/build-names.mjs` und eine Übersetzung des Datenschutzhinweises. Aus
`server/languages.mjs` fällt sie dann heraus.

Weitere Sprachen können Nutzer in den Einstellungen anfragen, aber nur solche aus der Liste in `server/languages.mjs`. Der
Dienst zählt sie in `CACHE_DIR/translations/requests.json`, ohne Angaben über Nutzer:

```json
{ "it": { "count": 3, "last": "2027-01-31T12:00:00.000Z" } }
```

Mails verschickt der Dienst nicht. Das übernimmt ein eigenes Skript auf dem Server, das diese Datei liest.

## Strecken

Die Direktziele stammen aus den Tabellen „Airlines and destinations“ der englischen Wikipedia. Frachtflüge sowie
künftige, beendete und ausgesetzte Strecken bleiben außen vor.

- Die 30 größten Flughäfen sind in `data/routes` vorab eingelesen.
- Jeder andere wird beim ersten Klick eingelesen und danach aus dem Zwischenspeicher beantwortet.
- Rechtsklick auf einen Flughafen und „Ziele und Airlines neu einlesen“ holt den aktuellen Stand. Das geht je
  Flughafen höchstens alle zehn Minuten. Scheitert es, bleibt der alte Stand erhalten.

Das erledigt ein kleiner Dienst in `server/` ohne weitere Abhängigkeiten. `npm run dev` bringt ihn mit.

### KI-Recherche

Rechtsklick auf einen Flughafen und „Aktuelle Flugziele recherchieren“ lässt eine KI im Internet suchen, zuerst auf der
Webseite des Flughafens. Bis zum ersten Fund laufen Wellen mit 800 km pro Sekunde vom Flughafen aus über die Karte. Gefundene Strecken erscheinen sofort als Linie, nach 60 Sekunden ist Schluss.
In den Einstellungen sind 10 bis 60 Sekunden möglich. Die Ergebnisse
können Fehler enthalten.

Der Dienst speichert Ziele, KI-Modell und Datum je Flughafen in `CACHE_DIR/research` für alle Nutzer. Liegt die letzte
Recherche weniger als drei Monate zurück, fragt die App vor einer neuen Suche nach. Ergebnisse von Google bleiben im
Browser des Nutzers, weil die [Bedingungen](https://ai.google.dev/gemini-api/terms) das Teilen nicht erlauben.

Ein Klick auf einen Flughafen zeigt die gespeicherte KI-Recherche, sonst die Ziele aus Wikipedia. Ein Knopf wechselt
zwischen beiden.

Die Ergebnisse kommen aus den Browsern der Nutzer. Der Dienst prüft ihre Form, nicht ihren Inhalt, und nimmt höchstens
60 pro Stunde an. Wer das Speichern einschränken will, schützt `PUT /api/research/*` im Webserver.

Jeder Nutzer trägt dafür in den Einstellungen einen eigenen API-Schlüssel für Anthropic, OpenAI oder Google ein. Der
Browser spricht direkt mit dem Anbieter; der Schlüssel liegt nur im Browser-Speicher (`flightglobe.ai`) und erreicht den
Dienst nie. Setzt der Webserver eine Content-Security-Policy, muss `connect-src` die drei Anbieter erlauben:
`https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com`.

#### Verbrauch und Kosten

Nach jeder Recherche stehen Tokens, Websuchen und Kosten beim Ergebnis. „Recherchen vergleichen“, dort und in den
Einstellungen, zeigt die letzten 100 Recherchen dieses Browsers mit Modell, Dauer und Trefferzahl. Sie überstehen auch eine
neue Suche, die das gespeicherte Ergebnis ersetzt.

- Die Preise in `src/aiUsage.ts` sind Listenpreise von [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing),
  [OpenAI](https://developers.openai.com/api/docs/pricing) und [Google](https://aistudio.google.com/docs/pricing), Stand
  1. Januar 2027. Bei anderen Modellen erscheinen nur die Tokens.
- Nach einem Abbruch wegen der Höchstdauer melden Anthropic und OpenAI keinen Verbrauch.
- Die Ausgabe ist auf 16.000 Tokens begrenzt, bei Anthropic zusätzlich der Inhalt gelesener Seiten auf etwa 100.000. Eine
  Grenze für die gesamte Eingabe bietet keiner der Anbieter. Bei Anthropic liest jeder weitere Schritt einer Recherche die
  bisherigen Seiten aus dem [Cache](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-use-with-prompt-caching).

Vorgegeben sind das neueste Sonnet, Sol und Gemini Flash: Kleinere Modelle fanden zu wenig, größere sind zu teuer. Wer in den
Einstellungen ein anderes Modell gewählt hat, behält es bei einer neuen Vorgabe.

Wikipedia ist als Quelle ausgeschlossen, weil die App sie ohnehin auswertet: bei Anthropic und OpenAI gesperrt, bei Google
nur per Anweisung, denn eine Sperre bietet die Gemini API nicht. Meldet die KI keine gelesene Quelle, erscheint eine Warnung,
und das Ergebnis wird nicht gespeichert.

Anbieter, Modelle und Anfragen stehen in `src/aiProviders.ts`, die Webseiten der Flughäfen in `airports.json`.

### Statistik

Das Säulensymbol zeigt allen Besuchern die Aufrufe pro Tag und die meistgeklickten Flughäfen der letzten 30 Tage. Der
Dienst speichert dafür nur Summen in `CACHE_DIR/usage/usage.json`, keine IP-Adressen und keine Cookies. Gezählt werden
Aufrufe, nicht Besucher, und wer es darauf anlegt, kann die Zahlen hochtreiben.

### Datenschutzhinweis

Die Einstellungen verlinken je nach Sprache `public/datenschutz.html` oder eine
Übersetzung (`privacy.html`, `confidentialite.html`, `privacidad.html`). Maßgeblich ist die deutsche Fassung, Änderungen
gehören in alle vier. Der Text beschreibt den Betrieb unter tiredsoft.de, samt Protokollen
und Löschfristen. Wer FlightGlobe selbst betreibt, muss ihn anpassen. Er muss auch stimmen, wenn ein weiterer Dienst
dazukommt, den der Browser direkt anspricht.

### Betrieb auf einem Server

Die Einstellungen zeigen Version und Datum des Deployments. Das Datum ist der Zeitpunkt von `npm run build`, deshalb
unmittelbar vor dem Hochladen bauen.

Der Webserver liefert `dist/` aus und leitet `/api/*` an den Dienst weiter. Dieser braucht Node.js ab 22.12, die
Ordner `server/` und `data/` sowie ein beschreibbares Verzeichnis. Gestartet wird er mit `node server/server.mjs`.

| Umgebungsvariable | Vorgabe | Bedeutung |
| --- | --- | --- |
| `PORT` | `8787` | Port |
| `HOST` | `127.0.0.1` | Adresse, nur lokal erreichbar |
| `CACHE_DIR` | `.cache/routes` | Zwischenspeicher, KI-Ergebnisse, Zugriffszahlen und Sprachanfragen, sollte Updates überdauern |
| `WIKIPEDIA_USER_AGENT` | `airport-route-cache/1.0` | Kennung bei Wikipedia, am besten mit Kontaktadresse |

Beispiel für Caddy:

```
flightglobe.example.org {
    root * /var/www/flightglobe
    handle /api/* {
        reverse_proxy 127.0.0.1:8787
    }
    handle {
        file_server
    }
}
```

Eine andere Quelle implementiert `RouteProvider` aus `src/model.ts` und wird in `src/main.ts` als `provider`
eingesetzt. API-Schlüssel gehören nicht in den Browser-Code und nicht ins Repository, sondern hinter einen eigenen Server.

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
| Übersetzte Flughafen- und Städtenamen | [Wikidata](https://www.wikidata.org) | CC0 |
| Webseiten der Flughäfen | [Wikidata](https://www.wikidata.org) | CC0 |
| Strecken (`data/routes`, Zwischenspeicher) | [Wikipedia](https://en.wikipedia.org), Artikel siehe `article` in jeder Datei | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), **nicht MIT** |
| Satellitenbilder | [EOxCloudless 2025](https://cloudless.eox.at) | CC BY-NC-SA 4.0, **nur nichtkommerziell** |
| Karten Dark, Fiord und Positron, Ortsnamen | [OpenFreeMap](https://openfreemap.org), OpenMapTiles, OpenStreetMap | Quellenangabe nötig |
| Umrisse (Rückfallebene) | [Natural Earth](https://www.naturalearthdata.com) | gemeinfrei |
