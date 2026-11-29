// mimic — the treasure chest that was never a chest (GDD §9.3), first-person front view. An iron-banded oak chest
// with a barrel lid, modelled in 3-D and projected with the rank's real perspective (we look down on its lid).
// When it opens, the lid is a jaw: rows of yellowed fangs along the lid's lip and the chest's rim, a wet gullet
// with a lolling tongue, three eyes in the dark under the lid, strings of saliva, gold coins stuck to the tongue.
// Fleshy tendrils grip the floor under it. It chomps (lid gapes, the chest lunges at the camera and snaps), lashes
// its tongue (cast), and dies with the lid crashed askew and the tongue hanging out in a pool.
//
// Body plan (sim: amorphous): core = 'gullet', mass = 'lid and planks'. Gore: mass mangled → planks splintered,
// a band burst, fangs missing; core mangled → tongue torn off, the gullet bleeding; eyes gouged; burns; cuts.
// Bleeds fresh (dark). 1 u = 1/100 world unit; 0.46 tall closed.

import { fbm2, hash3 } from '../../../pixel/prng';
import { partOf, type FpActorPose, type FpBodyState } from '../look';
import { B, BL, clamp, F, G, K, lerp, lightOf, N, Proj, R, S, ST, T, toneOf, V, type Mat, type Painter, type Pt, type V3 } from '../abbey/kit';
import { char, drip, pool, socket, spatter, stain, stump } from '../abbey/gore';

export const MIMIC_HEIGHT = 0.46;
export const MIMIC_BOX: readonly [number, number, number, number] = [-70, -95, 70, 14];

const OAK: Mat = { ramp: 'rust', base: 2, shadow: 1, light: 1 };
const IRON: Mat = { ramp: 'steel', base: 2, shadow: 1, light: 2, spec: true };

const W = 28;
const Dz = 17;
const BH = 24;
const LH = 10;

interface MimicPose {
  /** lid opening (radians about the back hinge) */
  open: number;
  /** body offset (lunge toward the camera, hop) */
  off: V3;
  /** rock about the front-bottom edge (+ = tips back) */
  rock: number;
  /** tongue: 0 inside, 1 lolling, 2 lashing at the camera */
  tongue: number;
  /** spit glob progress (cast) 0..1, −1 none */
  spit: number;
  dead: number;
}

function poseOf(pose: FpActorPose, frame: number, phase: number): MimicPose {
  const br = Math.sin(phase * Math.PI * 2);
  const p: MimicPose = { open: 0.12 + Math.max(0, br) * 0.12, off: [0, 0, 0], rock: 0, tongue: br > 0.5 ? 1 : 0.4, spit: -1, dead: 0 };
  switch (pose) {
    case 'attack': {
      const gape = [0.3, 1.5, 1.6, 1.6, 1.3, 0.05, 0.05, 0.3, 0.25, 0.15][Math.min(9, frame)]!;
      const lunge = [0, -3, -4, -4, 18, 26, 24, 12, 4, 0][Math.min(9, frame)]!;
      const hop = [0, 0, 0, 0, -8, -2, 0, -3, 0, 0][Math.min(9, frame)]!;
      return { ...p, open: gape, off: [0, hop, lunge], rock: frame >= 1 && frame <= 3 ? 0.12 : frame === 4 ? -0.12 : 0, tongue: frame >= 1 && frame <= 4 ? 1.2 : 0.2 };
    }
    case 'cast': {
      const open = [0.3, 0.9, 1.3, 1.4, 1.4, 1.4, 1.5, 1.5, 1.2, 0.8, 0.5, 0.3][Math.min(11, frame)]!;
      const tongue = frame >= 5 && frame <= 8 ? 2 : 1;
      return { ...p, open, tongue, spit: frame >= 7 && frame <= 9 ? (frame - 7) / 2 : -1, rock: frame >= 6 && frame <= 8 ? -0.08 : 0.05 };
    }
    case 'hit': {
      const k = [1, 0.8, 0.5, 0.25, 0.1, 0][Math.min(5, frame)]!;
      return { ...p, open: 0.5 * k + 0.05, off: [0, 0, -8 * k], rock: 0.2 * k, tongue: 0 };
    }
    case 'block':
      return { ...p, open: 0, rock: -0.03, tongue: 0, off: [frame % 4 < 2 ? 0.3 : -0.3, 0, -2] };
    case 'dodge': {
      const k = [0.6, 1, 1, 0.6, 0.25, 0][Math.min(5, frame)]!;
      return { ...p, off: [-26 * k, -6 * Math.sin(k * Math.PI), 0], rock: 0.1 * k, open: 0.05 };
    }
    case 'dying':
    case 'dead': {
      const k = pose === 'dead' ? 1 : clamp(frame / 7, 0, 1);
      return { ...p, open: lerp(1.3, 0.35, k), rock: lerp(0.15, -0.06, k), tongue: 1.4, dead: k, off: [0, lerp(-4, 2, k), 0] };
    }
    default:
      return p;
  }
}

