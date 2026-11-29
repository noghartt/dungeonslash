// The weapon and off-hand view models: one per item base of src/data/items (17 main-hand, 8 off-hand), each
// varying with the instance (`ItemVisual`: rarity → fittings and trims, wear → rust and notches, blood, engraving,
// gem, rune sockets, enchant glow, and a few uniques with their own details).
//
// Thing space (centimetres): the origin is where the fist closes, +y runs out past the thumb, +x is where the
// knuckles point, −z looks at the viewer in the idle pose.

import { PAL } from '../../pixel/palette';
import type { ItemVisual } from './appearance';
import { RAMP, engraving, fbm2, glowRamp, hash3, line, lod, mat, noise3, rep, rust, woodGrain } from './mats';
import { TAG_ENCHANT, TAG_FIRE, blade, bladePaint, bodyRamp, chainLinks, fitting, gem, grip, guard, haft, pommel, sockets, type BladeSpec } from './parts';
import { type Mat, type Material, type Paint, type SheetRow, type Solid, type V3, chain, euler, norm, rotY, translate, xfDir } from './solid';

/** How a model is carried: picks the idle pose and the animation set. */
export type Carry = 'blade' | 'dagger' | 'two_hand' | 'haft' | 'pole' | 'pistol' | 'shield' | 'book' | 'hang' | 'torch' | 'small';

export interface ModelCtx {
  s: Solid;
  /** thing space → view space */
  W: Mat;
  item: ItemVisual;
  tMs: number;
  /** burning / shining (false at light 0) */
  lit: boolean;
  /** 0..1 progress of a cast (pages glow, censer flares), 0 otherwise */
  charge: number;
  /** pistol: 0 = at rest, 1 = cock forward on the pan (just fired) */
  fired: number;
  /** books: 0 = shut, 1 = lying open (default 1) */
  open?: number;
}

export interface ModelMarks {
  /** the striking line in thing space, base → tip (smears and enchant particles follow it) */
  edge?: readonly [V3, V3];
  /** where a flame sits (thing space) and its height in cm */
  flame?: { at: V3; size: number };
  /** muzzle point and direction (thing space) */
  muzzle?: { at: V3; dir: V3 };
  /** centre of a glow that lights the scene (pages, censer coals, lantern glass) */
  glow?: V3;
}

export interface ModelSpec {
  carry: Carry;
  /** radius of the handle in the fist */
  grip: number;
  /** two-handers: where the second hand closes, cm along +y from the first (negative = toward the butt) */
  second?: number;
  /** shift of the idle grip point for this model (cm, right-arm space): tall or hanging things sit lower */
  nudge?: V3;
  /** the fist closes this far up the model's y axis instead of at its origin (long hafts are choked up on) */
  choke?: number;
  draw(c: ModelCtx): ModelMarks;
}

const isRelic = (item: ItemVisual, id: string): boolean => item.relicId === id;

// ---- swords and knives --------------------------------------------------------------------------------------------

interface SwordSpec {
  bladeLen: number;
  half: (t: number) => number;
  gripLen: number;
  gripR: number;
  gripStyle: Parameters<typeof grip>[6];
  guardHalf: number;
  guardStyle: Parameters<typeof guard>[5];
  guardThick?: number;
  pommelStyle: Parameters<typeof pommel>[4];
  pommelR?: number;
  fuller?: number;
  fullerEnd?: number;
  thick?: number;
  blade?: Partial<BladeSpec>;
}

function sword(c: ModelCtx, sp: SwordSpec): ModelMarks {
  const { s, W, item } = c;
  // the fist closes right under the guard; the rest of the grip runs down to the pommel
  const top = 4.9;
  const bottom = Math.min(-4.6, top - sp.gripLen);
  grip(s, W, item, bottom, top, sp.gripR, sp.gripStyle);
  // ferrules at both ends of the grip
  const fer = fitting(item);
  s.part();
  s.lathe(W, fer, [[top - 0.5, sp.gripR * 1.12], [top, sp.gripR * 1.25], [top + 0.25, sp.gripR * 1.1]], { seg: 10 });
  s.lathe(W, fer, [[bottom - 0.2, sp.gripR * 1.1], [bottom + 0.1, sp.gripR * 1.22], [bottom + 0.5, sp.gripR * 1.08]], { seg: 10 });
  pommel(s, W, item, bottom - 0.1, sp.pommelStyle, sp.pommelR ?? 2.0);
  guard(s, W, item, top + 0.8, sp.guardHalf, sp.guardStyle, sp.guardThick ?? 0.95);
  const y0 = top + 1.5;
  blade(s, W, item, { y0, y1: y0 + sp.bladeLen, half: sp.half, fuller: sp.fuller, fullerEnd: sp.fullerEnd, thick: sp.thick ?? 0.42, ...sp.blade });
  if (item.sockets.length) sockets(s, W, item, [[0, y0 + 3.2, -0.5], [0, y0 + 6.4, -0.5]]);
  return { edge: [[0, y0 + 2, 0], [0, y0 + sp.bladeLen, 0]] };
}

/** A straight taper: `w0` at the shoulder, `w1` where the point begins at `tp`. */
const taper = (w0: number, w1: number, tp = 0.84) => (t: number): number => (t < tp ? w0 + (w1 - w0) * (t / tp) : w1 * Math.sqrt(Math.max(0, (1 - t) / (1 - tp))) * (0.25 + 0.75 * ((1 - t) / (1 - tp))));

const rustedShortsword: ModelSpec = {
  carry: 'blade',
  grip: 1.45,
  draw: (c) => {
    const m = sword(c, { bladeLen: 46, half: taper(2.3, 1.9, 0.8), gripLen: 10, gripR: 1.4, gripStyle: 'rag', guardHalf: 5.2, guardStyle: 'bar', pommelStyle: 'disc', fuller: 0.5, fullerEnd: 0.5, thick: 0.5 });
    if (isRelic(c.item, 'take_this')) {
      // a fresh red ribbon tied under the guard: a bow and two long tails
      const sway = Math.sin(c.tMs / 420) * 0.8;
      const silk = mat(RAMP.crimson, { paint: (p) => {
        p.l += Math.sin(p.v * 1.4) * 0.12 + 0.12;
        if (line(Math.abs(p.u) - 0.55, 0.05, p.px)) p.l -= 0.2;
      } });
      c.s.part();
      c.s.ball(chain(c.W, translate(0.6, 4.6, -1.5)), silk, 0.9, { seg: 6 });
      for (const sx of [-1, 1]) c.s.ribbon(c.W, silk, [[0.6, 4.6, -1.5], [0.6 + sx * 2.4, 5.6, -1.9], [0.6 + sx * 3.2, 4.2, -1.8], [0.6, 4.6, -1.5]], 1.3);
      c.s.ribbon(c.W, silk, [[0.6, 4.4, -1.6], [1.6 + sway * 0.4, 0.5, -2.0], [2.4 + sway, -4.5, -1.8], [1.8 + sway * 1.4, -9, -1.5]], [1.4, 1.5, 1.4, 0.7]);
      c.s.ribbon(c.W, silk, [[0.6, 4.4, -1.6], [-0.4 + sway * 0.3, 1, -2.1], [-1.2 + sway * 0.8, -3, -1.9], [-0.9 + sway, -6.5, -1.6]], [1.3, 1.4, 1.2, 0.6]);
    }
    return m;
  },
};

const longsword: ModelSpec = {
  carry: 'blade',
  grip: 1.45,
  draw: (c) => {
    const aldric = isRelic(c.item, 'aldrics_oath');
    return sword(c, {
      bladeLen: 84,
      half: taper(2.05, 1.45, 0.86),
      gripLen: 12,
      gripR: 1.38,
      gripStyle: aldric ? 'wire' : 'leather',
      guardHalf: aldric ? 10.5 : 9.2,
      guardStyle: aldric ? 'wings' : c.item.ornament >= 2 ? 'cross' : 'bar',
      pommelStyle: aldric || c.item.ornament >= 1 ? 'wheel' : 'disc',
      pommelR: 2.1,
      fuller: 0.5,
      fullerEnd: 0.64,
    });
  },
};

const bastardSword: ModelSpec = {
  carry: 'two_hand',
  grip: 1.5,
  second: -10,
  draw: (c) => {
    const m = sword(c, { bladeLen: 100, half: taper(2.45, 1.7, 0.85), gripLen: 26, gripR: 1.45, gripStyle: 'hair', guardHalf: 11, guardStyle: 'down', pommelStyle: 'scent', pommelR: 2.2, fuller: 0.6, fullerEnd: 0.5, thick: 0.5 });
    if (isRelic(c.item, 'the_penitent_blade')) {
      // a scourge cord wound up the lower blade, its barbs standing off the steel
      const cord = mat(RAMP.rags, { paint: (p) => {
        p.l += rep(p.v * 2.4 + p.u, 1) < 0.5 ? 0.12 : -0.14;
        if (fbm2(p.v * 0.4, 2, c.item.seed, 2) > 0.55) p.ramp = RAMP.driedBlood;
      } });
      const pts: V3[] = [];
      for (let i = 0; i <= 40; i++) {
        const a = i * 0.9;
        const y = 8 + i * 1.15;
        pts.push([Math.cos(a) * 2.5, y, Math.sin(a) * 0.9]);
      }
      c.s.part();
      c.s.tube(c.W, cord, pts, 0.36, { seg: 4 });
      const barb = mat(RAMP.iron, { spec: 12 });
      for (let i = 2; i < 40; i += 3) {
        const p = pts[i]!;
        c.s.lathe(chain(c.W, translate(p[0], p[1], p[2] - 0.3), euler(-90 + (i % 2 ? 30 : -30), 0, 0)), barb, [[0, 0.3], [1.3, 0.01]], { seg: 4, flat: true });
      }
    }
    return m;
  },
};

const zweihander: ModelSpec = {
  carry: 'two_hand',
  grip: 1.6,
  second: -15,
  draw: (c) => {
    const { s, W, item } = c;
    const marks = sword(c, {
      bladeLen: 128,
      half: (t) => (t < 0.17 ? 1.9 : taper(3.0, 2.2, 0.88)(t)),
      gripLen: 36,
      gripR: 1.55,
      gripStyle: 'leather',
      guardHalf: 15,
      guardStyle: 'down',
      pommelStyle: isRelic(item, 'the_tollkeeper') ? 'skull' : 'pear',
      pommelR: isRelic(item, 'the_tollkeeper') ? 1.9 : 2.6,
      fuller: 0.7,
      fullerEnd: 0.45,
      thick: 0.55,
      blade: { rows: 26 },
    });
    // side rings on the guard, the leather-wrapped ricasso and the parrying lugs above it
    const y0 = 4.9 + 1.9;
    const fit = fitting(item);
    s.part();
    for (const sx of [-1, 1]) s.tube(chain(W, translate(sx * 4.2, y0 - 0.6, -0.9), euler(70, 0, 0)), fit, ring(2.1, 9), 0.42, { seg: 5, capA: false, capB: false });
    s.part();
    s.lathe(W, mat(RAMP.darkLeather, { paint: (p) => {
      const f = rep(p.v + p.u * 0.3, 1.5) / 1.5;
      p.l += f < 0.16 ? -0.3 : f < 0.38 ? 0.14 : 0;
    } }), [[y0 + 0.4, 2.0], [y0 + 20, 2.0]], { seg: 8, sz: 0.4 });
    s.part();
    for (const sx of [-1, 1]) {
      s.sheet(chain(W, translate(sx * 1.9, y0 + 21.5, 0), euler(0, 0, sx * -62)), mat(RAMP.blade, { spec: 16, paint: bladePaint(item, { y0: 0, y1: 5.5, half: () => 1, pristine: true }) }), [
        { y: -0.5, xl: -1.3, xr: 1.3, t: 0.4 },
        { y: 2.5, xl: -1.0, xr: 1.0, t: 0.35 },
        { y: 5.5, xl: -0.05, xr: 0.05, t: 0.05 },
      ]);
    }
    return marks;
  },
};

