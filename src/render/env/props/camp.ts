// Camp and trade: the rest-site campfire (lit / embers / cold), the wandering peddler and his stall, the rope ladder
// out (exit), and the broken cart (event).

import { bayer4 } from '../../pixel/dither';
import { LIGHT } from '../../pixel/light';
import { ramp } from '../../pixel/palette';
import { noise3, prng } from '../../pixel/prng';
import { osc, stepTime } from '../../pixel/rig';
import { drawFlame, SKULLS, dimBone } from '../draw';
import { B, BL, FLAME_EMISSIVE, FL, G, PropCanvas, R, S, SK, ST, T, V, face, stone, wood, type PropSprite } from './kit';

export type CampfireState = 'lit' | 'embers' | 'cold';

/** Rest-site campfire: a ring of stones, crossed logs, a pot on a tripod; flames animate (10 fps). */
export function campfire(state: CampfireState, t = 0): PropSprite {
  const p = new PropCanvas(84, 80, 42, 74);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  // ash bed
  g.fillEllipse(cx - 22, yB - 6, 44, 10, (x, y) => ramp('stone', 3 + (bayer4(x, y) - 0.5) * 0.8 + (state === 'cold' ? 0.6 : 0)));
  // logs crossed
  g.line(cx - 16, yB - 2, cx + 12, yB - 8, R[3]!);
  g.line(cx - 16, yB - 1, cx + 12, yB - 7, R[1]!);
  g.line(cx + 16, yB - 2, cx - 12, yB - 9, R[2]!);
  g.line(cx + 16, yB - 1, cx - 12, yB - 8, R[1]!);
  g.line(cx - 4, yB - 3, cx + 2, yB - 12, R[3]!);
  // stones ring (front half)
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.05 + (i / 8) * 0.9);
    const sx = Math.round(cx + Math.cos(a) * 24);
    const sy = Math.round(yB - 4 + Math.sin(a) * 5);
    g.fillEllipse(sx - 4, sy - 3, 8, 6, (x, y) => stone(x, y, x < sx ? 5.6 : 4));
  }
  for (const sx of [cx - 26, cx + 22]) g.fillEllipse(sx, yB - 8, 7, 5, (x, y) => stone(x, y, 4.4));
  // tripod and pot
  g.line(cx - 14, yB - 2, cx, yB - 40, ST[3]!);
  g.line(cx + 14, yB - 2, cx, yB - 40, ST[2]!);
  g.line(cx, yB - 40, cx, yB - 26, ST[3]!);
  g.fillEllipse(cx - 7, yB - 27, 15, 10, (x) => (x < cx - 2 ? ST[4]! : ST[2]!));
  g.hline(cx - 6, cx + 6, yB - 27, ST[5]!);
  if (state === 'lit') {
    // coals and flames (emissive)
    for (let x = cx - 10; x <= cx + 10; x += 2) g.set(x, yB - 4 - (x % 4 === 0 ? 1 : 0), (x >> 1) % 2 ? G[5]! : G[4]!);
    drawFlame(g, cx - 5, yB - 6, 3, t, 1);
    drawFlame(g, cx + 4, yB - 6, 3, t, 2);
    drawFlame(g, cx, yB - 7, 4, t, 3);
    p.emissive.push(...FLAME_EMISSIVE, G[4]!);
    p.light(0, -14, { radius: 190, color: LIGHT.torch, intensity: 1.0, flicker: 0.2, seed: 7, falloff: 1.6 });
    p.light(0, 0, { radius: 130, color: LIGHT.torch, intensity: 0.7, flicker: 0.2, seed: 7, squash: 0.35 });
    p.emit('embers', 0, -16);
    p.emit('smoke', 0, -30);
  } else if (state === 'embers') {
    for (let x = cx - 10; x <= cx + 10; x++) if (noise3(x, 0, 3) < 0.6) g.set(x, yB - 4 - (x % 3 === 0 ? 1 : 0), noise3(x, Math.floor(t / 300), 4) < 0.4 ? G[4]! : R[4]!);
    p.emissive.push(G[4]!, R[4]!);
    p.light(0, -6, { radius: 70, color: [1.0, 0.55, 0.35], intensity: 0.6, flicker: 0.3, seed: 8 });
    p.emit('smoke', 0, -10);
  } else {
    for (let x = cx - 10; x <= cx + 10; x += 2) g.set(x, yB - 4, S[1]!);
  }
  return p.done();
}

