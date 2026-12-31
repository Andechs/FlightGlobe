/** Verkehrsflughafen aus public/data/airports.json. */
export interface Airport {
  iata: string;
  name: string;
  city: string;
  /** ISO-3166-Ländercode, z. B. "DE". */
  country: string;
  lon: number;
  lat: number;
  /** 3 = groß, 2 = mittel, 1 = klein. */
  size: 1 | 2 | 3;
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
