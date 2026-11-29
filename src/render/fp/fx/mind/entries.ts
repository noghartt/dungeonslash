// The `mind` catalog as DOM-free frames: every effect applied over a reference first-person scene. catalog.ts
// puts them on canvases; the tests and the shots tool render them directly.

import type { AfflictionId, TraumaId, VirtueId } from '../../../../data/ids';
import { PixelBuffer } from '../../../pixel/buffer';
import { drawText } from '../../../pixel/font';
import { LIGHT } from '../../../pixel/light';
import { PAL } from '../../../pixel/palette';
import { FP_H, FP_W } from '../../types';
import { ROLE, crawler, executioner, eyePair, hanged, mourner, phantomArm, reacher, rune, visage, watcher, RUNE_COUNT, RUNE_H, RUNE_W, type EyeHue } from './art';
import { blitRoles, GHOST_ROLES, SHADOW_ROLES } from './apparitions';
import type { Fx } from './ctx';
import { mindFrame } from './frame';
import { MIND_FX, MIND_STINGER_MS, MIND_STINGERS, type MindFxLight, type MindFxState, type MindStingerId } from './index';
import { mindReference, type MindRefOptions, type MindRefScene } from './reference';
import { pi } from './pal';
import { drawSparse, thornCrown, tracery, type TraceryKind } from './rims';

export interface MindCatalogEntry {
  id: string;
  label: string;
  w: number;
  h: number;
  scale: number;
  animated: boolean;
  render(tMs: number): PixelBuffer;
}

interface Shot {
  id: string;
  label: string;
  scene?: MindRefScene;
  light?: number | MindFxLight;
  mind: MindFxState;
  /** added to the catalog time, so t = 0 is the telling frame */
  t0?: number;
  opts?: MindRefOptions;
}

function shot(s: Shot): MindCatalogEntry {
  const scratch = new PixelBuffer(FP_W, FP_H);
  return {
    id: s.id,
    label: s.label,
    w: FP_W,
    h: FP_H,
    scale: 2,
    animated: true,
    render: (tMs) => {
      const t = tMs + (s.t0 ?? 0);
      return mindReference(s.scene ?? 'corridor', s.light ?? 100, t, s.mind, s.opts, scratch);
    },
  };
}

const calm: MindFxState = { stress: 0 };

// ---- stress -----------------------------------------------------------------------------------------------------

const STRESS: MindCatalogEntry[] = [
  shot({ id: 'reference', label: 'the reference scene, untouched: Ossuary corridor at light 100, stress 0', mind: calm, opts: { bare: true } }),
  ...[40, 80, 120, 160, 199].map((stress) =>
    shot({
      id: `stress_${stress}`,
      label: `stress ${stress} / 200: ${stress < 60 ? 'the corners close, colour starts to drain from the edges' : stress < 100 ? 'tighter; the vignette squeezes on the heartbeat, bright edges split red / teal' : stress < 150 ? 'past the resolve test: a narrow, grey, throbbing view with a red flush on every beat' : stress < 190 ? 'the heart races; little is left but the middle' : 'one step from the heart attack'}`,
      mind: { stress },
      t0: 60,
    }),
  ),
  shot({ id: 'stress_120_battle', label: 'stress 120 in a fight (effects under the battle HUD)', scene: 'ossuary_battle_decapitation', mind: { stress: 120, cues: { inCombat: true } }, t0: 60 }),
  shot({ id: 'stress_120_hardened', label: 'hardened (positive trauma): the same stress 120, dulled by 30 %', mind: { stress: 120, traumas: ['hardened'] }, t0: 60 }),
];

// ---- darkness ---------------------------------------------------------------------------------------------------

