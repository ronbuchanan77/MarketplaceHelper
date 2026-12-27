import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const manifest = JSON.parse(readFileSync(resolve(import.meta.dirname, 'manifest.json'), 'utf8'));

// "0.1.0 (57), 27 Dec 2026": the version, the build number (the commit count) and the build date.
const build = execFileSync('git', ['rev-list', '--count', 'HEAD'], {
  cwd: import.meta.dirname,
  encoding: 'utf8',
}).trim();
const now = new Date();
const month = now.toLocaleString('en-US', { month: 'short' });
const versionName = `${manifest.version} (${build}), ${now.getDate()} ${month} ${now.getFullYear()}`;

// Writes manifest.json, with the version name added, into dist/ so `dist/` can be loaded unpacked.
function copyManifest(): Plugin {
  return {
    name: 'mph-copy-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.json',
        source: JSON.stringify({ ...manifest, version_name: versionName }, null, 2),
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
