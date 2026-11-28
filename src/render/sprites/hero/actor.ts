// The hero paper doll: a RigActorDef assembled from a HeroLook (equipment, body, prostheses, eyes, condition),
// cached per look. Parts read the live state (part visuals, statuses, condition, current anim) each frame.

import { PixelBuffer } from '../../pixel/buffer';
import { LIGHT, type Light } from '../../pixel/light';
import { tone, type Material } from '../../pixel/materials';
import { INK, PAL } from '../../pixel/palette';
import { dressedStump, solve, stepTime, type BoneXf, type Part, type RigContext, type RigDef, type StumpFn } from '../../pixel/rig';
import { HERO_SKELETON } from '../../pixel/styleframe/hero';
import { along, HUMANOID_ATTACH, HUMANOID_PART_BONES, limb } from '../humanoid';
import { RigActor, type RigActorDef, type RigActorState, type RigClip } from '../rig-actor';
import type { ActorAnim, ActorOptions, ActorSprite, HeroLook, PartVisual } from '../types';
import type { ItemBaseId, Rarity } from '../../../data/ids';
import {
  chestLook,
  drawCape,
  drawCollar,
  drawFoot,
  drawHand,
  drawPauldron,
  drawShin,
  drawSkirt,
  drawSleeve,
  drawThigh,
  drawTorso,
  footLook,
  handLook,
  legLook,
  soak,
} from './armor';
import { heroClips, weaponDrop } from './clips';
import { bandageStrap, EYE_EMISSIVE, EYE_FAR, EYE_NEAR, HEAD_PIVOT, headLayers, paintEye } from './heads';
import { offVisual, weaponVisual } from './weapons';

const S = PAL.stone;
const R = PAL.rust;
const B = PAL.bone;
const BL = PAL.blood;
const ST = PAL.steel;
const G = PAL.gold;
const V = PAL.violet;
const F = PAL.flesh;

/** The canvas of a hero with a short one-handed weapon; each loadout's def measures its own (see `frameFor`). */
export const HERO_ACTOR_SIZE = { w: 160, h: 132, origin: [70, 126] as const };

const state = (ctx: RigContext) => ctx.state as unknown as RigActorState;
const partOf = (ctx: RigContext, p: 'armL' | 'armR' | 'legL' | 'legR' | 'head' | 'torso'): PartVisual => state(ctx).parts[p] ?? 'ok';

/** Blood streaks and a bone end over a mangled limb (drawn after the limb); gore off: a stained bandage wrap. */
function mangle(g: PixelBuffer, b: BoneXf, r: number, ctx: RigContext): void {
  if (ctx.gore === 'off') {
    for (let d = Math.round(b.len * 0.3); d < b.len * 0.75; d++) {
      for (let sd = -r + 0.5; sd <= r - 0.5; sd += 0.5) {
        const [x, y] = along(b, d, sd);
        g.plot(Math.round(x), Math.round(y), d % 3 === 0 ? B[3]! : B[5]!);
      }
    }
    return;
  }
  for (let d = 2; d < b.len - 1; d += 2) {
    const s = ((d * 7) % 5) - 2;
    const [x, y] = along(b, d, Math.max(-r + 0.5, Math.min(r - 0.5, s * 0.6)));
    g.plot(Math.round(x), Math.round(y), d % 4 ? BL[3]! : BL[5]!);
  }
  if (ctx.gore === 'reduced') return;
  const [bx, by] = along(b, b.len * 0.55, 0);
  g.plot(Math.round(bx), Math.round(by), B[6]!); // bone showing through
}

/**
 * A severed leg: a short ragged trouser stub hangs below the hip with the wound at its end and blood running to
 * the floor (gore off: a bandaged stub), so a one-legged hero reads even under a long coat.
 */
