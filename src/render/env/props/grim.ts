// The grim props: corpses, the corpse-pile curio, traps (pendulum, darts, rotten floor, bone spikes, hooks ×
// unsprung / sprung), the hook rack, the pilgrims and the iron-bound door.

import { bayer4 } from '../../pixel/dither';
import { LIGHT } from '../../pixel/light';
import { ramp } from '../../pixel/palette';
import { noise3, prng } from '../../pixel/prng';
import { osc, stepTime } from '../../pixel/rig';
import { poolDecal, splatDecal } from '../../pixel/styleframe/gore';
import { SKULLS, SKULLS_M, dimBone } from '../draw';
import { B, BL, FL, G, PropCanvas, R, S, ST, T, face, stone, wood, type PropSprite } from './kit';

export type CorpseKind = 'hunter' | 'bones' | 'cultist' | 'dying';

/** A body on the floor (~80×24) — or `dying`: a hunter slumped against a stone, still breathing. */
export function corpse(kind: CorpseKind, t = 0): PropSprite {
  const p = new PropCanvas(110, 70, 54, 64);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  if (kind !== 'bones') g.blit(poolDecal(kind.length * 13 + 1, 70, 9, 'fresh'), cx - 36, yB - 6);
  if (kind === 'hunter' || kind === 'cultist') {
    const coat = kind === 'cultist' ? 'blood' : 'rust';
    // lying on its side: legs, coat, an arm thrown out, head
    g.fillRect(cx + 10, yB - 7, 26, 6, (x, y) => ramp('stone', (y < yB - 4 ? 3.4 : 2.4) + (bayer4(x, y) - 0.5) * 0.4));
    g.fillRect(cx + 34, yB - 9, 6, 8, R[1]!);
    g.fillEllipse(cx - 20, yB - 14, 36, 14, (x, y) => ramp(coat, face(2.8, (x - cx + 20) / 36, 1.2) - (y > yB - 6 ? 0.8 : 0) + ((x - cx) % 6 === 0 ? -0.6 : 0) + (bayer4(x, y) - 0.5) * 0.4));
    g.fillEllipse(cx - 30, yB - 12, 12, 11, (x) => ramp('flesh', x < cx - 25 ? 3 : 2));
    g.set(cx - 27, yB - 8, S[0]!);
    if (kind === 'hunter') {
      // the tricorn fallen beside him, the blade still in hand
      g.fillPolygon(
        [
          [cx - 50, yB - 2],
          [cx - 44, yB - 8],
          [cx - 36, yB - 2],
        ],
        (x) => ramp('stone', x < cx - 44 ? 3 : 2),
      );
      g.line(cx - 10, yB - 10, cx - 30, yB - 22, ST[5]!);
      g.line(cx - 10, yB - 9, cx - 30, yB - 21, ST[3]!);
    } else {
      g.fillEllipse(cx - 33, yB - 15, 14, 10, BL[2]!);
      g.line(cx - 4, yB - 2, cx + 6, yB - 1, ST[6]!);
    }
    g.line(cx - 14, yB - 10, cx - 18, yB - 2, FL[3]!);
  } else if (kind === 'bones') {
    // a skeleton in rags, scattered
    g.blit(SKULLS_M[1]!, cx - 34, yB - 10, { map: dimBone(0) });
    for (let r = 0; r < 5; r++) g.hline(cx - 18, cx - 6, yB - 8 + r * 2 - 2, r % 2 ? B[3]! : B[4]!);
    g.line(cx - 6, yB - 4, cx + 18, yB - 3, B[4]!);
    g.line(cx + 18, yB - 3, cx + 34, yB - 1, B[4]!);
    g.line(cx - 4, yB - 2, cx + 16, yB, B[3]!);
    g.fillRect(cx - 20, yB - 9, 14, 5, (x, y) => ((x + y) % 3 ? S[3]! : R[2]!));
    g.line(cx - 22, yB - 6, cx - 30, yB + 0, B[4]!);
  } else {
    // dying: slumped against a fallen stone, legs out, a hand pressed to the wound
    g.fillEllipse(cx + 4, yB - 26, 34, 26, (x, y) => stone(x, y, face(4.4, (x - cx - 4) / 34, 1.6)));
    g.fillRect(cx - 30, yB - 6, 32, 5, (x, y) => ramp('stone', (y < yB - 3 ? 3.2 : 2.2) + (bayer4(x, y) - 0.5) * 0.4));
    g.fillRect(cx - 34, yB - 8, 6, 8, R[1]!);
    const br = Math.round(osc(stepTime(t, 8), 2400, 1));
    g.fillPolygon(
      [
        [cx - 6, yB - 36 + br],
        [cx + 8, yB - 34 + br],
        [cx + 10, yB - 4],
        [cx - 10, yB - 4],
      ],
      (x, y) => ramp('rust', face(2.8, (x - cx + 10) / 20, 1.4) + (bayer4(x, y) - 0.5) * 0.4),
    );
    g.fillEllipse(cx - 6, yB - 47 + br, 11, 12, (x) => ramp('flesh', x < cx - 1 ? 3 : 2));
    g.fillPolygon(
      [
        [cx - 10, yB - 44 + br],
        [cx - 1, yB - 54 + br],
        [cx + 9, yB - 44 + br],
      ],
      (x) => ramp('stone', x < cx ? 3 : 2),
    );
    g.fillRect(cx - 4, yB - 26, 7, 7, BL[4]!);
    g.fillRect(cx - 3, yB - 25, 4, 3, FL[3]!);
    g.set(cx - 3, yB - 42 + br, S[0]!);
  }
  return p.done();
}

