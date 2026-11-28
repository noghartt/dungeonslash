// Containers: chests (closed / open / locked; iron or gilt tithe), the sarcophagus, the five curios' vessels
// (coffin, bookshelf, reliquary) — each untouched or searched.

import { bayer4 } from '../../pixel/dither';
import { ramp } from '../../pixel/palette';
import { noise3, prng } from '../../pixel/prng';
import { SKULLS, SKULLS_M, dimBone } from '../draw';
import { B, BL, FL, G, PropCanvas, R, S, ST, T, face, stone, wood, type PropSprite } from './kit';

export type ChestState = 'closed' | 'open' | 'locked';
export type ChestStyle = 'iron' | 'tithe';

/** A treasure chest, ~44×36, anchor = base centre. */
export function chest(state: ChestState, style: ChestStyle = 'iron'): PropSprite {
  const p = new PropCanvas(76, 86, 36, 82);
  const g = p.g;
  const X0 = p.X(-26);
  const X1 = p.X(24);
  const yB = p.Y(-1);
  const yT = p.Y(-25);
  const woodRamp = style === 'tithe' ? 'blood' : 'rust';
  const bandRamp = style === 'tithe' ? 'gold' : 'steel';
  const band = (i: number) => ramp(bandRamp, style === 'tithe' ? i - 1 : i);
  // body front: horizontal planks
  g.fillRect(X0, yT, X1 - X0 + 1, yB - yT + 1, (x, y) => {
    const plank = (y - yT) % 7 === 6;
    return plank ? ramp(woodRamp, 1) : wood(x, y, face(style === 'tithe' ? 2.8 : 3, (x - X0) / (X1 - X0), 1.4) - (x > X1 - 4 ? 0.8 : 0), false, woodRamp);
  });
  g.hline(X0, X1, yB, ramp(woodRamp, 1));
  // iron (gilt) bands with rivets
  for (const bx of [X0 + 5, X1 - 6]) {
    g.fillRect(bx, yT, 3, yB - yT + 1, (x) => (x === bx ? band(5) : band(3)));
    for (let y = yT + 3; y < yB; y += 5) g.set(bx + 1, y, band(6));
  }
  // corner caps
  for (const [cx, cy] of [
    [X0, yB - 3],
    [X1 - 2, yB - 3],
  ] as const) g.fillRect(cx, cy, 3, 4, band(4));
  const drawLid = () => {
    // closed lid: rounded front with a band along the bottom edge
    const lidT = yT - 16;
    for (let y = lidT; y < yT; y++) {
      for (let x = X0; x <= X1; x++) {
        const r = 5;
        const cxL = X0 + r;
        const cxR = X1 - r;
        if (y < lidT + r && ((x < cxL && Math.hypot(x - cxL, y - (lidT + r)) > r) || (x > cxR && Math.hypot(x - cxR, y - (lidT + r)) > r))) continue;
        const top = y < lidT + 3;
        g.set(x, y, top ? wood(x, y, 4.2 - (x - X0) / 40, false, woodRamp) : wood(x, y, face(3.3, (x - X0) / (X1 - X0), 1.2) - (y - lidT) * 0.05, false, woodRamp));
      }
    }
    g.hline(X0, X1, yT - 1, band(2));
    g.hline(X0, X1, yT, band(4));
    for (const bx of [X0 + 5, X1 - 6]) g.fillRect(bx, lidT + 1, 3, yT - lidT - 1, (x) => (x === bx ? band(5) : band(3)));
    g.hline(X0 + 4, X1 - 4, lidT, ramp(woodRamp, 5));
  };
  if (state === 'open') {
    // the lid thrown back: its dark underside rising behind the body
    const lidT = yT - 36;
    g.fillPolygon(
      [
        [X0 + 1, yT - 2],
        [X0 - 2, lidT],
        [X1 + 4, lidT - 4],
        [X1 + 1, yT - 2],
      ],
      (x, y) => wood(x, y, 1.4 + (y - lidT) / 40, true, woodRamp),
    );
    g.line(X0 - 2, lidT, X1 + 4, lidT - 4, ramp(woodRamp, 3));
    for (const bx of [X0 + 4, X1 - 7]) g.line(bx, yT - 2, bx - 2, lidT + 1, band(2));
    // interior: a heap of coins and plate catching the light
    g.fillRect(X0 + 1, yT - 3, X1 - X0 - 1, 4, S[0]!);
    for (let x = X0 + 2; x < X1 - 1; x++) {
      const hgt = Math.round(3 + Math.sin((x - X0) / 4) * 2 + noise3(x, 0, 9) * 2);
      for (let y = yT - hgt; y < yT + 1; y++) g.set(x, y, ramp('gold', 2.4 + (yT - y) / 3 - (x - X0) / 50 + (bayer4(x, y) - 0.5) * 0.6));
    }
    g.fillRect(X0 + 10, yT - 7, 3, 3, BL[5]!);
    g.set(X0 + 10, yT - 7, BL[7]!);
    g.fillRect(X1 - 12, yT - 9, 5, 4, G[3]!);
    g.vline(X1 - 10, yT - 5, yT - 3, G[2]!);
    g.blit(SKULLS[1]!, X0 + 20, yT - 9, { map: dimBone(0) });
    g.hline(X0, X1, yT, band(4));
    p.emit('sparkle', -6, -24);
  } else {
    drawLid();
    // lock plate with a keyhole
    const lx = p.X(-4);
    const ly = yT - 4;
    g.fillRect(lx, ly, 7, 9, (x, y) => (x === lx || y === ly ? (style === 'tithe' ? G[5]! : ST[6]!) : style === 'tithe' ? G[3]! : ST[4]!));
    g.vline(lx + 3, ly + 3, ly + 6, S[0]!);
    g.set(lx + 3, ly + 2, S[0]!);
  }
  if (state === 'locked') {
    // two chains crossing the front, a padlock at the crossing
    const link = (x0: number, y0: number, x1: number, y1: number) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= n; i++) {
        const x = Math.round(x0 + ((x1 - x0) * i) / n);
        const y = Math.round(y0 + ((y1 - y0) * i) / n);
        if (Math.floor(i / 2) % 2) g.set(x, y, ST[5]!);
        else {
          g.set(x, y - 1, ST[4]!);
          g.set(x, y + 1, ST[2]!);
        }
      }
    };
    link(X0 - 2, yT - 12, X1 + 2, yB - 2);
    link(X0 - 2, yB - 2, X1 + 2, yT - 12);
    const px = p.X(-6);
    const py = yT - 1;
    g.strokeEllipse(px + 1, py - 6, 9, 9, ST[5]!);
    g.fillRect(px, py, 11, 10, (x, y) => (x === px || y === py ? ST[6]! : ST[3]!));
    g.vline(px + 5, py + 3, py + 6, S[0]!);
    // a wax seal on the lid
    g.fillEllipse(X1 - 14, yT - 12, 7, 6, BL[4]!);
    g.set(X1 - 12, yT - 11, BL[6]!);
  }
  return p.done();
}

