// These are full compositions at playing scale, not enlarged specimens. The demonstration
// dummy previews self-target enchantments on a body too (the sim's targeting is untouched).
import { SPELLS, type SpellId } from '../../../../../data/ids';
import { PixelBuffer } from '../../../../pixel/buffer';
import { putBuffer } from '../../../../pixel/canvas';
import type { GalleryEntry } from '../../../../pixel/gallery-types';
import { PAL } from '../../../../pixel/palette';
import { GoreWorld } from '../../gore';
import { FpRenderer, ahead, FOG, isSolid } from '../../../core';
import { placeFog, stagePlace, type PlaceBiome } from '../../../scenes/rooms-atlas';
import { drawHands, handsOf, handsTint, Stage } from '../../../scenes/kit';
import { drawScreenFx, fxFrame, fxParticles, EFFECTS, type FxId } from '..';
import type { ViewModelFrame } from '../../../viewmodels';
import { SPELL_ATTACK, spellAttackFrame } from '../sequence';

const actors = ['skeleton_soldier', 'blood_cultist', 'ghoul'] as const;
const renderers = new Map<number, FpRenderer>();
function raster(stage: Stage, biome: PlaceBiome, w: number, h: number) {
  let engine = renderers.get(w);
  if (!engine) {
    engine = new FpRenderer(w, h);
    renderers.set(w, engine);
  }
  const scene = stage.scene(biome === 'ossuary' ? FOG.ossuary : placeFog(biome));
  if (w === 640) scene.camera = { ...scene.camera, horizon: 179 };
  return engine.render(scene).frame.clone();
}
// The study is composed without the live HUD. Reserve no more than the lower-left
// quarter for the folio and recolour only its emissive lettering, never the parchment.
const folios = new WeakMap<ViewModelFrame, Map<string, ViewModelFrame>>();
function folio(src: ViewModelFrame, id?: SpellId) {
  const mat = id ? EFFECTS[id][1] : 'violet',
    variants = folios.get(src) ?? new Map<string, ViewModelFrame>();
  const old = variants.get(mat);
  if (old) return old;
  const k = 0.8,
    buf = new PixelBuffer(Math.ceil(src.buf.w * k), Math.ceil(src.buf.h * k)),
    emissive = new Uint8Array(buf.data.length);
  for (let y = 0; y < buf.h; y++)
    for (let x = 0; x < buf.w; x++) {
      const i = Math.min(src.buf.h - 1, Math.floor(y / k)) * src.buf.w + Math.min(src.buf.w - 1, Math.floor(x / k)),
        c = src.buf.data[i]!,
        emit = src.emissive?.[i];
      buf.data[y * buf.w + x] = emit ? PAL[mat][Math.max(4, Math.min(6, PAL.violet.indexOf(c)))]! : c;
      if (emit) emissive[y * buf.w + x] = 1;
    }
  const out = { ...src, buf, emissive, x: Math.round(src.x * k), y: Math.round(270 - (270 - src.y) * k) };
  variants.set(mat, out);
  folios.set(src, variants);
  return out;
}
function hands(b: PixelBuffer, t: number, casting: boolean, id?: SpellId) {
  const v = handsOf({
    origin: 'occultist',
    offId: 'grimoire_catalyst',
    light: 48,
    tMs: t,
    off: { anim: casting ? 'cast' : 'idle', tMs: t },
    mainId: null,
  });
  drawHands(
    b,
    v.map((s) => folio(s, id)),
    handsTint(48),
    v.map(() => [0, b.h - 270] as const),
  );
}
type Cache = Map<string, PixelBuffer>;
const clips: Cache = new Map(),
  still: Cache = new Map();
function memo(cache: Cache, key: string, max: number, f: () => PixelBuffer) {
  let b = cache.get(key);
  if (!b) {
    b = f();
    if (cache.size >= max) cache.delete(cache.keys().next().value!);
    cache.set(key, b);
  }
  return b;
}
const spellBiome = (id: SpellId): PlaceBiome =>
  ['grave_chill', 'rime_shard', 'hemoplague', 'rite_of_mending', 'umbral_step'].includes(id)
    ? 'drowned_abbey'
    : ['corpse_explosion', 'bone_thrall', 'pyre', 'whispers_of_the_void', 'sight_beyond'].includes(id)
      ? 'ossuary'
      : 'crimson_cathedral';
