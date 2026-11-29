import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { fileURLToPath, URL } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
// `DS_DEPLOY=1` (pnpm deploy): the public build leaves out the local-only pages (the first-person asset catalog);
// local builds keep them for `pnpm dev`, art:check, smoke and the trailer tools.
const local = process.env.DS_DEPLOY !== '1';

export default defineConfig({
  plugins: [preact()],
  resolve: { alias: { '@': r('./src') } },
  server: { port: 5173, strictPort: false },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      // index.html is the game; the others are dev pages for art and audio review.
      input: {
        main: r('./index.html'),
        gallery: r('./gallery.html'),
        jukebox: r('./jukebox.html'),
        catalog: r('./catalog.html'),
        ...(local ? { fpCatalog: r('./fp-catalog.html') } : {}),
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as never);
