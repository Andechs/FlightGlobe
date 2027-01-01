import { describe, expect, it } from 'vitest';
import airportList from '../public/data/airports.json';
import type { Airport } from '../src/model';
import { airportTiers, visibleTier, isLarge } from '../src/tiers';

const tiers = airportTiers(airportList as Airport[]);

describe('airportTiers', () => {
  it('führt genau 30 Flughäfen in der höchsten Stufe, darunter FRA, nicht MUC', () => {
    expect([...tiers.values()].filter((t) => t === 1)).toHaveLength(30);
    expect(tiers.get('FRA')).toBe(1);
    expect(tiers.get('MUC')).toBe(2);
  });

  it('trennt Köln, Dortmund und Kassel', () => {
    expect([tiers.get('CGN'), tiers.get('DTM'), tiers.get('KSF')]).toEqual([2, 3, 4]);
  });
});

it('schaltet an den Werten der Maßstabsleiste um', () => {
  expect([2500, 1000, 999, 500, 300, 299, 200, 199, 100].map(visibleTier)).toEqual([1, 1, 2, 2, 2, 3, 3, 4, 4]);
});

it('zählt Flughäfen ab 5 Millionen Passagieren als groß', () => {
  const airport = { iata: 'AAA', name: '', city: '', country: 'DE', lon: 0, lat: 0, size: 3 as const };
  expect([5_000_000, 4_999_999, undefined].map((pax) => isLarge({ ...airport, pax }))).toEqual([true, false, false]);
});
