import { defineConfig, type Connect, type Plugin } from 'vite';
import { createApi } from './server/api.mjs';
import { createResearchStore } from './server/researchStore.mjs';
import { createRouteStore } from './server/routeStore.mjs';

/** Bindet den Streckendienst in "npm run dev" und "npm run preview" ein; auf dem Server läuft er eigenständig. */
function routeService(): Plugin {
  const attach = async (middlewares: Connect.Server) => {
    const cacheDir = process.env.CACHE_DIR || '.cache/routes';
    const api = createApi(await createRouteStore(cacheDir), await createResearchStore(`${cacheDir}/research`));
    middlewares.use((request, response, next) => {
      if (request.url?.startsWith('/api/')) void api(request, response);
      else next();
    });
  };
  return {
    name: 'route-service',
    configureServer: (server) => attach(server.middlewares),
    configurePreviewServer: (server) => attach(server.middlewares),
  };
}

export default defineConfig({
  // Relative Pfade, damit der Build auch in einem Unterverzeichnis läuft.
  base: './',
  plugins: [routeService()],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
});
