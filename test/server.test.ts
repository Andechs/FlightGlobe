import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createApi } from '../server/api.mjs';
import { createRouteStore } from '../server/routeStore.mjs';

const OLD = '2026-01-01T00:00:00.000Z';
const answer = (iata: string, retrieved = OLD) => ({ iata, retrieved, article: 'X', routes: [] });
let close = () => {};
afterEach(() => close());

async function start(load: (iata: string) => Promise<unknown>) {
  const cacheDir = await mkdtemp(join(tmpdir(), 'routes-'));
  const server = createServer(createApi(await createRouteStore(cacheDir, load as never)));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  close = () => server.close();
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/routes/`;
  return (path: string, method = 'GET') => fetch(base + path, { method });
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
