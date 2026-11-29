// fp/fx - particles, falling-sand fluids, gore, fire, fog (docs/explore/first-person/STYLE.md §8).
//
// Everything is DOM-free, on the master palette and a pure function of (seed, tMs): sims step at a fixed 60 Hz
// from t = 0 (forward incrementally; from scratch when asked for an earlier time) and cache their last frame.
// The renderer (fp/core) only sees the shared types of ../types.ts: FpPoint[], billboards carrying a ready
// FpSprite, FpDecals buffers and FpLight.
//
// USAGE (scenes integrator)
//
//   import { GoreWorld, fireSprite, fireLight, fireEmbers, fogWisps, dustMotes } from '../fx';
//
//   // once per scene: the world owns the decals of the whole map (floor: map.w·TEX × map.h·TEX texels; wall
//   // faces: TEX × wallHeight·TEX, created when first hit)
//   const gore = new GoreWorld({ w: map.w, h: map.h }, (cx, cy) => map.solid(cx, cy), wallHeight, seed, {
//     setting: 'full',                                   // 'off' | 'reduced' | 'full'
//     floorMortar: (tx, ty) => floorMortarMask(tx, ty),  // optional: joints of the floor texture (blood soaks in)
//     wallMortar: (u, v) => wallMortarMask(u, v),        // optional: joints of the wall texture (rivulets follow)
//   });
//   // a decapitation of the rank-1 enemy at 300 ms, sprayed away from the camera and up
//   gore.addEvent(300, { seed: 7, origin: [ex, ey, 0.72], dir: [dx, dy, 0.35], kind: 'fresh', amount: 90,
//                        severed: 'head', gibSprite: skeletonHeadGib /* FpSprite from fp/actors, optional */ });
//   gore.addDecal(0, { surface: 'floor', x: 2.5, y: 3.2, material: 'blood', amount: 400, durationMs: 0 });  // old pool
//
//   // per frame
//   const g = gore.at(tMs);              // { points: FpPoint[], billboards: FpBillboard[], decals: FpDecals, tMs }
//   renderer.decals = g.decals;          // buffers are owned by the world and updated in place
//   renderer.points.push(...g.points, ...fireEmbers('campfire', fx, fy, 0.05, tMs));
//   for (const b of g.billboards) renderer.billboard(b.sprite, b.x, b.y, b.z, b.opacity);   // z = sprite origin
//
//   // fire: emissive billboards generated at the pxPerUnit of their distance + the matching light
//   const torch = fireSprite('torch', tMs, RANK_PX_PER_UNIT[1], { seed: 3, fixture: false });  // bare flame
//   renderer.billboard(torch, tx, ty, tz);                          // origin = flame base (the foot with a fixture)
//   lights.push(fireLight('torch', tx, ty, tz, { seed: 3 }));       // FpLight with flicker + seed
//   const camp = fireSprite('campfire', tMs, RANK_PX_PER_UNIT[0], { pot: true });
//
//   // fog and dust
//   for (const w of fogWisps({ seed: 1, tMs, area: { x0, y0, x1, y1 }, count: 5, pxPerUnit: 76, mode: 'alpha' }))
//     renderer.fogBillboard(w.sprite, w.x, w.y, w.z);               // 'alpha': blend into the albedo, then clamp;
//                                                                   // 'dither': plain billboard (alpha 0 / 255)
//   renderer.points.push(...dustMotes({ seed: 2, tMs, from: [wx, wy, 1.1], to: [fx, fy, 0], r0: 0.08, r1: 0.25, count: 60 }));
//
// CONVENTIONS
//   * world units = cells, x east, y south (north = -y), z up, floor z = 0; time in ms; sims at 60 Hz.
//   * floor decal texel of world (x, y) = (x·TEX, y·TEX).
//   * wall decal of face `side` (the direction the face looks) of solid cell (cx, cy): wallFaceUV(): u = 0 at the
//     left edge seen from outside ('n': (cx+1-x)·TEX, 's': (x-cx)·TEX, 'e': (cy+1-y)·TEX, 'w': (y-cy)·TEX),
//     v = (wallHeight - z)·TEX. Blood that runs off the foot of a wall face is poured onto the floor decal there.
//   * billboards: `sprite` is ready to draw (gibs are pre-rotated in 45° steps, origin at their centre; mist puffs
//     are Bayer-stippled); `opacity` < 1 asks for an ordered-dither fade (gibs at gore 'reduced' / 'off').
//   * low level: SandGrid (sand.ts) for your own decal sims (wax under candles: material 'wax'; `mode: 'wall' |
//     'floor'`), ParticleSystem (particles.ts) for your own ballistic particles (sparks off armour: kind 'spark').

export { SAND, SAND_AGE, SAND_HZ, STAIN_AGE, SandGrid, type DepositOptions, type MaskFn, type SandMaterial, type SandMode, type SandOptions } from './sand';
export {
  FX_GRAVITY,
  FX_HZ,
  MIST_FRAMES,
  MIST_PX_PER_UNIT,
  ParticleSystem,
  mistAt,
  mistSprite,
  rotatedSprite,
  wallFacePoint,
  wallFaceUV,
  type BloodKind,
  type FpBillboard,
  type ParticleEnv,
  type ParticleKind,
  type ParticleSpawn,
} from './particles';
export { GoreWorld, goreBurst, type DecalPlanItem, type GoreBurst, type GoreBurstOptions, type GoreFrame, type GoreSetting, type GoreWorldOptions } from './gore';
export { gibSprite } from './gibs';
export {
  FIRE_FPS,
  drawFlame,
  fireEmbers,
  fireEnergy,
  fireFlameOffset,
  fireFrame,
  fireHeat,
  fireLight,
  fireSpec,
  fireSprite,
  type FireKind,
  type FireOptions,
} from './fire';
export { FOG_FPS, blendFogSprite, dustMotes, fogWispSprite, fogWisps, type DustOptions, type FogFieldOptions, type FogMode, type FogWisp, type FogWispOptions } from './fog';
export { drawPointsSide, drawSpriteSide, sideXY, type SideView } from './preview';
