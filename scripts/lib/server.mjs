// Servers for the browser tools: `vite preview` over dist/ (the real game) or a tiny static server (fixtures).
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.map': 'application/json', '.txt': 'text/plain',
};

/** Serve the production build (`pnpm build` first) with vite preview on a free port. Returns { url, close() }. */
export async function startPreview({ root = process.cwd() } = {}) {
  if (!existsSync(join(root, 'dist', 'index.html'))) {
    throw new Error('dist/ not found: run `pnpm build` first (or pass --url to use a running server)');
  }
  const { preview } = await import('vite');
  const server = await preview({ root, preview: { port: 0, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
  const url = server.resolvedUrls?.local?.[0];
  if (!url) throw new Error('vite preview did not start');
  return { url: url.replace(/\/$/, ''), close: () => new Promise((r) => server.httpServer.close(() => r())) };
}

/** Serve a directory statically (used for the synthetic fixture pages). Returns { url, close() }. */
export async function startStatic(dir) {
  const base = resolve(dir);
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split(/[?#]/)[0]);
    let file = normalize(join(base, path === '/' ? 'index.html' : path));
    if (!file.startsWith(base)) { res.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }) };
}

/** Resolve the base URL for a tool: an explicit --url, or a fresh preview of dist/. */
export async function resolveBase(url, root) {
  if (url) return { url: url.replace(/\/$/, ''), close: async () => {} };
  return startPreview({ root });
}
