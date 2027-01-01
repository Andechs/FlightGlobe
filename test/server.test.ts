import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createApi } from '../server/api.mjs';
import { isRecent } from '../server/recent.mjs';
import { createResearchStore } from '../server/researchStore.mjs';
import { createRouteStore } from '../server/routeStore.mjs';
import { createTranslationStore } from '../server/translationStore.mjs';
import { createUsageStore } from '../server/usageStore.mjs';

const OLD = '2026-01-01T00:00:00.000Z';
const answer = (iata: string, retrieved = OLD) => ({ iata, retrieved, article: 'X', routes: [] });
let close = () => {};
afterEach(() => close());

async function start(load: (iata: string) => Promise<unknown>, options?: { maxPerHour: number }) {
  const cacheDir = await mkdtemp(join(tmpdir(), 'routes-'));
  const server = createServer(createApi(await createRouteStore(cacheDir, load as never), await createResearchStore(join(cacheDir, 'research'), options), await createUsageStore(cacheDir), await createTranslationStore(join(cacheDir, 'translations'))));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  close = () => server.close();
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/routes/`;
  return (path: string, method = 'GET', body?: unknown, headers = {}) =>
    fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

it('liest einen Flughafen nur einmal ein, auch bei gleichzeitigen Klicks', async () => {
  const load = vi.fn(async (iata: string) => answer(iata));
  const call = await start(load);
  await Promise.all([call('DTM'), call('DTM')]);
  expect(await (await call('DTM')).json()).toEqual(answer('DTM'));
  expect(load).toHaveBeenCalledTimes(1);
});

it('liest auf Wunsch neu ein, aber nicht mehrmals kurz hintereinander', async () => {
  const load = vi.fn(async (iata: string) => answer(iata));
  const call = await start(load);
  await call('DTM');
  load.mockImplementation(async (iata) => answer(iata, new Date().toISOString()));
  await call('DTM/refresh', 'POST');
  await call('DTM/refresh', 'POST');
  expect(load).toHaveBeenCalledTimes(2);
});

it('behält den alten Stand, wenn das Neueinlesen scheitert', async () => {
  const load = vi.fn(async (iata: string) => answer(iata));
  const call = await start(load);
  await call('DTM');
  load.mockRejectedValue(new Error('offline'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect((await call('DTM/refresh', 'POST')).status).toBe(502);
  expect((await call('DTM')).status).toBe(200);
});

it('liefert die größten Flughäfen ohne Abfrage und weist Unbekanntes ab', async () => {
  const load = vi.fn();
  const call = await start(load);
  expect((await (await call('FRA')).json()).routes.length).toBeGreaterThan(200);
  expect((await call('QQQ')).status).toBe(404);
  expect((await call('..%2Fx')).status).toBe(404);
  expect((await call('FRA/refresh')).status).toBe(405);
  expect(load).not.toHaveBeenCalled();
});

const result = (count: number, complete = true) => ({
  provider: 'anthropic', model: 'claude-haiku-5-5', complete, sources: ['https://www.dortmund-airport.de'],
  routes: ['PMI', 'AYT', 'KTW'].slice(0, count).map((to) => ({ to, airlines: [{ name: 'Wizz Air', seasonal: false }] })),
});

it('speichert KI-Ergebnisse mit Modell und Datum, aber keine fremden Felder', async () => {
  const call = await start(vi.fn());
  expect(await (await call('../research/DTM')).json()).toBeNull();
  const answer = await call('../research/DTM', 'PUT', { ...result(2), key: 'geheim', retrieved: OLD });
  const stored = await (await call('../research/DTM')).json();
  expect(await answer.json()).toEqual(stored);
  expect(stored).toEqual({ iata: 'DTM', retrieved: expect.any(String), ...result(2) });
  expect(Date.now() - Date.parse(stored.retrieved)).toBeLessThan(10_000);
});

it('verdrängt ein umfangreicheres Ergebnis nicht durch einen abgebrochenen Lauf', async () => {
  const call = await start(vi.fn());
  await call('../research/DTM', 'PUT', result(3));
  expect((await (await call('../research/DTM', 'PUT', result(1, false))).json()).routes).toHaveLength(3);
  expect((await (await call('../research/DTM', 'PUT', result(2))).json()).routes).toHaveLength(2);
});

it('weist ungültige, fremde und zu viele KI-Ergebnisse ab', async () => {
  const call = await start(vi.fn(), { maxPerHour: 1 });
  const status = async (body: unknown, headers = {}) => (await call('../research/DTM', 'PUT', body, headers)).status;
  const [route] = result(1).routes;
  for (const wrong of [
    null, { ...result(1), provider: 'google' }, { ...result(1), model: '<b>' }, { ...result(1), routes: [] },
    { ...result(1), routes: [{ ...route, to: 'DTM' }] }, { ...result(1), routes: [route, route] },
    { ...result(1), routes: [{ to: 'PMI', airlines: [{ name: '', seasonal: false }] }] },
    { ...result(1), sources: ['javascript:alert(1)'] }, 'x'.repeat(300_000),
  ]) expect(await status(wrong)).toBe(400);
  expect(await status(result(1), { 'Sec-Fetch-Site': 'cross-site' })).toBe(403);
  expect(await status(result(1))).toBe(200);
  expect(await status(result(2))).toBe(429);
  expect((await call('../research/QQQ', 'PUT', result(1))).status).toBe(404);
  expect((await call('../research/DTM/refresh', 'POST')).status).toBe(404);
});

it('erkennt Recherchen, die weniger als drei Monate zurückliegen', () => {
  expect(isRecent('2026-10-02T10:00:00Z', new Date('2027-01-01T12:00:00Z'))).toBe(true);
  expect(isRecent('2026-09-30T10:00:00Z', new Date('2027-01-01T12:00:00Z'))).toBe(false);
});

it('zählt Aufrufe und Klicks, aber keine fremden oder unbekannten', async () => {
  const call = await start(vi.fn());
  await Promise.all([call('../usage', 'POST'), call('../usage', 'POST'), call('../usage/FRA', 'POST')]);
  expect((await call('../usage', 'POST', undefined, { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
  expect((await call('../usage/QQQ', 'POST')).status).toBe(404);
  expect((await call('../usage', 'PUT')).status).toBe(405);
  const usage = await (await call('../usage')).json();
  expect(usage).toMatchObject({ total: 2, airports: [{ iata: 'FRA', count: 1 }] });
  expect(usage.days).toHaveLength(30);
  expect(usage.days.at(-1).visits).toBe(2);
});

it('behält die Zahlen nach einem Neustart und zeigt nur die letzten 30 Tage in deutscher Zeit', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'usage-'));
  const at = (iso: string) => createUsageStore(dir, () => new Date(iso));
  const first = await at('2026-12-31T23:30:00Z');
  await Promise.all([first.countVisit(), first.countVisit(), first.countAirport('DTM')]);
  const later = await at('2027-01-30T12:00:00Z');
  expect(later.summary().days[0]).toEqual({ day: '2027-01-01', visits: 2 });
  await later.countAirport('FRA');
  const last = await at('2027-01-31T12:00:00Z');
  await last.countVisit();
  expect(last.summary()).toMatchObject({ since: '2027-01-01', total: 3, airports: [{ iata: 'FRA', count: 1 }] });
  expect(last.summary().days.reduce((sum, d) => sum + d.visits, 0)).toBe(1);
});

it('zählt Sprachanfragen nur für Sprachen aus der Liste', async () => {
  const call = await start(vi.fn());
  expect((await call('../translations/it', 'POST')).status).toBe(200);
  for (const code of ['de', 'en', 'es', 'fr', 'qq']) expect((await call(`../translations/${code}`, 'POST')).status).toBe(404);
  expect((await call('../translations/it')).status).toBe(405);
  expect((await call('../translations/it', 'POST', undefined, { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
});

it('speichert je Sprache nur Anzahl und letzten Zeitpunkt, auch über einen Neustart hinweg', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'translations-'));
  const at = (iso: string) => createTranslationStore(dir, () => new Date(iso));
  const first = await at('2027-01-01T12:00:00Z');
  await Promise.all([first.add('it'), first.add('it'), first.add('pl')]);
  await (await at('2027-01-02T12:00:00Z')).add('it');
  expect(JSON.parse(await readFile(join(dir, 'requests.json'), 'utf8'))).toEqual({
    it: { count: 3, last: '2027-01-02T12:00:00.000Z' }, pl: { count: 1, last: '2027-01-01T12:00:00.000Z' },
  });
});
