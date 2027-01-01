import { AI_PROVIDERS, type AiProviderId } from './aiProviders';
import type { AiAccess } from './aiResearch';
import type { Airport } from './model';
import { isLarge } from './tiers';

/** Eigener Name, weil sich alle Seiten unter derselben Adresse den Browser-Speicher teilen. */
const STORAGE_KEY = 'flightglobe.ai';
const IDS = Object.keys(AI_PROVIDERS) as AiProviderId[];

interface AiSettings {
  provider: AiProviderId;
  keys: Partial<Record<AiProviderId, string>>;
  /** Nur Abweichungen von der Vorgabe. */
  models: Partial<Record<AiProviderId, string>>;
  /** Höchstdauer einer Recherche. */
  seconds: number;
  /** Für große Flughäfen doppelt so lange suchen. */
  doubleLarge: boolean;
}

const MIN_SECONDS = 10;
const MAX_SECONDS = 60;
const DEFAULTS: AiSettings = { provider: 'anthropic', keys: {}, models: {}, seconds: 20, doubleLarge: false };
const isDuration = (value: unknown) => Number.isInteger(value) && Number(value) >= MIN_SECONDS && Number(value) <= MAX_SECONDS;

function load(): AiSettings {
  try {
    const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<AiSettings> | null;
    if (stored && IDS.includes(stored.provider!)) {
      return { ...DEFAULTS, ...stored, seconds: isDuration(stored.seconds) ? stored.seconds! : DEFAULTS.seconds };
    }
  } catch (error) {
    console.error(error);
  }
  return DEFAULTS;
}

function save(settings: AiSettings, permanent: boolean): void {
  localStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
  (permanent ? localStorage : sessionStorage).setItem(STORAGE_KEY, JSON.stringify(settings));
}

/** Höchstdauer der Recherche für diesen Flughafen. */
export function researchSeconds(airport: Airport): number {
  const { seconds, doubleLarge } = load();
  return doubleLarge && isLarge(airport) ? Math.min(MAX_SECONDS, seconds * 2) : seconds;
}

/** Zugang zum gewählten KI-Anbieter; undefined, solange dafür kein Schlüssel hinterlegt ist. */
export function aiAccess(): AiAccess | undefined {
  const { provider, keys, models } = load();
  const key = keys[provider];
  return key ? { provider, key, model: models[provider] || AI_PROVIDERS[provider].model } : undefined;
}

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dialog = element<HTMLDialogElement>('settings');
const form = element<HTMLFormElement>('settings-form');
const message = element('settings-message');
const remember = element<HTMLInputElement>('settings-remember');
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;

for (const id of IDS) {
  const { label, model, keyUrl, note } = AI_PROVIDERS[id];
  const row = element<HTMLTemplateElement>('settings-provider').content.cloneNode(true) as DocumentFragment;
  const [radio, key, modelInput] = row.querySelectorAll('input');
  radio.value = id;
  row.querySelector('strong')!.textContent = label;
  key.name = `key-${id}`;
  // Wer einen Schlüssel einträgt, will diesen Anbieter in der Regel auch nutzen.
  key.addEventListener('input', () => { if (key.value.trim()) radio.checked = true; });
  modelInput.name = `model-${id}`;
  modelInput.placeholder = model;
  row.querySelector('a')!.href = keyUrl;
  row.querySelector('.source')!.prepend(`${note} `);
  element('settings-providers').append(row);
}

function fill(): void {
  const { provider, keys, models, seconds, doubleLarge } = load();
  field('seconds').value = String(seconds);
  field('double-large').checked = doubleLarge;
  for (const id of IDS) {
    field(`key-${id}`).value = keys[id] ?? '';
    field(`model-${id}`).value = models[id] ?? '';
  }
  form.querySelector<HTMLInputElement>(`input[name=provider][value=${provider}]`)!.checked = true;
  remember.checked = sessionStorage.getItem(STORAGE_KEY) === null;
}

export function openSettings(hint = ''): void {
  fill();
  message.textContent = hint;
  dialog.showModal();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  // Den Bereich von 10 bis 60 prüft schon das Formularfeld.
  const settings: AiSettings = {
    provider: new FormData(form).get('provider') as AiProviderId, keys: {}, models: {},
    seconds: field('seconds').valueAsNumber, doubleLarge: field('double-large').checked,
  };
  for (const id of IDS) {
    const key = field(`key-${id}`).value.trim();
    const model = field(`model-${id}`).value.trim();
    if (/[^\x21-\x7e]/.test(key)) {
      message.textContent = `Der Schlüssel für ${AI_PROVIDERS[id].label} enthält ungültige Zeichen.`;
      return;
    }
    if (key) settings.keys[id] = key;
    if (model) settings.models[id] = model;
  }
  if (Object.keys(settings.keys).length && !settings.keys[settings.provider]) {
    message.textContent = `Für ${AI_PROVIDERS[settings.provider].label} fehlt der Schlüssel. Trage ihn ein oder wähle einen anderen Anbieter.`;
    return;
  }
  try {
    save(settings, remember.checked);
    dialog.close();
  } catch (error) {
    console.error(error);
    message.textContent = 'Der Browser lässt das Speichern nicht zu.';
  }
});
element('settings-clear').addEventListener('click', () => {
  save({ ...load(), keys: {} }, sessionStorage.getItem(STORAGE_KEY) === null);
  fill();
  message.textContent = 'Alle Schlüssel sind aus diesem Browser gelöscht.';
});
element('settings-cancel').addEventListener('click', () => dialog.close());
// Schlüssel nicht länger als nötig im Formular halten.
dialog.addEventListener('close', () => form.reset());
element('settings-version').textContent = `FlightGlobe ${__APP_VERSION__}, zuletzt bereitgestellt am `
  + new Date(__BUILD_TIME__).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
element('settings-host').textContent = location.host;
element('settings-open').addEventListener('click', () => openSettings());
