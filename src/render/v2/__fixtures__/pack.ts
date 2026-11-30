// A small synthetic v2 pack for tests: the JSON files as the contract writes them (docs/ASSETS_V2.md §2) and
// sheets painted in code, so the adapters can be exercised under Node, where no PNG can be decoded. It lives
// outside `assets/v2` and is never part of the shipped glob.

import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { buildPack } from '../pack';
import { provideV2Images, setV2Pack } from '../store';
import type { V2Pack } from '../types';

export const ACTOR_JSON = {
  id: 'skeleton_soldier',
  // a small figure: its rank-1 cel is 46 px of ink at 229 px per unit
  heightUnits: 0.2,
  ranks: {
    '1': { file: 'r1.png', emit: 'r1.emit.png', cellW: 40, cellH: 50, anchorX: 20, anchorY: 48 },
    '2': { file: 'r2.png', cellW: 24, cellH: 30, anchorX: 12, anchorY: 29 },
    // rank 3 names a sheet the pack does not have; rank 4 is absent
    '3': { file: 'r3.png', cellW: 16, cellH: 20, anchorX: 8, anchorY: 19 },
  },
  clips: {
    idle: { row: 0, frames: 4, fps: 8, loop: true },
    attack: { row: 1, frames: 6, fps: 12, impactFrame: 3 },
    dying: { row: 2, frames: 5, fps: 10 },
  },
  lights: [{ frame: 'all', x: 0.05, y: 0.15, color: '#ffb35c', radius: 1.2, flicker: 0.3 }],
};

export const ENV_JSON = {
  dungeon: 'ossuary',
  textures: { bone_wall: { file: 'tex/bone_wall.png' }, skull_niche: { file: 'tex/skull_niche.png', emit: 'tex/skull_niche.emit.png' }, flagstone: { file: 'tex/flagstone.png' }, missing: { file: 'tex/nope.png' } },
  props: {
    sconce_torch: { file: 'props/sconce_torch.png', emit: 'props/sconce_torch.emit.png', frameW: 12, frameH: 24, frames: 4, fps: 10, pxPerUnit: 64, anchorX: 6, anchorY: 20, lights: [{ x: 0, y: 0.3, kind: 'torch' }] },
    coffin: { file: 'props/coffin.png', frameW: 64, frameH: 24, pxPerUnit: 64 },
  },
  backdrop: 'backdrops/ossuary_vista.png',
};

export const VIEW_JSON = {
  id: 'lantern',
  hand: 'off',
  corner: 'bottom-left',
  file: 'sheet.png',
  emit: 'sheet.emit.png',
  frameW: 60,
  frameH: 50,
  offsetX: 4,
  offsetY: 0,
  clips: { idle: { row: 0, frames: 4, fps: 8, loop: true }, raise_light: { row: 1, frames: 3, fps: 10 } },
  lights: [{ x: 30, y: 20, color: '#ffb35c', radius: 3, flicker: 0.25 }],
};

export const SWORD_JSON = {
  id: 'longsword',
  hand: 'main',
  corner: 'bottom-right',
  file: 'sheet.png',
  frameW: 70,
  frameH: 60,
  clips: { idle: { row: 0, frames: 2, fps: 4, loop: true }, slash: { row: 1, frames: 8, fps: 16, impactFrame: 4 } },
};

export const FX_JSON = { id: 'hit_slash', file: 'sheet.png', frameW: 16, frameH: 16, frames: 6, fps: 12, anchorX: 8, anchorY: 8, blend: 'add', emissive: true, space: 'world', pxPerUnit: 64, replaces: ['slash'] };
export const FX_BLOOD_JSON = { id: 'blood_burst', file: 'sheet.png', frameW: 16, frameH: 16, frames: 4, fps: 8, space: 'world', replaces: ['bite'] };
// a screen sheet found by its id (a role), which also stands in for a legacy SCREEN effect whose id a world sheet
// replaces too (`bite` here; in the shipped pack `bleed` is both the blood aura and the dripping border)
export const FX_SCREEN_JSON = { id: 'deaths_door', file: 'sheet.png', frameW: 64, frameH: 36, frames: 2, fps: 4, loop: true, space: 'screen', replaces: ['bite'] };

