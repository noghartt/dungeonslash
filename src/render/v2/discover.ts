// Where the shipped pack comes from: Vite's globs over `assets/v2` at the repository root (ADR 0036). The JSON is
// bundled eagerly (it is a few kilobytes and says what exists); the PNGs are URLs, fetched and decoded when a
// dungeon asks for them (loader.ts). Fixtures under `src/render/v2/__fixtures__` are outside this glob on purpose.

import { buildPack } from './pack';
import type { V2Pack } from './types';

export function discoverPack(): V2Pack {
  const json = import.meta.glob<unknown>('/assets/v2/**/*.json', { eager: true, import: 'default' });
  const images = import.meta.glob<string>('/assets/v2/**/*.png', { eager: true, query: '?url', import: 'default' });
  return buildPack(json, images);
}
