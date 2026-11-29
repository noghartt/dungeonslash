// Shared building blocks of the weapon models: blades, hafts, wrapped grips, guards, pommels, gems, chains.
//
// Every model is drawn in its own "thing space" (centimetres): the origin is where the fist closes, +y runs out
// past the thumb (up a blade, up a haft), +x is where the knuckles point (a blade's leading edge, a barrel).

import { PAL, type RampName } from '../../pixel/palette';
import { ELEMENT_STYLE, type ItemVisual } from './appearance';
import { RAMP, bloodStain, engraving, fbm2, gemRamp, glowRamp, hash3, leatherGrain, line, lod, mat, noise3, rep, rust, scratches, woodGrain } from './mats';
import { type Mat, type Material, type Paint, type SheetRow, type Solid, type V3, chain, euler, translate } from './solid';

/** Material tag: pixels of an enchanted business end (the aura and particle pass keys on it). */
export const TAG_ENCHANT = 1;
/** Material tag: a flame's seat (torch head, censer coals). */
export const TAG_FIRE = 2;

export interface BladeSpec {
  /** y of the shoulder (where the blade leaves the guard) and of the point */
  y0: number;
  y1: number;
  /** half width at t = 0..1 along the blade (cm) */
  half: (t: number) => number;
  /** x of the blade's middle line at t (curved blades) */
  mid?: (t: number) => number;
  /** ridge offset from the middle as a fraction of the half width (−1 = at the back edge: a single bevel) */
  ridge?: number;
  /** half thickness at the ridge */
  thick?: number;
  /** fuller: half width in cm and how far along it runs (0..1); 0 = none */
  fuller?: number;
  fullerEnd?: number;
  /** serrated edge on the +x side: tooth pitch in cm (0 = none) */
  teeth?: number;
  /** teeth on both edges */
  teethBoth?: boolean;
  rows?: number;
  ramp?: readonly number[];
  /** blunt back (no edge streak on −x) */
  backed?: boolean;
  /** engraving band half width (default from the fuller) */
  engraveHalf?: number;
  /** skip the generic wear (obsidian, glass) */
  pristine?: boolean;
}

/** The body metal of a unique by its data palette (`visual.palette[0]`), else the given ramp. */
export function bodyRamp(item: ItemVisual, fallback: readonly number[] = RAMP.blade): readonly number[] {
  switch (item.palette?.[0]) {
    case 'stone':
      return RAMP.blackened;
    case 'teal':
      return RAMP.moonglass;
    case 'gold':
      return RAMP.gilt;
    case 'bone':
      return RAMP.bone;
    case 'rust':
      return RAMP.rustIron;
    case 'blood':
      return RAMP.bloodSteel;
    case 'violet':
      return RAMP.obsidian;
    default:
      return fallback;
  }
}

/** The fitting metal of a unique by `visual.palette[1]`, or null for the rarity default. */
function fittingRamp(item: ItemVisual): readonly number[] | null {
  switch (item.palette?.[1]) {
    case 'gold':
      return RAMP.gilt;
    case 'bone':
      return RAMP.bone;
    case 'steel':
      return RAMP.silver;
    case 'rust':
      return RAMP.rustIron;
    case 'stone':
      return RAMP.iron;
    case 'blood':
      return RAMP.bloodSteel;
    case 'violet':
      return RAMP.obsidian;
    case 'teal':
      return RAMP.moonglass;
    default:
      return null;
  }
}

const elementRamp = (item: ItemVisual): readonly number[] | null => (item.enchant ? glowRamp(ELEMENT_STYLE[item.enchant.element].ramp) : null);

