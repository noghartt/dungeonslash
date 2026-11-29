// The hero in first person: appearance + clip + time → the layers to blit, the lights they cast, the points
// particles should come from and the events of the clip (impact, release).
//
//   renderHeroView(deriveHeroAppearance(hero, …), { anim: 'slash', tMs }) → HeroViewFrame
//
// Each arm is one layer (a two-handed weapon and both its hands are one layer), cropped, with its emissive mask.
// Frames are cels: time is stepped at 10 fps and positions are whole pixels (ART_DIRECTION: no sub-pixel motion).

import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { relightColor } from '../../pixel/relight';
import type { RGB } from '../../pixel/light';
import { FP_FOCAL, FP_H, FP_W, HORIZON_Y } from '../types';
import { ELEMENT_STYLE, type ArmVisual, type EnchantParticle, type FpElement, type HeroAppearance, type ItemVisual } from './appearance';
import { aura, burst, drips, embers, enchantParticles, flame, orb, smear, smoke, sparkSpray, type FxTarget } from './fxpass';
import { DEFAULT_LOOK, POSE, blendPose, drawArm, drawForearm, drawHand, drawUpperArm, gripCentre, gripFrame, gripPose, handFrame, type ArmLook, type HandPose } from './hand';
import { RAMP, fbm2, glowRamp, line, mat, rep } from './mats';
import { drawBandageRoll, drawBomb, drawScroll, drawThrowingKnife, drawVial, modelFor, type Carry, type ModelMarks, type ModelSpec } from './models';
import { TAG_ENCHANT } from './parts';
import { CLIPS, FIGHT, IDLE, VIEW_ANIMS, VIEW_FPS, type ArmPose, type ClipCtx, type FramePlan, type PropKind, type ViewAnimId } from './poses';
import { KEY_LIGHT, Solid, type Mat, type SolidLight, type V3, add, chain, cross, euler, norm, scale, sub, translate, xf, xfDir } from './solid';

export interface ViewModelFrame {
  buf: PixelBuffer;
  /** where to blit it on the 480 × 270 frame */
  x: number;
  y: number;
  /** 1 byte per pixel of `buf`: pixels that are not relit by the scene (flames, runes, glass, smears) */
  emissive?: Uint8Array;
  /** one-shot room flash while this layer fires / releases (~160 ms) */
  flash?: { color: [number, number, number]; intensity: number };
  /** which arm it is ('both' = a two-handed weapon with both hands, 'body' = boot / brow / jaws / shoulder) */
  hand?: 'main' | 'off' | 'both' | 'body' | 'belt';
  /**
   * The frame corner / edge this layer hangs on: when blitting a 480 × 270 render into a larger frame, move it by
   * the size difference on that side (br: +Δw, +Δh · bl: +0, +Δh · bc: +Δw/2, +Δh · tc: +Δw/2, +0). Not needed
   * when `frameW` / `frameH` were passed (positions are already for that frame).
   */
  anchor?: 'bl' | 'br' | 'bc' | 'tc';
}

/** A light the view model itself casts into the scene, at a screen point of the frame. */
export interface ViewLight {
  sx: number;
  sy: number;
  color: RGB;
  /** cells (multiply by the light-meter radius when `hero` is set) */
  radius: number;
  intensity: number;
  flicker: number;
  /** this is the hero's own light source (torch, lantern): the scene scales it by the light meter */
  hero?: boolean;
}

/** Where the scene's particle system should keep spawning (the view model draws its own short-lived ones). */
export interface ViewEmitter {
  kind: EnchantParticle | 'torch_embers' | 'censer_smoke' | 'powder_smoke' | 'stump_blood';
  sx: number;
  sy: number;
  /** particles per second */
  rate: number;
}

export interface HeroViewFrame {
  /** blit in order (back to front) */
  layers: ViewModelFrame[];
  lights: ViewLight[];
  emitters: ViewEmitter[];
  /** the strongest one-shot flash of this frame, if any */
  flash?: { color: [number, number, number]; intensity: number };
  events: {
    /** the blow lands / the shot leaves / the spell is released on this cel */
    impact: boolean;
    /** screen point a projectile or effect starts from on the impact cel (muzzle, palm, book), else null */
    release: { sx: number; sy: number; element?: FpElement } | null;
  };
  /** suggested offset of the world layer for this cel (dodge sweep, recoil, headbutt lunge) */
  camera: { dx: number; dy: number; shake: number };
  /** the clip has ended and the frame shows the idle pose */
  settled: boolean;
}

export interface HeroViewOptions {
  /** the clip to play (default idle; or pass `clips`) */
  anim?: ViewAnimId;
  /** ms since the clip started (loops wrap); with `clips`, the scene clock */
  tMs: number;
  /** several queued clips with their own clocks: the first one still running plays, else idle */
  clips?: readonly { anim: ViewAnimId | string; tMs: number; hand?: 'main' | 'off'; prop?: PropKind; element?: FpElement }[];
  /**
   * Size of the frame the layers are for (default 480 × 270). The arms stay anchored to the bottom corners and
   * strikes still reach the middle of the frame; `horizonY` is the scene's horizon row (default: the catalog's).
   */
  frameW?: number;
  frameH?: number;
  horizonY?: number;
  /** extra offset of the hands in px (mind tremor, breath from the scene) */
  sway?: { dx: number; dy: number };
  /** lift the hands by this many px (a HUD deck covers the bottom of the frame) */
  raise?: number;
  /**
   * 'fight': the low guard of a battle (hands in the bottom corners, weapons foreshortened down the hall, the
   * enemy lanes clear; they rise only for a clip). Default 'explore': the larger carry of the rooms.
   */
  stance?: 'explore' | 'fight';
  /** y of the lowest visible row (the top of a HUD deck): the hands are lifted to sit on it. Default: the frame's bottom. */
  floor?: number;
  /** scene clock for the idle sway and flames (default: tMs) */
  sceneMs?: number;
  /** light meter 0..100: at 0 nothing burns; the view model dims a little with it */
  light?: number;
  /** force the acting arm of a one-armed clip */
  hand?: 'main' | 'off';
  /** element of the spell / scroll being cast (default: the catalyst's, else void) */
  element?: FpElement;
  /** thing held for use_item / throw / drink (default by clip) */
  prop?: PropKind;
  /** draw the view model's own particles (embers, drips, motes). Default true. */
  particles?: boolean;
}

// ---- helpers ------------------------------------------------------------------------------------------------------

const lookOf = (ap: HeroAppearance, a: ArmVisual, seed: number): ArmLook => ({
  origin: ap.origin,
  glove: a.glove,
  sleeve: a.sleeve,
  state: a.state,
  bloody: a.bloody,
  bleeding: a.bleeding,
  fractured: a.fractured,
  gloveTrim: a.handsRarity === 'relic' ? 3 : a.handsRarity === 'rare' || a.handsRarity === 'cursed' ? 2 : a.handsRarity === 'magic' ? 1 : 0,
  sleeveTrim: a.chestRarity === 'relic' ? 3 : a.chestRarity === 'rare' || a.chestRarity === 'cursed' ? 2 : a.chestRarity === 'magic' ? 1 : 0,
  afflictedBy: a.afflictedBy,
  seed,
  chestRelic: a.chestRelic,
  handsRelic: a.handsRelic,
  prosthetic: a.prosthetic,
});

/** Hand frame of a pose: `at` is the grip point of a held thing, or the palm centre for a free hand. */
function handOf(p: ArmPose, rg: number | null): Mat {
  const H = handFrame([0, 0, 0], p.thing, p.knuckles);
  if (rg === null) return { r: H.r, t: p.at };
  const c = gripCentre(rg);
  const off = xfDir(H, [0, c[1], c[2]]);
  return { r: H.r, t: sub(p.at, off) };
}

const PROP_GRIP: Record<PropKind, number> = { vial: 2.0, flask: 2.2, bandage: 2.2, bomb: 3.0, knife: 1.1, scroll: 1.7 };

