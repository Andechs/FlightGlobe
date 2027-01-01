import type { Map as MapLibreMap, Point } from 'maplibre-gl';

const HOLD_MS = 500;
/** So weit darf der Finger dabei verrutschen. */
const TOLERANCE = 10;

/** Meldet langes Drücken mit einem Finger. Safari auf iPhone und iPad löst dafür kein contextmenu aus. */
export function onLongPress(map: MapLibreMap, listener: (point: Point) => boolean): void {
  let timer = 0;
  let start: Point | undefined;
  let point: Point;
  let pressed = false;

  const cancel = () => clearTimeout(timer);
  map.on('touchstart', (event) => {
    cancel();
    if (event.originalEvent.touches.length !== 1) return;
    start = point = event.point;
    timer = window.setTimeout(() => {
      pressed = listener(point);
      // Sonst verschiebt ein zitternder Finger die Karte und schließt damit das Menü.
      if (pressed) map.dragPan.disable();
    }, HOLD_MS);
  });
  map.on('touchmove', (event) => {
    point = event.point;
    if (!start || start.dist(point) > TOLERANCE) cancel();
  });
  const end = (event: { originalEvent: TouchEvent }) => {
    cancel();
    if (!pressed) return;
    pressed = false;
    map.dragPan.enable();
    // Aus dem Loslassen soll kein Klick auf den Flughafen werden.
    if (event.originalEvent.cancelable) event.originalEvent.preventDefault();
  };
  map.on('touchend', end);
  map.on('touchcancel', end);
}