function legStump(mat: () => Material): StumpFn {
  return (g, b, ctx) => {
    const stub = 8;
    limb(g, b, 2.8, 2.6, mat(), ctx.light, 0, 0, stub);
    const [ex, ey] = along(b, stub);
    const end: BoneXf = { ...b, x0: ex, y0: ey };
    if (dressedStump(g, end, ctx, 3)) return;
    const x = Math.round(ex);
    const y = Math.round(ey);
    g.fillEllipse(x - 3, y - 1, 6, 4, BL[4]!);
    g.plot(x - 1, y, B[7]!);
    g.plot(x + 1, y + 1, BL[6]!);
    if (ctx.gore === 'reduced') return;
    const drip = 3 + (Math.floor(stepTime(ctx.t, 8) / 125) % 5);
    for (let i = 3; i < 3 + drip; i++) g.plot(x, y + i, i < 5 ? BL[5]! : BL[3]!);
  };
}

/** Living stump: wet torn ring, white bone end, fresh blood running off it. */
const freshStump: StumpFn = (g, b, ctx) => {
  if (dressedStump(g, b, ctx, 3)) return;
  const x = Math.round(b.x0);
  const y = Math.round(b.y0);
  g.fillEllipse(x - 3, y - 2, 6, 5, BL[4]!);
  g.hline(x - 3, x + 2, y + 2, BL[2]!);
  g.plot(x - 2, y - 2, BL[6]!);
  g.plot(x, y - 1, B[7]!);
  g.plot(x + 1, y - 1, B[5]!);
  if (ctx.gore === 'reduced') return;
  const drip = 2 + (Math.floor(stepTime(ctx.t, 8) / 125) % 4);
  for (let i = 2; i < 2 + drip; i++) g.plot(x, y + i, i < 4 ? BL[5]! : BL[3]!);
};

/**
 * The weapon bone on its way from the hand (k = 0) to lying on the floor in front of the body (k = 1): blade
 * forward, a little tilted, its grip 10 px ahead of the feet. The angle tumbles the short way round.
 */
function fallen(b: BoneXf, c: RigContext, k: number): BoneXf {
  const [ox, oy] = c.origin;
  const restAngle = b.angle - b.delta;
  const floorAngle = Math.PI / 2 + 0.06;
  let da = floorAngle - b.angle;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  const angle = b.angle + da * k;
  const x0 = b.x0 + (ox + 10 - b.x0) * k;
  const y0 = b.y0 + (oy - 2 - b.y0) * k;
  const x1 = x0 + Math.sin(angle) * b.len;
  const y1 = y0 + Math.cos(angle) * b.len;
  return { ...b, x0, y0, x1, y1, angle, delta: angle - restAngle };
}

// ---- prostheses ------------------------------------------------------------------------------------------------

/** A steel hook (about 4x5 px past a leather cuff) curling forward, with a specular glint. */
function hook(g: PixelBuffer, b: BoneXf): void {
  const P = (d: number, s: number) => along(b, d, s).map(Math.round) as [number, number];
  // the cuff strapped over the stump
  for (const sd of [-1.5, -0.5, 0.5, 1.5]) g.line(...P(-2, sd), ...P(1, sd), sd > 0 ? R[3]! : R[2]!);
  g.line(...P(-2, -2), ...P(-2, 2), R[1]!);
  // shank and curl, doubled for weight
  g.line(...P(1, 0), ...P(5, 0), ST[4]!);
  g.line(...P(1, -0.8), ...P(5, -0.8), ST[3]!);
  g.line(...P(5, 0), ...P(7, 1.5), ST[5]!);
  g.line(...P(7, 1.5), ...P(7, 3.5), ST[5]!);
  g.line(...P(7, 3.5), ...P(5.5, 4.5), ST[4]!);
  g.plot(...P(4.5, 4), ST[3]!);
  g.plot(...P(6, 0.5), ST[8]!);
}

const BRASS: Material = { ramp: 'gold', base: 2, shadow: 1, light: 2, specular: true };
const IRONLEG: Material = { ramp: 'steel', base: 3, shadow: 1, light: 2, specular: true };
const PEG: Material = { ramp: 'rust', base: 3, shadow: 1, light: 1 };

