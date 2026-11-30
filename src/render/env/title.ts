// Title backdrop (640×360): the Crimson Cathedral on its crag under the blood moon, Gravenhold's lights far below,
// a graveyard hill with the Ossuary's gate, a lone hunter on a rock in the foreground, lantern lit, coat stirring.
// The upper-left third is kept quiet for the logo (the shell draws the title text over it).
//
//   putBuffer(ctx, renderTitle(tMs));     // drawTitle(ctx, tMs)

import { PixelBuffer } from '../pixel/buffer';
import { putBuffer, type AnyCtx } from '../pixel/canvas';
import { bayer4, bayer8 } from '../pixel/dither';
import { LIGHT, LightMap } from '../pixel/light';
import { INK, PAL, ramp } from '../pixel/palette';
import { quantize } from '../pixel/post';
import { fbm2, noise3, prng, valueNoise2 } from '../pixel/prng';
import { osc, stepTime } from '../pixel/rig';
import { HERO_SIZE, renderHero } from '../pixel/styleframe/hero';
import { ROOM_H, ROOM_W } from './stage';
import { renderTitleV2 } from './v2/title';

const S = PAL.stone;
const B = PAL.bone;
const G = PAL.gold;
const BL = PAL.blood;
const V = PAL.violet;

const MOON = { x: 470, y: 96, r: 46 };
/** Where the logo goes: keep it clear of busy art. */
export const TITLE_LOGO_AREA = { x: 40, y: 30, w: 320, h: 110 } as const;

let staticArt: { g: PixelBuffer; em: Uint8Array } | undefined;

