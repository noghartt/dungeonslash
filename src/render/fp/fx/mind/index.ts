// Mind & darkness effects for the first-person view (GDD §4.3, §4.1, §9.1): what stress, afflictions, virtues,
// traumas, Death's Door and the dying light do to what the hero sees.
//
//   import { applyMindFx, mindFxFromSim, mindMotion } from '../fx/mind';
//   renderFpFrame(scene, frame);                 // the world
//   drawHands(frame, …);                         // view models (sway them with mindMotion(mind, light, tMs))
//   applyMindFx(frame, mindFxFromSim(hero.mind, { deathsDoor: hero.body.deathsDoor }), run.light, tMs);
//   drawHud(frame, …);                           // the HUD stays untouched (or pass its rects in opts.protect)
//
// A pure function of (frame, state, light, tMs): no state is kept between calls, nothing is random, and every
// output pixel is a master-palette colour (the passes work on palette indices). Cost: 0.3–3 ms at 480 × 270.

import { AFFLICTIONS, LIGHT_BANDS, TRAUMAS, VIRTUES, type AfflictionId, type LightBand, type TraumaId, type VirtueId } from '../../../../data/ids';
import type { Hero, Mind } from '../../../../sim/types';
import { hashString } from '../../../pixel/prng';
import type { PixelBuffer } from '../../../pixel/buffer';
import { HORIZON_Y } from '../../types';
import { afflictionFx, afflictionWarp } from './afflictions';
import type { Fx } from './ctx';
import { mindFrame } from './frame';
import { clamp01, hasTrauma, lightLevelOf, mindMotion, stepOf, stingerPhase, stressOf } from './motion';
import { JITTER_FROM, darknessFx, stressFx } from './stress';
import { deathsDoorFx, stingerFx } from './stingers';
import { traumaGrade, traumaOverlay, traumaWarp } from './traumas';
import { MIND_STINGERS, MIND_STINGER_MS, type MindCues, type MindFxId, type MindFxInfo, type MindFxLight, type MindFxOptions, type MindFxState, type MindStinger, type MindStingerId } from './types';
import { virtueFx } from './virtues';

export * from './types';
export { heartRate, heartbeatAt, breathRate, mindMotion, MIND_FPS } from './motion';

/** Light band of a light-meter value (GDD §9.1). */
export function mindLightBand(level: number): LightBand {
  return level >= 76 ? 'radiant' : level >= 51 ? 'dim' : level >= 26 ? 'shadowy' : level >= 1 ? 'dark' : 'pitch_black';
}

/** The renderer's mind state from the sim's `Mind` (plus what the scene knows). */
export function mindFxFromSim(mind: Mind, extra: { deathsDoor?: boolean; hpPct?: number; stingers?: readonly MindStinger[]; cues?: MindCues; seed?: number } = {}): MindFxState {
  return { stress: mind.stress, affliction: mind.affliction, virtue: mind.virtue, traumas: mind.traumas, ...extra };
}

/**
 * The renderer's mind state straight from a hero (the integration seam): mind, Death's Door, the arm that is gone
 * (for the phantom limb), bleeding; `live` overrides what a fight has changed since and adds what only the scene
 * knows (hit points left, stingers, cues).
 */
export function mindFxOf(
  hero: Pick<Hero, 'mind' | 'body'> & Partial<Pick<Hero, 'id' | 'statuses'>>,
  live: { stress?: number; deathsDoor?: boolean; affliction?: AfflictionId | null; virtue?: VirtueId | null; hpPct?: number; stingers?: readonly MindStinger[]; cues?: MindCues; seed?: number } = {},
): MindFxState {
  const gone = (id: 'armL' | 'armR'): boolean => hero.body.parts[id]?.condition === 'severed';
  return {
    stress: live.stress ?? hero.mind.stress,
    affliction: live.affliction === undefined ? hero.mind.affliction : live.affliction,
    virtue: live.virtue === undefined ? hero.mind.virtue : live.virtue,
    traumas: hero.mind.traumas,
    deathsDoor: live.deathsDoor ?? hero.body.deathsDoor,
    hpPct: live.hpPct,
    stingers: live.stingers,
    // the main hand (armR) is on the right of the view, the off hand (armL) on the left
    cues: { lostArm: gone('armL') ? 'left' : gone('armR') ? 'right' : null, bleeding: hero.statuses?.some((st) => st.status === 'bleed'), ...live.cues },
    seed: live.seed ?? (hero.id ? hashString(String(hero.id)) & 0xffff : 0),
  };
}