function clockworkSegment(g: PixelBuffer, b: BoneXf, light: readonly [number, number], r0: number, r1: number, shift: number): void {
  limb(g, b, r0 * 0.75, r1 * 0.75, { ...BRASS, base: BRASS.base + shift }, light);
  for (let d = 2; d < b.len - 1; d += 4) {
    const [x, y] = along(b, d);
    g.plot(Math.round(x), Math.round(y), G[5]!);
    const [x2, y2] = along(b, d + 1, 1);
    g.plot(Math.round(x2), Math.round(y2), ST[2]!);
  }
  const [jx, jy] = along(b, 0);
  g.fillRect(Math.round(jx) - 1, Math.round(jy) - 1, 3, 3, ST[3]!);
  g.plot(Math.round(jx), Math.round(jy), G[6]!);
}

// ---- the def -----------------------------------------------------------------------------------------------------

/** What a def is built from: only the drawn fields, copied (callers may keep mutating their HeroLook). */
interface DrawnLook {
  origin: HeroLook['origin'];
  mainHand?: { baseId: ItemBaseId; rarity: Rarity };
  offHand?: ItemBaseId;
  chest?: ItemBaseId;
  legs?: ItemBaseId;
  feet?: ItemBaseId;
  hands?: ItemBaseId;
  head?: ItemBaseId;
  backpack?: ItemBaseId;
  beltLantern: boolean;
  prosthetics: HeroLook['prosthetics'];
  eyes: HeroLook['eyes'];
}

function drawnLook(l: HeroLook): DrawnLook {
  const eq = l.equipment;
  const pro = l.prosthetics;
  return {
    origin: l.origin,
    mainHand: eq.mainHand && { baseId: eq.mainHand.baseId, rarity: eq.mainHand.rarity },
    offHand: eq.offHand?.baseId,
    chest: eq.chest?.baseId,
    legs: eq.legs?.baseId,
    feet: eq.feet?.baseId,
    hands: eq.hands?.baseId,
    head: eq.head?.baseId,
    backpack: eq.backpack?.baseId,
    beltLantern: !!l.beltLantern,
    prosthetics: { armL: pro.armL, armR: pro.armR, legL: pro.legL, legR: pro.legR, eyeL: pro.eyeL, eyeR: pro.eyeR },
    eyes: { eyeL: l.eyes.eyeL, eyeR: l.eyes.eyeR },
  };
}

/** Built defs by drawn look, least recently used dropped first (a fight has one hero; the gallery a few dozen). */
const defs = new Map<string, RigActorDef>();
const DEF_CACHE = 48;

export function heroDef(look: HeroLook): RigActorDef {
  const n = drawnLook(look);
  const key = JSON.stringify(n);
  const hit = defs.get(key);
  if (hit) {
    defs.delete(key);
    defs.set(key, hit);
    return hit;
  }
  const def = buildDef(n);
  defs.set(key, def);
  if (defs.size > DEF_CACHE) defs.delete(defs.keys().next().value!);
  return def;
}

