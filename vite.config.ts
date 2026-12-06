import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Copies the root manifest.json into dist/ so `dist/` can be loaded unpacked.
function copyManifest(): Plugin {
  return {
    name: 'mph-copy-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.json',
        source: readFileSync(resolve(import.meta.dirname, 'manifest.json'), 'utf8'),
      });
    },
  };
}

// Main build: side panel (React) + background service worker (ES module).
// The content script is built separately as an IIFE (vite.content.config.ts),
// because MV3 content scripts cannot be ES modules.
export default defineConfig({
  plugins: [react(), tailwindcss(), copyManifest()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: resolve(import.meta.dirname, 'sidepanel.html'),
        'service-worker': resolve(import.meta.dirname, 'src/background/service-worker.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'service-worker' ? 'service-worker.js' : 'assets/[name]-[hash].js',
      },
    },
  },
});