/** Corpse pile (curio): a heap of the dead. Searched: one body dragged aside, the heap torn open. */
export function corpsePile(state: 'untouched' | 'searched'): PropSprite {
  const p = new PropCanvas(120, 66, 58, 62);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const rng = prng(state === 'searched' ? 93 : 92);
  const w = state === 'searched' ? 40 : 46;
  const h = state === 'searched' ? 24 : 34;
  g.blit(poolDecal(3, 96, 10, 'undead'), cx - 48, yB - 7);
  // bodies: overlapping ellipses of cloth and flesh, limbs sticking out
  for (let i = 0; i < 14; i++) {
    const bx = cx + rng.jitter(w - 10);
    const top = yB - h * Math.sqrt(Math.max(0, 1 - ((bx - cx) / w) ** 2));
    const by = rng.range(top + 4, yB - 4);
    const bw = rng.int(14, 26);
    const bh = rng.int(7, 11);
    const cloth = rng.pick(['stone', 'rust', 'blood', 'flesh'] as const);
    const base = cloth === 'flesh' ? 2.4 : cloth === 'blood' ? 2 : 2.8;
    g.fillEllipse(Math.round(bx - bw / 2), Math.round(by - bh / 2), bw, bh, (x, y) => ramp(cloth, base + (y < by - 1 ? 0.8 : -0.3) + (bayer4(x, y) - 0.5) * 0.5));
  }
  // limbs sticking out: arms (2 px, a hand at the end) and bare bone
  for (let i = 0; i < 8; i++) {
    const ax = cx + rng.jitter(w - 8);
    const ay = yB - rng.range(6, h - 4);
    const a = rng.range(-2.6, -0.5);
    const len = rng.int(9, 15);
    const ex = Math.round(ax + Math.cos(a) * len);
    const ey = Math.round(ay + Math.sin(a) * len);
    const bone = rng.chance(0.3);
    g.line(Math.round(ax), Math.round(ay), ex, ey, bone ? B[4]! : FL[3]!);
    g.line(Math.round(ax) + 1, Math.round(ay), ex + 1, ey, bone ? B[2]! : FL[1]!);
    if (!bone) {
      g.fillRect(ex - 1, ey - 1, 3, 3, FL[2]!);
      g.set(ex - 1, ey - 1, FL[4]!);
      g.set(ex - 2, ey - 2, FL[2]!);
    } else g.set(ex, ey, B[6]!);
  }
  // heads lolling on their sides: pale cheek, hair, a shut eye, a slack mouth; one only the back of a skull
  for (let i = 0; i < 3; i++) {
    const hx = Math.round(cx + rng.jitter(w - 14));
    const hy = Math.round(yB - rng.range(8, h - 4));
    const flip = rng.chance(0.5) ? 1 : -1;
    const back = i === 2;
    g.fillEllipse(hx - 5, hy - 3, 11, 8, (x) => (back ? (x < hx ? R[2]! : R[1]!) : ramp('flesh', x < hx ? 3 : 2.2)));
    if (!back) {
      for (let y = hy - 3; y <= hy + 4; y++) for (let x = hx - 5; x <= hx + 5; x++) if ((x - hx) * flip > 2 && g.get(x, y) >>> 24) g.set(x, y, y < hy ? S[2]! : R[1]!);
      g.hline(hx - 2 * flip - 1, hx - 2 * flip, hy - 1, FL[0]!);
      g.set(hx - 3 * flip, hy + 2, BL[1]!);
      g.set(hx - 3 * flip, hy + 3, BL[3]!);
    }
  }
  g.blit(SKULLS_M[2]!, cx - 14, yB - h + 2, { map: dimBone(0) });
  if (state === 'searched') {
    // one body dragged out, a smear behind it
    g.fillEllipse(cx + 44, yB - 10, 28, 9, (x, y) => ramp('rust', (y < yB - 6 ? 3 : 2) + (bayer4(x, y) - 0.5) * 0.5));
    g.fillEllipse(cx + 66, yB - 10, 9, 8, FL[2]!);
    for (let x = cx + 20; x < cx + 46; x++) g.set(x, yB - 2 + (x % 3 === 0 ? -1 : 0), BL[3]!);
  }
  p.emit('flies', 0, -h);
  return p.done();
}

