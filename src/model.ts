/** Verkehrsflughafen aus public/data/airports.json. */
export interface Airport {
  iata: string;
  name: string;
  city: string;
  /** ISO-3166-Ländercode, z. B. "DE". */
  country: string;
  lon: number;
  lat: number;
  /** Einstufung von OurAirports: 3 = groß, 2 = mittel, 1 = klein. Kassel zählt dort schon als groß. */
  size: 1 | 2 | 3;
  /** Passagiere im Jahr paxYear; fehlt, wenn keine Zahl bekannt ist. */
  pax?: number;
  paxYear?: number;
}

/** Verbindung zwischen zwei Flughäfen; Flughäfen und Airlines als IATA-Codes. */
export interface Route {
  from: string;
  to: string;
  /** Airline, die den Flug tatsächlich durchführt. */
  operating: string;
  /** Airlines, die den Flug unter eigener Nummer verkaufen (Codeshare). */
  marketing: string[];
}

/** Austauschbare Streckenquelle. Eine echte API implementiert dieselbe Schnittstelle. */
export interface RouteProvider {
  /** Wird in der Oberfläche angezeigt. */
  label: string;
  /** true, wenn die Strecken nur Beispiele sind. */
  sample: boolean;
  loadRoutes(): Promise<Route[]>;
}