function buildStatic(): { g: PixelBuffer; em: Uint8Array } {
  const g = new PixelBuffer(ROOM_W, ROOM_H);
  const em = new Uint8Array(ROOM_W * ROOM_H);
  // sky ramp + clouds + stars
  for (let y = 0; y < ROOM_H; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      const v = (y / 230) * 3.2 + (bayer8(x, y) - 0.5) * 0.9;
      g.set(x, y, ramp('violet', Math.min(3.4, v)));
      em[y * ROOM_W + x] = 1;
    }
  }
  for (let y = 10; y < 200; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      const n = fbm2(x / 90, y / 16, 7, 3);
      if (n > 0.6) g.set(x, y, n > 0.67 ? V[0]! : bayer4(x, y) < 0.5 ? V[0]! : V[1]!);
    }
  }
  const rng = prng(3);
  for (let i = 0; i < 90; i++) {
    const x = rng.int(0, ROOM_W - 1);
    const y = rng.int(0, 190);
    if (g.get(x, y) === S[1]) continue;
    g.set(x, y, rng.chance(0.2) ? B[7]! : B[6]!);
    em[y * ROOM_W + x] = 1;
  }
  // the blood moon with its halo
  const { x: mx, y: my, r } = MOON;
  for (let y = my - r - 16; y <= my + r + 16; y++) {
    for (let x = mx - r - 16; x <= mx + r + 16; x++) {
      const d = Math.hypot(x + 0.5 - mx, y + 0.5 - my);
      if (d <= r) {
        const lx = (x - mx + (y - my)) / r;
        const crater = valueNoise2(x / 8, y / 8, 5) > 0.62;
        g.set(x, y, crater ? BL[4]! : ramp('blood', 6.2 - lx * 0.9 - (d / r) * 0.7 + (bayer4(x, y) - 0.5) * 0.6));
        em[y * ROOM_W + x] = 1;
      } else if (d < r + 3) {
        g.set(x, y, BL[2]!);
        em[y * ROOM_W + x] = 1;
      } else if (d < r + 16 && bayer4(x, y) < (1 - (d - r - 3) / 13) * 0.55) {
        g.set(x, y, BL[1]!);
        em[y * ROOM_W + x] = 1;
      }
    }
  }
  // far ridge with Gravenhold's lights far below on the left
  for (let x = 0; x < ROOM_W; x++) {
    const h = 232 - fbm2(x / 120, 1, 11, 3) * 34;
    for (let y = Math.round(h); y < ROOM_H; y++) {
      g.set(x, y, ramp('violet', 2 - (y - h) / 40 + (bayer4(x, y) - 0.5) * 0.5));
      em[y * ROOM_W + x] = 0;
    }
    g.set(x, Math.round(h), V[4]!);
    em[Math.round(h) * ROOM_W + x] = 1;
  }
  for (let i = 0; i < 26; i++) {
    const x = rng.int(20, 230);
    const y = rng.int(236, 252);
    g.set(x, y, G[5]!);
    em[y * ROOM_W + x] = 1;
  }
  // the village's tiny chapel spire
  g.fillPolygon([[120, 236], [124, 214], [128, 236]], () => S[1]!);
  // the Crimson Cathedral on its crag under the moon
  const cx = 470;
  for (let x = 360; x < 600; x++) {
    const top = 250 - Math.max(0, 60 - Math.abs(x - cx) * 0.55) - fbm2(x / 14, 2, 13) * 14;
    for (let y = Math.round(top); y < ROOM_H; y++) {
      g.set(x, y, S[1]!);
      em[y * ROOM_W + x] = 0;
    }
    g.set(x, Math.round(top), x < cx ? V[3]! : BL[2]!);
    em[Math.round(top) * ROOM_W + x] = 1;
  }
  const base = 196;
  g.fillRect(cx - 50, base - 40, 100, 44, S[0]!);
  const spires: [number, number, number][] = [
    [cx - 44, 70, 7],
    [cx - 24, 96, 9],
    [cx, 134, 12],
    [cx + 24, 100, 9],
    [cx + 44, 74, 7],
  ];
  for (const [sx, h, w] of spires) {
    const top = base - h;
    g.fillRect(sx - w / 2, top + 18, w, h - 18, S[0]!);
    g.fillPolygon(
      [
        [sx - w / 2 - 1, top + 19],
        [sx, top],
        [sx + w / 2 + 1, top + 19],
      ],
      () => S[0]!,
    );
    g.vline(Math.round(sx - w / 2 - 1), top + 19, base, V[2]!);
    g.set(sx, top - 1, V[3]!);
    // pinnacles
    for (const dx of [-w / 2 - 2, w / 2 + 2]) g.fillPolygon([[sx + dx - 2, top + 30], [sx + dx, top + 20], [sx + dx + 2, top + 30]], () => S[0]!);
  }
  // red windows: lancets in the towers, the great rose
  for (const [sx, h] of spires) {
    for (let y = base - h + 26; y < base - 10; y += 14) {
      g.vline(sx, y, y + 6, BL[5]!);
      em[y * ROOM_W + sx] = 1;
      for (let k = 1; k <= 6; k++) em[(y + k) * ROOM_W + sx] = 1;
    }
  }
  for (let y = base - 36; y <= base - 16; y++) {
    for (let x = cx - 10; x <= cx + 10; x++) {
      const d = Math.hypot(x - cx, y - (base - 26));
      if (d > 10) continue;
      const spoke = Math.abs(((Math.atan2(y - base + 26, x - cx) / (Math.PI / 4)) % 1 + 1) % 1 - 0.5) > 0.4;
      g.set(x, y, spoke ? S[0]! : d < 3 ? G[6]! : BL[5]!);
      if (!spoke) em[y * ROOM_W + x] = 1;
    }
  }
  // the graveyard hill in the middle ground: crosses, slabs, a dead tree, the Ossuary's gate glowing below
  for (let x = 0; x < ROOM_W; x++) {
    const top = 300 - Math.max(0, 70 - Math.abs(x - 250) * 0.4) + fbm2(x / 20, 3, 17) * 8;
    for (let y = Math.round(top); y < ROOM_H; y++) {
      g.set(x, y, ramp('stone', 2.4 - (y - top) / 60 + (bayer4(x, y) - 0.5) * 0.4));
      em[y * ROOM_W + x] = 0;
    }
    g.set(x, Math.round(top), x < 250 ? V[3]! : BL[2]!);
    em[Math.round(top) * ROOM_W + x] = 1;
  }
  for (let i = 0; i < 14; i++) {
    const x = 120 + i * 18 + rng.int(-4, 4);
    const top = 300 - Math.max(0, 70 - Math.abs(x - 250) * 0.4);
    if (i % 3 === 0) {
      g.vline(x, top - 14, top + 2, S[0]!);
      g.hline(x - 4, x + 4, top - 10, S[0]!);
    } else {
      g.fillRect(x - 3, top - 9, 7, 11, S[0]!);
      g.fillEllipse(x - 3, top - 12, 7, 6, S[0]!);
    }
    g.set(x - 1, top - 12, V[3]!);
  }
  // the dead tree
  const tx = 300;
  const ty = 236;
  g.fillRect(tx - 2, ty - 40, 5, 42, S[0]!);
  for (const [dx, dy, len] of [
    [-1, -1, 22],
    [1, -1.2, 26],
    [-1, -0.4, 16],
    [1, -0.3, 14],
  ] as const) {
    let x = tx;
    let y = ty - 26 - len * 0.4;
    for (let k = 0; k < len; k++) {
      g.set(Math.round(x), Math.round(y), S[0]!);
      x += dx * 0.9;
      y += dy * 0.6 + (k % 4 === 0 ? 0.3 : 0);
    }
  }
  // the Ossuary's gate in the hillside: a pointed doorway glowing ember-red
  const gx = 250;
  const gy = 262;
  for (let y = gy - 22; y < gy + 2; y++) {
    for (let x = gx - 12; x < gx + 12; x++) {
      const inside = y > gy - 12 || Math.hypot(x - gx, y - (gy - 12)) < 10;
      const frame = y > gy - 15 || Math.hypot(x - gx, y - (gy - 12)) < 13;
      if (inside && Math.abs(x - gx) < 10) {
        g.set(x, y, y > gy - 4 ? G[4]! : (x + y) % 4 === 0 ? G[3]! : BL[3]!);
        em[y * ROOM_W + x] = 1;
      } else if (frame) g.set(x, y, S[2]!);
    }
  }
  // the foreground rock the hunter stands on
  for (let x = 0; x < 260; x++) {
    const top = 316 + Math.round(Math.max(0, x - 120) * 0.35) - Math.round(fbm2(x / 16, 5, 19) * 10) - (x < 100 ? Math.round((100 - x) * 0.2) : 0);
    for (let y = top; y < ROOM_H; y++) {
      g.set(x, y, y === top ? V[2]! : INK);
      em[y * ROOM_W + x] = y === top ? 1 : 0;
    }
  }
  // the cathedral body and spires are silhouettes against the moon: keep them unlit
  for (let y = 40; y < 200; y++) for (let x = 410; x < 530; x++) if (g.get(x, y) === S[0]) em[y * ROOM_W + x] = 1;
  return { g, em };
}