export type TrapKind = 'pendulum' | 'darts' | 'floor' | 'spikes' | 'hooks';
export type TrapState = 'unsprung' | 'sprung';

/**
 * A trap at the prop anchor. `pendulum` and `hooks` hang from the vault (tall sprites reaching the top of the
 * stage); the others lie on the floor. Sprung traps show their work: blood, darts in the floor, broken planks.
 */
export function trap(kind: TrapKind, state: TrapState, t = 0): PropSprite {
  switch (kind) {
    case 'pendulum':
      return pendulum(state, t);
    case 'darts':
      return darts(state);
    case 'floor':
      return rottenFloor(state);
    case 'spikes':
      return spikes(state);
    case 'hooks':
    default:
      return hooks(state === 'sprung' ? 'sprung' : 'trap', t);
  }
}

function pendulum(state: TrapState, t: number): PropSprite {
  const H = 250;
  const p = new PropCanvas(160, H + 10, 80, H + 4);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const pivotY = yB - H + 2;
  // the slot in the vault: an iron housing
  g.fillRect(cx - 14, pivotY - 2, 28, 8, (x, y) => (y === pivotY - 2 ? ST[5]! : x < cx ? ST[4]! : ST[2]!));
  g.fillRect(cx - 10, pivotY + 6, 20, 3, S[0]!);
  // unsprung: the blade is cocked up to one side on its catch, waiting; sprung: it swings through the room
  const armLen = state === 'sprung' ? H - 40 : 160;
  const ang = state === 'sprung' ? osc(stepTime(t, 12), 1800, 0.55) : -0.85;
  const ex = cx + Math.round(Math.sin(ang) * armLen);
  const ey = pivotY + 4 + Math.round(Math.cos(ang) * armLen);
  g.line(cx, pivotY + 4, ex, ey, ST[4]!);
  g.line(cx + 1, pivotY + 4, ex + 1, ey, ST[2]!);
  // the crescent blade: perpendicular to the arm, its edge curving down
  const ux = Math.cos(ang);
  const uy = -Math.sin(ang);
  const dx = Math.sin(ang);
  const dy = Math.cos(ang);
  for (let s = -1; s <= 1; s += 0.015) {
    const r = 30;
    const sag = (1 - s * s) * 10;
    const bx = ex + ux * s * r + dx * sag;
    const by = ey + uy * s * r + dy * sag;
    const thick = Math.round(8 - Math.abs(s) * 6);
    for (let k = 0; k < thick; k++) {
      const c = k === thick - 1 ? ST[8]! : k === thick - 2 ? ST[6]! : k === 0 ? ST[2]! : ST[4]!;
      g.set(Math.round(bx + dx * k), Math.round(by + dy * k), c);
    }
  }
  g.fillRect(ex - 3, ey - 2, 7, 5, ST[3]!);
  if (state === 'sprung') {
    // blood on the edge, spatter under its arc
    for (let s = -0.8; s <= 0.4; s += 0.05) g.set(Math.round(ex + ux * s * 30 + dx * ((1 - s * s) * 10 + 7)), Math.round(ey + uy * s * 30 + dy * ((1 - s * s) * 10 + 7)), BL[5]!);
    g.blit(splatDecal(5, 7, { dir: 0, kind: 'fresh' }), cx - 30, yB - 8);
    g.blit(splatDecal(6, 5, { dir: Math.PI, kind: 'fresh' }), cx + 8, yB - 6);
  } else {
    // the catch holding it, and the groove it will cut in the floor
    g.fillRect(ex - 6, ey - 6, 12, 4, ST[2]!);
    g.hline(cx - 40, cx + 40, yB - 1, S[1]!);
    g.blit(splatDecal(7, 4, { dir: 0, kind: 'undead' }), cx - 10, yB - 6);
  }
  return p.done();
}

