import { AI_PROVIDERS, type AiProviderId } from './aiProviders';
import { knownModels } from './aiUsage';
import type { AiAccess } from './aiResearch';
import { chooseLanguage, chosenLanguage, formatDateTime, LANGUAGE_NAMES, t } from './i18n';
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
const DEFAULTS: AiSettings = { provider: 'anthropic', keys: {}, models: {}, seconds: 45, doubleLarge: false };
/** Vorgabe bis 1.9. Sie wurde mitgespeichert und gilt deshalb nicht als eigene Wahl. */
const OLD_DEFAULT_SECONDS = 20;
const isDuration = (value: unknown) => Number.isInteger(value) && Number(value) >= MIN_SECONDS && Number(value) <= MAX_SECONDS;

function load(): AiSettings {
  try {
    const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(STORAGE_KEY) ?? 'null') as (Partial<AiSettings> & { duration?: number }) | null;
    if (stored && IDS.includes(stored.provider!)) {
      const { duration, ...settings } = stored;
      const chosen = duration ?? (settings.seconds === OLD_DEFAULT_SECONDS ? undefined : settings.seconds);
      return { ...DEFAULTS, ...settings, seconds: isDuration(chosen) ? chosen! : DEFAULTS.seconds };
    }
  } catch (error) {
    console.error(error);
  }
  return DEFAULTS;
}

/** Die Dauer steht nur im Speicher, wenn sie von der Vorgabe abweicht, dann als duration. */
function save({ seconds, ...settings }: AiSettings, permanent: boolean): void {
  const duration = seconds === DEFAULTS.seconds ? undefined : seconds;
  localStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
  (permanent ? localStorage : sessionStorage).setItem(STORAGE_KEY, JSON.stringify({ ...settings, duration }));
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
/** Auswahl für ein Modell, das nicht in der Liste steht; der Name kommt dann aus dem Textfeld darunter. */
const OTHER_MODEL = 'other';
const showModelName = (id: AiProviderId) => { field(`model-name-${id}`).closest('label')!.hidden = field(`model-${id}`).value !== OTHER_MODEL; };

for (const [value, name] of Object.entries(LANGUAGE_NAMES)) element<HTMLSelectElement>('settings-language').add(new Option(name, value));

for (const id of IDS) {
  const { label, model, keyUrl, note } = AI_PROVIDERS[id];
  const row = element<HTMLTemplateElement>('settings-provider').content.cloneNode(true) as DocumentFragment;
  const [radio, key, modelName] = row.querySelectorAll('input');
  const select = row.querySelector('select')!;
  radio.value = id;
  row.querySelector('strong')!.textContent = label;
  key.name = `key-${id}`;
  // Wer einen Schlüssel einträgt, will diesen Anbieter in der Regel auch nutzen.
  key.addEventListener('input', () => { if (key.value.trim()) radio.checked = true; });
  modelName.name = `model-name-${id}`;
  select.name = `model-${id}`;
  select.add(new Option(t('defaultModel', { model }), ''));
  for (const name of knownModels(id)) if (name !== model) select.add(new Option(name));
  select.add(new Option(t('otherModel'), OTHER_MODEL));
  select.addEventListener('change', () => {
    showModelName(id);
    if (key.value.trim()) radio.checked = true;
  });
  row.querySelector('a')!.href = keyUrl;
  row.querySelector('.source')!.prepend(`${note} `);
  element('settings-providers').append(row);
}

function fill(): void {
  const { provider, keys, models, seconds, doubleLarge } = load();
  element<HTMLSelectElement>('settings-language').value = chosenLanguage() ?? '';
  field('seconds').value = String(seconds);
  field('double-large').checked = doubleLarge;
  for (const id of IDS) {
    field(`key-${id}`).value = keys[id] ?? '';
    const model = models[id] === AI_PROVIDERS[id].model ? '' : models[id] ?? '';
    const listed = !model || knownModels(id).includes(model);
    field(`model-${id}`).value = listed ? model : OTHER_MODEL;
    field(`model-name-${id}`).value = listed ? '' : model;
    showModelName(id);
  }
  form.querySelector<HTMLInputElement>(`input[name=provider][value=${provider}]`)!.checked = true;
  remember.checked = sessionStorage.getItem(STORAGE_KEY) === null;
}

let languageChanged = () => {};
/** Meldet, dass der Nutzer eine andere Sprache gespeichert hat. */
export function onLanguageChange(listener: () => void): void {
  languageChanged = listener;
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
    const choice = field(`model-${id}`).value;
    const model = choice === OTHER_MODEL ? field(`model-name-${id}`).value.trim() : choice;
    if (/[^\x21-\x7e]/.test(key)) {
      message.textContent = t('keyInvalid', { provider: AI_PROVIDERS[id].label });
      return;
    }
    if (key) settings.keys[id] = key;
    if (model) settings.models[id] = model;
  }
  if (Object.keys(settings.keys).length && !settings.keys[settings.provider]) {
    message.textContent = t('keyMissing', { provider: AI_PROVIDERS[settings.provider].label });
    return;
  }
  try {
    save(settings, remember.checked);
    const { value } = element<HTMLSelectElement>('settings-language');
    const changed = value !== (chosenLanguage() ?? '');
    if (changed) chooseLanguage(value);
    dialog.close();
    if (changed) languageChanged();
  } catch (error) {
    console.error(error);
    message.textContent = t('storageBlocked');
  }
});
element('settings-clear').addEventListener('click', () => {
  save({ ...load(), keys: {} }, sessionStorage.getItem(STORAGE_KEY) === null);
  fill();
  message.textContent = t('keysCleared');
});
element('settings-cancel').addEventListener('click', () => dialog.close());
// Schlüssel nicht länger als nötig im Formular halten.
dialog.addEventListener('close', () => form.reset());
element('settings-version').textContent = t('version', { version: __APP_VERSION__, date: formatDateTime(__BUILD_TIME__) });
element<HTMLAnchorElement>('settings-privacy').href = t('privacyPage');
element('settings-open').addEventListener('click', () => openSettings());
