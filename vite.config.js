import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  server: { port: 5173, host: true },
  build: {
    target: 'es2022', chunkSizeWarningLimit: 1500,
    // multi-page: the game (index.html) + the asset showcase (demo.html -> /demo.html)
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), demo: resolve(import.meta.dirname, 'demo.html') } },
  },
  assetsInclude: ['**/*.glb', '**/*.ktx2'],
});