function buildDef(n: DrawnLook): RigActorDef {
  const weapon = weaponVisual(n.mainHand?.baseId);
  const off = weapon.hands === 2 ? offVisual() : offVisual(n.offHand);
  const chest = chestLook(n.chest);
  const legs = legLook(n.legs);
  const feet = footLook(n.feet);
  const hands = handLook(n.hands);
  const head = headLayers(n.origin, n.head);
  const pro = n.prosthetics;
  const rarity = n.mainHand?.rarity;
  const rarityGlow = rarity === 'relic' ? R[7]! : rarity === 'rare' ? G[6]! : rarity === 'cursed' ? V[6]! : rarity === 'magic' ? PAL.teal[6]! : undefined;

  // the head: face + headwear + eyes, rendered once per look into a buffer, then rotated with the head bone
  const headBuf = head.face.clone();
  if (head.eyes === 'open' && (n.eyes.eyeR === 'lost' || n.eyes.eyeL === 'lost')) bandageStrap(headBuf, n.eyes.eyeR === 'lost' ? EYE_NEAR[0] : EYE_FAR[0], EYE_NEAR[1]);
  headBuf.blit(head.wear, 0, 0);
  paintEye(headBuf, EYE_NEAR[0], EYE_NEAR[1], n.eyes.eyeR, true, head.eyes);
  paintEye(headBuf, EYE_FAR[0], EYE_FAR[1], n.eyes.eyeL, false, head.eyes);
  if (head.over) headBuf.blit(head.over, 0, 0);
  if (head.eyes === 'lenses' && (n.eyes.eyeR === 'eldritch' || n.eyes.eyeL === 'eldritch')) headBuf.set(15, 11, V[6]!);

  const sleeveF = (g: PixelBuffer, b: BoneXf, c: RigContext, upper: boolean) => {
    if (pro.armR === 'clockwork_arm') return clockworkSegment(g, b, c.light, upper ? 3.5 : 3.1, upper ? 3.1 : 2.6, 0);
    const m = upper ? chest.sleeve : chest.forearm ?? chest.sleeve;
    drawSleeve(g, b, c.light, upper ? 3.5 : 3.1, upper ? 3.1 : 2.6, m, upper || !chest.forearm ? chest.sleeveTexture : 'plate', 0, upper ? 0.75 : 0.45);
    if (partOf(c, 'armR') === 'mangled') mangle(g, b, 2.5, c);
  };
  const sleeveB = (g: PixelBuffer, b: BoneXf, c: RigContext, upper: boolean) => {
    if (pro.armL === 'clockwork_arm') return clockworkSegment(g, b, c.light, upper ? 3.2 : 2.9, upper ? 2.9 : 2.4, -1);
    const m = upper ? chest.sleeve : chest.forearm ?? chest.sleeve;
    drawSleeve(g, b, c.light, upper ? 3.2 : 2.9, upper ? 2.9 : 2.4, m, upper || !chest.forearm ? chest.sleeveTexture : 'plate', -1, upper ? 0.75 : 0.5);
    if (partOf(c, 'armL') === 'mangled') mangle(g, b, 2.3, c);
  };
  const handF = (g: PixelBuffer, b: BoneXf, c: RigContext) => {
    if (pro.armR === 'hook_hand') return hook(g, b);
    if (pro.armR === 'clockwork_arm') return clockworkSegment(g, b, c.light, 2.2, 1.8, 0);
    drawHand(g, b, c.light, hands, 0);
  };
  const handB = (g: PixelBuffer, b: BoneXf, c: RigContext) => {
    if (pro.armL === 'hook_hand') return hook(g, b);
    if (pro.armL === 'clockwork_arm') return clockworkSegment(g, b, c.light, 2.0, 1.6, -1);
    drawHand(g, b, c.light, hands, -1);
  };
  // the vial being drunk, in front of the face (the hand itself is behind the head)
  const vial = (g: PixelBuffer, b: BoneXf) => {
    const [x, y] = along(b, b.len);
    g.fillRect(Math.round(x) - 1, Math.round(y) - 3, 3, 5, BL[5]!);
    g.plot(Math.round(x), Math.round(y) - 4, R[4]!);
    g.plot(Math.round(x) - 1, Math.round(y) - 2, BL[7]!);
    g.plot(Math.round(x) + 1, Math.round(y) + 1, BL[3]!);
  };
  const legPart = (side: 'F' | 'B', seg: 'thigh' | 'shin' | 'foot') => (g: PixelBuffer, b: BoneXf, c: RigContext) => {
    const shift = side === 'B' ? -1 : 0;
    const sock = side === 'F' ? 'legR' : 'legL';
    const p = pro[sock];
    if (p === 'peg_leg' && seg !== 'thigh') {
      if (seg === 'shin') {
        limb(g, b, 2.0, 1.4, { ...PEG, base: PEG.base + shift }, c.light, 0, 0, b.len + 2);
        const [x, y] = along(b, 1);
        g.fillRect(Math.round(x) - 3, Math.round(y) - 1, 6, 2, ST[3]!);
      }
      return;
    }
    if (p === 'iron_leg' && seg !== 'thigh') {
      if (seg === 'shin') limb(g, b, 2.6, 2.2, { ...IRONLEG, base: IRONLEG.base + shift }, c.light);
      else limb(g, b, 2.4, 2.0, { ...IRONLEG, base: IRONLEG.base + shift }, c.light, 0, -1, b.len);
      return;
    }
    if (seg === 'thigh') drawThigh(g, b, c.light, legs, shift);
    else if (seg === 'shin') drawShin(g, b, c.light, legs, feet, shift);
    else drawFoot(g, b, c.light, feet, shift);
    if (seg !== 'foot' && partOf(c, sock) === 'mangled') mangle(g, b, 2.5, c);
  };

  const parts: Part[] = [
    // backpack slung on the back, behind everything
    { id: 'pack', bone: 'torso', z: 2, visible: () => !!n.backpack, draw: (g, b) => drawPack(g, b, n.backpack!) },
    { id: 'offhand', bone: 'weaponB', z: off.front ? 35 : 4, visible: (c) => state(c).anim !== 'use_item', draw: (g, b, c) => off.draw(g, b, c) },
    { id: 'armB', bone: 'armB', z: 5, draw: (g, b, c) => sleeveB(g, b, c, true) },
    { id: 'foreB', bone: 'foreB', z: 6, draw: (g, b, c) => sleeveB(g, b, c, false) },
    { id: 'handB', bone: 'handB', z: off.front ? 34 : 7, draw: handB },
    { id: 'thighB', bone: 'thighB', z: 8, draw: legPart('B', 'thigh') },
    { id: 'shinB', bone: 'shinB', z: 9, draw: legPart('B', 'shin') },
    { id: 'footB', bone: 'footB', z: 9, draw: legPart('B', 'foot') },
    { id: 'thighF', bone: 'thighF', z: 10, draw: legPart('F', 'thigh') },
    { id: 'skirt', bone: 'pelvis', z: 12, dependsOn: [], draw: (g, _b, c) => drawSkirt(g, c, chest) },
    { id: 'shinF', bone: 'shinF', z: 13, draw: legPart('F', 'shin') },
    { id: 'footF', bone: 'footF', z: 13, draw: legPart('F', 'foot') },
    { id: 'torso', bone: 'torso', z: 20, draw: (g, _b, c) => drawTorso(g, c, chest) },
    { id: 'lantern', bone: 'lantern', z: 22, visible: () => n.beltLantern, draw: (g, b) => beltLantern(g, b) },
    { id: 'collar', bone: 'neck', z: 29, draw: (g, b) => drawCollar(g, b, chest) },
    { id: 'head', bone: 'head', z: 30, draw: (g, b) => g.blitRotated(headBuf, HEAD_PIVOT[0], HEAD_PIVOT[1], b.x0, b.y0, -b.delta) },
    { id: 'vial', bone: 'handB', z: 31, visible: (c) => state(c).anim === 'use_item' && state(c).t > 250, draw: vial },
    { id: 'cape', bone: 'torso', z: 32, visible: () => !!chest.cape, draw: (g, _b, c) => drawCape(g, c, chest.cape!) },
    {
      id: 'weapon', bone: 'weaponF', z: 38, draw: (g, b, c) => {
        const drop = weaponDrop(state(c));
        if (drop !== undefined) return weapon.draw(g, fallen(b, c, drop), c);
        weapon.draw(g, b, c);
        if (rarityGlow !== undefined) {
          // the rarity colour (magic teal, rare gold, cursed violet, relic copper): a set stone at the hilt and a
          // glint running up the weapon's edge every 1.4 s
          const [gx, gy] = along(b, 4, 0);
          g.fillRect(Math.round(gx) - 1, Math.round(gy) - 1, 3, 3, rarityGlow);
          g.plot(Math.round(gx) - 1, Math.round(gy) - 1, tone({ ramp: 'steel', base: 7 }, 0));
          g.plot(Math.round(gx) + 1, Math.round(gy) + 1, INK);
          const k = ((stepTime(c.t, 12) % 1400) / 1400) * 1.6;
          for (const off of [0, 0.03, 0.06, 0.09]) {
            if (k - off < 0 || k - off > 1) continue;
            const [x, y] = along(b, Math.max(6, b.len * (k - off)), -1);
            g.plot(Math.round(x), Math.round(y), off === 0 ? tone({ ramp: 'steel', base: 7 }, 0) : rarityGlow);
            const [x2, y2] = along(b, Math.max(6, b.len * (k - off)), 0);
            if (off > 0) g.plot(Math.round(x2), Math.round(y2), rarityGlow);
          }
        }
      },
    },
    { id: 'armF', bone: 'armF', z: 40, draw: (g, b, c) => sleeveF(g, b, c, true) },
    { id: 'pauldronF', bone: 'armF', z: 41, visible: () => !!chest.plate, draw: (g, b) => drawPauldron(g, b, false) },
    { id: 'foreF', bone: 'foreF', z: 41, draw: (g, b, c) => sleeveF(g, b, c, false) },
    { id: 'handF', bone: 'handF', z: 42, draw: handF },
  ];
  const farThigh = { ...legs.thigh, base: legs.thigh.base - 1 };
  const rig: RigDef = { skeleton: HERO_SKELETON, parts, stumps: { '*': freshStump, thighF: legStump(() => legs.thigh), thighB: legStump(() => farThigh) }, stumpZ: 44 };

  const emissive = [...new Set([...(n.beltLantern ? [G[6]!, G[7]!] : []), ...(off.emissive ?? []), ...EYE_EMISSIVE])];
  const clips = heroClips({ weapon, off: off.cls }, HERO_SKELETON);
  // blood-soaked look as a fight goes on, and the mind aura hook: applied over every clip's frame
  const withCondition = Object.fromEntries(
    Object.entries(clips).map(([k, c]) => [
      k,
      {
        ...c!,
        overlay: (buf: PixelBuffer, t: number, origin: readonly [number, number], st: RigActorState) => {
          c!.overlay?.(buf, t, origin, st);
          const gore = st.condition.gore ?? 'full';
          soak(buf, gore === 'off' ? 0 : (st.condition.bloodied ?? 0) * (gore === 'reduced' ? 0.5 : 1));
          aura(buf, st);
        },
      },
    ]),
  );

  const size = frameFor(withCondition, { weaponLen: weapon.len, offMargin: OFF_MARGIN[off.cls] });
  return {
    id: 'hero',
    rig,
    size,
    height: 90,
    ranks: 1,
    facing: 'right',
    clips: withCondition,
    partBones: HUMANOID_PART_BONES,
    attach: {
      ...HUMANOID_ATTACH,
      weaponTip: { bone: 'weaponF' },
      muzzle: { bone: 'weaponB', along: off.cls === 'firearm' ? (n.offHand === 'blunderbuss' ? 22 : 16) : 6, side: 0.5 },
      offhand: { bone: 'weaponB', along: 2 },
      // the eyes on the head layer (EYE_NEAR / EYE_FAR relative to HEAD_PIVOT; the head bone points up)
      eyeR: { bone: 'head', along: HEAD_PIVOT[1] - EYE_NEAR[1], side: EYE_NEAR[0] - HEAD_PIVOT[0] },
      eyeL: { bone: 'head', along: HEAD_PIVOT[1] - EYE_FAR[1], side: EYE_FAR[0] - HEAD_PIVOT[0] },
    },
    emissive,
    blood: 'fresh',
    // every light is placed where its art is drawn, and only while that art is shown
    lights: (at, st, bone) => {
      const out: Light[] = [];
      const hand = st.anim !== 'use_item' ? at('offhand') : undefined;
      if (hand && off.light) out.push(off.light(hand[0], hand[1]));
      if (n.beltLantern) {
        const l = bone('lantern', 7);
        if (l) out.push({ x: l[0], y: l[1], radius: 100, color: LIGHT.lantern, flicker: 0.08, seed: 3, intensity: 0.85 });
      }
      for (const e of ['eyeR', 'eyeL'] as const) {
        if (n.eyes[e] !== 'eldritch') continue;
        const p = at(e);
        if (p) out.push({ x: p[0], y: p[1], radius: 18, color: LIGHT.eldritch, intensity: 0.6 });
      }
      return out;
    },
  };
}

