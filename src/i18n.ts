import de from './i18n/de.json';
import en from './i18n/en.json';
import es from './i18n/es.json';
import fr from './i18n/fr.json';

/** Eine weitere Sprache braucht ihre Textdatei hier, eine Namensdatei (scripts/build-names.mjs) und ihren Eintrag in LOCALES und LANGUAGE_NAMES.
 * Aus server/languages.mjs muss sie dann heraus. */
const TEXTS = { de, en, es, fr } satisfies Record<string, Record<TextKey, string>>;
/** Zahlen- und Datumsformat, falls der Browser keine Region nennt. */
const LOCALES: Record<Language, string> = { de: 'de-DE', en: 'en-GB', es: 'es-ES', fr: 'fr-FR' };
export const LANGUAGE_NAMES: Record<Language, string> = { de: 'Deutsch', en: 'English', es: 'Español', fr: 'Français' };

export type Language = keyof typeof TEXTS;
export type TextKey = keyof typeof de;

const STORAGE_KEY = 'flightglobe.language';
const isLanguage = (value: string | null | undefined): value is Language => !!value && Object.hasOwn(TEXTS, value);

/** In den Einstellungen gewählte Sprache; undefined = wie im Browser. */
export function chosenLanguage(): Language | undefined {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isLanguage(stored) ? stored : undefined;
  } catch {
    return undefined; // Speicher gesperrt
  }
}

export function chooseLanguage(value: string): void {
  if (isLanguage(value)) localStorage.setItem(STORAGE_KEY, value);
  else localStorage.removeItem(STORAGE_KEY);
}

/** Die erste unterstützte Sprache des Browsers, sonst Englisch. */
export function detectLanguage(preferred: readonly string[]): Language {
  return preferred.map((tag) => tag.toLowerCase().split('-')[0]).find(isLanguage) ?? 'en';
}

const browserLanguages = navigator.languages ?? [navigator.language];
export const language: Language = chosenLanguage() ?? detectLanguage(browserLanguages);
export const locale = browserLanguages.find((tag) => tag.toLowerCase().startsWith(`${language}-`)) ?? LOCALES[language];

/** Text in der aktuellen Sprache; {name} wird durch values.name ersetzt, Zahlen werden passend geschrieben. */
export function t(key: TextKey, values: Record<string, string | number> = {}): string {
  return TEXTS[language][key].replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name];
    return typeof value === 'number' ? value.toLocaleString(locale) : value;
  });
}

/** Wie t, aber mit eigenem Text für genau 1. */
export function tCount<K extends 'repeatFound' | 'destinations' | 'visits'>(key: K, count: number): string {
  return count === 1 ? t(`${key}One`) : t(key, { count });
}

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString(locale, { dateStyle: 'medium' });
export const formatDateTime = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

/** Füllt die festen Texte: data-i18n setzt den Inhalt, data-i18n-label Beschriftung und Kurzhinweis. */
export function translatePage(): void {
  document.documentElement.lang = language;
  const apply = (root: ParentNode) => {
    for (const node of root.querySelectorAll<HTMLElement>('[data-i18n]')) node.textContent = t(node.dataset.i18n as TextKey, { host: location.host });
    for (const node of root.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
      const label = t(node.dataset.i18nLabel as TextKey);
      node.setAttribute('aria-label', label);
      if (node instanceof HTMLButtonElement) node.title = label;
    }
    for (const template of root.querySelectorAll('template')) apply(template.content);
  };
  apply(document);
}