/** Stone sarcophagus with an effigy lid; `open`: the lid slid aside, a skeletal hand on the rim. ~96×44. */
export function sarcophagus(state: 'closed' | 'open'): PropSprite {
  const p = new PropCanvas(118, 74, 56, 71);
  const g = p.g;
  const X0 = p.X(-48);
  const X1 = p.X(44);
  const yB = p.Y(-1);
  const yT = p.Y(-24);
  // body with carved arcade panels
  g.fillRect(X0, yT, X1 - X0 + 1, yB - yT + 1, (x, y) => {
    const u = (x - X0) % 18;
    const v = y - yT;
    let c = stone(x, y, face(4.8, (x - X0) / (X1 - X0), 1.4));
    if (v === 0) c = S[7]!;
    else if (v > 4 && v < 20 && u > 3 && u < 15) {
      const inArch = v > 8 || Math.hypot(u - 9, v - 9) < 6;
      if (inArch) c = u === 4 || v === 5 ? S[3]! : stone(x, y, 3.4);
    }
    if (v === 21) c = S[3]!;
    return c;
  });
  // shadowed side face
  for (let i = 0; i < 7; i++) for (let y = yT - Math.round(i * 0.6); y <= yB - Math.round(i * 0.6); y++) g.set(X1 + 1 + i, y, stone(X1 + i, y, 3));
  const lid = (dx: number, dy: number) => {
    const lx0 = X0 - 2 + dx;
    const lx1 = X1 + 2 + dx;
    const ly = yT - 7 + dy;
    g.fillRect(lx0, ly, lx1 - lx0 + 1, 7, (x, y) => (y === ly ? S[8]! : stone(x, y, face(5.4, (x - lx0) / (lx1 - lx0), 1.2))));
    // the effigy: a knight lying in state, hands folded, head on a cushion
    // cushion, head (face up, nose), chest with folded hands, the long body, feet up
    g.fillRect(lx0 + 6, ly - 5, 12, 5, (x, y) => (y === ly - 5 ? S[8]! : stone(x, y, 5.2)));
    g.fillEllipse(lx0 + 12, ly - 13, 13, 12, (x, y) => (y < ly - 9 ? S[8]! : stone(x, y, 6)));
    g.set(lx0 + 18, ly - 14, S[8]!);
    g.fillRect(lx0 + 24, ly - 9, 50, 9, (x, y) => (y === ly - 9 ? S[8]! : y === ly - 8 ? S[7]! : stone(x, y, 5.2 - (x - lx0) / 140)));
    g.fillEllipse(lx0 + 34, ly - 15, 12, 9, (x, y) => (y < ly - 11 ? S[8]! : stone(x, y, 6)));
    g.vline(lx0 + 40, ly - 19, ly - 12, S[7]!);
    g.fillRect(lx0 + 74, ly - 13, 7, 13, (x, y) => (x === lx0 + 74 ? S[8]! : stone(x, y, 5)));
    g.line(lx0 + 26, ly - 1, lx0 + 72, ly - 1, S[3]!);
    for (let x = lx0 + 46; x < lx0 + 72; x += 6) g.vline(x, ly - 8, ly - 2, S[4]!);
  };
  if (state === 'open') {
    g.fillRect(X0 + 3, yT - 1, X1 - X0 - 5, 3, S[0]!);
    lid(10, -3);
    // the dark gap where it slid, a hand gripping the rim
    g.fillRect(X0 + 1, yT - 2, 12, 4, S[0]!);
    g.line(X0 + 4, yT - 1, X0 + 2, yT + 5, B[5]!);
    g.line(X0 + 6, yT - 1, X0 + 5, yT + 5, B[4]!);
    g.line(X0 + 8, yT - 1, X0 + 8, yT + 4, B[4]!);
    g.hline(X0 + 3, X0 + 9, yT - 2, B[5]!);
    p.emit('flies', -36, -28);
  } else lid(0, 0);
  return p.done();
}