/** Notches chipped out of an edge: true = keep the pixel. */
function notchMask(item: ItemVisual, spec: BladeSpec): ((u: number, v: number, w: number) => boolean) | undefined {
  const wear = item.wear;
  const teeth = spec.teeth ?? 0;
  if (wear < 0.25 && !teeth) return undefined;
  const L = spec.y1 - spec.y0;
  return (u, v) => {
    const t = (v - spec.y0) / L;
    if (t <= 0.02 || t >= 1) return true;
    const mid = spec.mid?.(t) ?? 0;
    const hw = spec.half(t);
    const d = hw - Math.abs(u - mid);
    if (teeth && (u > mid || spec.teethBoth) && t < 0.93) {
      // saw teeth: triangular bites raked toward the grip
      const f = rep(v, teeth) / teeth;
      if (d < teeth * 0.55 * (1 - f)) return false;
    }
    if (wear >= 0.25) {
      const cell = Math.floor(v / 1.7);
      const h = hash3(cell, u > mid ? 1 : 2, item.seed);
      if (h % 100 < wear * 34) {
        const c = (cell + 0.5) * 1.7;
        const depth = 0.25 + ((h >>> 8) % 10) * 0.045 * (0.6 + wear);
        if (Math.abs(v - c) * 1.2 + (depth - d) > depth && d < depth - Math.abs(v - c) * 0.9) return false;
      }
    }
    return true;
  };
}

/** The paint of a steel business end: dark core, bright edge streak, fuller + engraving, wear, rust, blood, enchant. */
export function bladePaint(item: ItemVisual, spec: BladeSpec): (p: Paint) => void {
  const L = spec.y1 - spec.y0;
  const glow = elementRamp(item);
  const fuller = spec.fuller ?? 0;
  const fullerEnd = spec.fullerEnd ?? 0.62;
  const engHalf = spec.engraveHalf ?? Math.max(0.35, fuller * 0.8);
  const inlay = item.ornament >= 3 ? RAMP.gilt : item.ornament === 2 ? RAMP.brass : null;
  const intensity = item.enchant?.intensity ?? 0;
  return (p) => {
    const t = (p.v - spec.y0) / L;
    const mid = spec.mid?.(t) ?? 0;
    const hw = spec.half(Math.max(0, Math.min(1, t)));
    const x = p.u - mid;
    const d = hw - Math.abs(x);
    if (!spec.pristine) {
      scratches(p, item.seed, 0.6 + item.wear);
      rust(p, item.wear * (0.55 + 0.45 * (1 - t)), item.seed);
    }
    // the fuller: a shallow groove, lit lip on one side
    if (fuller && t < fullerEnd && t > 0.015) {
      const taper = Math.min(1, (fullerEnd - t) * 14);
      const fw = Math.max(fuller * taper, 0.5 / p.px);
      if (Math.abs(x) < fw) {
        p.l -= 0.24;
        if (line(x - fw * 0.82, 0.05, p.px)) p.l += 0.3;
      }
    }
    // engraving along the middle
    if (item.engraving !== 'none' && t > 0.03 && t < (fuller ? fullerEnd - 0.04 : 0.5) && lod(engHalf * 2, p.px, 2.4) > 0) {
      const e = engraving(item.engraving, x, p.v - spec.y0, engHalf, p.px, item.seed);
      if (e) {
        if (glow && (e === 2 || item.engraving === 'runes' || item.engraving === 'script')) {
          const pulse = intensity > 0.7 ? 6 : 5;
          p.color = glow[e === 2 ? pulse : pulse - 1]!;
          p.emissive = true;
          return;
        }
        if (inlay && e === 2) {
          p.ramp = inlay;
          p.l += 0.2;
        } else p.l -= 0.28;
      }
    }
    // enchant without an engraving to carry it: sparse motes of the element burn in the fuller
    if (glow && item.engraving === 'none' && fuller && t > 0.04 && t < fullerEnd - 0.04 && Math.abs(x) < Math.max(fuller * 0.5, 0.5 / p.px) && fbm2(p.v * 0.6, 3, item.seed + 97, 2) > 0.52) {
      p.color = glow[intensity > 0.7 ? 5 : 4]!;
      p.emissive = true;
      return;
    }
    if (bloodStain(p, t, item.bloodied, item.seed)) return;
    // the edge: one bright pixel on the lit side, a softer one on the other
    if (d < Math.max(0.16, 0.9 / p.px) && !(spec.backed && x < 0) && t > 0.01) {
      if (p.ramp === RAMP.rustIron) p.l += 0.15;
      else if (p.nx > 0.02) p.color = spec.ramp === RAMP.obsidian ? PAL.violet[5]! : item.palette?.[0] === 'teal' ? PAL.teal[7]! : PAL.steel[item.wear > 0.6 ? 6 : 8]!;
      else p.l -= 0.1;
    }
  };
}