const stiletto: ModelSpec = {
  carry: 'dagger',
  grip: 1.15,
  draw: (c) => {
    const widow = isRelic(c.item, 'widows_kiss');
    const m = sword(c, {
      bladeLen: 30,
      half: (t) => 0.9 * (1 - t * 0.94),
      gripLen: 9.5,
      gripR: 1.1,
      gripStyle: 'wire',
      guardHalf: 3.6,
      guardStyle: widow ? 'claws' : 'cross',
      pommelStyle: widow ? 'scent' : 'pear',
      pommelR: 1.4,
      thick: 0.55,
      blade: { rows: 8 },
    });
    if (widow) {
      // a strip of black lace knotted under the guard
      c.s.part();
      c.s.ribbon(c.W, mat(RAMP.obsidian.slice(0, 4), { mask: (u, v) => ((Math.floor(u * 5) + Math.floor(v * 5)) & 1) === 0 || Math.abs(u) > 0.45 }), [[0.6, 5.2, -1.2], [1.8, 3.2, -1.6], [2.2, 0.2, -1.5], [1.6, -3.4, -1.2]], [1.4, 1.5, 1.3, 0.6]);
    }
    return m;
  },
};

const ritualDagger: ModelSpec = {
  carry: 'dagger',
  grip: 1.3,
  draw: (c) => {
    const { s, W, item } = c;
    grip(s, W, item, -5.8, 4.6, 1.25, 'bone');
    pommel(s, W, item, -5.8, 'skull', 1.25);
    // a collar of sinew binding the blade into the bone
    s.part();
    s.lathe(W, mat(RAMP.redLeather, { paint: (p) => {
      p.l += rep(p.v * 3.2 + p.u, 1) < 0.5 ? 0.12 : -0.16;
    } }), [[4.4, 1.5], [5.2, 1.75], [6.2, 1.55]], { seg: 10 });
    // curved obsidian: flaked facets, a violet edge
    const y0 = 6.0;
    const L = 25;
    const spec: BladeSpec = {
      y0,
      y1: y0 + L,
      half: (t) => 2.1 * (1 - Math.pow(t, 1.7)) * (0.72 + 0.28 * Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.5)),
      mid: (t) => 4.2 * t * t,
      ridge: -0.35,
      thick: 0.5,
      ramp: RAMP.obsidian,
      pristine: true,
      rows: 12,
      engraveHalf: 0.6,
    };
    const base = bladePaint(item, spec);
    const m: Material = mat(RAMP.obsidian, {
      spec: 26,
      tag: item.enchant ? TAG_ENCHANT : 0,
      paint: (p) => {
        // conchoidal flakes: scalloped ridges along the edge
        const sc = Math.sin(p.v * 2.6 + Math.sin(p.u * 3 + item.seed) * 1.4);
        if (sc > 0.82) p.l += 0.24;
        else if (sc < -0.86) p.l -= 0.18;
        base(p);
      },
    });
    const rows: SheetRow[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const mid = spec.mid!(t);
      const hw = Math.max(0.03, spec.half(t));
      rows.push({ y: y0 + L * t, xl: mid - hw, xr: mid + hw, xc: mid - hw * 0.3, t: 0.5 * (hw / 2.1) + 0.04 });
    }
    s.part();
    s.sheet(W, m, rows);
    if (item.sockets.length) sockets(s, W, item, [[0, 5.3, -1.75]]);
    return { edge: [[0.3, y0 + 2, 0], [4.2, y0 + L, 0]] };
  },
};

const serratedCleaver: ModelSpec = {
  carry: 'blade',
  grip: 1.55,
  draw: (c) => {
    const { s, W, item } = c;
    const gore = isRelic(item, 'gorefathers_saw');
    // riveted wooden scales on a full tang
    haft(s, W, item, { y0: -8.5, y1: 5.2, r: 1.5, ramp: RAMP.darkWood });
    const fit = fitting(item);
    s.part();
    for (const y of [-6, -1.5, 3]) s.lathe(chain(W, translate(0, y, -1.45), euler(-90, 0, 0)), fit, [[0, 0.5], [0.2, 0.42], [0.25, 0.01]], { seg: 6 });
    s.lathe(W, fit, [[-9.6, 0.01], [-9.3, 1.3], [-8.4, 1.75], [-8.0, 1.5]], { seg: 8, sz: 0.8 });
    // the hinge block of a trick weapon
    s.part();
    s.box(chain(W, translate(0.4, 6.4, 0)), fit, 2.4, 1.3, 0.85, 0.3);
    s.lathe(chain(W, translate(1.2, 6.4, -0.9), euler(-90, 0, 0)), mat(RAMP.brass, { spec: 14 }), [[0, 0.95], [0.25, 0.85], [0.35, 0.3], [0.4, 0.01]], { seg: 8 });
    // the blade: a broad backed chopper, saw teeth on the leading edge, a clipped point
    const y0 = 7.4;
    const L = gore ? 46 : 42;
    const spec: BladeSpec = {
      y0,
      y1: y0 + L,
      half: (t) => (t < 0.9 ? 3.3 + 1.3 * Math.sin(t * Math.PI * 0.9) : (4.2 * (1 - t)) / 0.1 + 0.1),
      mid: (t) => 1.6 + 1.4 * Math.sin(t * Math.PI * 0.8),
      ridge: -0.82,
      thick: 0.55,
      backed: true,
      teeth: gore ? 2.4 : 1.9,
      rows: 20,
      engraveHalf: 0.9,
    };
    blade(s, W, item, spec);
    if (gore) {
      // human teeth wired along the spine
      const tooth = mat(RAMP.bone, { spec: 6 });
      s.part();
      for (let i = 0; i < 7; i++) {
        const t = 0.1 + i * 0.11;
        s.lathe(chain(W, translate(spec.mid!(t) - spec.half(t) - 0.2, y0 + L * t, -0.3), euler(0, 0, 80)), tooth, [[0, 0.45], [0.7, 0.5], [1.3, 0.28], [1.6, 0.01]], { seg: 5 });
      }
    }
    if (item.sockets.length) sockets(s, W, item, [[0.4, 6.4, -0.95]]);
    return { edge: [[3.5, y0 + 2, 0], [5.5, y0 + L * 0.95, 0]] };
  },
};

// ---- hafted weapons -----------------------------------------------------------------------------------------------

function ring(r: number, n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
  }
  return out;
}

interface AxeHead {
  /** y of the head's middle on the haft */
  y: number;
  /** half height at the haft (the eye) */
  eye: number;
  /** edge x and the edge's y extent (top / bottom, relative to y) */
  reach: number;
  top: number;
  bottom: number;
  /** how far the edge bows out (crescent) */
  bow?: number;
  /** thickness at the eye */
  thick?: number;
  /** x direction (+1 = toward the knuckles) */
  side?: 1 | -1;
}

/** An axe head as a wedge sheet: thick at the eye, drawn out to the edge; engraved cheek, bright bevel. */
function axeHead(c: ModelCtx, haftR: number, h: AxeHead): void {
  const { s, W, item } = c;
  const side = h.side ?? 1;
  const n = 14;
  const rows: SheetRow[] = [];
  const edgeX = (f: number): number => h.reach + (h.bow ?? 0) * Math.sin(f * Math.PI);
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const y = h.y - h.bottom + (h.top + h.bottom) * f;
    // near the haft the blade is only as tall as the eye; it flares toward the edge
    const inEye = Math.abs(y - h.y) <= h.eye;
    const xr = edgeX(f);
    const xl = inEye ? -haftR * 0.2 : xr - (xr - haftR) * (1 - (Math.abs(y - h.y) - h.eye) / (Math.max(h.top, h.bottom) - h.eye + 0.01)) * 0.98;
    rows.push({ y, xl: Math.min(xl, xr - 0.05) * side, xr: xr * side, xc: (inEye ? haftR * 1.2 : Math.min(xl, xr - 0.05) + (xr - xl) * 0.25) * side, t: inEye ? (h.thick ?? 1.3) : 0.5 });
  }
  if (side < 0) for (const r of rows) [r.xl, r.xr] = [r.xr, r.xl];
  const bevel = 1.6;
  const glow = item.enchant ? glowRamp(c.item.enchant!.element === 'holy' || c.item.enchant!.element === 'fire' ? 'gold' : c.item.enchant!.element === 'frost' ? 'teal' : c.item.enchant!.element === 'blood' ? 'blood' : c.item.enchant!.element === 'poison' ? 'sick' : c.item.enchant!.element === 'shock' ? 'steel' : 'violet') : null;
  const m = mat(bodyRamp(item), {
    spec: item.wear > 0.6 ? 0 : 18,
    gain: 0.85,
    tag: item.enchant ? TAG_ENCHANT : 0,
    mask:
      item.wear > 0.3
        ? (u, v) => {
            const f = (v - (h.y - h.bottom)) / (h.top + h.bottom);
            const d = edgeX(f) - Math.abs(u);
            const cell = Math.floor(v / 1.5);
            const hh = hash3(cell, 9, item.seed);
            return !(hh % 100 < item.wear * 30 && d < 0.3 + ((hh >>> 8) % 6) * 0.1 - Math.abs(v - (cell + 0.5) * 1.5) * 0.9);
          }
        : undefined,
    paint: (p) => {
      const f = (p.v - (h.y - h.bottom)) / (h.top + h.bottom);
      const x = Math.abs(p.u);
      const d = edgeX(Math.max(0, Math.min(1, f))) - x;
      rust(p, item.wear * 0.9, item.seed + 7);
      p.l += (fbm2(p.u * 0.9, p.v * 0.9, item.seed + 3, 2) - 0.5) * 0.14;
      // forge-black cheek, ground bevel, bright edge
      if (d > bevel) {
        p.l -= 0.12;
        // engraving on the cheek: a band that follows the edge
        if (item.engraving !== 'none' && d > bevel + 0.5 && d < bevel + 3.4 && lod(1.4, p.px, 2.2) > 0) {
          const e = engraving(item.engraving, d - bevel - 1.95, p.v, 1.3, p.px, item.seed);
          if (e) {
            if (glow && e === 2) {
              p.color = glow[5]!;
              p.emissive = true;
              return;
            }
            if (e === 2 && item.ornament >= 2) {
              p.ramp = item.ornament >= 3 ? RAMP.gilt : RAMP.brass;
              p.l += 0.2;
            } else p.l -= 0.26;
          }
        }
        if (line(d - bevel, 0.06, p.px)) p.l -= 0.2;
      } else {
        p.l += 0.14;
        // grinding marks across the bevel
        if (lod(0.3, p.px, 1.4) > 0.5 && rep(p.v * 2.2 + d, 1) < 0.25) p.l -= 0.1;
      }
      if (glow && item.enchant!.intensity > 0.6 && d < 1.0 && fbm2(p.v * 0.5, d, item.seed + 97, 2) > 0.5) {
        p.color = glow[3]!;
        p.emissive = true;
        return;
      }
      // blood: thickest along the edge
      if (item.bloodied > 0.05) {
        const n2 = fbm2(p.u * 0.6 + 3, p.v * 0.5, item.seed + 11, 3);
        const reach = item.bloodied * (3.5 + 6 * n2);
        if (d < reach) {
          p.ramp = d < reach * 0.45 && item.bloodied > 0.5 ? RAMP.blood : RAMP.driedBlood;
          p.l = Math.min(1, p.l * 0.9 + (d < reach * 0.3 ? 0.15 : 0));
          if (d < reach * 0.3 && p.l > 0.6 && hash3(p.sx, p.sy >> 1, item.seed) % 9 === 0) p.color = PAL.blood[7]!;
          return;
        }
      }
      if (d < Math.max(0.16, 0.9 / p.px)) {
        if (p.nx * side > -0.2) p.color = PAL.steel[item.wear > 0.6 ? 6 : 8]!;
        else p.l += 0.28;
      }
    },
  });
  s.part();
  s.sheet(W, m, rows);
}