/** The wandering peddler: hunched, hooded, beaked plague mask, a towering pack, lantern on a crook. ~84 px. */
export function peddler(t = 0): PropSprite {
  const p = new PropCanvas(96, 112, 44, 108);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const st = stepTime(t, 8);
  const bob = Math.round(osc(st, 1600, 1));
  const sway = osc(st, 2200, 2, 1);
  const y0 = yB + bob;
  // the pack: a tower of bundles, pots, a cage, a skull, bound with rope
  g.fillRect(cx - 4, y0 - 92, 26, 50, (x, y) => wood(x, y, 2.6 - (x - cx) / 40, false));
  g.fillEllipse(cx - 2, y0 - 104, 22, 16, (x, y) => ramp('stone', (x < cx + 6 ? 4.6 : 3.4) + (bayer4(x, y) - 0.5) * 0.6));
  g.fillRect(cx + 18, y0 - 88, 10, 12, (x) => (x % 3 === 0 ? ST[4]! : 0));
  g.hline(cx + 18, cx + 27, y0 - 88, ST[4]!);
  g.blit(SKULLS[1]!, cx + 4, y0 - 82, { map: dimBone(0) });
  for (const yy of [y0 - 76, y0 - 58]) g.hline(cx - 4, cx + 21, yy, R[5]!);
  g.fillEllipse(cx + 14, y0 - 70, 10, 12, (x) => (x < cx + 18 ? R[4]! : R[2]!));
  g.fillRect(cx - 6, y0 - 50, 8, 10, (x) => (x < cx - 3 ? SK[4]! : SK[2]!));
  // cloak: hunched, long, patched, a ragged hem
  g.fillPolygon(
    [
      [cx - 6, y0 - 72],
      [cx + 8, y0 - 70],
      [cx + 16, y0 - 30],
      [cx + 14, y0 - 2],
      [cx - 18, y0 - 2],
      [cx - 20, y0 - 40],
    ],
    (x, y) => {
      const patch = noise3(Math.floor((x - cx) / 7), Math.floor((y - y0) / 9), 4);
      const rm = patch < 0.18 ? 'rust' : patch > 0.86 ? 'blood' : 'stone';
      const base = rm === 'stone' ? 3.6 : 2.4;
      return ramp(rm, face(base, (x - cx + 20) / 36, 1.8) + ((x - cx) % 5 === 0 && y > y0 - 50 ? -0.8 : 0) + (bayer4(x, y) - 0.5) * 0.4);
    },
  );
  for (let x = cx - 18; x < cx + 14; x++) g.set(x, y0 - 3 - ((x * 7) % 3 === 0 ? 1 : 0), (x >> 1) % 2 ? S[5]! : S[4]!);
  for (let x = cx - 18; x < cx + 14; x += 3) g.vline(x, y0 - 2, y0 - (x % 2 ? 0 : 1), S[2]!);
  // stitches along the patches
  for (let y = y0 - 60; y < y0 - 10; y += 3) g.set(cx - 4 + ((y >> 2) % 2), y, S[6]!);
  // a belt hung with vials and a satchel
  g.hline(cx - 19, cx + 15, y0 - 40, R[2]!);
  g.hline(cx - 19, cx + 15, y0 - 39, R[1]!);
  g.fillRect(cx - 3, y0 - 41, 4, 3, G[3]!);
  for (const [vx, rm] of [
    [cx - 14, 'teal'],
    [cx - 10, 'sick'],
    [cx + 6, 'blood'],
  ] as const) {
    g.fillRect(vx, y0 - 38, 3, 6, (x) => ramp(rm, x === vx ? 6 : 4));
    g.set(vx + 1, y0 - 39, B[4]!);
  }
  g.fillRect(cx + 8, y0 - 36, 9, 10, (x, y) => ramp('rust', (x < cx + 11 ? 3.6 : 2.4) + (y === y0 - 36 ? 1 : 0)));
  // a rat hanging by its tail from the pack
  g.vline(cx + 22, y0 - 60, y0 - 54, FL[2]!);
  g.fillEllipse(cx + 19, y0 - 54, 7, 10, (x) => ramp('stone', x < cx + 22 ? 4.4 : 3.2));
  g.set(cx + 21, y0 - 45, BL[5]!);
  // hood under a wide-brimmed hat, the long beaked mask with glinting lenses
  g.fillEllipse(cx - 20, y0 - 82, 22, 18, (x) => ramp('stone', x < cx - 12 ? 4 : 3));
  g.fillEllipse(cx - 32, y0 - 90, 40, 8, (x, y) => (y < y0 - 87 ? ramp('stone', x < cx - 14 ? 3 : 2) : ramp('stone', 1.6)));
  g.fillRect(cx - 22, y0 - 98, 16, 8, (x) => ramp('stone', x < cx - 15 ? 3.2 : 2.2));
  g.hline(cx - 22, cx - 7, y0 - 92, BL[3]!);
  g.fillPolygon(
    [
      [cx - 19, y0 - 78],
      [cx - 38, y0 - 68],
      [cx - 36, y0 - 66],
      [cx - 18, y0 - 70],
    ],
    (x, y) => ramp('bone', (y < y0 - 71 ? 5.4 : 4) - (x < cx - 30 ? 0.6 : 0)),
  );
  g.line(cx - 34, y0 - 68, cx - 22, y0 - 74, B[2]!);
  g.fillEllipse(cx - 20, y0 - 82, 6, 6, B[3]!);
  g.set(cx - 18, y0 - 80, T[6]!);
  g.set(cx - 19, y0 - 81, T[7]!);
  // arm and the crook with a lantern
  const hx = cx - 24 + Math.round(sway * 0.5);
  g.line(cx - 10, y0 - 62, hx, y0 - 50, ramp('stone', 3));
  g.line(hx - 2, y0 - 90, hx - 2, y0 - 2, R[3]!);
  g.line(hx - 1, y0 - 88, hx - 1, y0 - 2, R[1]!);
  g.line(hx - 2, y0 - 90, hx - 8, y0 - 92, R[3]!);
  const lx = hx - 9 + Math.round(sway);
  const ly = y0 - 84;
  g.vline(hx - 8, y0 - 92, ly - 1, ST[3]!);
  g.fillRect(lx - 3, ly, 7, 9, (x, y) => (x === lx - 3 || x === lx + 3 ? ST[3]! : y === ly + 1 || y === ly + 7 ? ST[3]! : G[6]!));
  g.set(lx, ly + 4, G[7]!);
  g.hline(lx - 4, lx + 4, ly, ST[5]!);
  p.emissive.push(G[6]!, G[7]!, T[6]!, T[7]!);
  p.light(lx - p.ox, ly + 4 - p.oy, { radius: 90, color: LIGHT.lantern, intensity: 0.8, flicker: 0.12, seed: 5 });
  g.fillRect(hx - 3, y0 - 52, 4, 4, FL[3]!);
  return p.done();
}

