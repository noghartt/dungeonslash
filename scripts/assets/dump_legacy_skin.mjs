#!/usr/bin/env node
// Dump the procedural (legacy) UI skin — every buffer `skinVariables` (src/ui/art) encodes — as raw RGBA files plus
// meta.json (name → size and border-image numbers). scripts/assets/pack_icons.py `skin` reads the dump: the small
// pieces of the v2 skin (bars, inputs, the header) are the legacy geometry on the v2 colour plan, and every v2 frame
// keeps the slices of the frame it replaces (the box model is the theme's, not the skin's).
//
// usage (repository root): nix develop -c node scripts/assets/dump_legacy_skin.mjs <out dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSimLoader } from '../lib/sim-loader.mjs';

const out = process.argv[2];
if (!out) {
  console.error('usage: dump_legacy_skin.mjs <out dir>');
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const loader = await createSimLoader();
try {
  const { skinVariables } = await loader.load('src/ui/art/index');
  const bufs = [];
  const vars = skinVariables((b) => `B${bufs.push(b) - 1}`, 1, { v2: false });
  const meta = {};
  for (const [k, v] of Object.entries(vars)) {
    const m = /^url\("B(\d+)"\)(.*)$/.exec(v);
    if (!m || !k.startsWith('--ds-skin-')) continue;
    const name = k.slice('--ds-skin-'.length);
    const b = bufs[Number(m[1])];
    writeFileSync(join(out, `${name}.rgba`), Buffer.from(b.data.buffer, b.data.byteOffset, b.w * b.h * 4));
    const f = /^ (\d+)(?: (\d+) (\d+) (\d+))?( fill)? \/ \S+(?: \S+ \S+ \S+)? (repeat|stretch|round)$/.exec(m[2]);
    meta[name] = { w: b.w, h: b.h, ...(f ? { slice: f[2] ? [f[1], f[2], f[3], f[4]].map(Number) : [1, 1, 1, 1].map(() => Number(f[1])), fill: !!f[5], repeat: f[6], pad: parseInt(vars[`${k}-pad`] ?? '1', 10) } : {}) };
  }
  writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 1));
  console.log(`${Object.keys(meta).length} skin buffers -> ${out}`);
} finally {
  await loader.close();
}