/** How far past its bone ends each off-hand item reaches (the torch flame, the swinging censer, a shield's rim). */
const OFF_MARGIN: Record<ReturnType<typeof offVisual>['cls'], number> = { none: 8, shield: 16, firearm: 12, catalyst: 12, censer: 18, torch: 24, lantern: 14 };

/**
 * The canvas for one loadout, measured from the poses themselves: every clip is sampled at 24 fps (healthy, at
 * Death's Door, with mangled limbs) and each bone end is grown by what is drawn around it, plus the weapon lying
 * on the floor after a death. Long polearms get a big canvas, a dagger a small one; nothing clips.
 */
function frameFor(clips: Partial<Record<ActorAnim, RigClip>>, o: { weaponLen: number; offMargin: number }): RigActorDef['size'] {
  const margin = (bone: string) => (bone === 'weaponF' ? 14 : bone === 'weaponB' ? o.offMargin : bone === 'head' ? 14 : bone === 'torso' ? 14 : 8);
  let x0 = -8;
  let y0 = -8;
  // the dropped weapon lies ahead of the feet
  let x1 = 10 + o.weaponLen + 14;
  let y1 = 6;
  const base: RigActorState = { parts: {}, statuses: [], condition: {}, seed: 0, elite: false, phase: 0, t: 0, anim: 'idle' };
  const variants: RigActorState[] = [
    base,
    { ...base, condition: { deathsDoor: true } },
    { ...base, parts: { armR: 'mangled', armL: 'mangled', legR: 'mangled' } },
  ];
  for (const [anim, clip] of Object.entries(clips) as [ActorAnim, RigClip][]) {
    const d = clip.timing.duration;
    for (let t = 0; t <= d + 0.5; t = t >= d ? d + 1 : Math.min(d, t + 1000 / 24)) {
      for (const v of variants) {
        const st = { ...v, t, anim };
        const xf = solve(HERO_SKELETON, clip.pose(t, st), 0, 0);
        const dropped = weaponDrop(st) !== undefined;
        for (const b of Object.values(xf)) {
          if (dropped && b.name === 'weaponF') continue; // drawn lying on the floor instead (counted above)
          const m = margin(b.name);
          x0 = Math.min(x0, b.x0 - m, b.x1 - m);
          x1 = Math.max(x1, b.x0 + m, b.x1 + m);
          y0 = Math.min(y0, b.y0 - m, b.y1 - m);
          y1 = Math.max(y1, b.y0 + m, b.y1 + m);
        }
      }
    }
  }
  const pad = 3;
  const ox = Math.ceil(-x0) + pad;
  const oy = Math.ceil(-y0) + pad;
  return { w: ox + Math.ceil(x1) + pad + 1, h: oy + Math.ceil(y1) + pad + 1, origin: [ox, oy] };
}