function carryOf(item: ItemVisual | null, arm: ArmVisual): Carry | 'empty' | 'stump' {
  if (arm.state === 'stump' || arm.state === 'stump_bandaged') return 'stump';
  if (!item) return 'empty';
  return modelFor(item).carry;
}

/** Ink outline round the silhouette, but not round glowing metal (its aura must touch it) or emissive pixels. */
function inkOutline(buf: PixelBuffer, tag: Uint8Array, emissive: Uint8Array, box?: readonly [number, number, number, number]): void {
  const { w, h, data } = buf;
  const x0 = Math.max(0, (box?.[0] ?? 0) - 1);
  const y0 = Math.max(0, (box?.[1] ?? 0) - 1);
  const x1 = Math.min(w - 1, (box?.[2] ?? w - 1) + 1);
  const y1 = Math.min(h - 1, (box?.[3] ?? h - 1) + 1);
  if (x1 < x0 || y1 < y0) return;
  const ink = PAL.stone[0]!;
  const solid = (k: number): boolean => data[k]! >>> 24 !== 0 && data[k] !== ink && tag[k] !== TAG_ENCHANT && !emissive[k];
  // two passes so freshly inked pixels are never read as part of the silhouette
  const todo: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const k = y * w + x;
      if (data[k]! >>> 24) continue;
      if ((x > 0 && solid(k - 1)) || (x < w - 1 && solid(k + 1)) || (y > 0 && solid(k - w)) || (y < h - 1 && solid(k + w))) todo.push(k);
    }
  }
  for (const k of todo) data[k] = ink;
}

function cropLayer(buf: PixelBuffer, emissive: Uint8Array, hand: ViewModelFrame['hand']): ViewModelFrame | null {
  const b = buf.bounds();
  if (!b) return null;
  const out = buf.crop(b.x, b.y, b.w, b.h);
  const em = new Uint8Array(b.w * b.h);
  let any = false;
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const v = emissive[(b.y + y) * buf.w + b.x + x]!;
      if (v && out.data[y * b.w + x]! >>> 24) {
        em[y * b.w + x] = 255;
        any = true;
      }
    }
  }
  return { buf: out, x: b.x, y: b.y, emissive: any ? em : new Uint8Array(b.w * b.h), hand };
}

/** Dim the unlit pixels with the light meter (the scene tints them further). */
function dim(buf: PixelBuffer, emissive: Uint8Array, light: number): void {
  const m = 0.7 + (0.3 * Math.max(0, Math.min(100, light))) / 100;
  if (m >= 0.995) return;
  const d = buf.data;
  for (let k = 0; k < d.length; k++) if (d[k]! >>> 24 && !emissive[k]) d[k] = relightColor(d[k]!, m * 1.03, m, m * 0.96);
}

/** The frame being rendered: its size, the horizon row and how far the arms' anchors moved from the 480 × 270 layout. */
interface Frame {
  w: number;
  h: number;
  cy: number;
  /** px the corners moved outward / downward relative to the authored layout */
  ax: number;
  ay: number;
}
const FRAME_480: Frame = { w: FP_W, h: FP_H, cy: HORIZON_Y, ax: 0, ay: 0 };

const solidPool = new Map<string, Solid[]>();
function takeSolid(fr: Frame = FRAME_480): Solid {
  const key = `${fr.w}x${fr.h}:${fr.cy}`;
  const s = solidPool.get(key)?.pop();
  return s ?? new Solid(fr.w, fr.h, fr.w / 2, fr.cy, FP_FOCAL);
}
function giveSolid(s: Solid): void {
  const key = `${s.w}x${s.h}:${s.cy}`;
  const list = solidPool.get(key) ?? [];
  if (list.length < 3) list.push(s);
  solidPool.set(key, list);
}

// ---- the renderer -------------------------------------------------------------------------------------------------

interface SideOut {
  layer: ViewModelFrame | null;
  lights: ViewLight[];
  emitters: ViewEmitter[];
  flash?: { color: [number, number, number]; intensity: number };
  release: { sx: number; sy: number; element?: FpElement } | null;
}

interface SideIn {
  side: 'main' | 'off';
  ap: HeroAppearance;
  plan: FramePlan;
  prev: FramePlan | null;
  /** the plan two cels back (for the fading remnant of a smear) */
  prev2: FramePlan | null;
  cel: number;
  sceneMs: number;
  light: number;
  particles: boolean;
  key: SolidLight;
  frame: Frame;
  open: number;
}

function thingFrameOf(spec: ModelSpec | null, pose: ArmPose, propRg: number | null): { H: Mat; W: Mat; rg: number | null } {
  if (propRg !== null) {
    const H = handOf(pose, propRg);
    return { H, W: gripFrame(H, propRg, 0, pose.roll ?? 0), rg: propRg };
  }
  if (!spec) {
    const H = handOf(pose, null);
    return { H, W: H, rg: null };
  }
  if (spec.carry === 'book') {
    const H = handOf(pose, null);
    return { H, W: chain(H, translate(0.4, 2.4, -3.3), euler(0, 0, 0)), rg: null };
  }
  const H = handOf(pose, spec.grip);
  const W = gripFrame(H, spec.grip, 0, pose.roll ?? 0);
  return { H, W: spec.choke ? chain(W, translate(0, -spec.choke, 0)) : W, rg: spec.grip };
}

