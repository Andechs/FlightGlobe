import type { Airport } from './model';

/**
 * 1 = die 30 größten der Welt, 2 = größere, 3 = etwa wie Dortmund, 4 = alle übrigen.
 * Eine Stufe schließt die niedrigeren mit ein.
 */
export type Tier = 1 | 2 | 3 | 4;

const TOP_COUNT = 30;
const LARGE_PASSENGERS = 5_000_000;
const MEDIUM_PASSENGERS = 1_000_000;

/** Großer Flughafen: dieselbe Grenze wie für den Maßstab 500 km. */
export const isLarge = ({ pax }: Airport) => pax !== undefined && pax >= LARGE_PASSENGERS;

/** Stuft Flughäfen nach ihren jährlichen Passagieren ein. */
export function airportTiers(airports: Iterable<Airport>): Map<string, Tier> {
  const sorted = [...airports].sort((a, b) => (b.pax ?? 0) - (a.pax ?? 0));
  return new Map(
    sorted.map((airport, index): [string, Tier] => {
      const { iata, pax, size } = airport;
      // Ohne Passagierzahl entscheidet die grobe Einstufung von OurAirports.
      if (pax === undefined) return [iata, size === 3 ? 3 : 4];
      if (index < TOP_COUNT) return [iata, 1];
      return [iata, pax >= LARGE_PASSENGERS ? 2 : pax >= MEDIUM_PASSENGERS ? 3 : 4];
    }),
  );
}

/**
 * Kleinste noch sichtbare Stufe. scaleKm ist die Strecke, die 100 Pixel in der Bildmitte
 * abdecken. Die Maßstabsleiste rundet sie auf 1, 2, 3, 5 oder 10 ab: Ab 1000 km zeigt sie
 * "1000 km", von 500 bis unter 1000 "500 km", von 200 bis unter 300 "200 km".
 */
export function visibleTier(scaleKm: number): Tier {
  if (scaleKm >= 1000) return 1;
  if (scaleKm >= 300) return 2;
  if (scaleKm >= 100) return 3;
  return 4;
}