const DARK: MindCatalogEntry[] = [
  shot({ id: 'dark_dim', label: `light 60 (dim): ${MIND_FX.dark_dim.look}`, light: 60, mind: calm }),
  shot({ id: 'dark_shadowy', label: `light 40 (shadowy): ${MIND_FX.dark_shadowy.look}`, light: 40, mind: calm }),
  shot({ id: 'dark_dark', label: `light 14 (dark): ${MIND_FX.dark_dark.look}`, light: 14, mind: calm, t0: 1500 }),
  shot({ id: 'dark_dark_ghostlight', label: 'light 14 with a teal ghost-light source: the penumbra takes the colour of the flame', light: { level: 14, color: LIGHT.ghost }, mind: calm, t0: 1500 }),
  shot({ id: 'dark_pitch_black', label: `light 0 (pitch black): ${MIND_FX.dark_pitch_black.look}`, light: 0, mind: calm, t0: 900 }),
  shot({ id: 'dark_battle', label: 'light 10 in a fight: the actor light floor keeps the ranks readable inside the pool', scene: 'ossuary_battle_light10', light: 10, mind: calm, t0: 1500 }),
  shot({ id: 'night_owl', label: `night owl at light 14: ${MIND_FX.night_owl.look}`, light: 14, mind: { stress: 0, traumas: ['night_owl'] }, t0: 1500 }),
  shot({ id: 'nyctophobia_dark', label: `nyctophobia at light 14: ${MIND_FX.nyctophobia.look}`, light: 14, mind: { stress: 60, traumas: ['nyctophobia'] }, t0: 1500 }),
  shot({ id: 'nyctophobia_pitch_black', label: 'nyctophobia at light 0: the whole view is a mouth', light: 0, mind: { stress: 80, traumas: ['nyctophobia'] }, t0: 900 }),
];

// ---- afflictions and virtues ------------------------------------------------------------------------------------

const AFFLICTION_SHOTS: Record<AfflictionId, Partial<Shot>> = {
  paranoid: { light: 70, t0: 2100 },
  hopeless: { light: 70, t0: 3000 },
  masochistic: { light: 80, t0: 2700 },
  frenzied: { scene: 'ossuary_battle_decapitation', light: 100, t0: 60 },
  fearful: { light: 70, t0: 500 },
  irrational: { light: 100, t0: 1500 },
};

const AFFLICTED: MindCatalogEntry[] = (Object.keys(AFFLICTION_SHOTS) as AfflictionId[]).flatMap((id) => [
  shot({ id: `affliction_${id}`, label: `${id}: ${MIND_FX[id].look}`, mind: { stress: 130, affliction: id }, ...AFFLICTION_SHOTS[id] }),
]);
AFFLICTED.push(
  shot({ id: 'affliction_paranoid_dark', label: 'paranoid at light 20: more dark, more eyes', light: 20, mind: { stress: 150, affliction: 'paranoid' }, t0: 2100 }),
  shot({ id: 'affliction_frenzied_corridor', label: 'frenzied while exploring', light: 90, mind: { stress: 140, affliction: 'frenzied' }, t0: 60 }),
  shot({ id: 'affliction_masochistic_battle', label: 'masochistic in a fight: the blood blooms too', scene: 'ossuary_battle_decapitation', mind: { stress: 130, affliction: 'masochistic', hpPct: 0.5 }, t0: 2700 }),
  shot({ id: 'affliction_irrational_nave', label: 'irrational in the Crimson Cathedral nave', scene: 'cathedral_nave', mind: { stress: 130, affliction: 'irrational' }, t0: 1500 }),
);

const VIRTUOUS: MindCatalogEntry[] = (['stalwart', 'courageous', 'focused', 'vigorous', 'powerful'] as VirtueId[]).map((id) =>
  shot({ id: `virtue_${id}`, label: `${id}: ${MIND_FX[id].look}`, light: id === 'courageous' ? 40 : 80, mind: { stress: 100, virtue: id }, t0: 1200 }),
);

// ---- traumas ----------------------------------------------------------------------------------------------------