/** Upright coffin (curio): chained shut when untouched; searched, the lid lies aside and the dead lean out. */
export function coffinCurio(state: 'untouched' | 'searched'): PropSprite {
  const p = new PropCanvas(72, 100, 28, 96);
  const g = p.g;
  const cx = p.X(0);
  const base = p.Y(-1);
  const h = 82;
  const shape = (dx: number): [number, number][] => [
    [cx - 9 + dx, base - h],
    [cx + 9 + dx, base - h],
    [cx + 16 + dx, base - h + 22],
    [cx + 11 + dx, base],
    [cx - 11 + dx, base],
    [cx - 16 + dx, base - h + 22],
  ];
  // the box
  g.fillPolygon(shape(0), (x, y) => wood(x, y, face(3, (x - cx + 16) / 32, 1.6), true));
  g.polyline(shape(0), R[1]!, true);
  if (state === 'untouched') {
    // the lid: a raised panel with an iron cross-strap and chains wound round
    g.fillPolygon(
      [
        [cx - 6, base - h + 4],
        [cx + 6, base - h + 4],
        [cx + 11, base - h + 23],
        [cx + 7, base - 4],
        [cx - 7, base - 4],
        [cx - 11, base - h + 23],
      ],
      (x, y) => wood(x, y, face(3.5, (x - cx + 11) / 22, 1.4), true),
    );
    for (const yy of [base - h + 16, base - 30, base - 14]) {
      for (let x = cx - 16; x <= cx + 16; x++) {
        if (g.get(x, yy) >>> 24 === 0) continue;
        g.set(x, yy, (x >> 1) % 2 ? ST[5]! : ST[3]!);
        g.set(x, yy + 1, ST[2]!);
      }
    }
    g.fillRect(cx - 3, base - 34, 7, 8, (x, y) => (x === cx - 3 || y === base - 34 ? ST[6]! : ST[3]!));
    g.vline(cx, base - 31, base - 28, S[0]!);
    // something scratched from inside: claw marks through the wood
    for (let k = 0; k < 3; k++) g.line(cx - 4 + k * 3, base - 60, cx - 2 + k * 3, base - 50, R[0]!);
  } else {
    // open: the dark inside, the occupant slumped against the frame, the lid fallen beside
    g.fillPolygon(
      [
        [cx - 6, base - h + 4],
        [cx + 6, base - h + 4],
        [cx + 11, base - h + 23],
        [cx + 7, base - 4],
        [cx - 7, base - 4],
        [cx - 11, base - h + 23],
      ],
      (x, y) => (y < base - h + 10 ? R[0]! : S[0]!),
    );
    // corpse: skull, collar bones, ribs in rags, an arm hanging out
    g.blit(SKULLS_M[0]!, cx - 6, base - h + 9, { map: dimBone(1) });
    g.hline(cx - 7, cx + 6, base - h + 21, B[4]!);
    for (let r = 0; r < 5; r++) g.hline(cx - 5, cx + 4, base - h + 25 + r * 3, r % 2 ? B[3]! : B[4]!);
    g.fillRect(cx - 7, base - h + 40, 14, 26, (x, y) => ((x + y) % 4 === 0 ? FL[1]! : S[3]!));
    g.line(cx - 8, base - h + 24, cx - 18, base - h + 44, B[4]!);
    g.line(cx - 18, base - h + 44, cx - 20, base - h + 50, B[5]!);
    g.line(cx - 19, base - h + 44, cx - 22, base - h + 48, B[4]!);
    // the lid on the floor
    g.fillPolygon(
      [
        [cx + 18, base - 1],
        [cx + 42, base - 4],
        [cx + 44, base],
        [cx + 20, base + 2],
      ],
      (x, y) => wood(x, y, 2.6, false),
    );
    g.fillRect(cx + 22, base - 3, 3, 4, ST[3]!);
    p.emit('flies', 0, -60);
  }
  return p.done();
}

