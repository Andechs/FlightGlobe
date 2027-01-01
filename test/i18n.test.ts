import { expect, it } from 'vitest';
import { detectLanguage, t, tCount } from '../src/i18n';
import de from '../src/i18n/de.json';
import en from '../src/i18n/en.json';

const placeholders = (texts: Record<string, string>) =>
  Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, (text.match(/\{\w+\}/g) ?? []).sort()]));

it('hat in beiden Sprachen dieselben Texte und Platzhalter', () => {
  expect(placeholders(en)).toEqual(placeholders(de));
  expect([...Object.values(de), ...Object.values(en)].every((text) => text.trim() !== '')).toBe(true);
});

it('nimmt die erste unterstützte Browsersprache, sonst Englisch', () => {
  expect(detectLanguage(['de-AT', 'en'])).toBe('de');
  expect(detectLanguage(['fr-FR', 'de'])).toBe('de');
  expect(detectLanguage(['fr-FR', 'es'])).toBe('en');
  expect(detectLanguage([])).toBe('en');
});

it('setzt Werte ein und unterscheidet Einzahl und Mehrzahl', () => {
  expect(t('providerError', { detail: '{x}' })).toContain('{x}');
  expect(tCount('destinations', 1)).not.toBe(tCount('destinations', 2));
});