function drawSide(i: SideIn): SideOut {
  const { side, ap, plan, cel } = i;
  const out: SideOut = { layer: null, lights: [], emitters: [], release: null };
  const pose = side === 'main' ? plan.main : plan.off;
  if (!pose) return out;
  const arm = side === 'main' ? ap.arms.main : ap.arms.off;
  const two = ap.twoHanded && side === 'main';
  if (ap.twoHanded && side === 'off') return out;
  let item = side === 'main' ? ap.main : ap.off;
  const prop = plan.prop && plan.prop.side === side ? plan.prop : null;
  if (prop) item = null;
  const spec = item ? modelFor(item) : null;
  const seed = (ap.main?.seed ?? 7) ^ (side === 'main' ? 0x51 : 0xa7);
  const look = lookOf(ap, arm, seed);
  if (plan.wrap !== undefined && side === 'off') look.wrapped = plan.wrap;

  const s = takeSolid(i.frame).begin();
  s.mirror = side === 'off';
  const { H, W, rg } = thingFrameOf(spec, pose, prop ? PROP_GRIP[prop.kind] : null);
  const stump = look.state === 'stump' || look.state === 'stump_bandaged';
  const handPose: HandPose = pose.hand ?? (rg !== null ? gripPose(rg) : spec?.carry === 'book' ? POSE.open : blendPose(POSE.fist, POSE.open, 0.35));
  const stumpEnd = drawArm(s, H, pose.elbow, handPose, look, i.sceneMs);

  let marks: ModelMarks = {};
  const lit = i.light > 0;
  if (!stump && look.state !== 'mangled') {
    if (spec && item) marks = spec.draw({ s, W, item, tMs: i.sceneMs, lit: lit && item.lit, charge: plan.chargeSide === side ? plan.charge : 0, fired: plan.fired, open: i.open });
    else if (prop) {
      switch (prop.kind) {
        case 'vial':
        case 'flask':
          drawVial(s, W, RAMP.blood, prop.level ?? 1, seed);
          break;
        case 'bandage':
          drawBandageRoll(s, W, seed, [[0, 0, -2.2], [-2.5, -1.5, -5], [-4.5, -4, -9 - 3 * Math.sin(cel * 2.1)]]);
          break;
        case 'bomb':
          marks = drawBomb(s, W, seed);
          break;
        case 'knife':
          drawThrowingKnife(s, W, PROP_ITEM);
          break;
        case 'scroll':
          drawScroll(s, chain(W, euler(0, 0, 90)), seed, plan.charge > 0.2 ? glowRamp(ELEMENT_STYLE[plan.element ?? 'void'].ramp) : null);
          break;
      }
    }
  }
  if (two && spec && spec.second !== undefined) {
    // the left hand on the same handle: a mirrored right hand whose thumb also points up the weapon
    const g2 = xf(W, [0, spec.second + (spec.choke ?? 0), 0]);
    const yAxis = xfDir(W, [0, 1, 0]);
    const xAxis = xfDir(W, [1, 0, 0]);
    const m = (v: V3): V3 => [-v[0], v[1], v[2]];
    // its elbow hangs almost straight behind and below the hand, so the forearm is a short foreshortened stub
    const e2: V3 = [g2[0] - 9, g2[1] - 16, Math.max(12, g2[2] - 17)];
    const p2: ArmPose = { at: m(g2), thing: m(yAxis), knuckles: m(xAxis), elbow: m(e2) };
    const offLook = lookOf(ap, ap.arms.off, seed ^ 0x33);
    s.mirror = true;
    drawArm(s, handOf(p2, spec.grip), p2.elbow, gripPose(spec.grip), offLook, i.sceneMs);
    s.mirror = false;
  }

  const res = s.resolve(i.key);
  const t: FxTarget = { buf: res.buf, emissive: res.emissive };
  inkOutline(res.buf, res.tag, res.emissive, s.dirtyBox());
  const P = (p: V3): [number, number] => s.project(xf(W, p));
  const pxPerCm = (p: V3): number => s.f / Math.max(6, xf(W, p)[2]);

  // the smear of a swing: the striking line swept from one cel's pose to the next. On the cel after it a short,
  // thinner, dithered remnant of the same arc still hangs behind the blade (§16).
  const sweep = (from: ArmPose | null, to: ArmPose, fade: boolean): void => {
    if (!from) return;
    const full: readonly [V3, V3] = marks.edge ?? [[0, -1, 0], [0, 6, 0]];
    const eLen = Math.hypot(full[1][0] - full[0][0], full[1][1] - full[0][1], full[1][2] - full[0][2]);
    const keep = Math.min(1, Math.max(5, eLen * 0.11) / Math.max(1, eLen));
    const at = (u: number): V3 => [full[0][0] + (full[1][0] - full[0][0]) * u, full[0][1] + (full[1][1] - full[0][1]) * u, full[0][2] + (full[1][2] - full[0][2]) * u];
    const frameOf = (p: ArmPose): Mat => thingFrameOf(spec, p, prop ? PROP_GRIP[prop.kind] : null).W;
    // the crescent is left by a short piece of the striking line: the tip when it stays in frame, else the part
    // of the edge that does (a long blade's tip passes above the screen in a cut)
    let head = 1;
    const W0 = frameOf(from);
    const W1 = frameOf(to);
    const inFrame = (q: [number, number]): boolean => q[0] > -20 && q[0] < res.buf.w + 20 && q[1] > -30 && q[1] < res.buf.h + 20;
    for (; head > 0.45; head -= 0.1) if (inFrame(s.project(xf(W0, at(head)))) || inFrame(s.project(xf(W1, at(head))))) break;
    const edge: readonly [V3, V3] = [at(Math.max(0, head - keep * (fade ? 0.5 : 1))), at(head)];
    const segs: [number, number, number, number][] = [];
    const n = 12;
    for (let k = fade ? 7 : 0; k <= n; k++) {
      const u = k / n;
      const mid: ArmPose = { at: [from.at[0] + (to.at[0] - from.at[0]) * u, from.at[1] + (to.at[1] - from.at[1]) * u, from.at[2] + (to.at[2] - from.at[2]) * u], thing: norm([from.thing[0] + (to.thing[0] - from.thing[0]) * u, from.thing[1] + (to.thing[1] - from.thing[1]) * u, from.thing[2] + (to.thing[2] - from.thing[2]) * u]), knuckles: norm([from.knuckles[0] + (to.knuckles[0] - from.knuckles[0]) * u, from.knuckles[1] + (to.knuckles[1] - from.knuckles[1]) * u, from.knuckles[2] + (to.knuckles[2] - from.knuckles[2]) * u]), elbow: to.elbow, roll: to.roll };
      const Wk = frameOf(mid);
      const pa = xf(Wk, edge[0]);
      const pb = xf(Wk, edge[1]);
      // behind the camera nothing leaves a trail
      if (pa[2] < 12 || pb[2] < 12) continue;
      const a = s.project(pa);
      const b = s.project(pb);
      segs.push([a[0], a[1], b[0], b[1]]);
    }
    const el = item?.enchant ? glowRamp(ELEMENT_STYLE[item.enchant.element].ramp) : null;
    // drawn under the arm: only into empty pixels
    const under: FxTarget = { buf: new PixelBuffer(res.buf.w, res.buf.h), emissive: new Uint8Array(res.buf.w * res.buf.h) };
    if (fade) smear(under, segs, el ? el[4]! : PAL.steel[6]!, el ? el[4]! : PAL.steel[6]!, el ? el[3]! : PAL.steel[5]!, 0.62);
    else smear(under, segs, el ? el[6]! : PAL.steel[8]!, el ? el[4]! : PAL.steel[6]!, el ? el[3]! : PAL.steel[5]!);
    const d = res.buf.data;
    for (let k = 0; k < d.length; k++) {
      if (!(d[k]! >>> 24) && under.buf.data[k]! >>> 24) {
        d[k] = under.buf.data[k]!;
        res.emissive[k] = 255;
      }
    }
  };
  if (!stump && i.prev) {
    const prevPose = side === 'main' ? i.prev.main : i.prev.off;
    if (plan.smear === side || plan.smear === 'both') sweep(prevPose, pose, false);
    else if (plan.smearFade === side && i.prev2) sweep(side === 'main' ? i.prev2.main : i.prev2.off, prevPose ?? pose, true);
  }

  // fire on the head of a torch, a bomb's fuse
  if (marks.flame && (item ? item.lit && lit : true)) {
    const [fx, fy] = P(marks.flame.at);
    const size = marks.flame.size * pxPerCm(marks.flame.at);
    const tint = item?.hint?.glow ? glowRamp(ELEMENT_STYLE[item.enchant?.element ?? 'fire'].ramp) : glowRamp('gold');
    flame(t, fx, fy, size, cel, seed, tint, side === 'off' ? 0.06 : -0.06);
    if (i.particles) embers(t, fx, fy - size * 0.7, size * 0.35, size * 1.6, cel, seed, tint, 5);
    out.emitters.push({ kind: 'torch_embers', sx: fx, sy: Math.round(fy - size * 0.6), rate: 6 });
  }
  // the hero's own light source
  if (item && item.lit && lit && (item.weaponType === 'torch' || item.weaponType === 'lantern' || item.baseId === 'holy_censer')) {
    const g = marks.glow ?? marks.flame?.at ?? [0, 0, 0];
    const [lx, ly] = P(g);
    out.lights.push({ sx: lx, sy: ly, color: ap.light.color, radius: ap.light.radiusMul, intensity: 1, flicker: ap.light.flicker, hero: ap.light.item?.instanceId === item.instanceId });
    if (item.baseId === 'holy_censer') {
      if (i.particles) for (let k = 0; k < 4; k++) smoke(t, lx + Math.sin(cel * 0.35 + k * 1.9) * (2 + k * 2.5), ly - 22 - k * 10 - ((cel * 2) % 10), 4 + k * 2.2, 0.8 - k * 0.17, seed + k, item.relicId === 'the_weeping_censer' ? [PAL.blood[2]!, PAL.blood[4]!] : [PAL.stone[4]!, PAL.stone[6]!]);
      out.emitters.push({ kind: 'censer_smoke', sx: lx, sy: ly - 20, rate: 3 });
    }
  }
  // enchant: aura hugging the metal, particles off the edge, a tinted light
  if (item?.enchant) {
    const st = ELEMENT_STYLE[item.enchant.element];
    const ramp = glowRamp(st.ramp);
    aura(t, res.tag, TAG_ENCHANT, ramp, item.enchant.intensity, cel, seed);
    if (marks.edge) {
      const a = P(marks.edge[0]);
      const b = P(marks.edge[1]);
      if (i.particles) enchantParticles(t, item.enchant.element, a[0], a[1], b[0], b[1], item.enchant.intensity, cel, seed);
      const mx = Math.round((a[0] + b[0]) / 2);
      const my = Math.round((a[1] + b[1]) / 2);
      out.lights.push({ sx: mx, sy: my, color: st.light, radius: st.radius * item.enchant.intensity, intensity: 0.5 + 0.5 * item.enchant.intensity, flicker: st.flicker });
      out.emitters.push({ kind: st.particle, sx: mx, sy: my, rate: 2 + item.enchant.intensity * 6 });
    }
  }
  // blood off a wet weapon
  if (item && item.bloodied > 0.7 && marks.edge && i.particles) {
    const a = P(marks.edge[0]);
    const b = P(marks.edge[1]);
    drips(t, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[0], b[1], cel, seed + 5, glowRamp('blood'), 2);
  }
  // a raw stump keeps dripping
  if (stumpEnd && look.bleeding) {
    const e = s.project(stumpEnd);
    if (i.particles) drips(t, e[0] - 5, e[1] + 3, e[0] + 5, e[1] + 3, cel, seed + 9, glowRamp('blood'), 3);
    out.emitters.push({ kind: 'stump_blood', sx: e[0], sy: e[1], rate: 2 });
  } else if (look.state === 'mangled' && i.particles) {
    const e = s.project(xf(H, [0, 8, -2]));
    drips(t, e[0] - 6, e[1], e[0] + 6, e[1] + 2, cel, seed + 9, glowRamp('blood'), 2);
  }
  if (plan.spray === side && stumpEnd) {
    const e = s.project(stumpEnd);
    for (let k = 0; k < 14; k++) {
      const a = -2.4 + noise3(k, seed, 1) * 1.6;
      const d = (6 + noise3(k, seed, 2) * 26) * (0.6 + (cel % 3) * 0.3);
      const px = Math.round(e[0] + Math.cos(a) * d);
      const py = Math.round(e[1] + Math.sin(a) * d + d * d * 0.012);
      const bw = res.buf.w;
      if (px < 0 || py < 0 || px >= bw || py >= res.buf.h || res.buf.data[py * bw + px]! >>> 24) continue;
      res.buf.data[py * bw + px] = PAL.blood[k % 3 === 0 ? 6 : 4]!;
      if (px + 1 < bw && !(res.buf.data[py * bw + px + 1]! >>> 24)) res.buf.data[py * bw + px + 1] = PAL.blood[3]!;
    }
  }
  // gathered power: an orb in the claw or above the page, released as a burst
  if (plan.chargeSide === side && plan.charge > 0.05) {
    const el = plan.element ?? item?.enchant?.element ?? 'void';
    const st = ELEMENT_STYLE[el];
    const c: [number, number] = spec && marks.glow ? P(marks.glow) : s.project(xf(H, pose.hand === POSE.flat ? [1, 13, -1] : [0.5, 2.5, -5.5]));
    if (plan.impact) {
      burst(t, c[0], c[1] - (spec ? 10 : 0), 24, cel, seed, glowRamp(st.ramp), 9);
      sparkSpray(t, c[0], c[1] - (spec ? 10 : 0), 0, -1, 1.1, seed, glowRamp(st.ramp), 18);
      out.flash = { color: [st.light[0], st.light[1], st.light[2]], intensity: 0.9 };
    } else if (!(spec?.carry === 'hang') && !(prop && prop.kind !== 'scroll')) orb(t, c[0], c[1] - (spec ? 10 : 0), plan.charge, cel, seed, el);
    out.lights.push({ sx: c[0], sy: c[1], color: st.light, radius: st.radius * (0.4 + plan.charge), intensity: plan.charge, flicker: st.flicker });
    if (plan.impact) out.release = { sx: c[0], sy: c[1], element: el };
  }
  // powder flash and smoke
  if (marks.muzzle && (plan.muzzle > 0 || (plan.fired > 0 && cel >= 0))) {
    const mz = P(marks.muzzle.at);
    const k = pxPerCm(marks.muzzle.at);
    if (plan.muzzle > 0) {
      // a tongue of fire out of the bore, a star at its root, burning grains flying, the pan flashing
      const tip = P([marks.muzzle.at[0] + (plan.muzzle > 0.7 ? 13 : 7), marks.muzzle.at[1], marks.muzzle.at[2]]);
      const gold = glowRamp('gold');
      const steps = Math.max(2, Math.ceil(Math.hypot(tip[0] - mz[0], tip[1] - mz[1])));
      for (let q = 0; q <= steps; q++) {
        const u = q / steps;
        const rr = (plan.muzzle > 0.7 ? 1.9 : 1.2) * k * (0.35 + Math.sin(Math.min(1, u * 1.5) * Math.PI) * 0.75) * (1 - u * 0.5);
        const cxp = mz[0] + (tip[0] - mz[0]) * u;
        const cyp = mz[1] + (tip[1] - mz[1]) * u;
        for (let dy = -Math.ceil(rr); dy <= Math.ceil(rr); dy++) {
          for (let dx = -Math.ceil(rr); dx <= Math.ceil(rr); dx++) {
            const d = Math.hypot(dx, dy) / (rr + 0.01);
            if (d > 1) continue;
            const X = Math.round(cxp + dx);
            const Y = Math.round(cyp + dy);
            if (X < 0 || Y < 0 || X >= res.buf.w || Y >= res.buf.h) continue;
            res.buf.data[Y * res.buf.w + X] = gold[d < 0.4 ? 6 : d < 0.7 ? 5 : d < 0.9 ? 4 : 3]!;
            res.emissive[Y * res.buf.w + X] = 255;
          }
        }
      }
      burst(t, mz[0], mz[1], (plan.muzzle > 0.7 ? 3.4 : 2.2) * k, cel, seed, gold, 7);
      sparkSpray(t, tip[0], tip[1], tip[0] - mz[0], tip[1] - mz[1], plan.muzzle > 0.7 ? 0.7 : 1.6, seed, gold, 14);
      out.flash = { color: [1.25, 1, 0.72], intensity: plan.muzzle >= 1 ? 1 : 0.45 };
      const pan = P([6.6, 7.2, -2.1]);
      burst(t, pan[0], pan[1], 1.4 * k, cel + 1, seed + 1, gold, 5);
      if (plan.impact) out.release = { sx: mz[0], sy: mz[1] };
      out.emitters.push({ kind: 'powder_smoke', sx: mz[0], sy: mz[1], rate: 20 });
    } else if (i.particles && cel >= 1 && cel <= 5) {
      // powder smoke rolling off the muzzle and the pan after the shot
      for (let q = 0; q < 3; q++) smoke(t, mz[0] + (q - 1) * 5 + cel * 1.5, mz[1] - 4 - cel * 3 - q * 4, 6 + cel * 1.6 + q * 2, 0.95 - cel * 0.15, seed + q, [PAL.stone[4]!, PAL.stone[6]!]);
    }
  }
  // a clash of steel
  if (plan.spark > 0 && marks.edge && (plan.smear === side || VIEW_SIDE_OK)) {
    const a = P(marks.edge[0]);
    const b = P(marks.edge[1]);
    const mx = a[0] + (b[0] - a[0]) * 0.3;
    const my = a[1] + (b[1] - a[1]) * 0.3;
    if (plan.spark >= 1) {
      burst(t, mx, my, 9, cel, seed, glowRamp('gold'), 8);
      out.flash = { color: [1.15, 1.05, 0.85], intensity: 0.5 };
    }
    sparkSpray(t, mx, my, side === 'main' ? -1 : 1, -0.6, plan.spark >= 1 ? 0.8 : 1.9, seed, glowRamp('gold'), 12);
  }

  dim(res.buf, res.emissive, i.light);
  out.layer = cropLayer(res.buf, res.emissive, two ? 'both' : side);
  if (out.layer) out.layer.anchor = side === 'off' ? 'bl' : 'br';
  if (out.layer && out.flash) out.layer.flash = out.flash;
  if (!out.release && plan.impact) {
    const e = marks.edge ? P(marks.edge[1]) : s.project(xf(H, [0, 5, 0]));
    out.release = { sx: e[0], sy: e[1] };
  }
  giveSolid(s);
  return out;
}

