#!/usr/bin/env node
// Static architecture lint, no dependencies. Enforces docs/ARCHITECTURE.md "Rules between layers":
//   * src/sim/** and src/data/** must not import src/render, src/ui, src/audio, src/app, src/dev, src/main or UI/browser
//     packages (preact, @preact/*, vite, puppeteer*), and must not reference `document`, `window`, `Math.random`,
//     `Date.now`, `new Date()` (no args), `performance.now`, `localStorage`, `sessionStorage`, `navigator`,
//     `requestAnimationFrame`, `crypto.getRandomValues/randomUUID`. (All randomness goes through src/core/rng.ts.)
//   * no `export default` anywhere in src/ except page roots (files named by a <script src> in a root *.html) or files
//     carrying the pragma `// boundaries:allow-default-export`.
// Comments and string literals are ignored. Suppress one finding with `// boundaries:allow <rule>` on the same or the
// previous line. Output: file:line: rule: message. Exit 1 on any finding.
//
// Usage: node scripts/check-boundaries.mjs [--root <dir>]     (default: cwd; expects <root>/src)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { c } from './lib/report.mjs';

const { values } = parseCli({ root: { type: 'string', default: process.cwd(), description: 'repository root containing src/' } }, process.argv.slice(2), 'Usage: check-boundaries.mjs [--root dir]');
const root = resolve(values.root);
const src = join(root, 'src');
if (!existsSync(src)) { console.error(`check:boundaries: no src/ in ${root}`); process.exit(2); }

const PURE_DIRS = ['sim', 'data'];
const FORBIDDEN_DIRS = ['render', 'ui', 'audio', 'app', 'dev'];
const FORBIDDEN_PKGS = [/^preact(\/|$)/, /^@preact\//, /^vite(\/|$)/, /^puppeteer/, /^react(\/|$)/];
const GLOBALS = [
  ['document', /(?<![\w$.])document\b/, '`document` (DOM access)'],
  ['window', /(?<![\w$.])window\b/, '`window` (DOM access)'],
  ['math-random', /\bMath\s*\.\s*random\b/, '`Math.random` (use core/rng.ts)'],
  ['date-now', /\bDate\s*\.\s*now\b/, '`Date.now` (non-deterministic; pass time in)'],
  ['new-date', /\bnew\s+Date\s*\(\s*\)/, '`new Date()` (non-deterministic)'],
  ['perf-now', /\bperformance\s*\.\s*now\b/, '`performance.now` (non-deterministic)'],
  ['storage', /(?<![\w$.])(localStorage|sessionStorage)\b/, 'web storage (belongs in core/save)'],
  ['navigator', /(?<![\w$.])navigator\b/, '`navigator` (DOM access)'],
  ['raf', /(?<![\w$.])(requestAnimationFrame|cancelAnimationFrame)\b/, 'animation frame API (DOM access)'],
  ['crypto-random', /\bcrypto\s*\.\s*(getRandomValues|randomUUID)\b/, 'crypto randomness (use core/rng.ts)'],
];

/** Blank out comments and string/template contents, keeping line structure and import specifiers retrievable. */
function strip(text) {
  let out = '', i = 0;
  const n = text.length;
  const keep = (ch) => (ch === '\n' ? '\n' : ' ');
  const specs = []; // { index, value } for string literals, used for import specifiers
  while (i < n) {
    const ch = text[i], nx = text[i + 1];
    if (ch === '/' && nx === '/') { while (i < n && text[i] !== '\n') { out += ' '; i++; } continue; }
    if (ch === '/' && nx === '*') {
      out += '  '; i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) { out += keep(text[i]); i++; }
      out += '  '; i += 2; continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch; let j = i + 1, v = '';
      while (j < n && text[j] !== q && text[j] !== '\n') { if (text[j] === '\\') { v += text[j + 1] ?? ''; j += 2; } else v += text[j++]; }
      specs.push({ index: i, value: v });
      out += q + ' '.repeat(Math.max(0, j - i - 1)) + (text[j] === q ? q : ''); i = j + 1; continue;
    }
    if (ch === '`') {
      // template literal: blank the literal parts, keep ${ } expressions (they are code)
      out += '`'; i++;
      let depth = 0;
      while (i < n) {
        if (depth === 0 && text[i] === '`') break;
        if (text[i] === '\\') { out += '  '; i += 2; continue; }
        if (depth === 0 && text[i] === '$' && text[i + 1] === '{') { out += '${'; i += 2; depth = 1; continue; }
        if (depth > 0) {
          if (text[i] === '{') depth++;
          if (text[i] === '}') { depth--; out += '}'; i++; continue; }
          out += text[i]; i++; continue;
        }
        out += keep(text[i]); i++;
      }
      out += '`'; i++; continue;
    }
    out += ch; i++;
  }
  return { code: out, specs };
}

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx|mts|js|jsx|mjs)$/.test(name) && !name.endsWith('.d.ts')) yield p;
  }
}