const hatchet: ModelSpec = {
  carry: 'haft',
  grip: 1.4,
  draw: (c) => {
    haft(c.s, c.W, c.item, { y0: -9, y1: 26, r: 1.3, wrap: [-7, 3], tally: [5, 14] });
    axeHead(c, 1.3, { y: 22, eye: 2.4, reach: 9.5, top: 4.2, bottom: 5.6, bow: 0.9, thick: 1.5 });
    // hammer poll
    c.s.part();
    c.s.box(chain(c.W, translate(-2.1, 22, 0)), fitting(c.item, { ramp: RAMP.iron }), 1.1, 2.0, 1.2, 0.3);
    if (isRelic(c.item, 'thornwife')) {
      // black briar grown round the haft, thorns out
      const vine = mat(RAMP.moss.slice(0, 3).concat(RAMP.darkWood.slice(2)), {});
      const thorn = mat(RAMP.darkWood, { spec: 8 });
      const pts: V3[] = [];
      for (let i = 0; i <= 26; i++) {
        const a = i * 0.85;
        pts.push([Math.cos(a) * 1.75, 2 + i * 0.75, Math.sin(a) * 1.75]);
      }
      c.s.part();
      c.s.tube(c.W, vine, pts, 0.42, { seg: 4 });
      for (let i = 1; i < 26; i += 2) {
        const p = pts[i]!;
        const yaw = (Math.atan2(p[0], p[2]) * 180) / Math.PI;
        c.s.lathe(chain(c.W, translate(p[0], p[1], p[2]), euler(0, yaw, 0), euler(70, 0, 0)), thorn, [[0, 0.34], [1.5, 0.01]], { seg: 4, flat: true });
      }
    }
    return { edge: [[9.5, 17, 0], [9.5, 26, 0]] };
  },
};

const beardedAxe: ModelSpec = {
  carry: 'haft',
  grip: 1.5,
  choke: 12,
  draw: (c) => {
    haft(c.s, c.W, c.item, { y0: -12, y1: 44, r: 1.45, wrap: [3, 17], bands: [-10.5], langets: 30 });
    axeHead(c, 1.45, { y: 40, eye: 2.8, reach: 13, top: 5.5, bottom: 14, bow: 1.2, thick: 1.6 });
    if (c.item.sockets.length) sockets(c.s, c.W, c.item, [[3.2, 40, -1.5]]);
    return { edge: [[13, 27, 0], [13, 45, 0]] };
  },
};

const executionerAxe: ModelSpec = {
  carry: 'two_hand',
  grip: 1.7,
  second: -12,
  choke: 34,
  draw: (c) => {
    const verdict = isRelic(c.item, 'final_verdict');
    haft(c.s, c.W, c.item, { y0: 9, y1: 78, r: 1.65, ramp: RAMP.darkWood, wrap: [14, 40], bands: [11, 48], langets: 56, stainFrom: 50, tally: [42, 54] });
    axeHead(c, 1.65, { y: 68, eye: 4, reach: 21, top: 17, bottom: 17, bow: 3.2, thick: 2.0 });
    // counterweight spike behind the eye and a cap on top
    const fit = fitting(c.item, { ramp: RAMP.iron });
    c.s.part();
    c.s.lathe(chain(c.W, translate(-1.6, 68, 0), euler(0, 0, 90)), fit, [[0, 1.9], [1.2, 1.5], [6.5, 0.01]], { seg: 6, flat: true });
    c.s.lathe(c.W, fit, [[78, 1.8], [79.5, 2.0], [80.5, 1.2], [81, 0.01]], { seg: 8 });
    if (verdict) {
      // a hangman's noose knotted under the head
      c.s.part();
      c.s.tube(c.W, mat(RAMP.ash, { paint: (p) => {
        p.l += rep(p.v * 2.2 + p.u * 0.8, 1) < 0.5 ? 0.12 : -0.14;
      } }), [[1.9, 52, -1.2], [3.2, 46, -1.8], [2.4, 39, -1.6], [0.4, 36, -1.9], [-1.6, 40, -1.6], [0.2, 45, -2.0]], 0.5, { seg: 5 });
    }
    if (c.item.sockets.length) sockets(c.s, c.W, c.item, [[4.2, 72, -1.9], [4.2, 64, -1.9]]);
    return { edge: [[21, 53, 0], [21, 84, 0]] };
  },
};

/** A cast bell hanging mouth-down along −y of frame M (crown at the origin): scripture band, dark mouth, clapper. */
function bell(c: ModelCtx, M: Mat, r: number, h: number): void {
  const { s, item } = c;
  const bronze = mat(RAMP.gilt, {
    spec: 14,
    tag: item.enchant ? TAG_ENCHANT : 0,
    paint: (p) => {
      const t = -p.v / h;
      p.l += (fbm2(p.u * 0.8, p.v * 0.8, item.seed, 2) - 0.5) * 0.16;
      // moulding wires, a band of scripture, verdigris in the hollows
      for (const w of [0.16, 0.52, 0.66, 0.92]) if (line(t - w, 0.012, p.px * h)) p.l -= 0.3;
      if (t > 0.54 && t < 0.64 && engraving('script', (t - 0.59) * h, p.u, h * 0.045, p.px, item.seed)) p.l -= 0.34;
      if (fbm2(p.u * 0.5, p.v * 0.5, item.seed + 7, 3) > 0.68) p.ramp = RAMP.moss;
      if (item.bloodied > 0.1 && t > 0.8 && fbm2(p.u * 0.7, 3, item.seed, 2) > 0.5) p.ramp = RAMP.driedBlood;
    },
  });
  s.part();
  s.lathe(M, bronze, [[0.4, 0.01], [0.2, r * 0.3], [-h * 0.1, r * 0.46], [-h * 0.5, r * 0.62], [-h * 0.8, r * 0.82], [-h * 0.95, r], [-h, r * 1.04], [-h * 0.98, r * 0.9]], { seg: 12 });
  // the mouth: ink, with a lip, and the clapper
  s.lathe(M, mat([PAL.stone[0]!, PAL.gold[0]!, PAL.gold[1]!], { noRim: true }), [[-h * 0.97, r * 0.9], [-h * 0.7, 0.01]], { seg: 12 });
  s.part();
  const sw = Math.sin(c.tMs / 380) * 0.5;
  s.tube(M, mat(RAMP.iron, { spec: 10 }), [[0, -h * 0.6, 0], [sw, -h * 1.02, 0]], 0.3, { seg: 4 });
  s.ball(chain(M, translate(sw, -h * 1.08, 0)), mat(RAMP.iron, { spec: 12 }), r * 0.22, { seg: 6 });
}

const mace: ModelSpec = {
  carry: 'haft',
  grip: 1.45,
  choke: 9,
  draw: (c) => {
    const { s, W, item } = c;
    haft(s, W, item, { y0: -10, y1: 36, r: 1.3, ramp: RAMP.darkWood, wrap: [1, 14], bands: [-9.4, 30] });
    const steel = fitting(item, { ramp: item.wear > 0.7 ? RAMP.rustIron : RAMP.steel, spec: 14 });
    if (isRelic(item, 'bellringer')) {
      // the head is a sanctus bell, mouth up, bolted on by its crown
      s.part();
      s.lathe(W, steel, [[33, 1.5], [35.5, 2.1], [37, 1.7]], { seg: 10 });
      bell(c, chain(W, translate(0, 36.5, 0), euler(180, 0, 0)), 5.6, 12);
      return { edge: [[0, 37, 0], [0, 49, 0]] };
    }
    s.part();
    s.lathe(W, steel, [[33, 1.5], [35, 2.0], [44, 2.1], [46, 1.5], [48.5, 0.9], [50.5, 0.01]], { seg: 10 });
    // seven flanges: each a small pointed wedge standing on the core
    const flange = mat(RAMP.blade, {
      spec: 16,
      tag: item.enchant ? TAG_ENCHANT : 0,
      paint: (p) => {
        rust(p, item.wear, item.seed + 13);
        const ff = Math.max(0, Math.min(1, (p.v - 35) / 11));
        const d = 1.9 + 3.6 * Math.sin(ff * Math.PI) * (ff > 0.5 ? 1 : 0.85) - p.u;
        p.l -= 0.12;
        if (d < Math.max(0.18, 0.9 / p.px)) p.color = PAL.steel[item.wear > 0.6 ? 6 : 8]!;
        else if (item.bloodied > 0.1 && d < item.bloodied * 3.2 * (0.5 + fbm2(p.v, p.u, item.seed, 2))) p.ramp = item.bloodied > 0.5 ? RAMP.blood : RAMP.driedBlood;
        else if (line(d - 0.9, 0.06, p.px)) p.l -= 0.2;
      },
    });
    for (let i = 0; i < 7; i++) {
      s.part();
      const rows: SheetRow[] = [];
      for (let k = 0; k <= 6; k++) {
        const f = k / 6;
        rows.push({ y: 35 + 11 * f, xl: 1.7, xr: 1.9 + 3.6 * Math.sin(f * Math.PI) * (f > 0.5 ? 1 : 0.85), xc: 2.0, t: 0.42 });
      }
      s.sheet(chain(W, rotY((i / 7) * Math.PI * 2 + 0.3)), flange, rows);
    }
    if (item.sockets.length) sockets(s, W, item, [[0, 31.5, -1.5]]);
    return { edge: [[0, 34, 0], [0, 50, 0]] };
  },
};

const morningStar: ModelSpec = {
  carry: 'haft',
  grip: 1.5,
  choke: 12,
  draw: (c) => {
    const { s, W, item } = c;
    if (isRelic(item, 'the_vael_scourge')) {
      // a hunter's chain scourge: a cross-hilted silver grip, a long chain that hangs and sways, a spiked head
      const silver = mat(RAMP.silver, { spec: 18, paint: (p) => {
        if (line(rep(p.v, 1.6) - 0.3, 0.07, p.px)) p.l -= 0.25;
      } });
      s.part();
      s.lathe(W, silver, [[1, 1.3], [16, 1.25], [17, 1.8], [18.5, 1.2], [19.5, 0.6]], { seg: 8 });
      s.box(chain(W, translate(0, 16, 0)), silver, 4.6, 0.7, 0.7, 0.2);
      s.ball(chain(W, translate(0, 0.4, 0)), silver, 1.7, { seg: 7 });
      const sway = Math.sin(c.tMs / 520) * 2.2;
      const d = downIn(W);
      const end: V3 = [d[0] * 17 + sway, 19.5 + d[1] * 17 + 7, d[2] * 17];
      chainLinks(s, W, [0, 19.5, 0], [end[0] * 0.5 + 4, end[1] * 0.5 + 14, end[2] * 0.5], 2.5, RAMP.silver, 1.3, 1.9);
      chainLinks(s, W, [end[0] * 0.5 + 4, end[1] * 0.5 + 14, end[2] * 0.5], end, 1.5, RAMP.silver, 1.3, 1.9);
      const head = mat(RAMP.silver, { spec: 18, tag: item.enchant ? TAG_ENCHANT : 0 });
      s.part();
      s.ball(chain(W, translate(end[0], end[1], end[2])), head, 2.6, { seg: 8 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        s.lathe(chain(W, translate(end[0], end[1], end[2]), euler(0, 0, (a * 180) / Math.PI), translate(0, 2.2, 0)), head, [[0, 0.8], [3, 0.01]], { seg: 4, flat: true });
      }
      return { edge: [[0, 19.5, 0], end] };
    }
    haft(s, W, item, { y0: -11, y1: 40, r: 1.35, wrap: [3, 17], bands: [-10, 36], langets: 30 });
    const iron = fitting(item, {
      ramp: item.wear > 0.7 ? RAMP.rustIron : RAMP.iron,
      paint: (p) => {
        if (item.bloodied > 0.1 && fbm2(p.u * 0.5, p.v * 0.5, item.seed + 5, 3) > 0.72 - item.bloodied * 0.25) p.ramp = item.bloodied > 0.5 ? RAMP.blood : RAMP.driedBlood;
      },
    });
    s.part();
    s.lathe(W, iron, [[38, 1.5], [40, 2.2], [41, 1.9]], { seg: 10 });
    const C: V3 = [0, 46, 0];
    s.ball(chain(W, translate(C[0], C[1], C[2])), mat(iron.ramp, { ...iron, tag: item.enchant ? TAG_ENCHANT : 0 }), 5.2, { seg: 12 });
    // spikes: one on top, two staggered rings
    const spike = mat(RAMP.blade, { spec: 18, paint: (p) => {
      if (p.v > 3.6) p.color = PAL.steel[8]!;
      rust(p, item.wear, item.seed + 17);
    } });
    const dirs: V3[] = [[0, 1, 0]];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      dirs.push(norm([Math.cos(a), 0.55, Math.sin(a)]));
      dirs.push(norm([Math.cos(a + 0.52), -0.42, Math.sin(a + 0.52)]));
    }
    for (const d of dirs) {
      s.part();
      const yaw = Math.atan2(d[0], d[2]);
      const pitch = Math.acos(d[1]);
      s.lathe(chain(W, translate(C[0] + d[0] * 4.6, C[1] + d[1] * 4.6, C[2] + d[2] * 4.6), rotY(yaw), euler((pitch * 180) / Math.PI, 0, 0)), spike, [[0, 1.2], [0.5, 0.95], [4.4, 0.01]], { seg: 5, flat: true });
    }
    if (item.sockets.length) sockets(s, W, item, [[0, 36, -1.55]]);
    return { edge: [[0, 40, 0], [0, 54, 0]] };
  },
};

