import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createApi } from '../server/api.mjs';
import { createResearch } from '../server/research.mjs';
import { createRouteStore } from '../server/routeStore.mjs';

const OLD = '2026-01-01T00:00:00.000Z';
const answer = (iata: string, retrieved = OLD) => ({ iata, retrieved, article: 'X', routes: [] });
let close = () => {};
afterEach(() => close());

async function start(load: (iata: string) => Promise<unknown>, research?: ReturnType<typeof createResearch>) {
  const cacheDir = await mkdtemp(join(tmpdir(), 'routes-'));
  const server = createServer(createApi(await createRouteStore(cacheDir, load as never), research));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  close = () => server.close();
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/routes/`;
  return (path: string, method = 'GET', signal?: AbortSignal) => fetch(base + path, { method, signal });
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

const route = (to: string) => ({ to, airlines: [{ name: 'Condor', seasonal: false }] });
const events = async (response: Response) =>
  (await response.text()).trim().split('\n\n').map((block) => JSON.parse(block.slice(6)));

it('meldet Funde der Recherche und wiederholt sie kurz darauf ohne neue Suche', async () => {
  const source = vi.fn(async function* () { yield route('PMI'); yield route('AYT'); });
  const call = await start(vi.fn(), createResearch(source));
  const expected = [{ route: route('PMI') }, { route: route('AYT') }, { end: 'done' }];
  expect(await events(await call('DTM/research', 'POST'))).toEqual(expected);
  expect(await events(await call('DTM/research', 'POST'))).toEqual(expected);
  expect(source).toHaveBeenCalledTimes(1);
});

/** Liefert ein Ziel und sucht dann endlos, bis sie abgebrochen wird. */
function endlessSource() {
  let aborted = () => {};
  const stopped = new Promise<void>((resolve) => { aborted = resolve; });
  const source = async function* (_: string, signal: AbortSignal) {
    yield route('PMI');
    await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
    aborted();
  };
  return { source, stopped };
}

it('schickt Funde sofort und bricht die Recherche nach der Höchstdauer ab', async () => {
  const { source, stopped } = endlessSource();
  const call = await start(vi.fn(), createResearch(source, { timeLimit: 300 }));
  const reader = (await call('DTM/research', 'POST')).body!.getReader();
  const read = async () => new TextDecoder().decode((await reader.read()).value);
  const begin = performance.now();
  expect(await read()).toContain('PMI');
  expect(performance.now() - begin).toBeLessThan(200);
  expect(await read()).toContain('timeout');
  await stopped;
});

it('beendet die Recherche, wenn niemand mehr zuhört', async () => {
  const { source, stopped } = endlessSource();
  const call = await start(vi.fn(), createResearch(source));
  const controller = new AbortController();
  const response = await call('DTM/research', 'POST', controller.signal);
  await response.body!.getReader().read();
  controller.abort();
  await stopped;
});

it('bietet die Recherche nur mit eingerichteter Quelle an', async () => {
  const call = await start(vi.fn());
  expect(await (await call('../features')).json()).toEqual({ research: false });
  expect((await call('DTM/research', 'POST')).status).toBe(404);
});