/** A straight or curved double-bevel blade. Returns the tag-carrying material so guards can reuse its colours. */
export function blade(s: Solid, W: Mat, item: ItemVisual, spec: BladeSpec): Material {
  const n = spec.rows ?? 18;
  const L = spec.y1 - spec.y0;
  const rows: SheetRow[] = [];
  for (let i = 0; i <= n; i++) {
    // more rows toward the point where the outline curves
    const t = i / n;
    const tt = 1 - Math.pow(1 - t, 1.35);
    const mid = spec.mid?.(tt) ?? 0;
    const hw = Math.max(0.02, spec.half(tt));
    const ridge = spec.ridge ?? 0;
    rows.push({ y: spec.y0 + L * tt, xl: mid - hw, xr: mid + hw, xc: mid + ridge * hw * 0.92, t: Math.max(0.03, (spec.thick ?? 0.4) * (0.35 + 0.65 * (hw / Math.max(0.05, spec.half(0))))) });
  }
  const m = mat(spec.ramp ?? bodyRamp(item), {
    spec: item.wear > 0.6 ? 0 : 20,
    gain: 0.82,
    paint: bladePaint(item, spec),
    mask: notchMask(item, spec),
    tag: item.enchant ? TAG_ENCHANT : 0,
  });
  s.part();
  s.sheet(W, m, rows);
  return m;
}

// ---- hafts and grips ------------------------------------------------------------------------------------------------

export type GripStyle = 'cord' | 'leather' | 'wire' | 'bone' | 'hair' | 'wood' | 'rag';

/** A grip between y0 and y1: wrapped, with a subtle swell. */
export function grip(s: Solid, W: Mat, item: ItemVisual, y0: number, y1: number, r: number, style: GripStyle = 'leather'): void {
  const seed = item.seed;
  const ramps: Record<GripStyle, readonly number[]> = {
    cord: RAMP.darkLeather,
    leather: item.rarity === 'cursed' ? RAMP.darkLeather : item.ornament >= 2 ? RAMP.redLeather : RAMP.leather,
    wire: item.ornament >= 2 ? RAMP.gilt : RAMP.steel,
    bone: RAMP.bone,
    hair: RAMP.darkWood,
    wood: RAMP.wood,
    rag: RAMP.rags,
  };
  const m = mat(ramps[style], {
    spec: style === 'wire' ? 10 : 0,
    paint: (p) => {
      switch (style) {
        case 'wire': {
          const f = rep(p.v * 2.6 + p.u * 0.5, 1);
          p.l += f < 0.5 ? 0.12 : -0.14;
          break;
        }
        case 'bone': {
          p.l += (fbm2(p.u, p.v * 0.6, seed, 2) - 0.5) * 0.2;
          // carved rings and hairline cracks
          if (line(rep(p.v - y0, 1.9) - 0.3, 0.07, p.px)) p.l -= 0.3;
          if (line(p.u - 2.2 - Math.sin(p.v * 1.3 + seed) * 0.4, 0.03, p.px) && noise3(Math.floor(p.v / 2), seed) > 0.5) p.l -= 0.2;
          break;
        }
        case 'wood':
          woodGrain(p, seed);
          break;
        case 'hair': {
          // braided hair: fine diagonal strands in alternating bands
          const band = Math.floor((p.v - y0) / 1.1);
          const f = rep(p.u * (band & 1 ? 1 : -1) * 2.2 + p.v * 3, 1);
          p.l += f < 0.4 ? 0.16 : -0.1;
          if (line(rep(p.v - y0, 1.1), 0.05, p.px)) p.l -= 0.25;
          break;
        }
        default: {
          // a spiral wrap: each turn has a lit upper lip and a dark seam
          leatherGrain(p, seed);
          const pitch = style === 'cord' ? 0.7 : 1.25;
          const f = rep(p.v - y0 + p.u * 0.28, pitch) / pitch;
          const seam = Math.max(0.16, 0.9 / (pitch * p.px));
          if (f < seam) p.l -= 0.32;
          else if (f < seam * 2.2) p.l += 0.14;
          if (style === 'rag' && fbm2(p.u * 0.8, p.v * 0.8, seed + 5, 2) > 0.62) p.ramp = RAMP.driedBlood;
        }
      }
      if (item.bloodied > 0.7 && fbm2(p.u * 0.7, p.v * 0.5, seed + 13, 2) > 0.66) p.ramp = RAMP.driedBlood;
    },
  });
  const n = 5;
  const prof: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    prof.push([y0 + (y1 - y0) * t, r * (0.94 + 0.1 * Math.sin(t * Math.PI))]);
  }
  s.part();
  s.lathe(W, m, prof, { seg: 10 });
}