let lmCache: LightMap | undefined;

/**
 * The title backdrop at time t (640×360, on the palette): the painted, animated key art of the v2 pack when the
 * player's art set is v2 and it is decoded (ADR 0036, v2/title.ts), else the procedural one.
 */
export function renderTitle(t = 0): PixelBuffer {
  return renderTitleV2(t)?.clone() ?? renderTitleLegacy(t);
}

/** The procedural title backdrop at time t (640×360, lit, palette-clamped). */
export function renderTitleLegacy(t = 0): PixelBuffer {
  staticArt ??= buildStatic();
  const g = staticArt.g.clone();
  const em = staticArt.em.slice();
  // drifting fog over the ridge and the hill
  const d = Math.floor(t * 0.007);
  for (let y = 200; y < ROOM_H; y++) {
    const band = Math.max(0, 1 - Math.abs(y - 244) / 22) + Math.max(0, 1 - Math.abs(y - 300) / 30) * 0.8;
    if (band <= 0.02) continue;
    for (let x = 0; x < ROOM_W; x++) {
      const n = fbm2((x + d) / 70, y / 12, 31, 3);
      const a = band * (n - 0.42) * 1.5;
      if (a > 0) {
        g.blend(x, y, S[8]!, Math.min(0.4, a));
        em[y * ROOM_W + x] = 0;
      }
    }
  }
  // the hunter: an ink silhouette on the rock, rimmed by the moon, his lantern lit
  const hero = renderHero('idle', t);
  const hx = 150 - HERO_SIZE.origin[0];
  const hy = 320 - HERO_SIZE.origin[1];
  for (let y = 0; y < hero.h; y++) {
    for (let x = 0; x < hero.w; x++) {
      const c = hero.data[y * hero.w + x]!;
      if (c >>> 24 === 0) continue;
      const lit = c === G[6] || c === G[7] || c === G[5];
      const px = hx + x;
      const py = hy + y;
      if (lit) {
        g.set(px, py, c);
        em[py * ROOM_W + px] = 1;
        continue;
      }
      const right = x + 1 >= hero.w || hero.data[y * hero.w + x + 1]! >>> 24 === 0;
      const top = y === 0 || hero.data[(y - 1) * hero.w + x]! >>> 24 === 0;
      g.set(px, py, right ? BL[3]! : top ? V[3]! : INK);
      if (right || top) em[py * ROOM_W + px] = 1;
      else em[py * ROOM_W + px] = 1;
    }
  }
  const lm = (lmCache ??= new LightMap(ROOM_W, ROOM_H, { ambient: [0.42, 0.36, 0.5], steps: 6, edge: 0.4, vignette: 0.45 }).setStatic([
    { x: MOON.x, y: MOON.y, radius: 420, color: [1.0, 0.5, 0.48], intensity: 0.5, squash: 1, falloff: 1.2 },
  ]));
  lm.render([{ x: 170, y: 290, radius: 70, color: LIGHT.lantern, intensity: 0.8, flicker: 0.1, seed: 2 }], t);
  lm.apply(g, em);
  // crows wheeling around the cathedral spires, ash drifting down
  const f = Math.floor(stepTime(t, 8) / 125);
  for (let i = 0; i < 7; i++) {
    const a = t / (2600 + i * 400) + i * 0.9;
    const x = Math.round(470 + Math.cos(a) * (60 + i * 9));
    const y = Math.round(70 + Math.sin(a) * (16 + i * 3) + i * 4);
    const w = [-2, 0, 1][(f + i) % 3]!;
    g.line(x - 4, y + w, x - 1, y, INK);
    g.line(x + 1, y, x + 4, y + w, INK);
    g.hline(x - 1, x + 1, y, INK);
  }
  for (let i = 0; i < 40; i++) {
    const sp = 0.01 + noise3(i, 0, 3) * 0.02;
    const x = Math.round((noise3(i, 1, 3) * ROOM_W + Math.sin(t / 1500 + i) * 12 + t * 0.004) % ROOM_W);
    const y = Math.round((noise3(i, 2, 3) * ROOM_H + t * sp) % ROOM_H);
    g.set(x, y, i % 3 ? S[6]! : B[5]!);
  }
  void osc;
  return quantize(g);
}

export function drawTitle(ctx: AnyCtx, t = 0): void {
  putBuffer(ctx, renderTitle(t));
}