function shot(id: SpellId, ms: number) {
  const t = Math.floor(ms / 75) * 75;
  return memo(clips, id + t, 24, () => {
    const biome = spellBiome(id),
      st = stagePlace(biome, 'combat', 38, t),
      hit = t - SPELL_ATTACK.impactMs;
    const foe = st.enemy(
      actors[biome === 'crimson_cathedral' ? 1 : biome === 'ossuary' ? 0 : 2],
      1,
      hit >= 0 && hit < 300 ? 'hit' : 'idle',
      { tMs: Math.max(0, hit), seed: 7, lane: 0.34 },
    );
    const target = { x: foe.x - 0.09, y: foe.y, z: foe.height * 0.52 };
    const from = { ...ahead(st.camera, 0.86, -0.32), z: 0.64 };
    const f = spellAttackFrame(id, t, { from, target, rank: 2, scale: 1, seed: 17 });
    if (f) {
      st.sprites.push(...f.billboards);
      st.lights.push(...f.lights);
      st.points.push(...f.points);
    }
    const b = raster(st, biome, 480, 270);
    hands(b, t, t < SPELL_ATTACK.impactMs, id);
    return b;
  });
}
const heroIds = ['burn', 'bleed', 'hallowed', 'blight', 'cursed'] as const;
function heroEdge(id: FxId, t: number) {
  const base = memo(still, 'hero', 1, () => {
    const st = stagePlace('ossuary', 'combat', 36, 0);
    st.enemy('blood_cultist', 1, 'idle', { lane: 0.32, seed: 5 });
    const b = raster(st, 'ossuary', 640, 360);
    hands(b, 0, false);
    return b;
  });
  const b = base.clone();
  drawScreenFx(b, id, t, 1);
  return b;
}
let hemorrhage: GoreWorld | undefined;
function pair(id: FxId, t: number) {
  const key = 'pair' + id + (Math.floor(t / 75) % 16);
  return memo(clips, key, 24, () => {
    // Show both near densities together, with a waist-height anchor on the actual body.
    const st = stagePlace('ossuary', 'combat', 31, t);
    let fillPool = false;
    if (id === 'bleed' && !hemorrhage) {
      const map = st.map;
      hemorrhage = new GoreWorld(map, (x, y) => isSolid(map, x, y), map.wallHeight, 41);
      fillPool = true;
    }
    for (const slot of [1, 0] as const) {
      const enemy = st.enemy(slot === 0 ? 'ghoul' : 'skeleton_soldier', slot, 'idle', {
        lane: slot === 0 ? -0.44 : 0.47,
        seed: 9,
      });
      const f = fxFrame(
        id,
        t,
        { x: enemy.x - 0.08, y: enemy.y, z: enemy.height * 0.51 },
        { rank: slot === 0 ? 1 : 2, scale: enemy.height / 0.85 },
      );
      if (fillPool) {
        const pos = { x: enemy.x - 0.08, y: enemy.y, z: enemy.height * 0.46 };
        hemorrhage!.addDecal(0, {
          surface: 'floor',
          x: pos.x,
          y: pos.y,
          amount: 120,
          material: 'blood',
          durationMs: 1800,
          jitter: 3,
        });
        for (let j = 0; j < 4; j++)
          hemorrhage!.addEvent(j * 730, { decals: [], particles: fxParticles(id, pos, { seed: 9 + j }) });
      }
      if (f) {
        st.sprites.push(...f.billboards);
        st.lights.push(...f.lights);
        st.points.push(...f.points);
      }
    }
    if (id === 'bleed' && hemorrhage) st.gore(hemorrhage.at(1650 + t));
    return raster(st, 'ossuary', 480, 270);
  });
}
export const fpCatalogEntries: GalleryEntry[] = [
  ...SPELLS.map(
    (id): GalleryEntry => ({
      id: id + '_invocation',
      group: 'spell-attacks',
      w: 480,
      h: 270,
      scale: 1,
      animated: true,
      label: `${id.replaceAll('_', ' ')} · charge in the grimoire / traversing the aisle / rank-II impact. Self spells staged on a surrogate.`,
      draw: (ctx, t) => putBuffer(ctx, shot(id, (t + 1275) % 2400)),
    }),
  ),
  {
    id: 'travel_in_three_beats',
    group: 'spell-attacks',
    w: 480,
    h: 202,
    scale: 1,
    label: 'same cast · preparation / carrier in flight / contact',
    draw: (ctx) => {
      const strip = new PixelBuffer(480, 202).clear(PAL.night[0]!);
      [225, 675, 1275].forEach((t, i) =>
        strip.blit(shot('sanguine_lance', t).crop(i === 0 ? 0 : i === 1 ? 120 : 206, 52, 159, 202), i * 160, 0),
      );
      putBuffer(ctx, strip);
    },
  },
  ...heroIds.map(
    (id): GalleryEntry => ({
      id: 'hero_' + id,
      group: 'hero-auras',
      w: 640,
      h: 360,
      scale: 1,
      animated: true,
      label: `${id} · 640×360 optical periphery; the centre stays clear`,
      draw: (ctx, t) => putBuffer(ctx, heroEdge(id, t + 450)),
    }),
  ),
  ...([...heroIds, 'frostbite'] as const).map(
    (id): GalleryEntry => ({
      id: id + '_near_ranks',
      group: 'auras',
      w: 480,
      h: 270,
      scale: 1,
      animated: true,
      label: `${id} · illuminated study at rank I and II, native facets and fibres`,
      draw: (ctx, t) => putBuffer(ctx, pair(id, (t + 450) % 1200)),
    }),
  ),
];
