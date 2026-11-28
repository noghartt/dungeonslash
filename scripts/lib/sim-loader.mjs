// Loads the TypeScript sim (src/sim, src/data, src/core) into plain node through Vite's SSR module loader, so the
// tools run the real code with the project's aliases (`@/…`) and no build step. No new dependencies: vite is already ours.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isNotImplemented } from './not-implemented.mjs';

export { isNotImplemented };

const EXTS = ['.ts', '.mjs', '.js'];

/**
 * Start a Vite module loader rooted at `root`. `load('src/sim/run/index')` resolves the extension (.ts, then .mjs,
 * .js: the selftest fixtures are .mjs) and returns the module namespace. Call `close()` when done.
 */
export async function createSimLoader({ root = process.cwd() } = {}) {
  const abs = resolve(root);
  const { createServer } = await import('vite');
  const server = await createServer({
    root: abs,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    ...(existsSync(join(abs, 'vite.config.ts')) ? {} : { configFile: false }),
  });
  const cache = new Map();
  return {
    root: abs,
    exists(path) { return EXTS.some((e) => existsSync(join(abs, path + e))); },
    async load(path) {
      if (cache.has(path)) return cache.get(path);
      const ext = EXTS.find((e) => existsSync(join(abs, path + e)));
      if (!ext) throw new Error(`module not found: ${path}{${EXTS.join(',')}} under ${abs}`);
      const mod = await server.ssrLoadModule('/' + path + ext);
      cache.set(path, mod);
      return mod;
    },
    close: () => server.close(),
  };
}