/** The view-model / camera offset of the hero's breath and nerves at tMs, as `{ dx, dy }` whole pixels (see `mindMotion`). */
export function mindSway(mind: MindFxState, tMs: number, light: MindFxLight | number = 100): { dx: number; dy: number } {
  const m = mindMotion(mind, light, tMs);
  return { dx: m.swayX, dy: m.swayY };
}

/** Sim moments that fire a stinger. */
export type MindStingerKind = 'stress_spike' | 'affliction' | 'virtue' | 'deaths_door' | 'heart_attack' | 'resolve_test' | 'flashback' | 'whisper';
const STINGER_OF: Record<MindStingerKind, MindStingerId> = {
  stress_spike: 'horror',
  affliction: 'affliction_onset',
  virtue: 'virtue_onset',
  deaths_door: 'deaths_door',
  heart_attack: 'heart_attack',
  resolve_test: 'resolve_test',
  flashback: 'flashback',
  whisper: 'whisper',
};

/**
 * The state with a stinger that started `sinceMs` ago at time `tMs` (the integration seam: keep the event's start
 * time and call this every frame, or put `{ id, t0 }` into `stingers` yourself). Stingers that are over are dropped.
 */
export function mindStinger(mind: MindFxState, kind: MindStingerKind, sinceMs: number, tMs: number, seed = 0): MindFxState {
  const id = STINGER_OF[kind];
  const live = (mind.stingers ?? []).filter((st) => stingerPhase(st, tMs) >= 0);
  if (sinceMs < 0 || sinceMs >= MIND_STINGER_MS[id]) return live.length === (mind.stingers ?? []).length ? mind : { ...mind, stingers: live };
  return { ...mind, stingers: [...live, { id, t0: tMs - sinceMs, seed }] };
}

/** Stress as the view feels it (0..2): `hardened` dulls it, a virtue all but silences it. */
function feltStress(mind: MindFxState): number {
  return stressOf(mind) * (hasTrauma(mind, 'hardened') ? 0.7 : 1) * (mind.virtue ? 0.3 : 1);
}

/** The effects `applyMindFx` draws for this state at tMs, in drawing order. */
export function activeMindFx(mind: MindFxState, light: MindFxLight | number, tMs: number): MindFxId[] {
  const out: MindFxId[] = [];
  const s = feltStress(mind);
  if (s >= 0.18) {
    if (s > 0.3) out.push('stress_desaturate');
    if (s >= JITTER_FROM) out.push('stress_jitter');
    out.push('stress_vignette');
    if (s >= 0.6) out.push('stress_heartbeat');
  }
  const band = mindLightBand(lightLevelOf(light));
  if (band !== 'radiant') out.push(`dark_${band}`);
  if (mind.affliction) out.push(mind.affliction);
  if (mind.virtue) out.push(mind.virtue);
  for (const t of mind.traumas ?? []) out.push(t);
  if (mind.deathsDoor) out.push('deaths_door');
  for (const st of mind.stingers ?? []) if (stingerPhase(st, tMs) >= 0) out.push(`stinger_${st.id}`);
  return out;
}

/**
 * Apply the hero's mind and the dark to a finished first-person frame, in place. Call it after the world and the
 * view models are drawn and before the HUD. Returns `frame`.
 */
