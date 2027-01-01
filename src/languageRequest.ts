import { REQUESTABLE_LANGUAGES } from '../server/languages.mjs';
import { language, t } from './i18n';

/** In diesem Browser schon angefragte Sprachen; sie stehen nicht mehr zur Auswahl. */
const STORAGE_KEY = 'flightglobe.requestedLanguages';

function requested(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored : [];
  } catch {
    return []; // Speicher gesperrt oder Inhalt beschädigt
  }
}

function remember(code: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...requested(), code]));
  } catch (error) {
    console.error(error);
  }
}

const select = document.getElementById('request-language') as HTMLSelectElement;
const button = document.getElementById('request-send') as HTMLButtonElement;
const message = document.getElementById('request-message')!;

const nameIn = (code: string, display: string) => new Intl.DisplayNames(display, { type: 'language' }).of(code) ?? code;
const done = requested();
const names = new Map(REQUESTABLE_LANGUAGES.filter((code) => !done.includes(code)).map((code) => [code, nameIn(code, language)]));
for (const [code, name] of [...names].sort(([, a], [, b]) => a.localeCompare(b, language))) {
  const own = nameIn(code, code);
  select.add(new Option(own === name ? name : `${name} (${own})`, code));
}

select.addEventListener('change', () => { button.disabled = !select.value; });
button.addEventListener('click', async () => {
  const code = select.value;
  button.disabled = true;
  message.textContent = '';
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}api/translations/${code}`, { method: 'POST' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    remember(code);
    select.querySelector(`option[value="${code}"]`)?.remove();
    select.value = '';
    message.textContent = t('requestSent', { language: names.get(code)! });
  } catch (error) {
    console.error(error);
    message.textContent = t('requestFailed');
  }
  button.disabled = !select.value;
});
