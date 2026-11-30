// Where the shipped pack comes from: Vite's globs over `assets/v2` at the repository root (ADR 0036). The JSON is
// bundled eagerly AS TEXT (a few kilobytes: what exists) and parsed at run time, file by file; the PNGs are URLs,
// fetched and decoded when a dungeon asks for them (loader.ts). Fixtures under `src/render/v2/__fixtures__` are outside this glob on purpose; `assets/v2/audio` belongs to the
// audio pack (src/audio/pack.ts, ADR 0037) and is excluded.

import { buildPack, parsePackJson } from './pack';
import type { V2Pack } from './types';

export function discoverPack(): V2Pack {
  // the JSON as text, parsed file by file: one that is not JSON loses its own asset, not the bundle
  const raw = import.meta.glob<string>(['/assets/v2/**/*.json', '!/assets/v2/audio/**'], { eager: true, query: '?raw', import: 'default' });
  const images = import.meta.glob<string>('/assets/v2/**/*.png', { eager: true, query: '?url', import: 'default' });
  const { json, problems } = parsePackJson(raw);
  return buildPack(json, images, problems);
}