export interface HaftSpec {
  y0: number;
  y1: number;
  r: number;
  ramp?: readonly number[];
  /** iron bands at these y */
  bands?: readonly number[];
  /** langets (iron straps) from this y to y1 */
  langets?: number;
  /** leather wrap between two y */
  wrap?: readonly [number, number];
  /** old blood blackening the top part from this y */
  stainFrom?: number;
  /** notches cut in the wood (kill tally) between two y */
  tally?: readonly [number, number];
}

/** A wooden haft with grain, knots, bands, wraps and stains. */
export function haft(s: Solid, W: Mat, item: ItemVisual, h: HaftSpec): void {
  const seed = item.seed;
  const bandRamp = item.ornament >= 2 ? RAMP.brass : RAMP.iron;
  const m = mat(h.ramp ?? RAMP.wood, {
    paint: (p) => {
      woodGrain(p, seed);
      if (h.wrap && p.v > h.wrap[0] && p.v < h.wrap[1]) {
        p.ramp = item.ornament >= 2 ? RAMP.redLeather : RAMP.darkLeather;
        const f = rep(p.v + p.u * 0.3, 1.2) / 1.2;
        const seam = Math.max(0.16, 0.9 / (1.2 * p.px));
        p.l += f < seam ? -0.3 : f < seam * 2.2 ? 0.14 : 0;
        return;
      }
      for (const b of h.bands ?? []) {
        if (Math.abs(p.v - b) < 0.7) {
          p.ramp = bandRamp;
          p.l += line(Math.abs(p.v - b) - 0.62, 0.08, p.px) ? -0.28 : 0.1;
          if (line(p.v - b, 0.07, p.px) && rep(p.u, 1.4) < 0.5) p.l += 0.2;
          rust(p, item.wear * 0.7, seed + 3);
          return;
        }
      }
      if (h.langets !== undefined && p.v > h.langets) {
        const a = p.u / h.r;
        if (Math.abs(Math.sin(a)) < 0.42) {
          p.ramp = RAMP.iron;
          p.l += line(Math.abs(Math.sin(a)) - 0.38, 0.03, p.px) ? -0.28 : 0.06;
          if (rep(p.v - h.langets, 3.2) < Math.max(0.4, 1.6 / p.px) && Math.abs(Math.sin(a)) < 0.18) p.l += 0.3;
          rust(p, item.wear * 0.8, seed + 5);
          return;
        }
      }
      if (h.tally && p.v > h.tally[0] && p.v < h.tally[1] && Math.cos(p.u / h.r) < -0.2) {
        const i = Math.floor((p.v - h.tally[0]) / 0.7);
        if (i % 6 !== 5 && rep(p.v - h.tally[0], 0.7) < Math.max(0.14, 0.8 / p.px) && hash3(Math.floor(i / 6), 2, seed) % 3 !== 0) p.l -= 0.34;
      }
      if (h.stainFrom !== undefined && p.v > h.stainFrom - 4) {
        const k = (p.v - h.stainFrom + 4) / 8 + (fbm2(p.u * 0.7, p.v * 0.3, seed + 23, 2) - 0.5) * 0.8;
        if (k > 0.5) {
          p.ramp = RAMP.driedBlood;
          p.l *= 0.9;
        }
      }
      if (item.bloodied > 0.5 && fbm2(p.u * 0.6, p.v * 0.22, seed + 29, 3) > 0.7 - item.bloodied * 0.1) p.ramp = RAMP.driedBlood;
    },
  });
  const n = Math.max(2, Math.round((h.y1 - h.y0) / 12));
  const prof: [number, number][] = [];
  for (let i = 0; i <= n; i++) prof.push([h.y0 + ((h.y1 - h.y0) * i) / n, h.r]);
  s.part();
  s.lathe(W, m, prof, { seg: 10, uScale: h.r });
  // butt end
  s.lathe(W, m, [[h.y0 - 0.25, 0.01], [h.y0, h.r]], { seg: 10 });
}