/** The peddler's stall: a two-wheeled cart under a patched canopy, wares and lanterns. ~150×110. */
export function stall(t = 0): PropSprite {
  const p = new PropCanvas(170, 132, 80, 128);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const x0 = cx - 66;
  const x1 = cx + 66;
  // cart bed and counter
  g.fillRect(x0, yB - 44, x1 - x0, 26, (x, y) => wood(x, y, face(3, (x - x0) / (x1 - x0), 1.2) - ((y - yB + 44) % 8 === 7 ? 1.4 : 0), false));
  g.hline(x0 - 2, x1 + 1, yB - 45, R[5]!);
  // wheels
  for (const wx of [x0 + 24, x1 - 24]) {
    g.strokeEllipse(wx - 15, yB - 30, 30, 30, R[3]!);
    g.strokeEllipse(wx - 14, yB - 29, 28, 28, R[1]!);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI;
      g.line(Math.round(wx - Math.cos(a) * 13), Math.round(yB - 15 - Math.sin(a) * 13), Math.round(wx + Math.cos(a) * 13), Math.round(yB - 15 + Math.sin(a) * 13), R[2]!);
    }
    g.fillEllipse(wx - 3, yB - 18, 6, 6, ST[4]!);
  }
  // poles and canopy: patched cloth, scalloped edge
  for (const px of [x0 + 2, x1 - 3]) g.fillRect(px, yB - 112, 3, 68, (x) => (x === px ? R[4]! : R[2]!));
  const sway = osc(stepTime(t, 8), 4000, 1, 0.5);
  for (let x = x0 - 8; x < x1 + 8; x++) {
    const u = (x - x0 + 8) / (x1 - x0 + 16);
    const topY = yB - 118 + Math.round(Math.abs(u - 0.5) * 10);
    const scallop = Math.round(Math.abs(Math.sin((x - x0) / 5)) * 3 + sway);
    for (let y = topY; y < yB - 98 + scallop; y++) {
      const patch = Math.floor((x - x0 + 8) / 22) % 3;
      const rampName = patch === 0 ? 'blood' : patch === 1 ? 'stone' : 'rust';
      const base = patch === 1 ? 4 : 2.6;
      g.set(x, y, ramp(rampName, base + (y < topY + 3 ? 1 : 0) - u * 0.8 + ((x - x0) % 22 === 0 ? -1 : 0) + (bayer4(x, y) - 0.5) * 0.5));
    }
  }
  // wares on the counter: bottles, a skull, bundles, a lantern; hanging things under the canopy
  const rng = prng(17);
  for (let i = 0; i < 9; i++) {
    const bx = x0 + 8 + i * 14 + rng.int(-2, 2);
    const kind = i % 4;
    if (kind === 0) {
      const rampName = rng.pick(['teal', 'sick', 'blood', 'violet'] as const);
      g.fillRect(bx, yB - 54, 5, 9, (x) => ramp(rampName, x === bx ? 5 : 3));
      g.fillRect(bx + 1, yB - 57, 3, 3, B[3]!);
      g.set(bx + 1, yB - 52, ramp(rampName, 6));
    } else if (kind === 1) g.blit(SKULLS[i % 3]!, bx, yB - 52, { map: dimBone(0) });
    else if (kind === 2) g.fillEllipse(bx, yB - 53, 10, 8, (x) => ramp('rust', x < bx + 4 ? 4 : 2.6));
    else g.fillRect(bx, yB - 50, 9, 5, (x, y) => (y === yB - 50 ? B[5]! : B[3]!));
  }
  for (let i = 0; i < 6; i++) {
    const hx = x0 + 14 + i * 22;
    const len = 6 + (i % 3) * 5;
    g.vline(hx, yB - 98, yB - 98 + len, R[2]!);
    if (i % 3 === 0) g.fillEllipse(hx - 3, yB - 98 + len, 7, 8, (x) => ramp('rust', x < hx ? 3.6 : 2.4));
    else if (i % 3 === 1) {
      g.line(hx - 4, yB - 98 + len, hx + 4, yB - 98 + len + 6, B[4]!);
      g.set(hx - 4, yB - 98 + len, B[5]!);
    } else g.blit(SKULLS[0]!, hx - 3, yB - 98 + len, { map: dimBone(1) });
  }
  // lanterns at the corners
  for (const lx of [x0 + 4, x1 - 6]) {
    g.fillRect(lx - 3, yB - 94, 7, 9, (x, y) => (x === lx - 3 || x === lx + 3 || y === yB - 94 ? ST[3]! : G[6]!));
    g.set(lx, yB - 90, G[7]!);
    p.light(lx - p.ox, yB - 90 - p.oy, { radius: 80, color: LIGHT.lantern, intensity: 0.65, flicker: 0.1, seed: lx });
  }
  p.emissive.push(G[6]!, G[7]!);
  // the sign: a coin on a board
  g.fillRect(cx - 12, yB - 124, 24, 10, (x, y) => wood(x, y, 3, false));
  g.fillEllipse(cx - 4, yB - 123, 8, 8, (x) => (x < cx ? G[4]! : G[2]!));
  g.vline(cx - 8, yB - 118, yB - 116, R[2]!);
  return p.done();
}