const TRAUMA_SHOTS: Partial<Record<TraumaId, Partial<Shot>>> = {
  hemophobia: { scene: 'ossuary_battle_decapitation', mind: { stress: 50, traumas: ['hemophobia'], cues: { inCombat: true } }, t0: 400 },
  bloodlust: { scene: 'ossuary_battle_decapitation', mind: { stress: 20, traumas: ['bloodlust'], cues: { inCombat: true } }, t0: 60 },
  claustrophobia: { mind: { stress: 70, traumas: ['claustrophobia'] }, t0: 1400 },
  ossophobia: { mind: { stress: 50, traumas: ['ossophobia'], cues: { undead: true } }, t0: 250 },
  night_terrors: { scene: 'rest_campfire', light: 60, mind: { stress: 40, traumas: ['night_terrors'], cues: { resting: true } }, t0: 0 },
  tremors: { mind: { stress: 60, traumas: ['tremors'] }, t0: 0 },
  kleptomania: { scene: 'treasure_room', mind: { stress: 10, traumas: ['kleptomania'] }, t0: 200 },
  phantom_limb: { mind: { stress: 40, traumas: ['phantom_limb'], cues: { lostArm: 'left' } }, t0: 300 },
  survivors_guilt: { light: 70, mind: { stress: 60, traumas: ['survivors_guilt'] }, t0: 2500 },
  flagellant_urge: { mind: { stress: 50, traumas: ['flagellant_urge'], hpPct: 0.35 }, t0: 1500 },
  eagle_eye: { mind: { stress: 0, traumas: ['eagle_eye'] } },
  lucky: { scene: 'treasure_room', mind: { stress: 0, traumas: ['lucky'] }, t0: 0 },
};

const TRAUMATISED: MindCatalogEntry[] = (Object.keys(TRAUMA_SHOTS) as TraumaId[]).map((id) => {
  const s = TRAUMA_SHOTS[id]!;
  return shot({ id: `trauma_${id}`, label: `${id}: ${MIND_FX[id].look}`, mind: s.mind ?? { stress: 40, traumas: [id] }, ...s });
});
TRAUMATISED.push(
  shot({ id: 'trauma_survivors_guilt_nave', label: "survivor's guilt in the nave: the dead between the pews", scene: 'cathedral_nave', mind: { stress: 60, traumas: ['survivors_guilt'] }, t0: 2500 }),
  shot({ id: 'trauma_phantom_limb_right', label: 'phantom limb, right arm lost', mind: { stress: 40, traumas: ['phantom_limb'], cues: { lostArm: 'right' } }, t0: 300 }),
);

// ---- Death's Door -----------------------------------------------------------------------------------------------

const DOOR: MindCatalogEntry[] = [
  shot({ id: 'deaths_door', label: `Death's Door: ${MIND_FX.deaths_door.look}`, mind: { stress: 90, deathsDoor: true, hpPct: 0.05 }, t0: 80 }),
  shot({ id: 'deaths_door_battle', label: "Death's Door in a fight", scene: 'ossuary_battle_decapitation', mind: { stress: 110, deathsDoor: true, hpPct: 0.03, cues: { inCombat: true } }, t0: 80 }),
  shot({ id: 'deaths_door_dark', label: "Death's Door at light 10", light: 10, mind: { stress: 150, deathsDoor: true, hpPct: 0.02 }, t0: 80 }),
  shot({
    id: 'worst_night',
    label: 'everything at once: stress 185, paranoid, nyctophobia + flagellant urge, light 8, on Death\'s Door',
    light: 8,
    mind: { stress: 185, affliction: 'paranoid', traumas: ['nyctophobia', 'flagellant_urge'], deathsDoor: true, hpPct: 0.04 },
    t0: 2100,
  }),
];

// ---- stingers ---------------------------------------------------------------------------------------------------

const STINGER_BASE: Record<MindStingerId, { mind: MindFxState; scene?: MindRefScene; light?: number; peak: number }> = {
  resolve_test: { mind: { stress: 100 }, peak: 0.42 },
  affliction_onset: { mind: { stress: 105, affliction: 'paranoid' }, peak: 0.2 },
  virtue_onset: { mind: { stress: 100, virtue: 'courageous' }, light: 50, peak: 0.3 },
  heart_attack: { mind: { stress: 200 }, scene: 'ossuary_battle_decapitation', peak: 0.3 },
  deaths_door: { mind: { stress: 120, deathsDoor: true, hpPct: 0 }, scene: 'ossuary_battle_decapitation', peak: 0.12 },
  horror: { mind: { stress: 90 }, light: 40, peak: 0.3 },
  whisper: { mind: { stress: 80 }, light: 60, peak: 0.5 },
  flashback: { mind: { stress: 70, traumas: ['survivors_guilt'] }, peak: 0.6 },
};

const HOLD_MS = 900;