function darts(state: TrapState): PropSprite {
  const p = new PropCanvas(140, 60, 70, 56);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  // pressure plate (squashed for the floor perspective)
  const pressed = state === 'sprung';
  g.fillRect(cx - 18, yB - 10, 36, 8, (x, y) => (y === yB - 10 ? S[1]! : stone(x, y, pressed ? 3.4 : 4.8)));
  g.hline(cx - 18, cx + 17, yB - 2, pressed ? S[1]! : S[6]!);
  g.strokeRect(cx - 19, yB - 11, 38, 10, S[0]!);
  // a carved rune on it
  g.line(cx - 4, yB - 8, cx + 4, yB - 4, S[2]!);
  g.line(cx + 4, yB - 8, cx - 4, yB - 4, S[2]!);
  if (pressed) {
    // darts stuck in the floor at an angle, one bloodied
    const rng = prng(9);
    for (let i = 0; i < 7; i++) {
      const x = cx - 50 + i * 15 + rng.int(-3, 3);
      const y = yB - rng.int(1, 6);
      g.line(x, y, x - 4, y - 8, R[3]!);
      g.set(x - 4, y - 8, BL[5]!);
      g.set(x - 5, y - 9, B[5]!);
      g.set(x, y, ST[5]!);
    }
    g.blit(splatDecal(8, 4, { dir: Math.PI, kind: 'fresh' }), cx + 20, yB - 8);
  }
  return p.done();
}

function rottenFloor(state: TrapState): PropSprite {
  const p = new PropCanvas(140, 64, 70, 58);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  // the pit's mouth, squashed by perspective
  g.fillEllipse(cx - 44, yB - 16, 88, 18, S[0]!);
  if (state === 'unsprung') {
    // rotten planks across it, moss, a nail
    for (let i = 0; i < 9; i++) {
      const x = cx - 44 + i * 10;
      g.fillRect(x, yB - 15, 9, 16, (px, py) => (px === x ? R[3]! : wood(px, py, py < yB - 12 ? 2.8 : 2, true)));
      if (noise3(i, 0, 3) < 0.4) g.fillRect(x + 2, yB - 9, 5, 3, ramp('sick', 2.4));
    }
    g.hline(cx - 46, cx + 45, yB - 16, R[1]!);
  } else {
    // broken planks hanging into the dark, spikes and a body below
    for (let i = 0; i < 9; i++) {
      if (i > 2 && i < 7) continue;
      const x = cx - 44 + i * 10;
      g.fillRect(x, yB - 15, 9, i < 3 ? 10 - i * 2 : 6 + (i - 6) * 2, (px, py) => wood(px, py, 2.4, true));
    }
    for (let i = 0; i < 6; i++) {
      const x = cx - 22 + i * 9;
      g.line(x, yB - 4, x + 1, yB - 12, B[3]!);
      g.set(x + 1, yB - 12, BL[5]!);
    }
    g.fillEllipse(cx - 8, yB - 8, 18, 6, ramp('rust', 1.6));
    g.line(cx - 10, yB - 12, cx - 20, yB - 18, R[2]!);
    g.line(cx + 12, yB - 12, cx + 18, yB - 20, R[2]!);
  }
  return p.done();
}

function spikes(state: TrapState): PropSprite {
  const p = new PropCanvas(150, 70, 74, 64);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 9 - row; i++) {
      const x = cx - 52 + row * 6 + i * 13;
      const y = yB - 2 - row * 4;
      g.fillEllipse(x - 3, y - 2, 7, 3, S[0]!);
      if (state === 'sprung') {
        const h = 18 + ((i * 7 + row * 3) % 9);
        for (let k = 0; k < h; k++) {
          const w = Math.max(0, Math.round(2.5 - (k / h) * 2.5));
          for (let dx = -w; dx <= w; dx++) g.set(x + dx, y - k, dx < 0 ? B[5]! : dx > 0 ? B[3]! : B[4]!);
        }
        g.set(x, y - h, B[6]!);
        if ((i + row) % 3 === 0) for (let k = h - 6; k < h; k++) g.set(x, y - k, BL[5]!);
      } else {
        g.set(x, y - 2, B[4]!);
        g.set(x, y - 1, B[2]!);
      }
    }
  }
  if (state === 'sprung') g.blit(splatDecal(4, 6, { dir: 0, kind: 'fresh' }), cx - 20, yB - 10);
  return p.done();
}