// page roots: scripts referenced from root html files
const pageRoots = new Set();
for (const f of readdirSync(root).filter((n) => n.endsWith('.html'))) {
  for (const m of readFileSync(join(root, f), 'utf8').matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) pageRoots.add(resolve(root, m[1].replace(/^\//, '')));
}

const findings = [];
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;

for (const file of walk(src)) {
  const rel = relative(root, file).split(sep).join('/');
  const area = relative(src, file).split(sep)[0];
  const raw = readFileSync(file, 'utf8');
  const lines = raw.split('\n');
  const stripped = strip(raw);
  const specs = stripped.specs;
  // `globalThis.document`, `self.window`, `global.Math.random`: blank the global prefix so the name is checked as a bare global
  const code = stripped.code.replace(/\b(?:globalThis|self|global)\s*\.\s*/g, (m) => m.replace(/[^\n]/g, ' '));
  const allowed = (line, rule) => [lines[line - 1], lines[line - 2]].some((l) => l && new RegExp(`boundaries:allow\\s+(?:[\\w-]+\\s*,\\s*)*${rule}\\b`).test(l));
  const report = (line, rule, msg) => { if (!allowed(line, rule)) findings.push({ rel, line, rule, msg }); };

  // default exports (everywhere in src)
  if (!pageRoots.has(file) && !/boundaries:allow-default-export/.test(raw)) {
    for (const m of code.matchAll(/\bexport\s+default\b/g)) report(lineOf(code, m.index), 'default-export', 'no default exports outside page roots (use a named export)');
  }
  if (!PURE_DIRS.includes(area)) continue;

  // imports: static, re-exports, dynamic, require
  const specAt = new Map(specs.map((s) => [s.index, s.value]));
  const importRe = /\b(?:import|export)\b[^;'"`]*?\bfrom\s*(['"])|\bimport\s*(['"])|\bimport\s*\(\s*(['"])|\brequire\s*\(\s*(['"])/g;
  for (const m of code.matchAll(importRe)) {
    const q = m[1] ?? m[2] ?? m[3] ?? m[4];
    const qi = m.index + m[0].length - 1;
    const spec = specAt.get(qi);
    if (spec === undefined || q === undefined) continue;
    const line = lineOf(code, qi);
    let target = null;
    if (spec.startsWith('.')) target = resolve(dirname(file), spec);
    else if (spec.startsWith('@/')) target = join(src, spec.slice(2));
    else if (spec.startsWith('/src/')) target = join(root, spec.slice(1)); // Vite root-absolute import
    else if (/^src\//.test(spec)) target = join(root, spec);
    if (target) {
      const dir = relative(src, target).split(sep)[0];
      if (relative(src, target).startsWith('..')) report(line, 'import', `import '${spec}' leaves src/`);
      else if (FORBIDDEN_DIRS.includes(dir) || /^main(\.|$)/.test(dir)) report(line, 'import', `${area}/ must not import ${dir === '' ? spec : dir + '/'} ('${spec}')`);
    } else if (FORBIDDEN_PKGS.some((re) => re.test(spec))) {
      report(line, 'import', `${area}/ must not import UI/tooling package '${spec}'`);
    }
  }

  // forbidden globals
  for (const [rule, re, what] of GLOBALS) {
    for (const m of code.matchAll(new RegExp(re.source, 'g'))) {
      // `{ window: 1 }` / `{ a, document: 2 }`: an object-literal key, not a reference
      const before = code.slice(0, m.index).trimEnd().slice(-1), after = code.slice(m.index + m[0].length).trimStart()[0];
      if ((before === '{' || before === ',') && after === ':') continue;
      report(lineOf(code, m.index), rule, `${area}/ must not use ${what}`);
    }
  }
}

findings.sort((a, b) => a.rel.localeCompare(b.rel) || a.line - b.line);
for (const f of findings) console.log(`${f.rel}:${f.line}: ${c.red(f.rule)}: ${f.msg}`);
console.log(findings.length ? c.red(`check:boundaries: ${findings.length} violation(s)`) : c.green('check:boundaries: ok'));
process.exit(findings.length ? 1 : 0);