export interface MimicPaintOptions {
  pose: FpActorPose;
  frame: number;
  phase: number;
  body: FpBodyState | undefined;
  rank: number;
  seed: number;
  D: number;
}

export function paintMimic(p: Painter, o: MimicPaintOptions): void {
  const proj = new Proj(o.D);
  const mp = poseOf(o.pose, o.frame, o.phase);
  const smashed = partOf(o.body, 'mass') !== 'ok';
  const torn = partOf(o.body, 'core') !== 'ok';
  const bleeding = !!o.body?.bleed;
  // rock about the front-bottom edge, then the lunge offset
  const cr = Math.cos(mp.rock);
  const sr = Math.sin(mp.rock);
  const X = (v: V3): V3 => {
    const y = v[1];
    const z = v[2] - Dz;
    const y2 = y * cr + z * sr;
    const z2 = -y * sr + z * cr + Dz;
    return [v[0] + mp.off[0], y2 + mp.off[1], z2 + mp.off[2]];
  };
  const P = (v: V3): Pt => proj.p(X(v));
  // lid frame: rotate about the hinge (y = −BH, z = −Dz) by −open (lifting the front edge)
  const ca = Math.cos(mp.open);
  const sa = Math.sin(mp.open);
  const L = (v: V3): V3 => {
    const y = v[1] + BH;
    const z = v[2] + Dz;
    return [v[0], y * ca - z * sa - BH, y * sa + z * ca - Dz];
  };
  // lid profile (an elliptic barrel): angle a 0 (front) → π (back)
  const prof = (a: number): [number, number] => [-BH - LH * Math.sin(a), Dz * Math.cos(a)];

  if (mp.dead > 0.6) pool(p, 0, -1, 44, 6, 'fresh', 3);
  if (smashed && bleeding) pool(p, 8, -1, 20, 3, 'fresh', 9);
  const wood = (nx: number, ny: number, nz: number, x: number, y: number, along: number, plank: number, seed: number) => {
    const v = lightOf(nx, ny, nz);
    const seam = Math.abs(((plank % 1) + 1) % 1 - 0.5) > 0.44;
    if (seam) return R[1]!;
    const grain = fbm2(along * 0.25, plank * 3 + seed, 4);
    let c = toneOf(OAK, v * 1.1 + (grain - 0.5) * 0.5, x, y);
    if (p.detail >= 1 && hash3(Math.floor(along * 0.5), Math.floor(plank), seed) % 13 === 0 && grain > 0.6) c = R[1]!; // knot
    return c;
  };

  // the gullet inside (seen through the open lid): dark, wet, ribbed flesh, with the tongue
  const mouthOpen = mp.open > 0.06;
  if (mouthOpen) {
    const rim: Pt[] = [P([-W + 2, -BH, Dz - 2]), P([W - 2, -BH, Dz - 2]), P([W - 2, -BH, -Dz + 2]), P([-W + 2, -BH, -Dz + 2])];
    p.poly(rim, (x, y) => {
      const n = hash3(x, y, 5) % 9;
      return n === 0 ? BL[2]! : n === 1 ? V[1]! : S[0]!;
    });
    // ribbed gullet walls
    const back0 = P([0, -BH + 6, -Dz + 4]);
    p.blob(back0[0], back0[1], 14, 5, (nx, ny) => (Math.sin(nx * 10) > 0.5 ? BL[2]! : ny < 0 ? BL[1]! : S[0]!));
  }

  // body front face
  const fq: Pt[] = [P([-W, 0, Dz]), P([W, 0, Dz]), P([W, -BH, Dz]), P([-W, -BH, Dz])];
  p.polyU(fq, (x, y, u, v) => {
    const t = (v - fq[3]![1]) / Math.max(1, fq[0]![1] - fq[3]![1]);
    return wood(0, 0.1, 1, x, y, u, t * 4 + 0.5, 1);
  });
  // iron bands down the front (with rivets), bottom rail, corner caps
  const band = (x: number) => {
    const a = P([x, 0, Dz + 0.3]);
    const b = P([x, -BH, Dz + 0.3]);
    p.limb(a[0], a[1], b[0], b[1], 1.8, 1.8, (nx, ny, nz, t, px, py) => (hash3(px, py, 2) % 6 === 0 ? R[3]! : toneOf(IRON, lightOf(nx * 0.4, ny, nz) + (t > 0.95 ? 0.4 : 0), px, py)));
    if (p.detail >= 1) for (let i = 1; i < 4; i++) p.dot(lerp(a[0], b[0], i / 4), lerp(a[1], b[1], i / 4), ST[6]!);
  };
  band(-18);
  if (!smashed) band(18);
  for (const x of [-W, W]) {
    const a = P([x, 0, Dz]);
    const b = P([x, -BH, Dz]);
    p.limb(a[0], a[1], b[0], b[1], 2.2, 2.2, (nx, ny, nz, _t, px, py) => toneOf(IRON, lightOf(nx, ny, nz), px, py));
  }
  // tendrils gripping the floor
  for (const [x, dir] of [[-22, -1], [-8, -1], [8, 1], [22, 1]] as const) {
    const a = P([x, -1, Dz + 1]);
    const sway = Math.sin(o.phase * Math.PI * 2 + x) * 1.2;
    p.chain([a, [a[0] + dir * 6 + sway, a[1] + 1.5], [a[0] + dir * 11 + sway, a[1] + 0.5]], 2, 0.6, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.4 ? F[2]! : lightOf(nx, ny, nz) > 0 ? V[2]! : V[1]!));
  }

  // the lock plate: a rusted hasp and keyhole
  const lk = P([0, -BH + 5, Dz + 0.4]);
  p.poly([[lk[0] - 3.5, lk[1] - 4], [lk[0] + 3.5, lk[1] - 4], [lk[0] + 3, lk[1] + 3.5], [lk[0] - 3, lk[1] + 3.5]], (x, y) => toneOf(IRON, (hash3(x, y, 7) % 3) * 0.3 - 0.1, x, y));
  p.poly([[lk[0] - 0.6, lk[1] - 1.4], [lk[0] + 0.6, lk[1] - 1.4], [lk[0] + 0.9, lk[1] + 1.8], [lk[0] - 0.9, lk[1] + 1.8]], S[0]!);
  // the lower jaw: fangs along the front rim, pointing up
  if (mouthOpen) {
    const n = p.detail >= 2 ? 13 : 9;
    for (let i = 0; i < n; i++) {
      if (smashed && i % 3 === 1) continue;
      const t = (i + 0.5) / n;
      const x = lerp(-W + 3, W - 3, t);
      const a = P([x, -BH, Dz - 0.5]);
      const len = (3.5 + (hash3(i, 1, 2) % 3) * 1.2) * proj.k(Dz);
      p.limb(a[0], a[1], a[0] + (hash3(i, 2, 2) % 3 - 1) * 0.4, a[1] - len, 1.1, 0.25, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.4 ? B[5]! : B[3]!), 0.5);
    }
  }

  // the lid: faces sorted back → front, outer face visible when it looks at the camera, inner face otherwise
  const N_SEG = 8;
  const faces: { pts: Pt[]; z: number; outer: boolean; a0: number; a1: number }[] = [];
  for (let i = 0; i < N_SEG; i++) {
    const a0 = (i / N_SEG) * Math.PI;
    const a1 = ((i + 1) / N_SEG) * Math.PI;
    const [y0, z0] = prof(a0);
    const [y1, z1] = prof(a1);
    const q: V3[] = [L([-W, y0, z0]), L([W, y0, z0]), L([W, y1, z1]), L([-W, y1, z1])];
    const pts = q.map((v) => proj.p(X(v)));
    // facing: 2-D winding of the projected quad
    const area = (pts[1]![0] - pts[0]![0]) * (pts[2]![1] - pts[0]![1]) - (pts[2]![0] - pts[0]![0]) * (pts[1]![1] - pts[0]![1]);
    faces.push({ pts, z: (X(q[0]!)[2] + X(q[2]!)[2]) / 2, outer: area < 0, a0, a1 });
  }
  faces.sort((a, b) => a.z - b.z);
  for (const f of faces) {
    const am = (f.a0 + f.a1) / 2;
    if (f.outer) {
      // outer planks lit by their normal (barrel: up-forward at the front, up at the top)
      const ny = -Math.sin(am) * Math.cos(mp.open) - 0.2;
      const nz = Math.cos(am) * Math.cos(mp.open) + Math.sin(mp.open) * 0.8;
      p.polyU(f.pts, (x, y, u) => wood(0, ny, nz, x, y, u, am * 2.6, 2));
    } else {
      // the inner face of the lid: the roof of the mouth, ribbed palate ridges, wet glints, darker toward the hinge
      const ridge = Math.sin(am * 9) > 0.55;
      const deep = am > 1.9;
      p.polyU(f.pts, (x, y, u) => {
        if (ridge && Math.abs(Math.sin(u * 0.35)) > 0.2) return hash3(x, y, 4) % 9 === 0 ? BL[5]! : BL[3]!;
        if (deep) return hash3(x, y, 4) % 5 === 0 ? V[1]! : S[0]!;
        return hash3(x, y, 5) % 6 === 0 ? V[2]! : BL[1]!;
      });
    }
  }
  // lid bands
  for (const bx of [-18, 18]) {
    if (smashed && bx > 0) continue;
    const pts = Array.from({ length: N_SEG + 1 }, (_, i) => {
      const [y, z] = prof((i / N_SEG) * Math.PI);
      return proj.p(X(L([bx, y - 0.3, z + 0.3 * Math.cos((i / N_SEG) * Math.PI)])));
    });
    p.chain(pts, 1.25, 1.25, (nx, ny, nz, _t, px, py) => (hash3(px, py, 6) % 6 === 0 ? R[3]! : toneOf(IRON, lightOf(nx * 0.5, ny, nz + 0.4), px, py)));
  }
  // the upper jaw: fangs along the lid's lip, pointing down at the gullet; eyes on the roof of the mouth
  if (mouthOpen) {
    const n = p.detail >= 2 ? 12 : 8;
    for (let i = 0; i < n; i++) {
      if (smashed && i % 4 === 2) continue;
      const t = (i + 0.5) / n;
      const x = lerp(-W + 3, W - 3, t);
      const lip = X(L([x, -BH, Dz]));
      const a = proj.p(lip);
      const tipv = X(L([x, -BH + 4.5 + (hash3(i, 3, 2) % 3) * 1.3, Dz - 1]));
      const b = proj.p(tipv);
      p.limb(a[0], a[1], b[0], b[1], 1.2 * proj.k(lip[2]), 0.25, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.4 ? B[5]! : B[3]!), 0.5);
    }
    // eyes in the roof of the mouth
    const eyes: [number, number, 'eyeR' | 'eyeL' | null][] = [[-9, 0.55, 'eyeR'], [9, 0.55, 'eyeL'], [0, 0.95, null]];
    for (const [ex, ea, id] of eyes) {
      const [y, z] = prof(ea * 0.9);
      const e = proj.p(X(L([ex, y + 2.5, z - 4])));
      const r = (id ? 2.6 : 1.8) * proj.k(X(L([ex, y, z]))[2]);
      const st = id ? o.body?.eyes?.[id] : undefined;
      if (st === 'lost' || st === 'injured') {
        socket(p, e[0], e[1], r * 0.8, 'fresh', st === 'lost', o.frame, 6, ex);
        continue;
      }
      p.blob(e[0], e[1], r, r * 0.85, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.4 ? K[6]! : K[4]!));
      p.blob(e[0], e[1], r * 0.32, r * 0.7, () => S[0]!);
      p.glow(() => p.dot(e[0] - r * 0.35, e[1] - r * 0.35, B[7]!));
    }
    // the lid's shadow falls over the top of the eyes: they peer out from under it
    {
      const [y, z] = prof(0.3);
      const e = proj.p(X(L([0, y + 1.5, z - 3])));
      p.shadowBlob(e[0], e[1] - 1.8 * proj.k(X(L([0, y, z]))[2]), 24, 3.2, 2);
    }
    // saliva strings between the jaws
    for (const x of [-14, 4, 16]) {
      const a = proj.p(X(L([x, -BH + 2, Dz - 1])));
      const b = P([x + 1, -BH - 0.5, Dz - 1]);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 30) p.polyline([a, [lerp(a[0], b[0], 0.5) + 0.5, lerp(a[1], b[1], 0.5) + 2], b], T[5]!);
    }
  }
  // the tongue: lolling over the rim, lashing at the camera when it casts
  if (mouthOpen || mp.dead > 0) {
    const root: V3 = [2, -BH + 3, 0];
    let tipV: V3;
    if (mp.tongue >= 2) tipV = [6, -BH + 8, Dz + 46];
    else if (mp.tongue > 1) tipV = [10, -BH + 10, Dz + 12];
    else tipV = [6 + Math.sin(o.phase * 6) * 2, -BH + 13 * mp.tongue + 2, Dz + 4 * mp.tongue];
    const mid: V3 = [lerp(root[0], tipV[0], 0.5) - 4, Math.min(root[1], tipV[1]) - 3, lerp(root[2], tipV[2], 0.5)];
    const pts = [root, mid, tipV].map((v) => P(v));
    if (torn) {
      stump(p, pts[0]!, [pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1]], 3.2, 'fresh', o.frame, bleeding, 3);
      stain(p, [P([0, -BH, Dz]), P([1, -BH + 8, Dz + 0.5]), P([0, -4, Dz + 0.5])], 2.2, 'fresh', 5);
    } else {
      p.chain(pts, 3.4 * proj.k(root[2]), 1.6 * proj.k(tipV[2]), (nx, ny, nz, t, x, y) => {
        const v = lightOf(nx, ny, nz);
        if (v > 0.75) return BL[6]!;
        if (Math.abs(nx) < 0.15 && t < 0.85) return BL[2]!; // the groove down the middle
        return v > 0.25 ? BL[4]! : v > -0.2 ? BL[3]! : BL[1]!;
      });
      // wet glints along the lit side and a string of saliva from the tip
      if (p.detail >= 1) {
        for (let i = 0; i < 3; i++) {
          const q = pts[Math.min(2, i)]!;
          p.dot(q[0] - 1.2 + i * 0.6, q[1] - 1.2, BL[7]!);
        }
        const tp = pts[2]!;
        p.polyline([[tp[0], tp[1] + 1], [tp[0] + 0.6, tp[1] + 4], [tp[0] + 0.3, tp[1] + 7]], T[5]!);
      }
      drip(p, pts[2]![0], pts[2]![1] + 1, 5, o.frame, 'fresh', 3, 1e9);
    }
  }
  // spit: a glob of bile flying at the camera
  if (mp.spit >= 0) {
    const g = P([4, -BH + 6, Dz + 20 + mp.spit * 60]);
    const r = (3 + mp.spit * 5) * proj.k(Dz + 20 + mp.spit * 60);
    p.blob(g[0], g[1], r, r * 0.85, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.5 ? K[6]! : lightOf(nx, ny, nz) > 0 ? K[4]! : K[2]!));
    for (let i = 0; i < 5; i++) p.dot(g[0] - r * (1 + i * 0.4), g[1] + (i % 2) * 2, K[4]!);
  }
  // smashed planks: splinters and a burst band
  if (smashed) {
    const c = P([12, -BH * 0.5, Dz + 0.5]);
    p.poly([[c[0] - 7, c[1] - 6], [c[0] + 2, c[1] - 9], [c[0] + 8, c[1] - 1], [c[0] + 1, c[1] + 6], [c[0] - 6, c[1] + 3]], (x, y) => (hash3(x, y, 1) % 4 === 0 ? BL[2]! : S[0]!));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      p.line(c[0] + Math.cos(a) * 4, c[1] + Math.sin(a) * 4, c[0] + Math.cos(a) * 9, c[1] + Math.sin(a) * 7, i % 2 ? R[5]! : R[4]!);
    }
    spatter(p, c[0], c[1], 10, 10, 'fresh', 2);
    drip(p, c[0], c[1] + 5, 8, o.frame, 'fresh', 4);
  }
  // cuts (gashes in the planks bleeding) and burns
  const hp = o.body?.hpFrac;
  if (hp !== undefined && hp < 0.75) {
    const n = hp < 0.25 ? 4 : hp < 0.5 ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const c = P([-20 + i * 13, -6 - (i % 2) * 8, Dz + 0.5]);
      p.line(c[0] - 4, c[1] - 2, c[0] + 4, c[1] + 2, BL[2]!);
      p.line(c[0] - 3, c[1] - 1, c[0] + 3, c[1] + 2, BL[4]!);
      drip(p, c[0], c[1] + 2, 5, o.frame, 'fresh', i, 1e9, false);
    }
  }
  if (o.body?.burn) char(p, -40, -70, 40, 2, o.body.burn, o.seed);
  void N;
}

/** Gibs: a splintered plank chunk (arm / mass), the torn tongue (core), an eye. */
export function paintMimicGib(p: Painter, part: string, _D: number): void {
  if (part === 'core' || part === 'maw' || part === 'head') {
    p.chain([[-8, 0], [0, -2], [8, 1]], 3.2, 1.6, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.6 ? BL[6]! : lightOf(nx, ny, nz) > 0 ? BL[4]! : BL[2]!));
    stump(p, [-8, 0], [-1, 0], 3, 'fresh', 0, false, 3);
    return;
  }
  p.poly([[-10, -3], [10, -4], [11, 2], [-9, 3]], (x, y) => toneOf(OAK, (hash3(x, y, 1) % 3) * 0.3 - 0.2, x, y));
  p.limb(-2, -4, -2, 3, 1.6, 1.6, (nx, ny, nz) => toneOf(IRON, lightOf(nx, ny, nz)));
  p.poly([[10, -4], [14, -6], [12, -1], [15, 1], [11, 2]], R[5]!);
}
