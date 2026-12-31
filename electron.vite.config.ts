import { cpSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

const shared = { '@shared': resolve(import.meta.dirname, 'src/shared') };
/** One page per window, and the three that the app's web server gives to phones and OBS. */
const pages = ['operator', 'output', 'player', 'pdf', 'remote', 'speaker', 'lower-third'];

/** The character maps, fonts and decoders pdf.js loads while it draws, beside the pages so they work offline. */
const pdfData = (): Plugin => ({
  name: 'Graceland:pdf-data', apply: 'build',
  writeBundle({ dir }) {
    const from = resolve(import.meta.dirname, 'node_modules/pdfjs-dist');
    for (const name of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(resolve(from, name), resolve(dir!, 'pdfjs', name), { recursive: true });
  },
});

export default defineConfig({
  // Bundled, because loading their many small files took a third of a second of every start.
  main: { resolve: { alias: shared }, build: { externalizeDeps: { exclude: ['zod', 'qrcode'] }, rollupOptions: { input: { index: resolve(import.meta.dirname, 'src/main/index.ts') } } } },
  preload: {
    resolve: { alias: shared },
    // Sandboxed preloads can only require 'electron', so everything else is bundled into each file.
    build: { externalizeDeps: false, rollupOptions: { input: { operator: resolve(import.meta.dirname, 'src/preload/operator.ts'), output: resolve(import.meta.dirname, 'src/preload/output.ts'), player: resolve(import.meta.dirname, 'src/preload/player.ts'), pdf: resolve(import.meta.dirname, 'src/preload/pdf.ts') }, output: { format: 'cjs', entryFileNames: '[name].js' } } },
  },
  renderer: {
    root: resolve(import.meta.dirname, 'src/renderer'),
    resolve: { alias: { ...shared, '@': resolve(import.meta.dirname, 'src/renderer/operator') } },
    plugins: [react(), tailwindcss(), pdfData()],
    // The manifest tells the web server which files belong to its pages.
    build: { manifest: true, outDir: resolve(import.meta.dirname, 'out/renderer'), rollupOptions: { input: Object.fromEntries(pages.map((p) => [p, resolve(import.meta.dirname, `src/renderer/${p}.html`)])) } },
  },
});