// ---- metal fittings -------------------------------------------------------------------------------------------------

/** Fitting metal by rarity: iron → brass trims → gilt, with wear. */
export function fitting(item: ItemVisual, o: { ramp?: readonly number[]; spec?: number; paint?: (p: Paint) => void } = {}): Material {
  const ramp = fittingRamp(item) ?? o.ramp ?? (item.ornament >= 3 ? RAMP.gilt : item.ornament === 2 ? RAMP.brass : item.wear > 0.7 ? RAMP.rustIron : RAMP.iron);
  return mat(ramp, {
    spec: o.spec ?? (item.wear > 0.6 ? 0 : 12),
    paint: (p) => {
      o.paint?.(p);
      if (ramp === RAMP.iron || ramp === RAMP.steel) rust(p, item.wear * 0.8, item.seed + 41);
      p.l += (fbm2(p.u * 1.4, p.v * 1.4, item.seed + 43, 2) - 0.5) * 0.1;
    },
  });
}

/** A turned pommel from a profile [dy, r] below `y` (dy ≤ 0), with an optional gem cap. */
export function pommel(s: Solid, W: Mat, item: ItemVisual, y: number, style: 'wheel' | 'scent' | 'pear' | 'skull' | 'disc' | 'ring' | 'spike', r = 2.1): void {
  const m = fitting(item, {
    paint: (p) => {
      if (style === 'wheel' && line(p.w - r * 0.62, 0.06, p.px)) p.l -= 0.25;
      if (style === 'scent' && line(rep(p.u, r * 0.9) - r * 0.45, 0.05, p.px)) p.l -= 0.22;
    },
  });
  s.part();
  const M = chain(W, translate(0, y, 0));
  switch (style) {
    case 'wheel':
      // a thick disc seen edge-on along the blade plane
      s.lathe(chain(M, translate(0, -r, 0), euler(90, 0, 0)), m, [[-0.75, 0.01], [-0.7, r * 0.7], [-0.45, r], [0.45, r], [0.7, r * 0.7], [0.75, 0.01]], { seg: 14 });
      if (item.gem) gem(s, chain(M, translate(0, -r, -0.72)), item.gem, r * 0.34, true);
      break;
    case 'disc':
      s.lathe(M, m, [[-1.5, 0.01], [-1.4, r * 0.75], [-0.9, r], [-0.35, r * 0.8], [0, r * 0.45]], { seg: 12 });
      break;
    case 'pear':
      s.lathe(M, m, [[-3.4, 0.01], [-3.2, r * 0.42], [-2.4, r * 0.9], [-1.5, r], [-0.6, r * 0.7], [0, r * 0.5]], { seg: 12 });
      break;
    case 'scent':
      s.lathe(M, m, [[-3.6, 0.01], [-3.3, r * 0.5], [-2.0, r], [-0.9, r * 0.8], [0, r * 0.45]], { seg: 8, flat: true });
      if (item.gem) gem(s, chain(M, translate(0, -3.7, 0)), item.gem, r * 0.3, false);
      break;
    case 'ring':
      s.tube(M, m, ringPath(1.9, 10, [0, -2.1, 0]), 0.5, { seg: 6, capA: false, capB: false });
      break;
    case 'spike':
      s.lathe(M, m, [[-4.2, 0.01], [-1.4, r * 0.55], [-0.8, r * 0.95], [0, r * 0.5]], { seg: 8, flat: true });
      break;
    case 'skull': {
      const bone = mat(RAMP.bone, {
        spec: 6,
        paint: (p) => {
          // sockets, nose and a row of teeth on the face that looks at the viewer (−z)
          const a = p.u / (r * 1.05);
          const face = Math.sin(a);
          const side = Math.cos(a);
          const yy = p.v;
          if (face < -0.3) {
            if (Math.hypot((Math.abs(side) - 0.42) * r, (yy + r * 1.15) * 1.1) < r * 0.3) {
              p.color = item.gem && Math.hypot((Math.abs(side) - 0.42) * r, yy + r * 1.15) < r * 0.14 ? gemRamp(item.gem)[5]! : PAL.stone[0]!;
              if (item.gem && item.enchant) p.emissive = p.color !== PAL.stone[0];
              return;
            }
            if (Math.abs(side) < 0.12 && yy + r * 1.75 > -0.25 && yy + r * 1.75 < 0.3) p.l -= 0.45;
            if (yy < -r * 1.95 && yy > -r * 2.45 && rep(side * r, 0.42) < 0.14) p.l -= 0.4;
          }
          p.l += (fbm2(p.u * 1.3, p.v * 1.3, item.seed, 2) - 0.5) * 0.14;
        },
      });
      s.lathe(M, bone, [[-r * 2.6, 0.01], [-r * 2.5, r * 0.55], [-r * 2.0, r * 0.72], [-r * 1.7, r * 0.95], [-r * 1.0, r * 1.05], [-r * 0.35, r * 0.8], [0, r * 0.4]], { seg: 12, sz: 1.08 });
      break;
    }
  }
}

