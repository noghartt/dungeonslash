// Console output helpers: colours, aligned tables.
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const c = { red: wrap(31), green: wrap(32), yellow: wrap(33), dim: wrap(2), bold: wrap(1) };

/** Print rows (arrays of strings) with a header; columns are padded to the widest cell (ANSI-safe). */
export function table(header, rows) {
  const strip = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');
  const all = [header, ...rows];
  const widths = header.map((_, i) => Math.max(...all.map((r) => strip(r[i] ?? '').length)));
  const line = (r) => r.map((cell, i) => String(cell ?? '') + ' '.repeat(widths[i] - strip(cell ?? '').length)).join('  ').trimEnd();
  console.log(c.bold(line(header)));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const r of rows) console.log(line(r));
}

export const fmt = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : String(n));
export const pct = (f, d = 1) => `${(f * 100).toFixed(d)}%`;
/** Safe single path segment: only [a-z0-9._-], no leading dots (so never '.' or '..'), never empty. */
export const slug = (s) => String(s).replace(/[^a-z0-9._-]+/gi, '_').replace(/^[_.]+|_+$/g, '') || 'x';