/** The JSON files of the fixture pack by path, as Vite's glob would hand them over. */
export const FIXTURE_JSON: Record<string, unknown> = {
  '/assets/v2/actors/skeleton_soldier/actor.json': ACTOR_JSON,
  '/assets/v2/env/ossuary/env.json': ENV_JSON,
  '/assets/v2/viewmodels/lantern/viewmodel.json': VIEW_JSON,
  '/assets/v2/viewmodels/longsword/viewmodel.json': SWORD_JSON,
  '/assets/v2/fx/hit_slash/fx.json': FX_JSON,
  '/assets/v2/fx/blood_burst/fx.json': FX_BLOOD_JSON,
  '/assets/v2/fx/deaths_door/fx.json': FX_SCREEN_JSON,
  // not an asset file: ignored
  '/assets/v2/notes.json': { hello: 'world' },
  // broken on purpose: reported, skipped
  '/assets/v2/actors/broken/actor.json': { heightUnits: -1 },
};

/** Sizes of the fixture sheets (path → [w, h]); `painted` makes them. */
const SHEETS: Record<string, readonly [number, number]> = {
  'actors/skeleton_soldier/r1.png': [40 * 6, 50 * 3],
  'actors/skeleton_soldier/r1.emit.png': [40 * 6, 50 * 3],
  'actors/skeleton_soldier/r2.png': [24 * 6, 30 * 3],
  'env/ossuary/tex/bone_wall.png': [64, 64],
  'env/ossuary/tex/skull_niche.png': [64, 64],
  'env/ossuary/tex/skull_niche.emit.png': [64, 64],
  'env/ossuary/tex/flagstone.png': [64, 64],
  'env/ossuary/props/sconce_torch.png': [12 * 4, 24],
  'env/ossuary/props/sconce_torch.emit.png': [12 * 4, 24],
  'env/ossuary/props/coffin.png': [64, 24],
  'backdrops/ossuary_vista.png': [64, 36],
  'viewmodels/lantern/sheet.png': [60 * 4, 50 * 2],
  'viewmodels/lantern/sheet.emit.png': [60 * 4, 50 * 2],
  'viewmodels/longsword/sheet.png': [70 * 8, 60 * 2],
  'fx/hit_slash/sheet.png': [16 * 6, 16],
  'fx/blood_burst/sheet.png': [16 * 4, 16],
  'fx/deaths_door/sheet.png': [64 * 2, 36],
};

export const FIXTURE_IMAGES: Record<string, string> = Object.fromEntries(Object.keys(SHEETS).map((p) => [`/assets/v2/${p}`, `blob:${p}`]));

export function fixturePack(): V2Pack {
  return buildPack(FIXTURE_JSON, FIXTURE_IMAGES);
}

/**
 * A sheet of the fixture, painted: a filled figure per cell (a margin of 2 px left clear, so trimming has
 * something to trim), each cell in a colour of its own; emissive masks mark a 3 × 3 block in every cell.
 */
export function painted(path: string): PixelBuffer {
  const [w, h] = SHEETS[path]!;
  const buf = new PixelBuffer(w, h);
  const mask = path.endsWith('.emit.png');
  const m = /^actors\/[^/]+\/r(\d)/.exec(path);
  const cell: readonly [number, number] = m ? (m[1] === '1' ? [40, 50] : [24, 30]) : path.includes('lantern') ? [60, 50] : path.includes('longsword') ? [70, 60] : path.includes('sconce') ? [12, 24] : path.startsWith('fx/hit') || path.startsWith('fx/blood') ? [16, 16] : path.startsWith('fx/deaths') ? [64, 36] : [w, h];
  const ramps = [PAL.bone, PAL.steel, PAL.rust, PAL.blood, PAL.frost, PAL.ember];
  for (let cy = 0; cy * cell[1] < h; cy++) {
    for (let cx = 0; cx * cell[0] < w; cx++) {
      const ramp = ramps[(cx + cy * 2) % ramps.length]!;
      const full = path.includes('/tex/') || path.startsWith('backdrops/');
      const pad = full ? 0 : 2;
      if (mask) {
        buf.fillRect(cx * cell[0] + Math.floor(cell[0] / 2) - 1, cy * cell[1] + pad + 2, 3, 3, 0xffffffff);
        continue;
      }
      for (let y = pad; y < cell[1] - pad; y++) for (let x = pad; x < cell[0] - pad; x++) buf.set(cx * cell[0] + x, cy * cell[1] + y, ramp[Math.min(ramp.length - 1, 1 + ((x + y) % 3))]!);
    }
  }
  return buf;
}

/** Install the fixture pack with every sheet "decoded" (or only those `only` accepts). Undo with `clearFixture()`. */
export function installFixture(only: (path: string) => boolean = () => true): V2Pack {
  const pack = fixturePack();
  setV2Pack(pack);
  provideV2Images(
    Object.keys(SHEETS)
      .filter(only)
      .map((p) => [p, painted(p)] as const),
  );
  return pack;
}

/** Back to the pack discovered from `assets/v2` (nothing decoded: Node has no decoder). */
export function clearFixture(): void {
  setV2Pack(undefined);
}