/** Rope ladder hanging from the breach above (exit). Anchor = its foot on the floor; it reaches `height` up. */
export function ropeLadder(height = 250, t = 0): PropSprite {
  const p = new PropCanvas(40, height + 8, 20, height + 4);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const sway = osc(stepTime(t, 8), 5000, 1.5, 0.3);
  const xAt = (y: number) => cx + Math.round((sway * (y - (yB - height))) / height);
  for (let y = yB - height; y <= yB; y++) {
    const x = xAt(y);
    // twisted rope: alternating tones
    g.set(x - 6, y, (y >> 1) % 2 ? R[5]! : R[4]!);
    g.set(x - 5, y, (y >> 1) % 2 ? R[3]! : R[4]!);
    g.set(x + 5, y, (y >> 1) % 2 ? R[4]! : R[3]!);
    g.set(x + 6, y, (y >> 1) % 2 ? R[2]! : R[3]!);
    if ((y - yB) % 12 === 0 && y < yB - 4) {
      g.hline(x - 5, x + 5, y, R[5]!);
      g.hline(x - 5, x + 5, y + 1, R[2]!);
    }
  }
  // the frayed end coiled on the floor
  for (let i = 0; i < 18; i++) g.set(cx - 9 + i, yB - (i % 3 === 0 ? 1 : 0), i % 2 ? R[4]! : R[3]!);
  g.fillEllipse(cx - 10, yB - 3, 20, 5, (x) => (x < cx ? R[4]! : R[2]!));
  return p.done();
}

