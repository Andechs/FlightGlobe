import { expect, it } from 'vitest';
import { REQUESTABLE_LANGUAGES } from '../server/languages.mjs';
import { detectLanguage, LANGUAGE_NAMES, t, tCount } from '../src/i18n';
import de from '../src/i18n/de.json';
import en from '../src/i18n/en.json';
import es from '../src/i18n/es.json';
import fr from '../src/i18n/fr.json';

const placeholders = (texts: Record<string, string>) =>
  Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, (text.match(/\{\w+\}/g) ?? []).sort()]));

it.each(Object.entries({ en, es, fr }))('hat in %s dieselben Texte und Platzhalter wie auf Deutsch', (_, texts) => {
  expect(placeholders(texts)).toEqual(placeholders(de));
  expect(Object.values(texts).every((text) => text.trim() !== '')).toBe(true);
});

it('bietet nur gültige Sprachen zur Anfrage an, die es noch nicht gibt', () => {
  expect(REQUESTABLE_LANGUAGES.filter((code) => code in LANGUAGE_NAMES)).toEqual([]);
  const names = new Intl.DisplayNames('de', { type: 'language', fallback: 'none' });
  expect(REQUESTABLE_LANGUAGES.filter((code) => !names.of(code))).toEqual([]);
});

it('nimmt die erste unterstützte Browsersprache, sonst Englisch', () => {
  expect(detectLanguage(['de-AT', 'en'])).toBe('de');
  expect(detectLanguage(['it-IT', 'fr-CA', 'de'])).toBe('fr');
  expect(detectLanguage(['it-IT', 'pl'])).toBe('en');
  expect(detectLanguage([])).toBe('en');
});

it('setzt Werte ein und unterscheidet Einzahl und Mehrzahl', () => {
  expect(t('providerError', { detail: '{x}' })).toContain('{x}');
  expect(tCount('destinations', 1)).not.toBe(tCount('destinations', 2));
});