/**
 * Hooks hanging on chains from the vault. `rack` (event): a timber rack of meat hooks with carcasses;
 * `trap`: barbed hooks hanging still; `sprung`: they have swung down and caught something.
 */
export function hooks(mode: 'rack' | 'trap' | 'sprung', t = 0): PropSprite {
  const H = mode === 'rack' ? 120 : 250;
  const p = new PropCanvas(140, H + 8, 70, H + 4);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const top = yB - H;
  if (mode === 'rack') {
    // a gallows-like timber frame
    for (const px of [cx - 46, cx + 44]) g.fillRect(px, top + 6, 4, H - 6, (x, y) => wood(x, y, x === px ? 3.6 : 2.4, true));
    g.fillRect(cx - 52, top, 104, 7, (x, y) => wood(x, y, y === top ? 4 : 2.8, false));
  }
  const n = mode === 'rack' ? 4 : 5;
  for (let i = 0; i < n; i++) {
    const hx = cx - 38 + Math.round((i * 76) / (n - 1));
    const len = mode === 'rack' ? 22 + (i % 2) * 10 : mode === 'sprung' ? 150 + ((i * 37) % 40) : 50 + ((i * 23) % 40);
    const sway = osc(stepTime(t, 8), 3600 + i * 300, mode === 'sprung' ? 3 : 1, i);
    const y0 = mode === 'rack' ? top + 7 : top;
    for (let y = 0; y < len; y++) {
      const x = Math.round(hx + (sway * y) / len);
      g.set(x, y0 + y, (y >> 1) % 2 ? ST[5]! : ST[3]!);
    }
    const ex = Math.round(hx + sway);
    const ey = y0 + len;
    g.line(ex, ey, ex, ey + 7, ST[5]!);
    g.line(ex, ey + 7, ex - 4, ey + 10, ST[5]!);
    g.line(ex - 4, ey + 10, ex - 5, ey + 6, ST[4]!);
    if (mode === 'rack' || (mode === 'sprung' && i % 2 === 0)) {
      // a carcass / torn flesh on the hook
      const mh = mode === 'rack' ? 30 + (i % 2) * 6 : 14;
      g.fillEllipse(ex - 7, ey + 4, 14, mh, (x, y) => (x < ex - 3 ? FL[3]! : (x + y) % 5 === 0 ? BL[5]! : BL[3]!));
      g.vline(ex - 1, ey + 8, ey + mh, B[4]!);
      if (mode === 'rack') for (let r = 0; r < 4; r++) g.hline(ex - 4, ex + 3, ey + 10 + r * 4, B[3]!);
      g.set(ex, ey + mh + 4, BL[4]!);
    }
  }
  if (mode !== 'trap') g.blit(poolDecal(11, 80, 8, 'fresh'), cx - 40, yB - 6);
  if (mode === 'rack') g.blit(SKULLS[2]!, cx + 30, yB - 7, { map: dimBone(0) });
  return p.done();
}

