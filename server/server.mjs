// Serverdienst für die Strecken. Die Web-App selbst liefert der Webserver aus dist/ aus.
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createApi } from './api.mjs';
import { createResearchStore } from './researchStore.mjs';
import { createRouteStore } from './routeStore.mjs';
import { createTranslationStore } from './translationStore.mjs';
import { createUsageStore } from './usageStore.mjs';

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
const cacheDir = process.env.CACHE_DIR || '.cache/routes';

const server = createServer(createApi(
  await createRouteStore(cacheDir), await createResearchStore(join(cacheDir, 'research')), await createUsageStore(join(cacheDir, 'usage')),
  await createTranslationStore(join(cacheDir, 'translations')),
));
server.listen(port, host, () => console.log(`FlightGlobe-Dienst auf http://${host}:${port}, Zwischenspeicher in ${cacheDir}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(); server.closeAllConnections(); process.exit(0); });
