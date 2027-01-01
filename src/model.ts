/** Verkehrsflughafen aus public/data/airports.json. */
export interface Airport {
  iata: string;
  name: string;
  city: string;
  /** Namen in der Sprache des Nutzers, sofern sie abweichen. */
  localName?: string;
  localCity?: string;
  /** ISO-3166-Ländercode, z. B. "DE". */
  country: string;
  lon: number;
  lat: number;
  /** Einstufung von OurAirports: 3 = groß, 2 = mittel, 1 = klein. Kassel zählt dort schon als groß. */
  size: 1 | 2 | 3;
  /** Passagiere im Jahr paxYear; fehlt, wenn keine Zahl bekannt ist. */
  pax?: number;
  paxYear?: number;
  /** Eigene Webseite des Flughafens laut Wikidata. */
  website?: string;
}

/** Airline auf einer Strecke. */
export interface RouteAirline {
  name: string;
  /** true, wenn sie die Strecke nur in der Saison oder als Charter fliegt. */
  seasonal: boolean;
}

/** Direktverbindung zwischen zwei Flughäfen (IATA-Codes). */
export interface Route {
  from: string;
  to: string;
  airlines: RouteAirline[];
}

/** Herkunft der Strecken eines Flughafens, für die Quellenangabe. */
export interface RouteSource {
  label: string;
  url: string;
  /** Zeitpunkt des Einlesens, lesbar formatiert. */
  retrieved: string;
}

/** Austauschbare Streckenquelle. Eine Flugdaten-API implementiert dieselbe Schnittstelle. */
export interface RouteProvider {
  /** Direktverbindungen ab einem Flughafen; leer, wenn keine bekannt sind. refresh umgeht den Zwischenspeicher. */
  routesFrom(iata: string, refresh?: boolean): Promise<{ routes: Route[]; source?: RouteSource }>;
}