export function applyMindFx(frame: PixelBuffer, mind: MindFxState, light: MindFxLight | number, tMs: number, opts: MindFxOptions = {}): PixelBuffer {
  const f = mindFrame(frame.w, frame.h).load(frame);
  const w = frame.w;
  const h = frame.h;
  const level = lightLevelOf(light);
  const band = mindLightBand(level);
  const k = clamp01(opts.intensity ?? 1);
  const still = opts.reducedMotion === true;
  const motion = mindMotion(mind, light, tMs);
  const horizon = opts.horizonY ?? Math.round((HORIZON_Y * h) / 270);
  const lightObj = typeof light === 'number' ? undefined : light;
  const only = opts.only;
  const traumas = mind.traumas ?? [];
  const fx: Fx = {
    f,
    w,
    h,
    u: h / 270,
    mind,
    level,
    band,
    lx: lightObj?.cx ?? Math.round(w * 0.53),
    ly: lightObj?.cy ?? horizon + Math.round(h * 0.09),
    horizon,
    tMs,
    step: stepOf(tMs),
    s: feltStress(mind),
    beat: motion.heartbeat,
    breath: motion.breath,
    motion,
    seed: (mind.seed ?? 0) >>> 0,
    k,
    still,
    depth: opts.depth && opts.depth.length === w * h ? opts.depth : undefined,
    on: only ? (id) => only.includes(id) : () => true,
    trauma: (id) => traumas.includes(id as TraumaId),
  };
  let keep: Uint8Array | undefined;
  if (opts.protect && opts.protect.length > 0) keep = f.idx.slice();

  if (k > 0) {
    // 1. the frame itself moves
    if (!still) {
      f.shake(motion.shakeX, motion.shakeY);
      afflictionWarp(fx);
      traumaWarp(fx);
    }
    // 2. traumas that read the frame's own colours (blood, bone, gold) see it before anything tints it
    traumaGrade(fx);
    // 3. the body: stress; 4. the world: the dark
    stressFx(fx);
    darknessFx(fx, lightObj?.color);
    // 5. the mind
    afflictionFx(fx);
    virtueFx(fx);
    // 6. what stands in the room and grows from the edges
    traumaOverlay(fx);
    if (mind.deathsDoor && fx.on('deaths_door')) deathsDoorFx(fx);
    // 7. spikes
    for (const st of mind.stingers ?? []) stingerFx(fx, st);
  }

  if (keep) {
    for (const r of opts.protect!) {
      const x0 = Math.max(0, Math.floor(r.x));
      const x1 = Math.min(w, Math.floor(r.x + r.w));
      for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(h, Math.floor(r.y + r.h)); y++) {
        if (x1 > x0) f.idx.set(keep.subarray(y * w + x0, y * w + x1), y * w + x0);
      }
    }
  }
  f.store(frame);
  return frame;
}

// ---- the registry -----------------------------------------------------------------------------------------------

const AFFLICTION_LOOK: Record<AfflictionId, string> = {
  paranoid: 'a hooded figure stands where the light ends and is gone when looked at; a few pairs of amber eyes open in the deepest dark, each on its own clock, and follow you; runes whisper across the walls, a word surfacing now and then',
  hopeless: 'the colour is gone and the fires burn low and brown; heavy lids sag over the view; ash falls without end',
  masochistic: 'the red is the hero\'s own: the lights nearest the hands bloom red and swell with the pulse, a red tide rises from the lower edge on every beat with drops drifting up from it, fresh lashes open low across the view, run and clot',
  frenzied: 'blood in the eyes: a red, hard-edged world, veins surging in from the rim on a racing pulse, streaks at the edges, a jolt on every beat',
  fearful: 'tunnel vision and tremor: a small, cold, shaking hole of sight that darts and pants; bands of the picture slip sideways; pale eyes at the tunnel edge',
  irrational: 'hallucination: the walls breathe, their texture crawls, patches take the wrong colour, eyes open in lit stone, large runes write themselves across the view',
};

const VIRTUE_LOOK: Record<VirtueId, string> = {
  stalwart: 'golden calm, unmoved: gilt riveted brackets hold the corners, the view is warm and perfectly still',
  courageous: 'the dark gives way: shafts of gold fall from above, the view stands a step brighter, pointed gilt tracery, rising motes',
  focused: 'nothing but the mark: the middle is crisp, the rest falls back cold; a ring of gilt ticks; an eye in each corner',
  vigorous: 'the blood runs strong: a slow warm flush at the edge, green-gold motes rising thick, vines in leaf in the corners',
  powerful: 'a furnace behind the eyes: deeper shadows, fire licking up from the lower corners, embers climbing',
};