/** Broken cart (event): a tipped handcart, a split sack spilling grain, a wheel off, a covered shape. */
export function cart(t = 0): PropSprite {
  const p = new PropCanvas(120, 70, 58, 66);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  // tipped bed
  g.fillPolygon(
    [
      [cx - 44, yB - 10],
      [cx + 34, yB - 30],
      [cx + 38, yB - 18],
      [cx - 40, yB + 0],
    ],
    (x, y) => wood(x, y, 3 - (y - (yB - 30)) / 40, false),
  );
  g.line(cx - 44, yB - 10, cx + 34, yB - 30, R[5]!);
  // the remaining wheel and the loose one on the ground
  g.strokeEllipse(cx + 18, yB - 26, 24, 24, R[3]!);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    g.line(Math.round(cx + 30 - Math.cos(a) * 11), Math.round(yB - 14 - Math.sin(a) * 11), Math.round(cx + 30 + Math.cos(a) * 11), Math.round(yB - 14 + Math.sin(a) * 11), R[2]!);
  }
  g.fillEllipse(cx - 56, yB - 6, 26, 6, (x) => (x < cx - 44 ? R[4]! : R[2]!));
  // a body under a stained sheet on the tipped bed: head, chest, knees, feet; a hand slipping out
  const bodyY = (x: number) => yB - 12 - (x - (cx - 40)) * 0.25;
  for (let x = cx - 36; x < cx + 26; x++) {
    const u = (x - cx + 36) / 62;
    const bump = Math.max(0, 1 - Math.abs(u - 0.06) / 0.08) * 6 + Math.max(0, 1 - Math.abs(u - 0.35) / 0.2) * 5 + Math.max(0, 1 - Math.abs(u - 0.7) / 0.1) * 4 + Math.max(0, 1 - Math.abs(u - 0.95) / 0.05) * 5 + 3;
    const top = Math.round(bodyY(x) - bump);
    for (let y = top; y <= Math.round(bodyY(x)); y++) g.set(x, y, ramp('bone', (y === top ? 4.6 : 3.4) - (y - top) * 0.15 + (bayer4(x, y) - 0.5) * 0.5));
  }
  g.fillEllipse(cx - 18, Math.round(bodyY(cx - 18)) - 8, 12, 5, BL[3]!);
  g.line(cx - 20, Math.round(bodyY(cx - 20)), cx - 24, yB - 4, FL[2]!);
  g.line(cx - 24, yB - 4, cx - 26, yB - 3, FL[3]!);
  // spilled sack
  g.fillEllipse(cx + 34, yB - 12, 16, 12, (x) => (x < cx + 40 ? B[3]! : B[2]!));
  for (let i = 0; i < 12; i++) g.set(cx + 46 + i * 2, yB - (i % 2), B[4]!);
  void t;
  void V;
  return p.done();
}