const warhammer: ModelSpec = {
  carry: 'two_hand',
  grip: 1.7,
  second: -12,
  choke: 38,
  draw: (c) => {
    const { s, W, item } = c;
    haft(s, W, item, { y0: 13, y1: 82, r: 1.6, wrap: [18, 44], bands: [15, 50], langets: 60 });
    const steel = fitting(item, {
      ramp: item.wear > 0.7 ? RAMP.rustIron : RAMP.steel,
      spec: 12,
      paint: (p) => {
        // waffle face on the striking end, chamfer lines
        if (p.u > 7.4 && lod(0.8, p.px, 2) > 0.3 && (rep(p.v, 1.3) < 0.3 || rep(p.w, 1.3) < 0.3)) p.l -= 0.25;
        if (line(Math.abs(p.v) - 2.9, 0.06, p.px)) p.l -= 0.18;
        if (item.bloodied > 0.1 && p.u > 5.5 - item.bloodied * 3 && fbm2(p.v * 0.7, p.w * 0.7 + p.u, item.seed, 2) > 0.45) p.ramp = item.bloodied > 0.5 ? RAMP.blood : RAMP.driedBlood;
      },
    });
    const H = chain(W, translate(0, 74, 0));
    if (isRelic(item, 'the_carillon')) {
      // two church bells cast back to back on an iron yoke
      s.part();
      s.lathe(H, steel, [[-4.2, 2.1], [-3.2, 2.5], [3.2, 2.5], [4.2, 2.0]], { seg: 8, flat: true });
      bell(c, chain(H, translate(2.2, 0, 0), euler(0, 0, 90)), 6.2, 11);
      bell(c, chain(H, translate(-2.2, 0, 0), euler(0, 0, -90)), 5.4, 9.5);
      return { edge: [[10, 70, 0], [10, 78, 0]] };
    }
    s.part();
    // head: a block that swells to the face, the back drawn into a beak
    s.box(chain(H, translate(4.0, 0, 0), euler(0, 0, 90)), mat(steel.ramp, { ...steel, tag: item.enchant ? TAG_ENCHANT : 0, paint: (p) => {
      const q = { ...p };
      // box paint coords are local (x, y, z) of the rotated box: remap so u runs out to the face
      p.u = -q.v + 4;
      p.v = q.u;
      steel.paint?.(p);
    } }), 3.2, 4.0, 3.2, 0.8);
    s.part();
    s.lathe(chain(H, translate(-1.2, 0, 0), euler(0, 0, 90)), steel, [[0, 2.6], [1.5, 2.0], [9, 0.9], [11.5, 0.01]], { seg: 6, flat: true, sz: 0.7 });
    s.lathe(H, steel, [[3.4, 1.8], [5, 1.4], [12, 0.01]], { seg: 6, flat: true });
    s.lathe(H, steel, [[-4.2, 2.1], [-3.2, 2.5], [3.2, 2.5], [4.2, 2.0]], { seg: 8, flat: true });
    if (item.sockets.length) sockets(s, W, item, [[0, 74, -2.55], [0, 66, -1.75]]);
    return { edge: [[6, 70, 0], [6, 78, 0]] };
  },
};

/** A socketed spear / pike head. */
function leafBlade(c: ModelCtx, y0: number, L: number, w: number, haftR: number): void {
  const { s, W, item } = c;
  const fit = fitting(item, { ramp: RAMP.steel });
  s.part();
  s.lathe(W, fit, [[y0 - 9, haftR * 1.05], [y0 - 8.4, haftR * 1.25], [y0 - 1, haftR * 0.95], [y0, haftR * 0.7]], { seg: 8 });
  blade(s, W, item, { y0, y1: y0 + L, half: (t) => w * Math.sin(Math.min(1, t * 1.45 + 0.12) * Math.PI * 0.5) * (t < 0.35 ? 1 : 1 - Math.pow((t - 0.35) / 0.65, 1.6)), thick: 0.75, fuller: 0.001, rows: 14, engraveHalf: 0.5 });
}

const spear: ModelSpec = {
  carry: 'pole',
  grip: 1.35,
  choke: 48,
  draw: (c) => {
    const { s, W, item } = c;
    haft(s, W, item, { y0: 33, y1: 96, r: 1.25, ramp: RAMP.ash, wrap: [40, 57], bands: [], tally: [62, 86] });
    leafBlade(c, 104, 30, 3.2, 1.25);
    // lugs under the blade and a tassel
    const fit = fitting(item, { ramp: RAMP.steel });
    s.part();
    s.tube(chain(W, translate(0, 97, 0)), fit, [[-4.6, 0.6, 0], [-1.5, 0, 0], [1.5, 0, 0], [4.6, 0.6, 0]], [0.3, 0.55, 0.55, 0.3], { seg: 5 });
    s.part();
    const sway = Math.sin(c.tMs / 420) * 1.2;
    const cloth = mat(item.ornament >= 2 ? RAMP.crimson : RAMP.rags, { mask: (u, v) => v < 13 - 2.5 * fbm2(u * 2.4, 1, item.seed, 2), paint: (p) => {
      p.l += Math.sin(p.u * 4 + p.v * 0.5) * 0.14;
    } });
    s.ribbon(W, cloth, [[1.0, 94, -1.3], [2.4 + sway * 0.3, 90, -1.6], [3.0 + sway * 0.7, 85, -1.5], [2.6 + sway, 80, -1.2]], [2.2, 2.6, 2.8, 2.6]);
    if (isRelic(item, 'tidecaller')) {
      // barnacles crusted in clusters below the socket and at the grip's end
      const shell = mat(RAMP.bone, { paint: (p) => {
        if (p.w < 0.25) p.color = PAL.stone[0]!;
        if (rep(p.u, 0.5) < 0.16) p.l -= 0.2;
      } });
      s.part();
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4;
        const y = (i < 9 ? 86 : 52) + ((i * 37) % 9) * 0.9;
        const rr = 0.55 + ((i * 13) % 5) * 0.12;
        const yaw = (a * 180) / Math.PI;
        s.lathe(chain(W, translate(Math.sin(a) * 1.25, y, Math.cos(a) * 1.25), euler(0, yaw, 0), euler(90, 0, 0)), shell, [[0, rr], [0.5, rr * 0.8], [0.7, rr * 0.4], [0.72, 0.01]], { seg: 6 });
      }
    }
    if (item.sockets.length) sockets(s, W, item, [[0, 100, -1.3]]);
    return { edge: [[0, 104, 0], [0, 134, 0]] };
  },
};

const halberd: ModelSpec = {
  carry: 'pole',
  grip: 1.5,
  second: -14,
  choke: 48,
  draw: (c) => {
    const { s, W, item } = c;
    haft(s, W, item, { y0: 21, y1: 104, r: 1.4, ramp: RAMP.darkWood, wrap: [26, 57], bands: [62], langets: 70 });
    axeHead(c, 1.4, { y: 96, eye: 4, reach: 17, top: 10, bottom: 12, bow: -2.2, thick: 1.5 });
    // the hook behind
    const fit = fitting(item, { ramp: RAMP.steel });
    s.part();
    s.sheet(chain(W, translate(-1.2, 96, 0)), mat(RAMP.blade, { spec: 16, paint: bladePaint(item, { y0: 0, y1: 1, half: () => 9, pristine: true }) }), [
      { y: -3.2, xl: -3, xr: 0, xc: -1, t: 0.5 },
      { y: -1.5, xl: -9, xr: 0, xc: -3, t: 0.6 },
      { y: 0.5, xl: -11.5, xr: 0, xc: -4, t: 0.6 },
      { y: 2.4, xl: -9.5, xr: 0, xc: -3, t: 0.5 },
      { y: 3.4, xl: -3, xr: 0, xc: -1, t: 0.4 },
    ]);
    if (isRelic(item, 'the_gibbet_hook')) {
      // a length of gibbet chain off the hook, ending in a noose
      const sway = Math.sin(c.tMs / 560) * 1.6;
      chainLinks(s, W, [-11.5, 96, 0], [-13 + sway, 78, 0.5], 1.2, RAMP.rustIron, 1.4, 2.0);
      s.part();
      s.tube(W, mat(RAMP.ash, { paint: (p) => {
        p.l += rep(p.v * 2.2 + p.u * 0.8, 1) < 0.5 ? 0.12 : -0.14;
      } }), ring(3.2, 10).map((q): V3 => [q[0] - 13 + sway, q[1] * 1.3 + 73.5, 0.5]), 0.45, { seg: 4, capA: false, capB: false });
    }
    // the top spike
    s.part();
    s.lathe(W, fit, [[103, 1.5], [104.5, 1.9], [106, 1.3]], { seg: 8 });
    blade(s, W, item, { y0: 106, y1: 140, half: (t) => 1.5 * (1 - t * 0.96), thick: 0.9, rows: 8 });
    if (item.sockets.length) sockets(s, W, item, [[4.5, 99, -1.4], [4.5, 93, -1.4]]);
    return { edge: [[17, 86, 0], [0, 140, 0]] };
  },
};

const warScythe: ModelSpec = {
  carry: 'pole',
  grip: 1.45,
  second: -14,
  choke: 44,
  draw: (c) => {
    const { s, W, item } = c;
    haft(s, W, item, { y0: 17, y1: 88, r: 1.35, ramp: RAMP.darkWood, wrap: [22, 53], bands: [70, 80, 86], stainFrom: 74 });
    // the blade stands on end: a long backed curve, its tang bound to the haft with iron rings
    const y0 = 80;
    const L = 78;
    const spec: BladeSpec = {
      y0,
      y1: y0 + L,
      half: (t) => (t < 0.1 ? 1.4 + t * 22 : 3.6 * (1 - Math.pow((t - 0.1) / 0.9, 1.5)) + 0.04),
      mid: (t) => 1.2 + 16 * t * t + 2.5 * t,
      ridge: -0.78,
      thick: 0.55,
      backed: true,
      rows: 22,
      engraveHalf: 0.8,
    };
    blade(s, W, item, spec);
    // a bone charm on a cord (the base is tagged `bone`)
    s.part();
    const sway = Math.sin(c.tMs / 500) * 0.8;
    s.ribbon(W, mat(RAMP.darkLeather), [[-1.2, 70, -1.3], [-2.2 + sway * 0.3, 64, -1.5], [-2.6 + sway, 58, -1.4]], 0.35);
    s.lathe(chain(W, translate(-2.6 + sway, 55.4, -1.4)), mat(RAMP.bone, { spec: 6, paint: (p) => {
      if (line(p.v - 1.2, 0.2, p.px)) p.l -= 0.4;
    } }), [[0, 0.01], [0.4, 0.8], [1.6, 1.0], [2.6, 0.6], [3.0, 0.01]], { seg: 7, sz: 0.7 });
    if (item.sockets.length) sockets(s, W, item, [[0, 76, -1.5], [0, 66, -1.5]]);
    return { edge: [[4, y0 + 8, 0], [19.7, y0 + L, 0]] };
  },
};