const TRAUMA_LOOK: Record<TraumaId, string> = {
  hemophobia: 'blood in view turns arterial, swells and runs; the more of it, the greyer and tighter everything else',
  claustrophobia: 'the walls lean in: the sides of the view are squeezed toward the middle and slabs of shadow close from left, right and above with every breath',
  nyctophobia: 'darkness has teeth: in the dark bands fangs line the edge of the light, with more eyes and more reaching arms',
  ossophobia: 'bones stand out pale against a dulled world, cold pin-point lights wake in them, rows thick with bone chatter',
  night_terrors: 'every few seconds the lids snap shut and a skull as large as the view is there behind them; bruised edges between',
  tremors: 'the picture judders in bands and bright edges leave a ghost outline; the hands shake (mindMotion.tremor)',
  kleptomania: 'gold in view comes forward and winks with four-point glints; the rest of the room falls back a step',
  phantom_limb: 'the ghost of the lost forearm and hand rises from its corner, see-through, fingers working, red needle-points of itch',
  survivors_guilt: 'the dead stand far off in the room, pale, heads bowed, one hanging from the vault; the whispers ask why',
  flagellant_urge: 'a crown of thorns wound round the view, its points beading with blood that swells on the pulse and falls',
  hardened: 'no mark of its own: stress effects are dulled by 30 %',
  eagle_eye: 'the far middle of the view is a step crisper',
  iron_gut: 'no mark on the view',
  night_owl: 'the dark bands are lifted and turn to cold moon-teal; less grain',
  bloodlust: 'blood in view glows and blooms warm; the rim flushes with the pulse',
  lucky: 'now and then a single glint of gold winks somewhere in the room',
  quick_reflexes: 'no mark on the view: the hands sway less (mindMotion)',
  steady_hands: 'no mark on the view: no tremor, half the sway (mindMotion)',
};

const DARK_LOOK: Record<LightBand, string> = {
  radiant: 'nothing: the room is as the lights make it',
  dim: 'the corners soften',
  shadowy: 'the edges fall away; a little grain',
  dark: "only the pool of the hero's light is left; grain boils outside it, crawlers walk its rim and arms reach in; eyes beyond",
  pitch_black: 'no pool at all: only what glows by itself survives; heavy grain, phosphenes, eyes close by',
};

const STINGER_LOOK: Record<MindStingerId, string> = {
  resolve_test: 'stress reaches 100: colour drains, sight irises shut to a point, one beat, and snaps open',
  affliction_onset: 'something breaks: a hard flash, the view cracks like glass and tears sideways, red floods the rim',
  virtue_onset: 'the dread breaks instead: a ring of gold opens from the middle with shafts and a burst of motes',
  heart_attack: 'stress 200: three blows crush the view to a red-black point, then a flat line',
  deaths_door: 'the rim of blood slams in from every edge, far past where it will rest, and draws back',
  horror: 'a skull as large as the view is burnt over the room for a few frames, jaw dropping, the picture tearing',
  whisper: 'a line is said, close: large runes write themselves across the middle, a few words readable',
  flashback: 'a ghost overlay of a past death: the room goes memory-teal and tears; the executioner (or cues.killer) stands over you, axe coming down, your own hand thrown up',
};

/** Every effect id with its kind and what it looks like (the catalog and the UI's tooltips read this). */
export const MIND_FX: Readonly<Record<MindFxId, MindFxInfo>> = (() => {
  const out = {} as Record<MindFxId, MindFxInfo>;
  const add = (info: MindFxInfo): void => void (out[info.id] = info);
  add({ id: 'stress_vignette', kind: 'stress', look: 'a dark tunnel with an organic, lobed edge (dim → bruise-violet → ink) that tightens as stress climbs; never red' });
  add({ id: 'stress_heartbeat', kind: 'stress', look: 'the tunnel squeezes on every lub-dub and its bruise-dark ring throbs a step lighter' });
  add({ id: 'stress_desaturate', kind: 'stress', look: 'colour drains from the outer ring inward: earth and flesh first, blood and flame last' });
  add({ id: 'stress_jitter', kind: 'stress', look: 'from stress 160: bright edges in the outer third of the view split into a violet and a teal fringe (palette-safe chromatic jitter), wider on the beat; the middle stays crisp' });
  for (const id of AFFLICTIONS) add({ id, kind: 'affliction', look: AFFLICTION_LOOK[id] });
  for (const id of VIRTUES) add({ id, kind: 'virtue', look: VIRTUE_LOOK[id] });
  for (const id of TRAUMAS) add({ id, kind: 'trauma', look: TRAUMA_LOOK[id] });
  add({ id: 'deaths_door', kind: 'deaths_door', look: 'a blood-rimmed screen with a slow pulse: clotted at the edge, wet at its lip, drips from the top; grey, narrow sight that dims on every toll' });
  for (const b of LIGHT_BANDS) add({ id: `dark_${b}`, kind: 'darkness', look: DARK_LOOK[b] });
  for (const s of MIND_STINGERS) add({ id: `stinger_${s}`, kind: 'stinger', look: STINGER_LOOK[s] });
  return out;
})();

export const MIND_FX_IDS = Object.keys(MIND_FX) as MindFxId[];
