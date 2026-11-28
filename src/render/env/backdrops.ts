// Backdrop factory: resolves a spec, picks the biome builder, caches built rooms (one room is on screen at a time;
// the cache keeps the last few so walking back and forth or the gallery does not rebuild).

import { DUNGEON_BOSSES, type BossId } from '../../data/ids';
import { buildOssuary } from './ossuary';
import { buildCathedral } from './cathedral';
import { Backdrop, type BackdropSpec, type ResolvedSpec } from './room';

export function resolveSpec(spec: BackdropSpec): ResolvedSpec {
  const dungeon = spec.dungeon === 'crimson_cathedral' ? 'crimson_cathedral' : 'ossuary';
  // the art only distinguishes depths 1..6 (deeper repeats the look); clamp so the cache key is the whole input
  const rawDepth = Math.max(1, Math.floor(spec.depth ?? 1));
  const depth = Math.min(6, rawDepth);
  const bosses = DUNGEON_BOSSES[dungeon] as readonly BossId[];
  const boss = spec.roomType === 'boss' ? (spec.boss && bosses.includes(spec.boss) ? spec.boss : bosses[(rawDepth - 1) % bosses.length]!) : null;
  return {
    dungeon,
    roomType: spec.roomType,
    variant: Math.abs(Math.floor(spec.variant ?? 0)) % 8,
    seed: (spec.seed ?? 1) >>> 0,
    depth,
    boss,
    curio: spec.curio ?? null,
  };
}

export function backdropKey(r: ResolvedSpec): string {
  return `${r.dungeon}|${r.roomType}|${r.variant}|${r.seed}|${r.depth}|${r.boss ?? ''}|${r.curio ?? ''}`;
}

const cache = new Map<string, Backdrop>();
const CACHE_SIZE = 6;

/**
 * The room backdrop for a room (cached by spec). Same spec ⇒ the same pixels.
 *
 *   const bd = createBackdrop({ dungeon: run.dungeon, roomType: room.type, variant: room.variant, seed: room.seed,
 *                               depth: run.depth });
 *   const f = bd.begin(tMs, { light: run.light });   // static + animated + wall fog
 *   f.put(propBuf, x, y, emissiveColours, { actor: false });
 *   f.put(heroBuf, hx, hy, HERO_EMISSIVE); f.addHeroLight(lx, ly);
 *   putBuffer(ctx, bd.finish(f));                   // floor fog, light, glow, foreground, palette clamp
 */
export function createBackdrop(spec: BackdropSpec): Backdrop {
  const r = resolveSpec(spec);
  const key = backdropKey(r);
  let bd = cache.get(key);
  if (bd) {
    cache.delete(key);
    cache.set(key, bd);
    return bd;
  }
  const art = r.dungeon === 'crimson_cathedral' ? buildCathedral(r) : buildOssuary(r);
  bd = new Backdrop(key, r, art);
  cache.set(key, bd);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return bd;
}