const gravediggerShovel: ModelSpec = {
  carry: 'pole',
  grip: 1.55,
  second: -14,
  choke: 26,
  draw: (c) => {
    const { s, W, item } = c;
    const due = isRelic(item, 'the_gravediggers_due');
    haft(s, W, item, { y0: 0, y1: 62, r: 1.5, ramp: RAMP.wood, wrap: [6, 34], tally: [38, 54] });
    // D-handle at the butt
    const fit = fitting(item, { ramp: RAMP.iron });
    s.part();
    s.tube(W, mat(RAMP.wood, { paint: (p) => woodGrain(p, item.seed) }), [[-4.6, -9, 0], [4.6, -9, 0]], 1.4, { seg: 7 });
    s.tube(W, fit, [[-4.4, -9, 0], [-3.4, -3, 0], [0, 0, 0], [3.4, -3, 0], [4.4, -9, 0]], 0.7, { seg: 5, squash: 0.6 });
    // socket and the pan: a shallow scoop with a stepped shoulder, a medial crease and a chewed edge
    s.part();
    s.lathe(W, fit, [[56, 1.6], [58, 1.95], [70, 1.7], [74, 1.2]], { seg: 8, sz: 0.85 });
    const y0 = 66;
    const L = 34;
    const half = (t: number): number => (t < 0.08 ? 3 + t * 85 : t < 0.7 ? 9.8 : 9.8 * Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.7) / 0.3, 2.2))));
    const rows: SheetRow[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const hw = Math.max(0.05, half(t));
      const scoop = Math.sin(Math.min(1, t * 1.3) * Math.PI * 0.5) * 1.6;
      rows.push({ y: y0 + L * t, xl: -hw, xr: hw, t: 0.5, z: -scoop * 0.4, zl: -scoop * 0.4 - hw * 0.22, zr: -scoop * 0.4 - hw * 0.22 });
    }
    const glow = item.enchant ? glowRamp('gold') : null;
    const m = mat(RAMP.steel, {
      spec: 12,
      gain: 0.95,
      tag: item.enchant ? TAG_ENCHANT : 0,
      mask: (u, v) => {
        const t = (v - y0) / L;
        if (t < 0.6) return true;
        const d = half(Math.min(1, t)) - Math.abs(u);
        const n = fbm2(u * 0.55, v * 0.55, item.seed + 3, 2);
        return d > (0.3 + item.wear * 1.1) * (n - 0.35) * 2 || y0 + L - v > 1.2 + n * 2 * item.wear;
      },
      paint: (p) => {
        const t = (p.v - y0) / L;
        const d = half(Math.max(0, Math.min(1, t))) - Math.abs(p.u);
        rust(p, 0.2 + item.wear * 0.6, item.seed + 19);
        p.l += (fbm2(p.u * 0.5, p.v * 0.5, item.seed, 2) - 0.5) * 0.2;
        // hammer marks across the pan, a pressed medial rib, a worn bright rim
        if (lod(1.2, p.px, 2) > 0.4 && rep(p.v + Math.sin(p.u) * 0.6, 2.4) < 0.3) p.l -= 0.08;
        if (line(p.u, 0.12, p.px) && t < 0.75) p.l += 0.22;
        if (line(Math.abs(p.u) - 0.5, 0.08, p.px) && t < 0.75) p.l -= 0.12;
        // grave dirt caked toward the lip, and what was under it
        const dirt = fbm2(p.u * 0.35 + 5, p.v * 0.3, item.seed + 23, 3) + t * 0.5;
        if (dirt > 0.82) {
          p.ramp = RAMP.wood;
          p.l *= 0.75;
          if (dirt > 0.95 && hash3(p.sx, p.sy, item.seed) % 5 === 0) p.ramp = RAMP.bone;
        }
        if (due && t > 0.1 && t < 0.62 && Math.abs(p.u) < 5) {
          const e = engraving('tally', p.u, p.v, 4.2, p.px, item.seed);
          const coin = Math.hypot(p.u, p.v - y0 - 9) - 2.4;
          if (line(coin, 0.09, p.px) || (coin < 0 && line(Math.abs(p.u) + Math.abs(p.v - y0 - 9) - 1.2, 0.08, p.px))) {
            if (glow) {
              p.color = glow[5]!;
              p.emissive = true;
              return;
            }
            p.ramp = RAMP.gilt;
            p.l += 0.2;
          } else if (e) p.l -= 0.2;
        }
        if (item.bloodied > 0.05) {
          const n2 = fbm2(p.u * 0.4 + 3, p.v * 0.4, item.seed + 11, 3);
          if (1 - t < item.bloodied * (0.25 + 0.5 * n2)) {
            p.ramp = item.bloodied > 0.5 && 1 - t < 0.12 ? RAMP.blood : RAMP.driedBlood;
            return;
          }
        }
        if (d < Math.max(0.2, 0.9 / p.px) && t > 0.12) p.color = PAL.steel[t > 0.6 ? 7 : 5]!;
        else if (d < Math.max(0.5, 2 / p.px) && t > 0.12) p.l += 0.14;
      },
    });
    s.part();
    s.sheet(W, m, rows);
    // the two rivets of the socket strap
    s.part();
    for (const y of [69, 73.5]) s.lathe(chain(W, translate(0, y, -1.3), euler(-90, 0, 0)), fit, [[0, 0.55], [0.25, 0.45], [0.3, 0.01]], { seg: 6 });
    if (item.sockets.length) sockets(s, W, item, [[0, 62, -1.6]]);
    return { edge: [[0, y0 + 6, 0], [0, y0 + L, 0]] };
  },
};

// ---- off hand -----------------------------------------------------------------------------------------------------

const torch: ModelSpec = {
  carry: 'torch',
  grip: 1.6,
  draw: (c) => {
    const { s, W, item } = c;
    haft(s, W, item, { y0: -12, y1: 20, r: 1.45, ramp: RAMP.darkWood, wrap: item.ornament >= 1 ? [-9, 3] : undefined, bands: item.ornament >= 2 ? [15] : [] });
    // the head: pitch-soaked rags bound with wire, charred, dripping
    const head = mat(RAMP.pitch, {
      tag: TAG_FIRE,
      paint: (p) => {
        const f = rep(p.v * 0.9 + p.u * 0.35 + Math.sin(p.u * 2) * 0.2, 1);
        p.l += f < 0.2 ? -0.3 : f < 0.45 ? 0.16 : 0;
        const hot = fbm2(p.u * 0.8, p.v * 0.6 - c.tMs / 900, item.seed, 2) + (p.v - 24) * 0.035;
        if (c.lit && hot > 0.62) {
          // embers glowing through the wrap
          p.color = PAL.gold[hot > 0.78 ? 4 : hot > 0.7 ? 3 : 2]!;
          p.emissive = true;
        } else if (!c.lit && hot > 0.7) p.ramp = RAMP.wool;
      },
    });
    s.part();
    s.lathe(W, head, [[17.5, 1.6], [19, 2.5], [23, 3.1], [28, 3.0], [31.5, 2.2], [33, 0.9], [33.4, 0.01]], { seg: 10 });
    // wire binding and a drip of pitch
    s.part();
    const wire = fitting(item, { ramp: RAMP.iron });
    for (const y of [20.5, 25.5]) s.lathe(W, wire, [[y - 0.25, 3.0], [y, 3.25], [y + 0.25, 3.0]], { seg: 10 });
    s.tube(W, mat(RAMP.pitch, { spec: 10 }), [[2.4, 18.6, -1.6], [2.3, 15.5, -1.5], [2.25, 13.4, -1.3]], [0.5, 0.36, 0.22], { seg: 5 });
    return { flame: { at: [0, 31.5, 0], size: 17 }, glow: [0, 34, 0], edge: [[0, 18, 0], [0, 33, 0]] };
  },
};

/** View-space "down" expressed in thing space (things that hang find the floor with it). */
function downIn(W: Mat): V3 {
  const r = W.r;
  // inverse rotation applied to (0, −1, 0)
  return norm([-r[3]!, -r[4]!, -r[5]!]);
}

/** A point of a hanging frame `L` (view space) back in thing space `W` (marks are always in thing space). */
function toThing(W: Mat, L: Mat, p: V3): V3 {
  const r = L.r;
  const v: V3 = [r[0]! * p[0] + r[1]! * p[1] + r[2]! * p[2] + L.t[0] - W.t[0], r[3]! * p[0] + r[4]! * p[1] + r[5]! * p[2] + L.t[1] - W.t[1], r[6]! * p[0] + r[7]! * p[1] + r[8]! * p[2] + L.t[2] - W.t[2]];
  const w = W.r;
  return [w[0]! * v[0] + w[3]! * v[1] + w[6]! * v[2], w[1]! * v[0] + w[4]! * v[1] + w[7]! * v[2], w[2]! * v[0] + w[5]! * v[1] + w[8]! * v[2]];
}

/** A frame at `at` (thing space) whose −y axis hangs along `down`, swung by `swing` radians. */
function hangFrame(W: Mat, at: V3, swing: number): Mat {
  const d = downIn(W);
  // rotate thing-space so that +y = −down; pick x stable
  const y: V3 = [-d[0], -d[1], -d[2]];
  const ref: V3 = Math.abs(y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
  const z = norm([y[1] * ref[2] - y[2] * ref[1], y[2] * ref[0] - y[0] * ref[2], y[0] * ref[1] - y[1] * ref[0]]);
  const x: V3 = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
  const local: Mat = { r: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t: at };
  return chain(W, local, euler(0, 0, (swing * 180) / Math.PI));
}

const lantern: ModelSpec = {
  carry: 'hang',
  grip: 0.9,
  draw: (c) => {
    const { s, W, item } = c;
    const saint = isRelic(item, 'lantern_of_the_drowned_saint');
    const metal = fitting(item, { ramp: saint ? RAMP.moss.concat(RAMP.brass.slice(3)) : item.ornament >= 2 ? RAMP.brass : RAMP.iron });
    const swing = Math.sin(c.tMs / 620) * 0.07 + Math.sin(c.tMs / 290) * 0.02;
    const L = hangFrame(W, [0, 0, 0], swing);
    // bail: a wire hoop the fist holds at its top
    s.part();
    const hoop: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (i / 10);
      hoop.push([Math.cos(a) * 5.2, -7 + Math.sin(a) * 7, 0]);
    }
    s.tube(L, metal, hoop, 0.42, { seg: 5 });
    const B = chain(L, translate(0, -7, 0));
    // roof: a stepped cone with a vent crown, body: glass between four posts, base: a dish with a drip ring
    s.part();
    s.lathe(B, metal, [[1.6, 0.01], [1.5, 1.2], [0.9, 1.5], [0.6, 2.6], [-0.2, 2.9], [-0.6, 4.6], [-2.6, 6.6], [-3.2, 7.0], [-3.6, 6.4]], { seg: 8, flat: true });
    const brand = isRelic(item, 'the_everburning_brand');
    const lure = isRelic(item, 'the_anglers_lure');
    const glassRamp = saint || lure ? glowRamp('teal') : brand ? glowRamp('steel') : glowRamp('gold');
    const glass = mat(RAMP.glass, {
      emissive: c.lit,
      noRim: true,
      paint: (p) => {
        if (!c.lit) {
          // soot-streaked dark glass with a cold reflection
          p.l = 0.25 + (line(p.u - 3, 0.3, p.px) ? 0.4 : 0) - fbm2(p.u * 0.5, p.v * 0.3, item.seed, 2) * 0.2;
          return;
        }
        // the flame behind horn panes: hot core low in the middle, soot at the top, leading between panes
        const a = p.u / 5.4;
        const cx = Math.sin(a + 0.9);
        const flick = 0.5 + 0.5 * noise3(Math.floor(c.tMs / 100), 7, item.seed);
        const heat = 1.15 - Math.hypot(cx * 1.5, (p.v + 9.5 + flick) / 5.2) + (fbm2(p.u * 0.6, p.v * 0.6, item.seed, 2) - 0.5) * 0.25;
        const idx = Math.max(1, Math.min(6, Math.round(heat * 6)));
        p.color = glassRamp[idx]!;
        p.emissive = true;
      },
    });
    s.part();
    s.lathe(B, glass, [[-3.6, 5.4], [-13.4, 5.4]], { seg: 12 });
    s.part();
    const post = (a: number): void => {
      const x = Math.cos(a) * 5.7;
      const z = Math.sin(a) * 5.7;
      s.tube(B, metal, [[x, -3.4, z], [x, -13.6, z]], 0.5, { seg: 4 });
    };
    for (let i = 0; i < 4; i++) post((i / 4) * Math.PI * 2 + 0.6);
    // guard bars across the glass
    for (const y of [-6.6, -10.4]) s.lathe(B, metal, [[y - 0.22, 5.75], [y, 5.9], [y + 0.22, 5.75]], { seg: 12 });
    s.part();
    s.lathe(B, metal, [[-13.2, 6.3], [-13.9, 6.9], [-14.8, 6.6], [-15.6, 4.4], [-16.2, 4.8], [-16.6, 0.01]], { seg: 8, flat: true });
    if (lure) {
      // it hangs from a bent gaff: a barbed hook arching over the fist, line wound round the bail
      s.part();
      s.tube(L, mat(RAMP.iron, { spec: 12 }), [[0, 0.5, 0], [3.5, 5, 0], [1, 9.5, 0], [-4, 9, 0], [-6.5, 5, 0], [-5.2, 2.6, 0]], [0.5, 0.5, 0.48, 0.42, 0.34, 0.12], { seg: 5 });
      s.tube(L, mat(RAMP.iron, { spec: 12 }), [[-6.2, 4.4, 0], [-4.6, 5.2, 0]], [0.3, 0.05], { seg: 4 });
    }
    if (saint) {
      // a drowned rosary wound round the roof, barnacles on the base
      s.part();
      chainLinks(s, B, [-4.4, -1.6, -3.2], [4.6, -2.0, -3.0], 2.6, RAMP.bone, 0.8, 1.1);
    }
    if (item.sockets.length) sockets(s, B, item, [[0, -14.4, -6.9]]);
    return { glow: toThing(W, B, [0, -8.5, 0]) };
  },
};