function ringPath(r: number, n: number, c: V3): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, c[2]]);
  }
  return out;
}

/** A cut gem at the frame's origin, its table facing −z (the viewer) or +y (`up`). */
export function gem(s: Solid, M: Mat, ramp: RampName, r: number, facing = true, glowing = false): void {
  const g = gemRamp(ramp);
  const m = mat(g, {
    spec: 30,
    emissive: glowing,
    noRim: true,
    paint: (p) => {
      // facets: a dark girdle, one hot facet, a white glint
      const a = Math.atan2(p.nx, -p.ny);
      p.l = 0.35 + 0.5 * Math.max(0, p.nx * 0.6 - p.ny * 0.5 - p.nz * 0.4);
      if (Math.floor((a + 3.2) * 1.6) % 2 === 0) p.l -= 0.16;
      if (p.nx > 0.25 && p.ny < -0.05 && p.nz < -0.55) p.color = g[6]!;
    },
  });
  const setting = mat(RAMP.gilt, { spec: 10 });
  const F = facing ? chain(M, euler(-90, 0, 0)) : M;
  s.lathe(F, setting, [[-0.15, r * 1.35], [0.15, r * 1.25], [0.25, r * 1.05]], { seg: 8 });
  s.lathe(F, m, [[0.1, r * 1.02], [r * 0.55, r * 0.7], [r * 0.75, 0.01]], { seg: 6, flat: true });
}

export type GuardStyle = 'bar' | 'cross' | 'down' | 'crescent' | 'disc' | 'ring' | 'claws' | 'wings';

