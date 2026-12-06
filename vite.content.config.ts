import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Content script: single self-contained IIFE, appended to the existing dist/.
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, 'src/content/index.ts'),
      formats: ['iife'],
      name: 'MarketplaceHelperContent',
      fileName: () => 'content.js',
    },
  },
});