const holyCenser: ModelSpec = {
  carry: 'hang',
  grip: 0.8,
  draw: (c) => {
    const { s, W, item } = c;
    const brass = fitting(item, { ramp: item.ornament >= 2 ? RAMP.gilt : RAMP.brass, spec: 16 });
    const swing = Math.sin(c.tMs / 540) * (0.16 + c.charge * 0.3);
    const L = hangFrame(W, [0, 0, 0], swing);
    // the ring in the fist, a star plate, three chains down to the bowl and one to the lid
    s.part();
    s.tube(L, brass, ring(1.9, 10), 0.36, { seg: 5, capA: false, capB: false });
    s.lathe(chain(L, translate(0, -2.6, 0)), brass, [[0.5, 0.01], [0.3, 1.9], [-0.2, 2.2], [-0.5, 0.01]], { seg: 6, flat: true });
    const B = chain(L, translate(0, -15, 0));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      chainLinks(s, L, [Math.cos(a) * 1.6, -3, Math.sin(a) * 1.6], [Math.cos(a) * 5.0, -13.4, Math.sin(a) * 5.0], 0.3, brass.ramp, 0.75, 1.15);
    }
    // bowl on a foot
    s.part();
    s.lathe(B, mat(brass.ramp, { ...brass, paint: (p) => {
      brass.paint?.(p);
      // a band of crosses and gadroons
      if (p.v > -4.6 && p.v < -2.2) {
        const fu = rep(p.u, 2.2) - 1.1;
        if ((Math.abs(fu) < 0.14 && Math.abs(p.v + 3.4) < 0.9) || (Math.abs(p.v + 3.2) < 0.14 && Math.abs(fu) < 0.55)) p.l -= 0.3;
      }
      if (line(p.v + 2.0, 0.07, p.px) || line(p.v + 4.8, 0.07, p.px)) p.l -= 0.25;
      if (p.v < -5.2 && rep(p.u, 1.3) < 0.3) p.l -= 0.16;
    } }), [[-10.2, 0.01], [-10, 2.6], [-9.2, 2.9], [-8.6, 1.4], [-7.6, 1.6], [-6.4, 4.2], [-3.6, 5.5], [-1.6, 5.4], [-1.0, 5.0]], { seg: 12 });
    // glowing coals seen through the pierced lid
    s.part();
    const hot = glowRamp(item.enchant?.element === 'void' ? 'violet' : isRelic(item, 'the_weeping_censer') ? 'blood' : 'gold');
    s.lathe(B, mat(RAMP.pitch, { emissive: c.lit, tag: TAG_FIRE, noRim: true, paint: (p) => {
      if (!c.lit) return;
      const n = fbm2(p.u * 0.9, p.w * 0.9 - c.tMs / 1400, item.seed, 2);
      p.color = hot[Math.max(1, Math.min(6, Math.round((n + 0.25 + c.charge * 0.3) * 5)))]!;
    } }), [[-1.4, 4.9], [-0.6, 3.0], [-0.3, 0.01]], { seg: 10 });
    s.part();
    s.lathe(B, mat(brass.ramp, { ...brass, mask: (u, v) => {
      // pierced lid: rows of trefoil holes
      if (v < 0.3 || v > 6.2) return true;
      const row = Math.floor((v - 0.3) / 1.9);
      const fu = rep(u + (row & 1 ? 1.2 : 0), 2.4) - 1.2;
      const fv = rep(v - 0.3, 1.9) - 0.95;
      return Math.hypot(fu, fv * 1.1) > 0.62;
    } }), [[-1.0, 5.1], [0.2, 5.3], [2.6, 4.6], [5.0, 3.0], [6.6, 1.5], [7.4, 1.6], [8.2, 0.9], [8.8, 0.01]], { seg: 12 });
    // the cross on top
    s.part();
    s.box(chain(B, translate(0, 10.6, 0)), brass, 0.35, 1.9, 0.3);
    s.box(chain(B, translate(0, 11.0, 0)), brass, 1.2, 0.35, 0.3);
    if (item.sockets.length) sockets(s, B, item, [[0, -3.4, -5.5]]);
    return { glow: toThing(W, B, [0, 2, 0]) };
  },
};

/** Planks, an iron rim and a boss: round, centre-gripped. The bearer sees its back. */
const woodenBuckler: ModelSpec = {
  carry: 'shield',
  grip: 1.5,
  draw: (c) => {
    const { s, W, item } = c;
    const R = 15.5;
    // the disc stands in front of the knuckles (thing +x), slightly dished; its inside faces the bearer
    const D = chain(W, translate(4.2, 0, 0), euler(0, 0, -90));
    const iron = fitting(item, { ramp: RAMP.iron });
    const wood = mat(RAMP.darkWood.concat(RAMP.wood.slice(4, 5)), {
      paint: (p) => {
        // u = angle·R, w = radius, v = height on the dish: planks run across, with dowels, gouges and old blood
        const a = p.u / R;
        const x = Math.cos(a) * p.w;
        const z = Math.sin(a) * p.w;
        const plank = Math.floor((x + 40) / 5.2);
        const q = { ...p, u: x + plank * 3.1, v: z * 0.6 };
        woodGrain(q as Paint, item.seed + plank);
        p.l = q.l + (noise3(plank, 3, item.seed) - 0.5) * 0.16;
        if (line(rep(x + 40, 5.2), 0.09, p.px)) p.l -= 0.34;
        // cuts that came through
        const h = hash3(Math.floor(z / 6), Math.floor(x / 9), item.seed);
        if (h % 7 < 1 + item.wear * 4 && line(rep(z, 6) - 3 - (rep(x, 9) - 4.5) * 0.5, 0.07, p.px) && Math.abs(rep(x, 9) - 4.5) < 2.6) p.l -= 0.42;
        if (item.bloodied > 0.1 && fbm2(x * 0.14, z * 0.14, item.seed + 9, 3) > 0.74 - item.bloodied * 0.2) p.ramp = RAMP.driedBlood;
        // rim strap and nails
        if (p.w > R - 1.7) {
          p.ramp = iron.ramp;
          p.l += p.w > R - 0.5 ? 0.16 : -0.06;
          if (line(p.w - (R - 1.7), 0.08, p.px)) p.l -= 0.3;
          if (rep(p.u, 4.4) < Math.max(0.7, 1.8 / p.px) && Math.abs(p.w - (R - 0.9)) < Math.max(0.35, 0.9 / p.px)) p.l += 0.4;
          rust(p, item.wear * 0.8, item.seed + 5);
        }
        if (item.ornament >= 2 && p.w > 7.4 && p.w < 8.2) {
          p.ramp = RAMP.brass;
          if (rep(p.u, 1.6) < 0.5) p.l -= 0.2;
        }
      },
    });
    s.part();
    s.lathe(D, wood, [[0.9, 0.01], [0.85, 5], [0.5, 12], [0, R], [-0.8, R], [-1.2, 12], [-1.5, 5], [-1.55, 0.01]], { seg: 20, uScale: R });
    // the hollow of the boss seen from inside, and the iron grip bar across it
    s.part();
    s.lathe(D, iron, [[0.9, 5.0], [2.4, 4.4], [4.4, 2.8], [5.0, 0.01]], { seg: 10 });
    s.part();
    s.tube(W, iron, [[0, -9, 0], [0, 9, 0]], 0.75, { seg: 6, squash: 0.7 });
    for (const y of [-8.6, 8.6]) s.lathe(chain(W, translate(-0.6, y, 0), euler(0, 0, 90)), iron, [[0, 0.85], [0.3, 0.7], [0.4, 0.01]], { seg: 6 });
    return { edge: [[5, -R, 0], [5, R, 0]] };
  },
};

/** A tall strapped shield: the forearm lies behind it. */
const kiteShield: ModelSpec = {
  carry: 'shield',
  grip: 1.3,
  nudge: [1.5, -6, 2],
  draw: (c) => {
    const { s, W, item } = c;
    const iron = fitting(item, { ramp: RAMP.iron });
    // board: the plane stands in front of the knuckles; long axis along the forearm (thing −z … +z is across)
    const D = chain(W, translate(3.6, -6, 0), euler(0, 90, 0), euler(0, 0, 8));
    const top = 20;
    const bottom = -58;
    const half = (y: number): number => (y > 6 ? 19 * Math.sqrt(Math.max(0, 1 - Math.pow((y - 6) / (top - 6 + 0.5), 2.4))) : 19 * Math.pow(Math.max(0, (y - bottom) / (6 - bottom)), 0.62));
    const rows: SheetRow[] = [];
    for (let i = 0; i <= 18; i++) {
      const y = bottom + ((top - bottom) * i) / 18;
      const hw = Math.max(0.3, half(y));
      rows.push({ y, xl: -hw, xr: hw, t: 0.9, z: 0, zl: hw * 0.3, zr: hw * 0.3 });
    }
    const cloth = RAMP.linen;
    const board = mat(RAMP.darkWood.concat(RAMP.wood.slice(4, 5)), {
      paint: (p) => {
        const hw = half(p.v);
        const d = hw - Math.abs(p.u);
        if (p.w < 0) {
          // the face (rarely seen by its bearer): a dark crimson field, a worn bone cross, paint scraped to the wood
          p.ramp = RAMP.crimson;
          p.l = p.l * 0.62 + (fbm2(p.u * 0.2, p.v * 0.2, item.seed, 2) - 0.5) * 0.1;
          const cy = p.v - 2;
          if ((Math.abs(p.u) < 2.2 && cy < 13 && cy > -34) || (Math.abs(cy - 2) < 2.2 && Math.abs(p.u) < 11)) {
            p.ramp = RAMP.dirtyLinen;
            p.l *= 0.9;
          }
          const sc = fbm2(p.u * 0.5 + 4, p.v * 0.16, item.seed + 31, 3);
          if (sc > 0.66 + (1 - item.wear) * 0.08) p.ramp = RAMP.darkWood;
        } else {
          // the back: planks, canvas facing nailed down, a prayer strip
          const plank = Math.floor((p.u + 40) / 6.4);
          const q = { ...p, u: p.v * 0.5 + plank * 2.7, v: p.u * 2 };
          woodGrain(q as Paint, item.seed + plank);
          p.l = q.l + (noise3(plank, 5, item.seed) - 0.5) * 0.14;
          if (line(rep(p.u + 40, 6.4), 0.09, p.px)) p.l -= 0.32;
          // two riveted iron cross-straps and the plank nails
          for (const sy of [-2, -36]) {
            if (Math.abs(p.v - sy) < 1.3 && d > 1.7) {
              p.ramp = iron.ramp;
              p.l += line(Math.abs(p.v - sy) - 1.2, 0.08, p.px) ? -0.3 : 0.04;
              if (rep(p.u + 40, 6.4) > 2.7 && rep(p.u + 40, 6.4) < 3.7 && Math.abs(p.v - sy) < 0.5) p.l += 0.4;
              rust(p, item.wear * 0.8, item.seed + 15);
            }
          }
          if (rep(p.v + 60, 9) < 0.6 && Math.abs(rep(p.u + 40, 6.4) - 3.2) < 0.4) p.l += 0.3;
          if (p.v < -22 && p.v > -27.5 && d > 2.5) {
            p.ramp = RAMP.parchment;
            p.l += 0.1;
            if (engraving('script', p.v + 24.7, p.u, 1.6, p.px, item.seed)) p.l -= 0.4;
          }
          if (item.bloodied > 0.1 && fbm2(p.u * 0.16, p.v * 0.12, item.seed + 9, 3) > 0.74 - item.bloodied * 0.2) p.ramp = RAMP.driedBlood;
        }
        // iron rim with nail heads
        if (d < 1.7) {
          p.ramp = iron.ramp;
          p.l += d < 0.5 ? 0.18 : -0.05;
          if (line(d - 1.7, 0.08, p.px)) p.l -= 0.3;
          if (rep(p.v, 4.6) < Math.max(0.7, 1.8 / p.px) && Math.abs(d - 0.9) < Math.max(0.35, 0.9 / p.px)) p.l += 0.4;
          rust(p, item.wear * 0.8, item.seed + 5);
        }
      },
    });
    s.part();
    s.sheet(D, board, rows);
    // enarmes: two leather straps the forearm passes through, a padded square under the arm
    const strap = mat(RAMP.leather, { paint: (p) => {
      if (line(Math.abs(p.u) - 1.0, 0.07, p.px)) p.l -= 0.25;
      if (rep(p.v, 1.6) < 0.4 && Math.abs(p.u) < 0.25) p.l += 0.3;
    } });
    s.part();
    s.ribbon(W, strap, [[1.4, -7.5, 0], [-1.6, -4, 0], [-2.6, 0, 0], [-1.6, 4, 0], [1.4, 7.5, 0]], 2.6);
    s.part();
    for (const y of [-7.8, 7.8]) s.lathe(chain(W, translate(1.9, y, 0), euler(0, 0, 90)), iron, [[0, 0.9], [0.35, 0.7], [0.45, 0.01]], { seg: 6 });
    return { edge: [[5, -20, 0], [5, 20, 0]] };
  },
};