/** A crossguard at `y`, `half` cm to each side along x. */
export function guard(s: Solid, W: Mat, item: ItemVisual, y: number, half: number, style: GuardStyle = 'bar', thick = 0.65): void {
  const m = fitting(item, {
    paint: (p) => {
      // chamfer lines and a centre block
      if (item.ornament >= 1 && line(Math.abs(p.u) - half * 0.55, 0.05, p.px)) p.l -= 0.2;
      if (item.ornament >= 2 && Math.abs(p.u) < half * 0.5 && line(rep(Math.abs(p.u), 0.9) - 0.45, 0.06, p.px)) p.l -= 0.16;
    },
  });
  const M = chain(W, translate(0, y, 0));
  s.part();
  if (style === 'disc') {
    s.lathe(M, m, [[-0.35, 0.01], [-0.3, half], [0.3, half], [0.35, 0.01]], { seg: 14, sz: 0.85 });
    return;
  }
  // a forged bar: faceted section, swelling to the middle block, the ends drawn out, flared or rolled
  const curve = style === 'down' ? -1 : style === 'crescent' || style === 'claws' ? 1 : style === 'wings' ? 0.5 : 0;
  const pts: V3[] = [];
  const rad: number[] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 - 1;
    const end = Math.abs(t);
    const bend = curve * Math.pow(end, 1.8) * half * (style === 'crescent' ? 0.5 : style === 'claws' ? 0.7 : 0.3);
    pts.push([t * half, bend, 0]);
    // waist near the block, a swell two thirds out, then the finial
    const body = 0.82 + 0.3 * Math.exp(-Math.pow((end - 0.0) / 0.22, 2)) + 0.12 * Math.sin(end * Math.PI);
    const fin = style === 'cross' || style === 'wings' ? 1 + 0.75 * Math.pow(end, 6) : style === 'claws' ? 1.1 - 0.8 * Math.pow(end, 1.5) : 1 + 0.25 * Math.pow(end, 8);
    rad.push(thick * body * fin);
  }
  s.tube(M, m, pts, rad, { seg: 6, squash: 0.8, flat: true, twist: Math.PI / 6 });
  // the block the blade sits in (écusson) with short langets up the blade
  s.part();
  s.box(chain(M, translate(0, 0.15, 0)), m, 1.5, thick * 1.35, thick * 1.2, 0.35);
  s.sheet(chain(M, translate(0, thick * 1.2, 0)), m, [
    { y: 0, xl: -1.15, xr: 1.15, t: thick * 0.9 },
    { y: 1.4, xl: -0.8, xr: 0.8, t: thick * 0.75 },
    { y: 2.6, xl: -0.05, xr: 0.05, t: thick * 0.5 },
  ]);
  if (style === 'cross' || style === 'wings') {
    if (style === 'wings') for (const sx of [-1, 1]) s.ball(chain(M, translate(sx * (half + 0.3), pts[sx < 0 ? 0 : n]![1], 0)), m, thick * 1.45, { seg: 7 });
  }
  if (style === 'ring') {
    s.tube(chain(M, translate(0, 1.4, -0.6), euler(60, 0, 0)), m, ringPath(1.9, 10, [0, 0, 0]), 0.3, { seg: 5, capA: false, capB: false });
  }
  if (item.gem && item.ornament >= 2) gem(s, chain(M, translate(0, 0.2, -thick * 1.2)), item.gem, 0.55, true, !!item.enchant);
}

/** Rune sockets as small set stones along a metal face at (x, y) positions, facing the viewer. */
export function sockets(s: Solid, W: Mat, item: ItemVisual, at: readonly (readonly [number, number, number])[]): void {
  item.sockets.forEach((rune, i) => {
    const p = at[i];
    if (!p) return;
    const M = chain(W, translate(p[0], p[1], p[2]));
    if (!rune) {
      // an empty socket: a dark seat
      s.lathe(chain(M, euler(-90, 0, 0)), mat(RAMP.iron, { paint: (q) => {
        if (q.w < 0.4) q.color = PAL.stone[0]!;
      } }), [[0, 0.62], [0.12, 0.6], [0.14, 0.01]], { seg: 8 });
      return;
    }
    const el = rune === 'rune_flame' ? 'gold' : rune === 'rune_frost' ? 'teal' : rune === 'rune_storm' ? 'steel' : rune === 'rune_blood' ? 'blood' : rune === 'rune_holy' ? 'bone' : 'violet';
    gem(s, M, el, 0.5, true, true);
  });
}

/** A chain of links from a to b sagging by `sag` cm: camera-facing, alternating open and edge-on links. */
export function chainLinks(s: Solid, M: Mat, a: V3, b: V3, sag: number, ramp: readonly number[] = RAMP.iron, width = 0.9, pitch = 1.3): void {
  const pts: V3[] = [];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * sag, a[2] + (b[2] - a[2]) * t]);
  }
  const m = mat(ramp, {
    spec: 8,
    mask: (u, v) => {
      const k = Math.floor(v / pitch);
      const f = rep(v, pitch) / pitch - 0.5;
      if (k & 1) return Math.abs(u) < width * 0.17 && Math.abs(f) < 0.62; // edge-on link
      const rr = Math.hypot(u / (width * 0.5), f / 0.6);
      return rr < 1 && rr > 0.42;
    },
    paint: (p) => {
      p.l += p.u > 0 ? 0.12 : -0.08;
    },
  });
  s.part();
  s.ribbon(M, m, pts, width);
}

export { leatherGrain, noise3 };
