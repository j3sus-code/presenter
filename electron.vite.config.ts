import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const shared = { '@shared': resolve(import.meta.dirname, 'src/shared') };

export default defineConfig({
  main: { resolve: { alias: shared }, build: { rollupOptions: { input: { index: resolve(import.meta.dirname, 'src/main/index.ts') } } } },
  preload: {
    resolve: { alias: shared },
    // Sandboxed preloads can only require 'electron', so everything else is bundled into each file.
    build: { externalizeDeps: false, rollupOptions: { input: { operator: resolve(import.meta.dirname, 'src/preload/operator.ts'), output: resolve(import.meta.dirname, 'src/preload/output.ts'), player: resolve(import.meta.dirname, 'src/preload/player.ts') }, output: { format: 'cjs', entryFileNames: '[name].js' } } },
  },
  renderer: {
    root: resolve(import.meta.dirname, 'src/renderer'),
    resolve: { alias: { ...shared, '@': resolve(import.meta.dirname, 'src/renderer/operator') } },
    plugins: [react(), tailwindcss()],
    build: { outDir: resolve(import.meta.dirname, 'out/renderer'), rollupOptions: { input: { operator: resolve(import.meta.dirname, 'src/renderer/operator.html'), output: resolve(import.meta.dirname, 'src/renderer/output.html'), player: resolve(import.meta.dirname, 'src/renderer/player.html') } } },
  },
});