const STINGERS: MindCatalogEntry[] = MIND_STINGERS.flatMap((id) => {
  const base = STINGER_BASE[id];
  const len = MIND_STINGER_MS[id];
  const loop = len + HOLD_MS;
  const scratch = new PixelBuffer(FP_W, FP_H);
  const at = (local: number, out: PixelBuffer): PixelBuffer =>
    mindReference(base.scene ?? 'corridor', base.light ?? 100, 20000 + local, { ...base.mind, stingers: [{ id, t0: 20000 }] }, {}, out);
  const play: MindCatalogEntry = {
    id: `stinger_${id}`,
    label: `${id} (${len} ms, loops with a ${HOLD_MS} ms rest): ${MIND_FX[`stinger_${id}`].look}`,
    w: FP_W,
    h: FP_H,
    scale: 2,
    animated: true,
    // t = 0 shows the peak
    render: (tMs) => at((((tMs + base.peak * len) % loop) + loop) % loop, scratch),
  };
  const strip: MindCatalogEntry = {
    id: `stinger_${id}_strip`,
    label: `${id}: four moments (${[0.06, base.peak, 0.62, 0.9].map((p) => Math.round(p * len)).join(' / ')} ms)`,
    w: FP_W * 2,
    h: FP_H * 2,
    scale: 1,
    animated: false,
    render: () => {
      const sheet = new PixelBuffer(FP_W * 2, FP_H * 2);
      [0.06, base.peak, 0.62, 0.9].forEach((p, i) => {
        sheet.blit(at(p * len, new PixelBuffer(FP_W, FP_H)), (i % 2) * FP_W, (i >> 1) * FP_H);
        drawText(sheet, `${Math.round(p * len)} MS`, (i % 2) * FP_W + 4, (i >> 1) * FP_H + 4, PAL.bone[6]!, { shadow: PAL.stone[0]! });
      });
      return sheet;
    },
  };
  return [play, strip];
});

// ---- the apparitions on their own -------------------------------------------------------------------------------

function sheetFx(buf: PixelBuffer): Fx {
  const f = mindFrame(buf.w, buf.h).load(buf);
  return { f, w: buf.w, h: buf.h, u: 1 } as Fx;
}

const SHEET_W = 640;
const SHEET_H = 560;

