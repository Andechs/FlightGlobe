import type { Route, RouteProvider } from './model';

// Frei zusammengestellte Beispiele, kein Flugplan. Dienen nur der Darstellung,
// bis eine echte Datenquelle angebunden ist.
const ROUTES: [from: string, to: string, operating: string, ...marketing: string[]][] = [
  ['FRA', 'JFK', 'LH', 'UA'],
  ['FRA', 'SIN', 'LH', 'SQ'],
  ['FRA', 'GRU', 'LH'],
  ['FRA', 'JNB', 'LH', 'SA'],
  ['FRA', 'HND', 'LH', 'NH'],
  ['FRA', 'LHR', 'LH'],
  ['MUC', 'LAX', 'LH', 'UA'],
  ['MUC', 'DEL', 'LH', 'AI'],
  ['MUC', 'HAM', 'LH'],
  ['DUS', 'PMI', 'EW', 'LH'],
  ['CGN', 'VIE', 'EW', 'LH', 'OS'],
  ['HAM', 'ZRH', 'EW', 'LH', 'LX'],
  ['BER', 'CGN', 'EW', 'LH'],
  ['LHR', 'JFK', 'BA', 'AA'],
  ['LHR', 'CPT', 'BA'],
  ['CDG', 'YUL', 'AF', 'DL'],
  ['AMS', 'CUR', 'KL'],
  ['DXB', 'SYD', 'EK', 'QF'],
  ['DXB', 'FRA', 'EK'],
  ['SIN', 'SYD', 'SQ'],
  ['HND', 'SFO', 'NH', 'UA'],
  ['SYD', 'LAX', 'QF', 'AA'],
  ['AKL', 'SCL', 'LA', 'QF'],
  ['ATL', 'BOG', 'DL'],
  ['KEF', 'BOS', 'FI'],
];

export const sampleRoutes: RouteProvider = {
  label: 'Beispielstrecken, kein echter Flugplan',
  sample: true,
  async loadRoutes(): Promise<Route[]> {
    return ROUTES.map(([from, to, operating, ...marketing]) => ({ from, to, operating, marketing }));
  },
};
