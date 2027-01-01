import { t } from './i18n';

/** Gesetzt, sobald der Nutzer das Kontextmenü kennt oder den Hinweis nicht mehr sehen will. */
const STORAGE_KEY = 'flightglobe.menuTip';
/** Ab diesem Linksklick auf einen Flughafen erscheint der Hinweis. */
const CLICKS = 2;

const tip = document.getElementById('menu-tip')!;
const never = document.getElementById('menu-tip-never') as HTMLInputElement;
let clicks = 0;
let touch = false;
document.addEventListener('pointerdown', (event) => { touch = event.pointerType === 'touch'; }, { capture: true });

function isDone(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false; // Speicher gesperrt
  }
}

function setDone(done: boolean): void {
  try {
    if (done) localStorage.setItem(STORAGE_KEY, 'done');
    else localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error(error);
  }
}

/** Langes Drücken öffnet das Menü unter Android, aber nicht auf iPhone und iPad; ein iPad meldet sich als Mac. */
const hasMenu = () => !touch || !/iPhone|iPad|Macintosh/.test(navigator.userAgent);

/** Zählt Linksklicks auf Flughäfen und zeigt den Hinweis höchstens einmal je Besuch. */
export function airportClicked(): void {
  if (++clicks < CLICKS || !hasMenu() || isDone()) return;
  clicks = -Infinity;
  document.getElementById('menu-tip-text')!.textContent = `${t(touch ? 'tipTouch' : 'tipMouse')} ${t('tipMenu')}`;
  tip.hidden = false;
}

/** Wer das Menü geöffnet hat, braucht den Hinweis nicht mehr. */
export function menuOpened(): void {
  tip.hidden = true;
  clicks = -Infinity;
  setDone(true);
}

never.addEventListener('change', () => setDone(never.checked));
document.getElementById('menu-tip-close')!.addEventListener('click', () => { tip.hidden = true; });
