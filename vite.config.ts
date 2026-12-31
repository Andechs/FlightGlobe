import { defineConfig } from 'vite';

export default defineConfig({
  // Relative Pfade, damit der Build auch in einem Unterverzeichnis läuft.
  base: './',
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
});