function beltLantern(g: PixelBuffer, b: BoneXf): void {
  const [x0, y0] = along(b, 0);
  const [x1, y1] = along(b, 3);
  g.line(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), ST[4]!);
  const cx = Math.round(x1);
  const cy = Math.round(y1);
  g.fillRect(cx - 3, cy, 7, 1, G[2]!);
  g.fillRect(cx - 1, cy - 1, 3, 1, G[3]!);
  g.fillRect(cx - 3, cy + 1, 7, 5, G[6]!);
  g.fillRect(cx - 1, cy + 2, 2, 3, G[7]!);
  g.vline(cx - 3, cy + 1, cy + 5, G[3]!);
  g.vline(cx + 3, cy + 1, cy + 5, G[2]!);
  g.vline(cx + 1, cy + 1, cy + 5, G[4]!);
  g.fillRect(cx - 3, cy + 6, 7, 1, G[2]!);
  g.fillRect(cx - 2, cy + 7, 5, 1, G[1]!);
}

const PACKS: Record<string, { w: number; h: number; m: Material; trim: number; extra?: 'shovel' | 'relics' }> = {
  satchel: { w: 6, h: 8, m: { ramp: 'rust', base: 3, shadow: 1, light: 1 }, trim: R[1]! },
  rucksack: { w: 8, h: 12, m: { ramp: 'stone', base: 4, shadow: 1, light: 1, soft: true }, trim: R[2]! },
  gravedigger_pack: { w: 9, h: 14, m: { ramp: 'rust', base: 2, shadow: 1, light: 1 }, trim: R[4]!, extra: 'shovel' },
  pilgrim_reliquary: { w: 8, h: 16, m: { ramp: 'rust', base: 4, shadow: 1, light: 1 }, trim: G[3]!, extra: 'relics' },
};