/** Pilgrims (event): three hooded, ash-veiled pilgrims, one kneeling, one with a lantern, one with a child-sized bundle. */
export function pilgrims(t = 0): PropSprite {
  const p = new PropCanvas(130, 104, 64, 100);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const st = stepTime(t, 8);
  const figure = (x: number, h: number, robe: 'stone' | 'bone' | 'rust', kneel: boolean, ph: number) => {
    const bob = Math.round(osc(st, 1800, 1, ph));
    const top = yB - h + bob;
    const base = kneel ? yB - 2 : yB;
    const wTop = 7;
    const wBot = kneel ? 16 : 12;
    g.fillPolygon(
      [
        [x - wTop, top + 12],
        [x + wTop, top + 12],
        [x + wBot, base],
        [x - wBot, base],
      ],
      (px, py) => ramp(robe, face(robe === 'bone' ? 3 : 3.4, (px - x + wBot) / (wBot * 2), 1.6) + ((px - x) % 4 === 0 ? -0.7 : 0) + (bayer4(px, py) - 0.5) * 0.4),
    );
    // hood, bowed, a veil of ash
    g.fillEllipse(x - 8, top, 16, 17, (px) => ramp(robe, px < x - 2 ? 4 : 2.8));
    g.fillEllipse(x - 5, top + 5, 9, 9, S[0]!);
    g.hline(x - 4, x + 3, top + 10, S[3]!);
    for (let k = 0; k < 4; k++) g.set(x - 3 + k * 2, top + 11 + (k % 2), S[2]!);
  };
  figure(cx - 36, 78, 'stone', false, 0);
  figure(cx, 60, 'bone', true, 1.3);
  figure(cx + 34, 84, 'rust', false, 2.1);
  // lantern held by the tall one
  const lx = cx + 20;
  const ly = yB - 50;
  g.line(cx + 26, yB - 64, lx, ly - 2, ramp('rust', 3));
  g.fillRect(lx - 3, ly, 7, 9, (x, y) => (x === lx - 3 || x === lx + 3 || y === ly ? ST[3]! : G[6]!));
  g.set(lx, ly + 4, G[7]!);
  p.emissive.push(G[6]!, G[7]!);
  p.light(lx - p.ox, ly + 4 - p.oy, { radius: 80, color: LIGHT.lantern, intensity: 0.7, flicker: 0.12, seed: 9 });
  // the kneeling one's hands and a begging bowl
  g.fillEllipse(cx - 6, yB - 5, 12, 5, ST[3]!);
  g.set(cx - 2, yB - 5, G[4]!);
  // a staff and a bundle
  g.line(cx - 50, yB - 90, cx - 46, yB, R[3]!);
  g.fillEllipse(cx - 30, yB - 50, 12, 14, (x) => (x < cx - 25 ? B[4]! : B[2]!));
  void T;
  return p.done();
}

/** Door (event): a heavy iron-bound door in a free-standing stone frame, a grille, blood seeping beneath. */
export function door(t = 0): PropSprite {
  const p = new PropCanvas(80, 128, 40, 124);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const w = 40;
  const h = 96;
  const top = yB - h;
  // frame: pointed arch of voussoirs
  for (let y = top - 18; y <= yB; y++) {
    for (let x = cx - w / 2 - 9; x < cx + w / 2 + 9; x++) {
      const outer = y >= top + 4 ? true : Math.hypot(x - cx, y - (top + 4)) < w / 2 + 9 + (y < top + 4 ? 6 : 0) - Math.abs(x - cx) * 0.2;
      if (!outer) continue;
      const inner = y >= top + 4 ? Math.abs(x - cx) < w / 2 : Math.hypot(x - cx, y - (top + 4)) < w / 2 - Math.abs(x - cx) * 0.2;
      if (inner) continue;
      g.set(x, y, stone(x, y, face(5, (x - cx + w / 2 + 9) / (w + 18), 2) - ((y - top) % 11 === 0 ? 1.4 : 0)));
    }
  }
  // the door: vertical planks, iron straps, studs, a grille, a ring
  for (let y = top - 14; y < yB; y++) {
    for (let x = cx - w / 2; x < cx + w / 2; x++) {
      const inside = y >= top + 4 ? true : Math.hypot(x - cx, y - (top + 4)) < w / 2 - Math.abs(x - cx) * 0.2;
      if (!inside) continue;
      let c = wood(x, y, face(2.6, (x - cx + w / 2) / w, 1.2), true);
      if ((x - cx + w / 2) % 8 === 0) c = R[1]!;
      if ([top + 14, top + 46, yB - 18].some((sy) => Math.abs(y - sy) < 2)) c = y % 2 ? ST[3]! : ST[2]!;
      g.set(x, y, c);
    }
  }
  for (const sy of [top + 14, top + 46, yB - 18]) for (let x = cx - w / 2 + 3; x < cx + w / 2; x += 6) g.set(x, sy - 1, ST[6]!);
  g.fillRect(cx - 7, top + 22, 14, 12, S[0]!);
  for (let x = cx - 6; x < cx + 7; x += 3) g.vline(x, top + 22, top + 33, ST[4]!);
  // eyes in the grille
  if (Math.floor(t / 1600) % 3 !== 2) {
    g.set(cx - 3, top + 27, BL[7]!);
    g.set(cx + 2, top + 27, BL[7]!);
    p.emissive.push(BL[7]!);
  }
  g.strokeEllipse(cx + 8, top + 56, 7, 8, ST[5]!);
  g.blit(poolDecal(21, 50, 6, 'fresh'), cx - 25, yB - 3);
  return p.done();
}