/** Bookshelf (curio): tall dark case of rotting tomes, a skull, a candle stub; searched, books spill out. */
export function bookshelf(state: 'untouched' | 'searched'): PropSprite {
  const p = new PropCanvas(96, 112, 34, 108);
  const g = p.g;
  const X0 = p.X(-30);
  const X1 = p.X(30);
  const yB = p.Y(-1);
  const yT = p.Y(-98);
  // carcass
  g.fillRect(X0, yT, X1 - X0 + 1, yB - yT + 1, (x, y) => wood(x, y, x - X0 < 4 ? 3.4 : X1 - x < 4 ? 1.6 : 1, true));
  // cornice
  g.fillRect(X0 - 3, yT - 5, X1 - X0 + 7, 6, (x, y) => (y === yT - 5 ? R[5]! : wood(x, y, 3 - (x - X0) / 50, false)));
  for (let i = 0; i < 8; i++) for (let y = yT - Math.round(i * 0.6); y <= yB - Math.round(i * 0.6); y++) g.set(X1 + 1 + i, y, wood(X1 + i, y, 1.4, true));
  const rng = prng(state === 'searched' ? 71 : 70);
  const shelves = 4;
  const sh = Math.floor((yB - yT - 6) / shelves);
  for (let s = 0; s < shelves; s++) {
    const sy = yT + 4 + s * sh;
    const by = sy + sh - 3;
    g.fillRect(X0 + 3, sy, X1 - X0 - 5, sh - 3, (x, y) => ramp('rust', 0.6 + (bayer4(x, y) - 0.5) * 0.5));
    g.fillRect(X0 + 2, by, X1 - X0 - 3, 3, (x, y) => (y === by ? R[4]! : R[2]!));
    // books
    let x = X0 + 4;
    while (x < X1 - 4) {
      const bw = rng.int(2, 4);
      const bh = rng.int(sh - 12, sh - 5);
      const gap = state === 'searched' ? rng.chance(0.45) : rng.chance(0.06);
      if (gap) {
        x += bw + rng.int(1, 4);
        continue;
      }
      const rampName = rng.pick(['blood', 'rust', 'teal', 'violet', 'bone', 'stone'] as const);
      const base = rampName === 'bone' ? 3 : rampName === 'stone' ? 4 : 2.6;
      const lean = rng.chance(0.12) ? 1 : 0;
      for (let k = 0; k < bw; k++) {
        for (let y = by - bh; y < by; y++) {
          const yy = y + (lean && k === 0 ? 1 : 0);
          let c = ramp(rampName, base + (k === 0 ? 1 : k === bw - 1 ? -1 : 0));
          if ((y - (by - bh)) === 3 || (y - (by - bh)) === bh - 4) c = G[2]!;
          g.set(x + k, yy, c);
        }
      }
      x += bw;
      if (rng.chance(0.08) && x < X1 - 14) {
        g.blit(SKULLS[0]!, x + 1, by - 7, { map: dimBone(1) });
        x += 9;
      }
    }
  }
  // a candle stub on the top shelf, cobweb in the corner
  g.fillRect(X1 - 9, yT + sh - 8, 3, 5, (px) => (px === X1 - 9 ? B[6]! : B[4]!));
  g.line(X0 + 3, yT + 4, X0 + 9, yT + 10, S[6]!);
  g.line(X0 + 3, yT + 8, X0 + 7, yT + 4, S[6]!);
  if (state === 'searched') {
    // books thrown on the floor, one open
    for (let i = 0; i < 6; i++) {
      const bx = p.X(rng.int(-40, 30));
      const by2 = yB - rng.int(0, 3);
      const rampName = rng.pick(['blood', 'rust', 'teal', 'violet'] as const);
      g.fillRect(bx, by2 - 3, rng.int(7, 10), 3, (x, y) => (y === by2 - 3 ? ramp(rampName, 4) : ramp(rampName, 2)));
    }
    const ob = p.X(-46);
    g.fillPolygon(
      [
        [ob, yB - 2],
        [ob + 8, yB - 5],
        [ob + 16, yB - 2],
        [ob + 8, yB],
      ],
      (x) => (x < ob + 8 ? B[6]! : B[5]!),
    );
    g.vline(ob + 8, yB - 5, yB, B[3]!);
  }
  return p.done();
}