function drawPack(g: PixelBuffer, b: BoneXf, base: string): void {
  const p = PACKS[base] ?? PACKS.satchel!;
  const [bx, by] = along(b, 9, 7);
  const x = Math.round(bx) - p.w;
  const y = Math.round(by) - Math.round(p.h / 2);
  g.fillRect(x, y, p.w, p.h, (px, py) => tone(p.m, (px - x < 2 ? 0.6 : px - x > p.w - 2 ? -0.6 : 0) + (py - y < 2 ? 0.5 : 0), px, py));
  g.hline(x, x + p.w - 1, y + 2, p.trim);
  g.vline(x + p.w - 2, y, y + p.h - 1, p.trim);
  if (p.extra === 'relics') {
    // a little shrine: a gilt peaked roof and a reliquary window with a bone inside
    g.line(x, y, x + Math.floor(p.w / 2), y - 4, G[3]!);
    g.line(x + Math.floor(p.w / 2), y - 4, x + p.w - 1, y, G[3]!);
    g.fillRect(x + 2, y + 5, p.w - 4, 5, S[1]!);
    g.vline(x + Math.floor(p.w / 2), y + 6, y + 9, B[5]!);
  }
  if (p.extra === 'shovel') g.line(x + 1, y - 6, x + 3, y + p.h + 2, R[3]!);
  g.plot(x + 1, y + 1, INK);
}