interface GunSpec {
  barrel: number;
  bore: number;
  bell?: number;
  stock: readonly number[];
}

function firearm(c: ModelCtx, g: GunSpec): ModelMarks {
  const { s, W, item } = c;
  const brass = fitting(item, { ramp: item.ornament >= 2 ? RAMP.gilt : RAMP.brass, spec: 14 });
  const iron = fitting(item, { ramp: RAMP.steel, spec: 16 });
  // the grip is the handle in the fist: a curved walnut butt with a brass cap; the barrel runs out along +x
  const woodM = mat(RAMP.wood, {
    paint: (p) => {
      woodGrain(p, item.seed);
      // chequering on the grip, inlay wire on fine ones
      if (p.v < 2 && p.v > -6 && lod(0.5, p.px, 2) > 0.4 && (rep(p.u + p.v, 0.9) < 0.22 || rep(p.u - p.v, 0.9) < 0.22)) p.l -= 0.16;
      if (item.ornament >= 2 && line(Math.sin(p.v * 0.8 + p.u * 0.6) * 0.8 + p.v * 0.1 - 0.4, 0.05, p.px) && p.v > 2) {
        p.ramp = RAMP.silver;
        p.l += 0.3;
      }
    },
  });
  s.part();
  // bore line: just over the web of the thumb
  const by = 5.2;
  s.tube(W, woodM, [[-2.2, -8.5, 0], [-1.0, -4, 0], [0.2, 0.8, 0], [2.6, 3.4, 0], [7, by - 1.7, 0], [g.stock[0]!, by - 1.6, 0]], [1.95, 1.75, 1.8, 2.0, 1.8, 1.5], { seg: 9, squash: 0.78 });
  s.part();
  s.lathe(chain(W, translate(-2.4, -9.2, 0), euler(0, 0, -14)), brass, [[-1.9, 0.01], [-1.6, 1.5], [-0.6, 2.25], [0.6, 2.15], [1.1, 1.8]], { seg: 9, sz: 0.8 });
  if (item.gem) gem(s, chain(W, translate(-2.8, -11.2, 0), euler(180, 0, 0)), item.gem, 0.5, false);
  // barrel: octagonal at the breech, round toward the muzzle; bands; ramrod underneath
  const B = chain(W, translate(3.4, by, 0), euler(0, 0, -90));
  const barrelM = mat(RAMP.steel, {
    spec: 18,
    tag: item.enchant ? TAG_ENCHANT : 0,
    paint: (p) => {
      rust(p, item.wear * 0.8, item.seed + 3);
      if (item.engraving !== 'none' && p.v > 2 && p.v < g.barrel * 0.45) {
        const e = engraving(item.engraving, rep(p.u, 2.4) - 1.2, p.v, 0.7, p.px, item.seed);
        if (e) p.l -= 0.25;
      }
      if (line(p.v - g.barrel * 0.5, 0.12, p.px)) p.l -= 0.25;
    },
  });
  s.part();
  const bell = g.bell ?? 0;
  s.lathe(B, barrelM, bell
    ? [[0, g.bore + 0.75], [g.barrel * 0.55, g.bore + 0.6], [g.barrel * 0.8, g.bore + 0.8], [g.barrel - 1.2, g.bore + bell], [g.barrel, g.bore + bell + 0.5], [g.barrel + 0.1, g.bore + bell]]
    : [[0, g.bore + 0.75], [g.barrel * 0.4, g.bore + 0.7], [g.barrel - 1, g.bore + 0.5], [g.barrel - 0.6, g.bore + 0.75], [g.barrel, g.bore + 0.7]], { seg: 8, flat: !bell });
  // the bore: an ink hole
  s.lathe(chain(B, translate(0, g.barrel + 0.02, 0)), mat([PAL.stone[0]!, PAL.stone[0]!], { noRim: true }), [[0, g.bore + bell], [-0.5, 0.01]], { seg: 8 });
  s.part();
  for (const y of [g.barrel * 0.25, g.barrel * 0.62]) s.lathe(B, brass, [[y - 0.6, g.bore + 1.0], [y, g.bore + 1.15], [y + 0.6, g.bore + 1.0]], { seg: 8 });
  s.tube(W, mat(RAMP.darkWood), [[6, by - 2.2, 0], [3.4 + g.barrel * 0.85, by - 1.7, 0]], 0.42, { seg: 5 });
  // the lock: plate, cock with its flint, frizzen and pan, on the side that faces the viewer
  s.part();
  s.box(chain(W, translate(5.2, by - 0.4, -1.75)), mat(iron.ramp, { ...iron, paint: (p) => {
    iron.paint?.(p);
    if (item.ornament >= 1 && (line(Math.abs(p.u) - 2.6, 0.06, p.px) || line(Math.abs(p.v) - 0.95, 0.06, p.px))) p.l -= 0.2;
  } }), 3.3, 1.35, 0.3, 0.2);
  s.part();
  const cock = chain(W, translate(3.4, by + 0.6, -2.15), euler(0, 0, 38 - c.fired * 62));
  const dark = fitting(item, { ramp: RAMP.iron, spec: 10 });
  s.tube(cock, dark, [[0, 0, 0], [-0.7, 1.7, 0], [-0.1, 3.1, 0], [1.1, 3.6, 0]], [0.7, 0.5, 0.45, 0.5], { seg: 5, squash: 0.55 });
  s.box(chain(cock, translate(1.7, 3.5, 0)), mat(RAMP.obsidian, { spec: 20 }), 0.7, 0.4, 0.4);
  s.part();
  s.box(chain(W, translate(7.2, by + 1.0, -2.0), euler(0, 0, c.fired * 55 - 6)), dark, 0.3, 1.2, 0.5);
  s.lathe(chain(W, translate(6.6, by + 0.2, -2.1)), brass, [[-0.4, 0.01], [-0.3, 0.8], [0.15, 0.95], [0.2, 0.5]], { seg: 6 });
  // trigger guard and trigger
  s.part();
  s.tube(W, brass, [[1.6, 2.0, 0], [2.8, 0.2, 0], [5.2, 0.1, 0], [6.6, 2.6, 0]], 0.36, { seg: 5, squash: 1.6 });
  s.tube(W, iron, [[3.9, 2.9, 0], [4.3, 1.3, 0]], 0.3, { seg: 4 });
  if (item.sockets.length) sockets(s, W, item, [[5.2, by - 0.4, -2.1]]);
  const mz = 3.4 + g.barrel;
  return { muzzle: { at: [mz + 0.5, by, 0], dir: [1, 0, 0] }, glow: [mz + 4, by, 0], edge: [[3.4, by, 0], [mz, by, 0]] };
}

const flintlockPistol: ModelSpec = { carry: 'pistol', grip: 1.7, draw: (c) => firearm(c, { barrel: 24, bore: 0.7, stock: [15] }) };
const blunderbuss: ModelSpec = { carry: 'pistol', grip: 1.8, draw: (c) => firearm(c, isRelic(c.item, 'big_fearsome_gun') ? { barrel: 34, bore: 2.0, bell: 6.2, stock: [20] } : { barrel: 30, bore: 1.3, bell: 2.6, stock: [20] }) };