/** Every apparition sprite on a mid-dark ground: shadows on the left half, ghosts on the right. */
function apparitionSheet(tMs: number): PixelBuffer {
  const W = SHEET_W;
  const H = SHEET_H;
  const buf = new PixelBuffer(W, H);
  buf.fillRect(0, 0, W, H, PAL.stone[4]!);
  buf.fillRect(0, 0, W, 56, PAL.stone[1]!);
  buf.fillRect(W / 2, 56, W / 2, 190, PAL.stone[2]!);
  buf.fillRect(0, 246, W, 136, PAL.stone[6]!);
  buf.fillRect(0, 382, W, H - 382, PAL.stone[3]!);
  const fx = sheetFx(buf);
  const f = fx.f;
  // eyes: every size, hue and lid
  const hues: EyeHue[] = ['gold', 'teal', 'blood', 'bone', 'violet'];
  hues.forEach((hue, hi) => {
    let x = 8 + hi * 126;
    for (let size = 0; size < 5; size++) {
      for (const open of [2, 1]) {
        const sp = eyePair(size, hue, ((Math.floor(tMs / 600) + size) % 3) - 1, open, hi % 2 === 0);
        f.blit(sp, x, 10 + (open === 1 ? 22 : 0) + (9 - sp.h) / 2);
      }
      x += [10, 13, 18, 28, 40][size]!;
    }
  });
  // figures as shadows (left) and as ghosts (right)
  const step = Math.floor(tMs / 140);
  const row = (roles: typeof SHADOW_ROLES, x0: number): void => {
    let x = x0;
    for (const hh of [44, 78, 130]) {
      const sp = watcher(hh, hh === 78 ? 2 : hh === 130 ? 1 : 0, 1);
      blitRoles(fx, sp, x, 244 - sp.h, roles);
      x += sp.w + 6;
    }
    for (let v = 0; v < 4; v++) {
      const m = mourner(v === 3 ? 60 : 72, v);
      blitRoles(fx, m, x0 + 176 + v * 20 - (v > 1 ? 86 : 0), (v > 1 ? 150 : 244) - m.h, roles);
    }
    const hg = hanged(160, Math.round(Math.sin(tMs / 900) * 2));
    blitRoles(fx, hg, x0 + 236, 58, roles);
  };
  row(SHADOW_ROLES, 8);
  row(GHOST_ROLES, W / 2 + 8);
  // on the floor: crawlers (four frames of the crawl), reaching arms, the phantom arm
  for (let k = 0; k < 4; k++) {
    const cr = crawler(40, k);
    blitRoles(fx, cr, 8 + k * 90, 296 - cr.h, SHADOW_ROLES, { flipX: k === 3 });
  }
  const cr2 = crawler(22, step & 3);
  blitRoles(fx, cr2, 24, 330 - cr2.h, SHADOW_ROLES);
  const cr3 = crawler(64, step & 3);
  blitRoles(fx, cr3, 370, 372 - cr3.h, SHADOW_ROLES);
  for (let k = 0; k < 3; k++) {
    const arm = reacher(96, k);
    blitRoles(fx, arm, k * 110, 306, SHADOW_ROLES, { flipX: k === 2 });
  }
  const ph = phantomArm(132, Math.floor(tMs / 380) % 3);
  blitRoles(fx, ph, 520, 382 - ph.h, { [ROLE.pale]: pi('teal', 4), [ROLE.rim]: pi('teal', 6), [ROLE.fold]: pi('teal', 2), [ROLE.core]: pi('teal', 7) });
  // the executioner of the flashback (three poses) and the visage (jaw shut, jaw dropped)
  for (let pose = 0; pose < 3; pose++) {
    const ex = executioner(100, pose);
    blitRoles(fx, ex, -14 + pose * 124, H - 2 - ex.h, SHADOW_ROLES);
  }
  for (let j = 0; j < 2; j++) {
    const vs = visage(150, j);
    blitRoles(fx, vs, 392 + j * 124, 390, { [ROLE.pale]: pi('bone', 5), [ROLE.rim]: pi('bone', 7), [ROLE.fold]: pi('bone', 2), [ROLE.void]: pi('stone', 0), [ROLE.core]: pi('blood', 7) });
  }
  // the runes
  for (let n = 0; n < RUNE_COUNT; n++) {
    const g = rune(n);
    for (let y = 0; y < RUNE_H; y++) for (let x = 0; x < RUNE_W; x++) if (g[y]! & (1 << x)) for (let k = 0; k < 4; k++) f.put(8 + n * 13 + x * 2 + (k & 1), 362 + y * 2 + (k >> 1), pi('violet', 6));
  }
  f.store(buf);
  return buf;
}

/** The rims on black: the crown of thorns and the five virtue traceries. */
function rimSheet(kind: TraceryKind | 'thorns'): PixelBuffer {
  const buf = new PixelBuffer(FP_W, FP_H);
  buf.fillRect(0, 0, FP_W, FP_H, PAL.stone[3]!);
  const fx = sheetFx(buf);
  if (kind === 'thorns') drawSparse(fx, thornCrown(FP_W, FP_H, 0).art);
  else drawSparse(fx, tracery(FP_W, FP_H, kind));
  fx.f.store(buf);
  return buf;
}

const PARTS: MindCatalogEntry[] = [
  { id: 'apparitions', label: 'the apparition sprites: eyes (5 sizes × 5 hues, open and half-lidded), watchers, mourners, the hanged, crawlers, reaching arms, the phantom arm, the executioner of the flashback, the visage, the 28 runes; as shadows (left) and ghosts (right)', w: SHEET_W, h: SHEET_H, scale: 2, animated: true, render: apparitionSheet },
  { id: 'rim_thorns', label: 'the crown of thorns (flagellant urge) on its own', w: FP_W, h: FP_H, scale: 2, animated: false, render: () => rimSheet('thorns') },
  ...(['plate', 'arches', 'eye', 'vine', 'flame'] as TraceryKind[]).map((k) => ({ id: `rim_tracery_${k}`, label: `gilt tracery "${k}" (${{ plate: 'stalwart', arches: 'courageous', eye: 'focused', vine: 'vigorous', flame: 'powerful' }[k]})`, w: FP_W, h: FP_H, scale: 2, animated: false, render: () => rimSheet(k) })),
];

export const MIND_CATALOG: readonly MindCatalogEntry[] = [...STRESS, ...DARK, ...AFFLICTED, ...VIRTUOUS, ...TRAUMATISED, ...DOOR, ...STINGERS, ...PARTS];