/** Reliquary (curio): a gilt glass case on a pedestal holding a saint's heart; searched, glass shattered, empty. */
export function reliquary(state: 'untouched' | 'searched'): PropSprite {
  const p = new PropCanvas(56, 86, 26, 82);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  // pedestal
  g.fillRect(cx - 9, yB - 34, 18, 34, (x, y) => stone(x, y, face(4.6, (x - cx + 9) / 18, 2)));
  g.fillRect(cx - 13, yB - 6, 26, 6, (x, y) => (y === yB - 6 ? S[7]! : stone(x, y, face(4, (x - cx + 13) / 26, 1.6))));
  g.fillRect(cx - 12, yB - 37, 24, 4, (x, y) => (y === yB - 37 ? S[7]! : S[4]!));
  // gilt case: base, four posts, a pointed roof
  const cT = yB - 70;
  const cB = yB - 38;
  g.fillRect(cx - 11, cB - 3, 22, 4, (x) => ramp('gold', 3.4 - (x - cx + 11) / 18));
  g.fillPolygon(
    [
      [cx - 12, cT],
      [cx, cT - 12],
      [cx + 12, cT],
    ],
    (x) => ramp('gold', x < cx ? 4 : 2.4),
  );
  g.set(cx, cT - 14, G[5]!);
  g.vline(cx, cT - 16, cT - 13, G[4]!);
  // glass + relic
  if (state === 'untouched') {
    g.fillRect(cx - 9, cT, 18, cB - cT - 3, (x, y) => (x === cx - 8 || (x + y) % 11 === 0 ? T[5]! : ramp('teal', 1.2 + (bayer4(x, y) - 0.5) * 0.6)));
    // the heart: dark red, wet, pinned with a gilt nail
    g.fillEllipse(cx - 5, cB - 15, 11, 10, (x, y) => (x < cx - 1 && y < cB - 11 ? BL[5]! : BL[3]!));
    g.set(cx - 3, cB - 13, BL[7]!);
    g.vline(cx + 1, cB - 20, cB - 10, G[4]!);
    p.emissive = [BL[7]!];
    p.emit('sparkle', -6, -60);
  } else {
    g.fillRect(cx - 9, cT, 18, cB - cT - 3, (x, y) => ramp('teal', 0.8 + (bayer4(x, y) - 0.5) * 0.5));
    // jagged shards left in the frame
    for (const [x0, y0, x1, y1] of [
      [cx - 9, cT, cx - 4, cT + 8],
      [cx + 8, cT + 2, cx + 4, cT + 12],
      [cx - 9, cB - 8, cx - 5, cB - 4],
    ] as const) g.line(x0, y0, x1, y1, T[5]!);
    // shards on the floor
    for (let i = 0; i < 9; i++) g.set(cx - 22 + i * 5 + (i % 2), yB - (i % 3), T[5]!);
    g.fillRect(cx - 4, cB - 6, 8, 3, BL[2]!);
  }
  for (const px of [cx - 11, cx + 10]) g.fillRect(px, cT, 2, cB - cT - 2, (x) => (x === px ? G[4]! : G[2]!));
  return p.done();
}