const VIEW_SIDE_OK = true;
const NIGHT: readonly number[] = (PAL as unknown as Record<string, readonly number[]>).night ?? PAL.stone;

/** A stand-in item for props that reuse blade paint. */
const PROP_ITEM: ItemVisual = {
  instanceId: 'prop',
  baseId: 'throwing_knives',
  model: 'throwing_knives',
  name: 'Throwing Knife',
  weaponType: null,
  hands: 1,
  rarity: 'common',
  relicId: null,
  seed: 77,
  ilvl: 1,
  tags: [],
  affixIds: [],
  ornament: 0,
  wear: 0.2,
  bloodied: 0,
  engraving: 'none',
  gem: null,
  sockets: [],
  coating: null,
  enchant: null,
  lit: false,
  palette: null,
  hint: null,
};

// ---- body overlays ------------------------------------------------------------------------------------------------

const I3: Mat = { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

/**
 * A front kick: the shin shoots out from under the frame and the boot stands up at its end, sole to the target —
 * the viewer sees the instep (laces, straps, toe cap) from behind. `k` 0..1 = extension.
 */
function drawBoot(ap: HeroAppearance, k: number, key: SolidLight, light: number, fr: Frame): ViewModelFrame | null {
  const leg = ap.legs.right.state === 'intact' || ap.legs.right.state === 'prosthetic' ? ap.legs.right : ap.legs.left;
  const s = takeSolid(fr).begin();
  const drop = (fr.ay * 60) / FP_FOCAL;
  const e = k * k * (3 - 2 * k);
  const knee: V3 = [7, -58 + 16 * e - drop, 20 + 18 * e];
  const ankle: V3 = [3.5 - e, -44 + 22 * e - drop, 40 + 34 * e];
  const dir = norm(sub(ankle, knee));
  const plate = leg.boot === 'plate';
  const peg = leg.state === 'prosthetic';
  const legRamp = plate ? RAMP.steel : leg.boot === 'bare' ? RAMP.flesh : leg.boot === 'cloth' ? RAMP.wool : RAMP.leather;
  const seed = 5;
  s.part();
  if (peg) {
    // a wooden peg with an iron ferrule: the butt end is the weapon
    s.tube(I3, mat(RAMP.wood, { paint: (p) => {
      p.l += Math.sin(p.u * 3) * 0.08;
      if (rep(p.v, 9) < 0.8) p.ramp = RAMP.iron;
    } }), [knee, add(ankle, scale(dir, 10))], [5.2, 3.0], { seg: 9 });
  } else {
    s.tube(I3, mat(legRamp, { spec: plate ? 14 : 0, paint: (p) => {
      // the shin: a greave's ridge and lames, or a laced boot leg with a turned cuff
      if (plate) {
        if (line(Math.sin(p.u / 6 + 1.6), 0.04, p.px)) p.l += 0.22;
        if (rep(p.v, 9) < 0.5) p.l -= 0.3;
        else if (rep(p.v, 9) < 1.1) p.l += 0.14;
      } else {
        p.l += (fbm2(p.u * 0.6, p.v * 0.6, seed, 2) - 0.5) * 0.22;
        const a = Math.sin(p.u / 6 + 1.6);
        if (Math.abs(a) < 0.2 && rep(p.v, 3) < 0.7) {
          p.ramp = RAMP.ash;
          p.l += 0.2;
        } else if (line(a, 0.03, p.px)) p.l -= 0.3;
        if (rep(p.v, 3) > 1.3 && rep(p.v, 3) < 1.9 && Math.abs(Math.abs(a) - 0.26) < 0.05) p.l -= 0.3;
      }
    } }), [knee, ankle], [8.2, 5.4], { seg: 12, capA: false });
    // the foot, cocked back at the ankle: toes up and turned out, so the boot's profile reads (heel, arch, toe)
    const toeDir: V3 = norm([-0.5, 0.78, 0.36]);
    const heel: V3 = add(ankle, [0.6, -4.2, 1.5]);
    const mid: V3 = add(heel, scale(toeDir, 12));
    const toe: V3 = add(heel, scale(toeDir, 24));
    const soleN: V3 = norm(cross(toeDir, [0.6, 0.5, -0.62]));
    const upper = mat(legRamp, { spec: plate ? 12 : 0, paint: (p) => {
      if (plate) {
        // sabaton lames
        const f = rep(p.v, 4.2);
        p.l += f < 0.5 ? -0.32 : f < 1.2 ? 0.16 : 0;
        return;
      }
      p.l += (fbm2(p.u * 0.6, p.v * 0.6, seed + 3, 2) - 0.5) * 0.22;
      // vamp seam, toe cap line, an ankle strap with a buckle, scuffs
      if (line(p.v - 16.5, 0.12, p.px) || line(p.v - 5.5, 0.1, p.px)) p.l -= 0.3;
      if (p.v > 16.6) p.l += 0.1;
      if (p.v > 2.2 && p.v < 4.4) {
        p.l -= 0.14;
        if (rep(p.u, 9) < 1.8) {
          p.ramp = RAMP.iron;
          p.l += 0.35;
        }
      }
      if (fbm2(p.u * 0.35 + 2, p.v * 0.3, seed + 9, 2) > 0.66) p.ramp = RAMP.darkWood;
    } });
    s.part();
    s.tube(I3, upper, [heel, mid, toe], [5.2, 5.0, 4.3], { seg: 12, squash: 0.82, up: soleN });
    // the sole: a dark slab under the foot with a stacked heel and a row of hobnails along its edge
    const soleM = mat(RAMP.darkLeather, { paint: (p) => {
      if (rep(p.v, 2.6) < 0.7 && Math.abs(Math.sin(p.u / 4.5)) > 0.8) {
        p.ramp = RAMP.steel;
        p.l += 0.45;
      }
      if (line(rep(p.v, 9) - 0.2, 0.1, p.px)) p.l -= 0.2;
    } });
    s.part();
    s.tube(I3, soleM, [add(heel, scale(soleN, 3.6)), add(mid, scale(soleN, 3.3)), add(toe, scale(soleN, 2.6))], [4.9, 4.7, 4.0], { seg: 10, squash: 0.35, up: soleN });
    s.tube(I3, soleM, [add(heel, scale(soleN, 5.2)), add(add(heel, scale(toeDir, 6)), scale(soleN, 5.2))], [4.4, 4.4], { seg: 8, squash: 0.5, up: soleN });
  }
  const res = s.resolve(key);
  inkOutline(res.buf, res.tag, res.emissive, s.dirtyBox());
  dim(res.buf, res.emissive, light);
  const layer = cropLayer(res.buf, res.emissive, 'body');
  if (layer) layer.anchor = 'bc';
  giveSolid(s);
  return layer;
}

/** The shoulder and upper arm driven in from the main-hand corner (shoulder charge). `k` 0..1. */
function drawShoulder(ap: HeroAppearance, k: number, key: SolidLight, light: number, fr: Frame): ViewModelFrame | null {
  const s = takeSolid(fr).begin();
  const look = lookOf(ap, ap.arms.main, 91);
  const ax = (fr.ax * 16) / FP_FOCAL;
  const ay = (fr.ay * 16) / FP_FOCAL;
  const from: V3 = [34 + ax - 6 * k, -34 - ay + 4 * k, 9];
  const to: V3 = [22 + ax - 13 * k, -17 - ay + 9 * k, 15 + 9 * k];
  drawUpperArm(s, from, to, look, 12.5);
  const res = s.resolve(key);
  inkOutline(res.buf, res.tag, res.emissive, s.dirtyBox());
  dim(res.buf, res.emissive, light);
  const layer = cropLayer(res.buf, res.emissive, 'body');
  if (layer) layer.anchor = 'br';
  giveSolid(s);
  return layer;
}

/** The hero's own brow and hair coming down into frame (headbutt). `k` 0..1. */
function drawBrow(ap: HeroAppearance, k: number, cel: number, impact: boolean, fr: Frame): ViewModelFrame | null {
  const W = fr.w;
  const buf = new PixelBuffer(W, fr.h);
  const em = new Uint8Array(W * fr.h);
  const depth = Math.round((26 + 66 * k) * (fr.h / FP_H));
  const hood = ap.origin === 'hunter' || ap.origin === 'occultist';
  for (let x = 0; x < W; x++) {
    const u = (x - W / 2) / (W / 2);
    // a hood's peak or a helm's brow ridge: lowest in the middle, strands / dents along the edge
    const edge = depth * (hood ? 1 - Math.pow(Math.abs(u), 1.6) * 0.75 : 0.72 + 0.28 * Math.cos(u * Math.PI)) + (hood ? Math.sin(x * 0.7) * 2 + noise3(x >> 1, 3, 5) * 6 : 0);
    for (let y = 0; y < edge && y < fr.h; y++) {
      const d = edge - y;
      let c: number;
      if (d < 2) c = hood ? PAL.stone[4]! : PAL.steel[5]!;
      else if (d < 5) c = hood ? PAL.stone[2]! : PAL.steel[3]!;
      else if (d < 12 && !hood) c = PAL.steel[2]!;
      else if (hood && (x + (y >> 1)) % 9 === 0 && d < 30) c = NIGHT[2]!;
      else c = NIGHT[1]!;
      // rivets along a helm's brow
      if (!hood && d > 6 && d < 9 && x % 22 < 3) c = PAL.steel[6]!;
      buf.data[y * W + x] = c;
    }
  }
  const t: FxTarget = { buf, emissive: em };
  if (impact) {
    burst(t, W / 2, depth + 8, 20, cel, 3, glowRamp('bone'), 9);
    sparkSpray(t, W / 2, depth + 8, 0, 1, 0.9, 5, glowRamp('blood'), 16);
  } else if (k > 0.8) sparkSpray(t, W / 2, depth + 8, 0, 1, 2.2, 5, glowRamp('blood'), 16);
  const layer = cropLayer(buf, em, 'body');
  if (layer) layer.anchor = 'tc';
  return layer;
}

/** Jaws closing over the frame (bite). `k` 0..1 = how far shut. */
function drawTeeth(ap: HeroAppearance, k: number, impact: boolean, fr: Frame): ViewModelFrame | null {
  const W = fr.w;
  const H = fr.h;
  const buf = new PixelBuffer(W, H);
  const em = new Uint8Array(W * H);
  const sc = H / FP_H;
  const gap = Math.round((118 * (1 - k) + 6) * sc);
  const midY = Math.round(H * 0.49);
  const tooth = (cx: number, base: number, w: number, hgt: number, dir: 1 | -1, seed: number): void => {
    for (let j = 0; j < hgt; j++) {
      const f = j / hgt;
      // incisors are blunt, canines pointed
      const half = (w / 2) * (hgt > w * 1.5 ? 1 - Math.pow(f, 1.4) * 0.92 : f > 0.8 ? 1 - (f - 0.8) * 2.5 : 1);
      for (let dx = -Math.ceil(half); dx <= Math.ceil(half); dx++) {
        if (Math.abs(dx) > half) continue;
        const x = Math.round(cx + dx);
        const y = base + dir * j;
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        const sh = dx / (half + 0.5);
        let c = PAL.bone[sh < -0.5 ? 5 : sh > 0.45 ? 2 : sh > 0.1 ? 3 : 4]!;
        if (f < 0.18) c = PAL.bone[1]!;
        if (noise3(x, y >> 1, seed) > 0.93) c = PAL.bone[2]!;
        if (Math.abs(dx) >= half - 0.6 || j === hgt - 1) c = PAL.bone[1]!;
        // blood running in the gaps once it has bitten
        if (k > 0.95 && f > 0.55 && noise3(x >> 1, seed, 9) > 0.6) c = PAL.blood[f > 0.8 ? 5 : 3]!;
        buf.data[y * W + x] = c;
      }
    }
  };
  for (const dir of [1, -1] as const) {
    const lip = dir === 1 ? midY - gap / 2 - Math.round(30 * sc) : midY + gap / 2 + Math.round(30 * sc);
    // gums and the dark of the mouth behind
    for (let x = 0; x < W; x++) {
      const u = (x - W / 2) / (W / 2);
      const arc = Math.round(18 * sc * u * u);
      const g = Math.round(lip - dir * arc);
      for (let y = dir === 1 ? 0 : H - 1; dir === 1 ? y <= g : y >= g; y += dir) {
        if (y < 0 || y >= H) continue;
        const d = Math.abs(g - y);
        buf.data[y * W + x] = d < 3 ? PAL.blood[3]! : d < 7 ? PAL.blood[2]! : d < 14 ? PAL.blood[1]! : d < 24 ? PAL.blood[0]! : NIGHT[0]!;
        if (d < 14 && (x + y) % 7 === 0) buf.data[y * W + x] = PAL.flesh[d < 6 ? 2 : 1]!;
      }
    }
    // the teeth: uneven, some broken, canines long
    let x = 6;
    let idx = 0;
    while (x < W - 6) {
      const u = (x - W / 2) / (W / 2);
      const canine = Math.abs(Math.abs(u) - 0.42) < 0.07;
      const w = Math.round((canine ? 30 : Math.abs(u) < 0.36 ? 34 + (idx % 3) * 3 : 38) * sc);
      const broken = noise3(idx, dir, ap.main?.seed ?? 3) > 0.86;
      const hgt = Math.round((canine ? 46 : Math.abs(u) < 0.36 ? 30 : 24) * (broken ? 0.55 : 1) * sc);
      const arc = Math.round(18 * sc * u * u);
      tooth(x + w / 2, Math.round(lip - dir * arc), w - 3, hgt, dir, idx * 7 + (dir > 0 ? 1 : 2));
      x += w;
      idx++;
    }
  }
  const t: FxTarget = { buf, emissive: em };
  if (impact) sparkSpray(t, W / 2, midY, 0, -1, 1.2, 9, glowRamp('blood'), 24);
  const layer = cropLayer(buf, em, 'body');
  if (layer) layer.anchor = 'tc';
  return layer;
}

/** A lantern hung on the belt, low in the off-hand corner (no arm). */
function drawBeltLantern(ap: HeroAppearance, sceneMs: number, light: number, key: SolidLight, sway: V3, fr: Frame, raise = 0): { layer: ViewModelFrame | null; light: ViewLight | null } {
  const item = ap.light.item;
  if (!item) return { layer: null, light: null };
  const s = takeSolid(fr).begin();
  s.mirror = true;
  const z = 44;
  const W = chain(translate(21 + sway[0] + (fr.ax * z) / FP_FOCAL, -8.5 + sway[1] - ((fr.ay - raise) * z) / FP_FOCAL, z), euler(0, 0, 0));
  // a hook and strap from above the frame's corner
  s.part();
  s.ribbon(W, mat(RAMP.leather, { paint: (p) => {
    if (line(Math.abs(p.u) - 0.9, 0.08, p.px)) p.l -= 0.25;
    if (rep(p.v, 2.2) < 0.4 && Math.abs(p.u) < 0.3) p.l += 0.3;
  } }), [[6, -40, -6], [3, -14, -2], [0.6, 0.6, 0]], 2.2);
  const spec = modelFor(item);
  const marks = spec.draw({ s, W, item, tMs: sceneMs, lit: light > 0, charge: 0, fired: 0, open: 1 });
  const res = s.resolve(key);
  inkOutline(res.buf, res.tag, res.emissive, s.dirtyBox());
  dim(res.buf, res.emissive, light);
  const g = s.project(xf(W, marks.glow ?? [0, -18, 0]));
  const layer = cropLayer(res.buf, res.emissive, 'belt');
  if (layer) layer.anchor = 'bl';
  giveSolid(s);
  return { layer, light: light > 0 ? { sx: g[0], sy: g[1], color: ap.light.color, radius: ap.light.radiusMul, intensity: 1, flicker: ap.light.flicker, hero: true } : null };
}

// ---- entry point --------------------------------------------------------------------------------------------------

const cache = new Map<string, HeroViewFrame>();
const sig = new WeakMap<HeroAppearance, string>();
const CACHE_MAX = 640;

function signature(ap: HeroAppearance): string {
  let v = sig.get(ap);
  if (!v) {
    v = JSON.stringify(ap);
    sig.set(ap, v);
  }
  return v;
}

/** Which arm performs a one-armed clip for this hero. */
export function actingSide(ap: HeroAppearance, anim: ViewAnimId, forced?: 'main' | 'off'): 'main' | 'off' {
  if (forced) return forced;
  const carry = { main: carryOf(ap.main, ap.arms.main), off: carryOf(ap.off, ap.arms.off) };
  const has = (side: 'main' | 'off', ...kinds: (Carry | 'empty' | 'stump')[]): boolean => kinds.includes(carry[side]);
  switch (anim) {
    case 'shoot':
    case 'reload':
      return has('off', 'pistol') || !has('main', 'pistol') ? 'off' : 'main';
    case 'cast':
      if (has('off', 'book', 'hang')) return 'off';
      if (has('main', 'book', 'hang')) return 'main';
      if (ap.twoHanded) return 'main';
      return has('off', 'empty') || !has('main', 'empty') ? 'off' : 'main';
    case 'block':
      return has('off', 'shield') || !ap.main ? 'off' : has('main', 'shield') ? 'main' : has('off', 'empty', 'stump') ? 'main' : 'off';
    case 'punch':
      if (has('off', 'empty')) return 'off';
      if (has('main', 'empty')) return 'main';
      return has('off', 'stump') ? 'main' : 'off';
    case 'stump_bash':
      return has('main', 'stump') || !has('off', 'stump') ? 'main' : 'off';
    case 'drink':
    case 'use_item':
    case 'raise_light':
      if (anim === 'raise_light' && has('main', 'torch', 'hang')) return 'main';
      return ap.twoHanded || has('off', 'stump') ? 'main' : 'off';
    case 'slash':
    case 'thrust':
    case 'smash':
    case 'parry':
    case 'throw':
      return ap.offHandWield || has('main', 'stump') || (!ap.main && ap.off && !has('off', 'shield', 'book', 'hang', 'torch', 'pistol')) ? 'off' : 'main';
    default:
      return VIEW_ANIMS[anim].hand === 'off' ? 'off' : 'main';
  }
}

/** The idle pose of both arms for this hero (authored for the right side; the off arm is drawn mirrored). */
export function idlePoses(ap: HeroAppearance, stance: 'explore' | 'fight' = 'explore'): { main: ArmPose; off: ArmPose; mainCarry: Carry | 'empty' | 'stump'; offCarry: Carry | 'empty' | 'stump' } {
  const mainCarry = carryOf(ap.main, ap.arms.main);
  const offCarry = carryOf(ap.off, ap.arms.off);
  const table = stance === 'fight' ? FIGHT : IDLE;
  let main = table[mainCarry];
  let off = table[offCarry];
  const mn = stance === 'fight' ? undefined : ap.main ? modelFor(ap.main).nudge : undefined;
  const on = stance === 'fight' ? undefined : ap.off ? modelFor(ap.off).nudge : undefined;
  if (mn) main = { ...main, at: add(main.at, mn) };
  if (on) off = { ...off, at: add(off.at, on) };
  // a mangled arm hangs
  // a ruined arm is cradled up in view: mangled fingers hang wrong, a dressed hand is held half open
  const hurt = (st: string): ArmPose | null => (st === 'mangled' ? { ...IDLE.empty, at: [15, -12.5, 46], elbow: [34, -34, 26], hand: POSE.limp } : st === 'bandaged' ? { ...IDLE.empty, at: [15, -12.5, 46], elbow: [34, -34, 26], hand: blendPose(POSE.open, POSE.fist, 0.4) } : null);
  main = hurt(ap.arms.main.state) ?? main;
  off = hurt(ap.arms.off.state) ?? off;
  // an empty hook or clockwork hand is carried in view like a weapon (it is one)
  // (turned so the hook's curl lies in the picture plane)
  const bare: ArmPose = { ...(stance === 'fight' ? FIGHT.small : { ...IDLE.small, at: [14, -13, 46] as V3, elbow: [34, -34, 26] as V3 }), thing: norm([-0.1, 0.3, 0.95]), knuckles: norm([-0.92, -0.36, 0.1]), hand: undefined };
  if (!ap.main && ap.arms.main.state === 'prosthetic') main = bare;
  if (!ap.off && ap.arms.off.state === 'prosthetic') off = bare;
  return { main, off, mainCarry, offCarry };
}

const isAnim = (a: string): a is ViewAnimId => Object.prototype.hasOwnProperty.call(VIEW_ANIMS, a);

/**
 * Render the hero's arms for one cel. Deterministic in (appearance, options); cached per cel.
 * After a one-shot clip ends the frame settles into idle (`settled`).
 */
export function renderHeroView(ap: HeroAppearance, o: HeroViewOptions): HeroViewFrame {
  // the clip: `anim`, or the first queued clip that is still running
  let animIn: ViewAnimId = o.anim ?? 'idle';
  let tMs = Math.max(0, o.tMs);
  let hand = o.hand;
  let prop = o.prop;
  let element = o.element;
  const sceneMs = Math.max(0, o.sceneMs ?? o.tMs);
  if (o.clips) {
    animIn = 'idle';
    for (const c of o.clips) {
      if (!isAnim(c.anim)) continue;
      const ci = VIEW_ANIMS[c.anim];
      if (c.tMs < 0 || (!ci.loop && c.tMs >= ci.durationMs)) continue;
      animIn = c.anim;
      tMs = c.tMs;
      hand = c.hand ?? hand;
      prop = c.prop ?? prop;
      element = c.element ?? element;
      break;
    }
  }
  const info = VIEW_ANIMS[animIn];
  const light = o.light ?? 100;
  let f = Math.floor((tMs * VIEW_FPS) / 1000);
  let anim = animIn;
  let settled = false;
  if (info.loop) f %= info.frames;
  else if (f >= info.frames) {
    anim = 'idle';
    settled = true;
    f = 0;
  }
  // loops follow the scene clock (40 cels: breath, flames); one-shot clips are keyed by their own frame, so a
  // replayed clip hits the cache
  const cel = VIEW_ANIMS[anim].loop ? Math.floor(((anim === 'idle' ? sceneMs : tMs) * VIEW_FPS) / 1000) % 40 : f;
  const flashOn = tMs < 160;
  const side = actingSide(ap, anim, hand);
  const fw = Math.max(FP_W, Math.round(o.frameW ?? FP_W));
  const fh = Math.max(FP_H, Math.round(o.frameH ?? FP_H));
  const cy = Math.round(o.horizonY ?? (fh === FP_H ? HORIZON_Y : (fh * HORIZON_Y) / FP_H));
  const fr: Frame = { w: fw, h: fh, cy, ax: (fw - FP_W) / 2, ay: fh - FP_H - (cy - HORIZON_Y) };
  const swx = Math.round(o.sway?.dx ?? 0);
  const swy = Math.round(o.sway?.dy ?? 0);
  const stance = o.stance ?? 'explore';
  const raise = Math.round(Math.max(o.raise ?? 0, o.floor !== undefined ? fh - o.floor : 0));
  const key = `${signature(ap)}|${anim}|${f}|${cel}|${Math.round(light)}|${side}|${element ?? ''}|${prop ?? ''}|${o.particles === false ? 0 : 1}|${flashOn ? 1 : 0}|${fw}x${fh}:${cy}|${swx},${swy},${raise}|${stance}`;
  const hit = cache.get(key);
  if (hit) return settled === hit.settled ? hit : { ...hit, settled };

  const ip = idlePoses(ap, stance);
  // breath (a slow figure of eight, 1–2 px) and the mind's tremor
  const a = (cel / 40) * Math.PI * 2;
  const tremor = ap.mind.tremor;
  const jx = tremor ? (noise3(cel, 1, 77) - 0.5) * 0.32 * tremor : 0;
  const jy = tremor ? (noise3(cel, 2, 77) - 0.5) * 0.32 * tremor : 0;
  const breathes = VIEW_ANIMS[anim].loop;
  const swayM: V3 = breathes ? [Math.round(Math.sin(a) * 1.4) * 0.14 + jx, Math.round(Math.sin(a * 2) * 1.2) * 0.13 + jy, 0] : [jx, jy, 0];
  const swayO: V3 = breathes ? [Math.round(Math.sin(a + 1.1) * 1.4) * 0.14 - jx, Math.round(Math.sin(a * 2 + 0.9) * 1.2) * 0.13 + jy, 0] : [-jx, jy, 0];
  const el: FpElement = element ?? (side === 'main' ? ap.main : ap.off)?.enchant?.element ?? (ap.origin === 'templar' ? 'holy' : 'void');
  const ctx: ClipCtx = {
    main: ip.main,
    off: ip.off,
    mainCarry: ip.mainCarry,
    offCarry: ip.offCarry,
    twoHanded: ap.twoHanded,
    side,
    element: el,
    prop: prop ?? (anim === 'throw' ? 'knife' : anim === 'bandage' ? 'bandage' : anim === 'use_item' ? 'scroll' : 'vial'),
  };
  // px offsets become cm at each point's own depth: the arms stay hung on the frame's corners in any frame size,
  // poses that reach for the middle (strikes) are pulled out less, the elbow always stays in its corner
  const place = (p: ArmPose, idle: ArmPose, sw: V3, mirrored: boolean): ArmPose => {
    const wgt = fr.ax ? Math.max(0, Math.min(1, p.at[0] / Math.max(4, idle.at[0]))) : 0;
    const sdx = mirrored ? -swx : swx;
    const kz = p.at[2] / FP_FOCAL;
    const ke = p.elbow[2] / FP_FOCAL;
    return {
      ...p,
      at: [p.at[0] + sw[0] + (fr.ax * wgt + sdx) * kz, p.at[1] + sw[1] - (fr.ay + swy - raise) * kz, p.at[2]],
      elbow: [p.elbow[0] + sw[0] * 0.5 + (fr.ax + sdx) * ke, p.elbow[1] + sw[1] * 0.5 - (fr.ay + swy - raise * 0.4) * ke, p.elbow[2]],
    };
  };
  const placed = (p: FramePlan): FramePlan => ({ ...p, main: p.main ? place(p.main, ip.main, swayM, false) : null, off: p.off ? place(p.off, ip.off, swayO, true) : null });
  const plan = placed(CLIPS[anim](ctx, f));
  const prevRaw = f > 0 ? CLIPS[anim](ctx, f - 1) : null;
  const prev = prevRaw ? placed(prevRaw) : null;
  const prev2 = f > 1 ? placed(CLIPS[anim](ctx, f - 2)) : null;
  if (prevRaw?.smear && prevRaw.smear !== 'both' && !plan.smear) plan.smearFade = prevRaw.smear;
  if (!flashOn) plan.muzzle = 0;

  const out: HeroViewFrame = { layers: [], lights: [], emitters: [], events: { impact: plan.impact, release: null }, camera: plan.camera, settled };
  const particles = o.particles !== false;
  // in the low guard a book is carried nearly shut; walking a room, half shut at the hip; it falls open for a cast
  const open = anim === 'cast' ? 1 : stance === 'fight' ? 0.14 : 0.34;
  const common = { ap, plan, prev, prev2, cel, sceneMs, light, particles, key: KEY_LIGHT, frame: fr, open };
  if (ap.light.kind === 'belt_lantern' && (ap.twoHanded || !ap.off)) {
    const b = drawBeltLantern(ap, sceneMs, light, KEY_LIGHT, swayO, fr, raise);
    if (b.layer) out.layers.push(b.layer);
    if (b.light) out.lights.push(b.light);
  }
  const sides: ('off' | 'main')[] = ['off', 'main'];
  for (const sd of sides) {
    const r = drawSide({ ...common, side: sd });
    if (r.layer) out.layers.push(r.layer);
    out.lights.push(...r.lights);
    out.emitters.push(...r.emitters);
    if (r.flash && (!out.flash || r.flash.intensity > out.flash.intensity)) out.flash = r.flash;
    if (r.release && (sd === side || info.hand === 'both') && plan.impact) out.events.release = r.release;
  }
  if (plan.boot) {
    const b = drawBoot(ap, plan.boot.k, KEY_LIGHT, light, fr);
    if (b) out.layers.push(b);
    if (plan.impact) out.events.release = { sx: fw / 2 + 4, sy: cy + 22 };
  }
  if (plan.shoulder !== undefined && plan.shoulder > 0) {
    const b = drawShoulder(ap, plan.shoulder, KEY_LIGHT, light, fr);
    if (b) out.layers.push(b);
    if (plan.impact) out.events.release = { sx: fw / 2 + 30, sy: cy + 20 };
  }
  if (plan.brow !== undefined && plan.brow > 0) {
    const b = drawBrow(ap, plan.brow, cel, plan.impact, fr);
    if (b) out.layers.push(b);
    if (plan.impact) {
      out.events.release = { sx: fw / 2, sy: cy - 18 };
      out.flash = { color: [1.1, 1.05, 1], intensity: 0.5 };
    }
  }
  if (plan.teeth !== undefined && plan.teeth > 0) {
    const b = drawTeeth(ap, plan.teeth, plan.impact, fr);
    if (b) out.layers.push(b);
    if (plan.impact) out.events.release = { sx: fw / 2, sy: Math.round(fh * 0.49) };
  }
  if (!flashOn && anim === 'shoot') {
    delete out.flash;
    for (const l of out.layers) delete l.flash;
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}

/** Render every frame of these clips once so that playing them later only reads the cache. */
export function prewarmHeroView(ap: HeroAppearance, anims: readonly ViewAnimId[], o: Omit<HeroViewOptions, 'anim' | 'tMs' | 'clips'> = {}): void {
  for (const anim of anims) {
    const n = VIEW_ANIMS[anim].frames;
    for (let f = 0; f < n; f++) renderHeroView(ap, { ...o, anim, tMs: (f * 1000) / VIEW_FPS });
  }
}

/** Blit a view frame's layers onto a buffer of the frame's size (catalog, tests; scenes relight non-emissive pixels). */
export function blitHeroView(dst: PixelBuffer, frame: HeroViewFrame, dx = 0, dy = 0): void {
  for (const l of frame.layers) dst.blit(l.buf, l.x + dx, l.y + dy);
}

/**
 * The frames only, off hand first (integration seam): `renderHeroFrames(ap, { tMs, light, clips, sway })`.
 * Each frame carries `anchor` for placing a 480 × 270 render in a larger frame; pass `frameW` / `frameH` instead
 * to get positions for that frame directly.
 */
export function renderHeroFrames(ap: HeroAppearance, o: HeroViewOptions): ViewModelFrame[] {
  return renderHeroView(ap, o).layers;
}

export { DEFAULT_LOOK, drawForearm, drawHand };