/** Mind aura hook: afflicted = a violet stipple wavering around the silhouette, virtuous = a gold rim. */
function aura(buf: PixelBuffer, st: RigActorState): void {
  const mind = st.condition.mind;
  if (!mind || mind === 'steady') return;
  const src = buf.data.slice();
  const w = buf.w;
  const phase = Math.floor(stepTime(st.t, 8) / 125);
  for (let y = 1; y < buf.h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (src[y * w + x]! >>> 24) continue;
      const near = src[y * w + x - 1]! >>> 24 || src[y * w + x + 1]! >>> 24 || src[(y - 1) * w + x]! >>> 24 || src[(y + 1) * w + x]! >>> 24;
      if (!near) continue;
      if (mind === 'afflicted' ? (x + y + phase) % 3 === 0 : (x + y + phase) % 4 === 0 && y < buf.h - 20) buf.data[y * w + x] = mind === 'afflicted' ? V[4]! : G[5]!;
    }
  }
}

/** The hero ActorSprite for a look. */
export function heroActor(look: HeroLook, opts?: ActorOptions): ActorSprite {
  const actor = new RigActor(heroDef(look), opts);
  actor.setParts(look.parts);
  actor.setCondition(look.condition);
  return actor;
}

export { F as FLESH, S as STONE };