/** An open book on the palm: bound in skin, the pages crawling with script that lights when a spell is cast. */
const grimoire: ModelSpec = {
  carry: 'book',
  grip: 3,
  draw: (c) => {
    const { s, W, item } = c;
    const glassy = isRelic(item, 'glass_psalter');
    const el = item.enchant?.element;
    const ink = glowRamp(el === 'holy' || el === 'fire' ? 'gold' : el === 'frost' ? 'teal' : el === 'blood' ? 'blood' : el === 'poison' ? 'sick' : 'violet');
    const power = Math.max(c.charge, item.enchant ? 0.25 * item.enchant.intensity : 0);
    // book space: spine along y, pages open toward ±x, the reading side faces −z
    const cover = mat(glassy ? RAMP.glass : RAMP.meat.slice(0, 3).concat(RAMP.leather.slice(3)), {
      paint: (p) => {
        // skin: pores, a stitched scar, veins
        p.l += (fbm2(p.u * 0.6, p.v * 0.6, item.seed, 3) - 0.5) * 0.3;
        if (line(p.v - 3 - Math.sin(p.u * 0.5) * 0.8, 0.07, p.px)) p.l -= 0.3;
        if (line(Math.sin(p.u * 0.35 + p.v * 0.2) * 3 + p.v * 0.3 - 1, 0.05, p.px)) p.ramp = RAMP.crimson;
      },
    });
    const corner = fitting(item, { ramp: item.ornament >= 2 ? RAMP.gilt : RAMP.brass });
    const halfH = 8.6;
    const halfW = 6.4;
    for (const sx of [-1, 1]) {
      const tilt = sx * (16 + (1 - (c.open ?? 1)) * 66 + Math.sin(c.tMs / 900) * 1.2);
      const C = chain(W, translate(0, 0, 0), euler(0, tilt, 0), translate(sx * (halfW + 0.3), 0, 0));
      s.part();
      s.box(chain(C, translate(0, 0, 1.25)), cover, halfW + 0.5, halfH + 0.5, 0.3, 0.1);
      // metal corners with studs
      for (const sy of [-1, 1]) s.box(chain(C, translate(sx * (halfW - 0.9), sy * (halfH - 0.9), 1.15)), corner, 1.5, 1.5, 0.42, 0.3);
      // the block of pages: edges ruled with page lines, the top leaf written on
      const page = mat(glassy ? RAMP.glass.concat([PAL.teal[6]!]) : RAMP.parchment, {
        noRim: false,
        paint: (p) => {
          const x = p.u * sx; // 0 at the gutter side … outward
          if (p.w > -0.55) {
            // page edges
            if (lod(0.25, p.px, 1.3) > 0.4 && rep(p.w, 0.3) < 0.12) p.l -= 0.16;
            return;
          }
          p.l += (fbm2(p.u * 0.35, p.v * 0.35, item.seed + sx, 2) - 0.5) * 0.14;
          // gutter shadow and curl
          p.l -= Math.max(0, 0.3 - (x + halfW) * 0.06);
          const fx = x;
          const fy = p.v;
          let inked = false;
          let hot = false;
          if (sx < 0) {
            // left leaf: a block of text with a drop capital
            const row = Math.floor((halfH - 1.6 - fy) / 1.25);
            const inRow = rep(halfH - 1.6 - fy, 1.25) < Math.max(0.5, 1.2 / p.px);
            const len = 0.55 + noise3(row, 3, item.seed) * 0.4;
            if (row >= 0 && row < 14 && inRow && fx > -halfW + 1.4 && fx < -halfW + 1.4 + (2 * halfW - 2.8) * len && hash3(Math.floor(fx * 2.6), row, item.seed) % 5 !== 0) inked = true;
            if (fx > -halfW + 1.2 && fx < -halfW + 4.2 && fy > halfH - 4.6 && fy < halfH - 1.4 && engraving('runes', fx + halfW - 2.7, fy + 40, 1.4, p.px * 0.5, item.seed)) hot = true;
          } else {
            // right leaf: a sigil — circle, triangle, an eye, radiating ticks
            const r = Math.hypot(fx, fy - 1);
            if (line(r - 5.4, 0.09, p.px) || line(r - 4.6, 0.06, p.px)) hot = true;
            const tri = Math.max(Math.abs(fx) * 0.87 + (fy - 1) * 0.5, -(fy - 1)) - 2.2;
            if (line(tri, 0.08, p.px)) hot = true;
            if (Math.hypot(fx, (fy - 1) * 1.8) < 0.9) inked = true;
            if (r > 5.8 && r < 6.8 && rep(Math.atan2(fy - 1, fx) * 6, 1) < 0.2) inked = true;
            const row = Math.floor((-halfH + 3.4 - fy) / -1.1);
            if (fy < -halfH + 3.4 && fy > -halfH + 1 && rep(fy, 1.1) < 0.45 && hash3(Math.floor(fx * 2.4), row, item.seed) % 4 !== 0 && Math.abs(fx) < halfW - 1.6) inked = true;
          }
          if (hot && power > 0.05) {
            p.color = ink[Math.min(6, 3 + Math.round(power * 3))]!;
            p.emissive = true;
          } else if (hot) {
            p.ramp = RAMP.crimson;
            p.l = 0.5;
          } else if (inked) p.l -= 0.5;
          // old blood, a thumbed corner
          if (fbm2(p.u * 0.3 + 7, p.v * 0.3, item.seed + 13, 3) > 0.74) p.ramp = RAMP.driedBlood;
        },
      });
      s.part();
      s.box(chain(C, translate(0, 0, 0.2)), mat(page.ramp, { ...page, paint: (p) => {
        // box coords: u = x, v = y, w = z (−0.75 is the reading face)
        page.paint?.(p);
      } }), halfW, halfH, 0.75, 0.05);
    }
    if (isRelic(item, 'the_hymnal_of_teeth')) {
      // the boards are jaws: a row of teeth stands along each fore-edge and meets over the gutter
      const tooth = mat(RAMP.bone, { spec: 8, paint: (p) => {
        if (p.v < 0.3) p.ramp = RAMP.meat;
      } });
      s.part();
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 9; i++) {
          const y = -halfH + 1.2 + i * ((2 * halfH - 2.4) / 8);
          const big = i === 1 || i === 7;
          s.lathe(chain(W, euler(0, sx * 16, 0), translate(sx * (2 * halfW + 0.2), y, 0.3), euler(-90, 0, 0)), tooth, [[0, big ? 0.75 : 0.6], [big ? 2.4 : 1.5, 0.3], [big ? 3.1 : 2.0, 0.01]], { seg: 5 });
        }
      }
    }
    // spine, a ribbon marker and a chain that once held it to a lectern
    s.part();
    s.tube(W, cover, [[0, -halfH - 0.4, 1.3], [0, halfH + 0.4, 1.3]], 1.1, { seg: 6 });
    s.part();
    const sway = Math.sin(c.tMs / 700) * 0.6;
    s.ribbon(W, mat(RAMP.crimson), [[0.4, -halfH + 0.5, -0.4], [0.9 + sway * 0.3, -halfH - 3, -0.2], [0.6 + sway, -halfH - 7, 0.2]], [0.9, 0.9, 0.5]);
    chainLinks(s, W, [-halfW - 6, halfH - 1, 1.2], [-halfW - 8 + sway, halfH - 16, 2], 1.5, RAMP.iron, 0.9, 1.3);
    if (item.sockets.length) sockets(s, W, item, [[0, halfH + 0.2, 0.2]]);
    return { glow: [4, 2, -4], edge: [[0, -halfH, -2], [0, halfH, -2]] };
  },
};

// ---- small things held to be used -----------------------------------------------------------------------------------

/** A corked glass vial: `liquid` ramp, level 0..1 (it drains while drinking). */
export function drawVial(s: Solid, W: Mat, liquid: readonly number[], level: number, seed: number, glowing = false): void {
  const glass = mat(RAMP.glass, {
    spec: 24,
    noRim: true,
    paint: (p) => {
      const surf = -3.4 + 7.4 * level;
      if (p.v < surf && p.w > 0.3) {
        p.ramp = liquid;
        p.l = 0.35 + p.l * 0.6 + (p.v > surf - 0.35 ? 0.25 : 0);
        p.emissive = glowing;
        if (glowing) p.color = liquid[Math.min(liquid.length - 1, 3 + Math.round(p.l * 2))]!;
      } else p.l *= 0.75;
      // the glint down one side
      if (line(p.u - 1.2, 0.12, p.px) && p.v > -2.6 && p.v < 3.4) p.color = PAL.teal[7]!;
      if (fbm2(p.u, p.v, seed, 2) > 0.74) p.l -= 0.15;
    },
  });
  s.part();
  s.lathe(W, glass, [[-3.9, 0.01], [-3.8, 1.5], [-3.0, 2.0], [3.2, 2.0], [4.4, 1.2], [5.0, 0.8], [6.6, 0.8], [6.9, 1.05], [7.2, 0.95]], { seg: 10 });
  s.part();
  s.lathe(W, mat(RAMP.wood, { paint: (p) => woodGrain(p, seed) }), [[6.9, 0.7], [8.4, 0.85], [8.6, 0.01]], { seg: 7 });
  s.lathe(W, mat(RAMP.ash), [[4.9, 0.95], [5.3, 1.05], [5.7, 0.95]], { seg: 7 });
}

/** A roll of linen with a loose tail. */
export function drawBandageRoll(s: Solid, W: Mat, seed: number, tail: readonly V3[]): void {
  const m = mat(RAMP.linen, {
    paint: (p) => {
      // wound layers on the ends, weave on the face
      if (p.w < 2.0 && rep(p.w, 0.45) < 0.16) p.l -= 0.2;
      if (lod(0.3, p.px, 1.5) > 0.5 && (Math.floor(p.u * 3) + Math.floor(p.v * 3)) % 2 === 0) p.l -= 0.06;
      if (fbm2(p.u * 0.4, p.v * 0.4, seed, 2) > 0.68) p.ramp = RAMP.driedBlood;
    },
  });
  s.part();
  s.lathe(W, m, [[-2.6, 0.5], [-2.5, 2.2], [2.5, 2.2], [2.6, 0.5]], { seg: 10 });
  if (tail.length > 1) {
    s.part();
    s.ribbon(W, mat(RAMP.linen, { paint: (p) => {
      if (line(Math.abs(p.u) - 2.2, 0.08, p.px)) p.l -= 0.2;
      if ((Math.floor(p.u * 3) + Math.floor(p.v * 3)) % 2 === 0) p.l -= 0.06;
    } }), tail, 5);
  }
}

/** A clay fire bomb with a burning rag fuse. */
export function drawBomb(s: Solid, W: Mat, seed: number): ModelMarks {
  s.part();
  s.lathe(W, mat(RAMP.wood.slice(0, 4).concat(RAMP.rustIron.slice(3)), { paint: (p) => {
    p.l += (fbm2(p.u * 0.8, p.v * 0.8, seed, 2) - 0.5) * 0.3;
    if (line(p.v - 0.5, 0.25, p.px)) p.ramp = RAMP.pitch;
  } }), [[-4.2, 0.01], [-4, 2.2], [-2, 3.9], [1, 4.1], [3, 3.0], [4, 1.4], [5, 1.3], [5.2, 1.6]], { seg: 10 });
  s.part();
  s.ribbon(W, mat(RAMP.rags), [[0, 5, 0], [0.6, 6.8, 0.2], [0.2, 8.4, 0]], [1.4, 1.1, 0.7]);
  return { flame: { at: [0.2, 8.4, 0], size: 7 } };
}

/** A leaf-bladed throwing knife. */
export function drawThrowingKnife(s: Solid, W: Mat, item: ItemVisual): void {
  blade(s, W, item, { y0: 3.5, y1: 17, half: (t) => 1.5 * Math.sin(Math.min(1, t * 1.6 + 0.2) * Math.PI * 0.5) * (1 - Math.pow(t, 2.2)), thick: 0.3, rows: 8 });
  s.part();
  s.box(chain(W, translate(0, -1.5, 0)), mat(RAMP.iron, { paint: (p) => {
    if (rep(p.v, 1.1) < 0.3) p.l -= 0.2;
  } }), 0.7, 5, 0.3, 0.15);
  s.tube(W, mat(RAMP.iron), ring(1.0, 8).map((q): V3 => [q[0], q[1] - 7.4, 0]), 0.3, { seg: 4, capA: false, capB: false });
}

/** A rolled scroll with a wax seal. */
export function drawScroll(s: Solid, W: Mat, seed: number, glow: readonly number[] | null): void {
  s.part();
  s.lathe(W, mat(RAMP.parchment, { paint: (p) => {
    p.l += (fbm2(p.u * 0.5, p.v * 0.5, seed, 2) - 0.5) * 0.2;
    if (line(p.u - 2 - p.v * 0.02, 0.07, p.px)) p.l -= 0.35;
    if (glow && engraving('runes', rep(p.u, 3) - 1.5, p.v + 30, 0.9, p.px, seed) === 2) {
      p.color = glow[5]!;
      p.emissive = true;
    }
  } }), [[-9, 0.9], [-8.8, 1.7], [8.8, 1.7], [9, 0.9]], { seg: 10 });
  s.lathe(W, mat(RAMP.darkWood), [[-10.5, 0.01], [-10.2, 0.9], [-9, 0.7], [9, 0.7], [10.2, 0.9], [10.5, 0.01]], { seg: 6 });
  s.part();
  s.lathe(chain(W, translate(0, 0, -1.7), euler(-90, 0, 0)), mat(RAMP.crimson, { spec: 8, paint: (p) => {
    if (p.w < 0.6) p.l -= 0.2;
  } }), [[0, 1.3], [0.3, 1.2], [0.4, 0.01]], { seg: 8 });
}

// ---- registry -----------------------------------------------------------------------------------------------------

export const MODELS: Record<string, ModelSpec> = {
  rusted_shortsword: rustedShortsword,
  longsword,
  bastard_sword: bastardSword,
  zweihander,
  hatchet,
  bearded_axe: beardedAxe,
  executioner_axe: executionerAxe,
  mace,
  morning_star: morningStar,
  warhammer,
  spear,
  halberd,
  stiletto,
  ritual_dagger: ritualDagger,
  war_scythe: warScythe,
  serrated_cleaver: serratedCleaver,
  gravedigger_shovel: gravediggerShovel,
  wooden_buckler: woodenBuckler,
  kite_shield: kiteShield,
  flintlock_pistol: flintlockPistol,
  blunderbuss,
  grimoire_catalyst: grimoire,
  holy_censer: holyCenser,
  torch,
  lantern,
};

const BY_TYPE: Record<string, string> = {
  sword: 'longsword',
  greatsword: 'bastard_sword',
  axe: 'bearded_axe',
  mace: 'mace',
  spear: 'spear',
  dagger: 'stiletto',
  scythe: 'war_scythe',
  cleaver: 'serrated_cleaver',
  shovel: 'gravedigger_shovel',
  firearm: 'flintlock_pistol',
  shield: 'wooden_buckler',
  torch: 'torch',
  catalyst: 'grimoire_catalyst',
  lantern: 'lantern',
};

/** The model of an item: its own (`visual.model` / relic id), its base's, or the nearest by weapon type. */
export function modelFor(item: ItemVisual): ModelSpec {
  return MODELS[item.model] ?? MODELS[item.baseId] ?? MODELS[BY_TYPE[item.weaponType ?? ''] ?? 'longsword'] ?? longsword;
}

/** Base ids that have their own view model. */
export const MODEL_IDS = Object.keys(MODELS);

export { xfDir };
