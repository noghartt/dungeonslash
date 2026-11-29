// Glyphs are built from tapered material cross-sections, NOT blurred ellipses. Broken outer
// facets stay dark even on emissive billboards: only their lips and hot cores give off light.
import { bayer4 } from '../../../pixel/dither';
import { PixelBuffer } from '../../../pixel/buffer';
import { PAL } from '../../../pixel/palette';
import { fbm2, hash3, prng } from '../../../pixel/prng';
import { aura } from './aura';
import { drawSkull } from '../../env/skull';
import { drawFlame } from '../../env/flame';
import { flameRibbon } from './ornaments';
import type { FpSprite } from '../../types';
import { EFFECTS, type EffectId } from './registry';

const TAU = 2 * Math.PI;
const C = 56;
type XY = [number, number];
export function paintEffect(id: EffectId, frame: number): FpSprite {
  const [gesture, mat] = EFFECTS[id],
    ramp = PAL[mat],
    rng = prng(id);
  const b = new PixelBuffer(C * 2, C * 2),
    p = frame / 15,
    wave = Math.sin(Math.PI * p),
    turn = p * TAU;
  const ink = ramp[0]!,
    dark = ramp[2]!,
    mid = ramp[4]!,
    lit = ramp[Math.min(6, ramp.length - 1)]!,
    hi = ramp[ramp.length - 1]!;
  const coord = (a: number, r: number, sy = 1): XY => [C + Math.cos(a) * r, C + Math.sin(a) * r * sy];
  const shard = (x: number, y: number, a: number, length: number, w: number, hot = false) => {
    const dx = Math.cos(a),
      dy = Math.sin(a),
      tip: XY = [x + dx * length, y + dy * length],
      tail: XY = [x - dx * w * 2, y - dy * w * 2];
    const left: XY = [x + dy * w, y - dx * w],
      right: XY = [x - dy * w, y + dx * w];
    b.fillPolygon([tail, left, tip, right], dark).fillPolygon([left, tip, [x, y], tail], mid);
    b.line(...left, ...tip, lit).line(x, y, ...tip, hot ? hi : mid);
  };
  const glint = (x: number, y: number, r: number) => {
    b.line(x - r, y, x + r, y, mid)
      .line(x, y - r * 1.7, x, y + r * 1.7, lit)
      .fillCircle(x, y, 1, hi);
  };
  const ring = (r: number, sy: number, teeth: number, ang = turn, cy = C) => {
    let prev: XY = [0, 0];
    for (let i = 0; i <= 96; i++) {
      const a = (i * TAU) / 96 + ang,
        k = r + (i % 8 === 0 ? 2 : 0),
        x = C + k * Math.cos(a),
        y = cy + k * Math.sin(a) * sy;
      if (i && i % 8 !== 1) b.line(...prev, x, y, Math.sin(a) < 0 ? mid : lit);
      if (i % Math.max(1, Math.round(96 / teeth)) === 0) shard(x, y, Math.atan2(Math.sin(a) * sy, Math.cos(a)), 5, 1.5);
      prev = [x, y];
    }
  };
  // A different debris field for every invocation, but stable trajectories across frames.
  const burst = (n: number, spread: number, axis: number, reach: number, fall: number) => {
    for (let i = 0; i < n; i++) {
      const a = axis + rng.jitter(spread),
        u = (p + rng.next() * 0.7) % 1,
        r = u * rng.range(14, reach),
        x = C + Math.cos(a) * r,
        y = C + Math.sin(a) * r + fall * u * u;
      shard(x, y, a, rng.range(2, 11) * (1 - u * 0.55), rng.range(0.6, 2.6), i % 8 === 0);
    }
  };
  const ribs = (x: number, y: number, k: number) => {
    b.capsule(x, y, x, y + 21 * k, k, 0.8 * k, () => PAL.bone[3]!);
    for (let i = 0; i < 5; i++)
      for (const side of [-1, 1]) {
        const w = (9 - i * 0.7) * k,
          yy = y + i * 3 * k;
        b.polyline(
          [
            [x, yy],
            [x + side * w * 0.65, yy - 2 * k],
            [x + side * w, yy],
            [x + side * w * 0.85, yy + 4 * k],
            [x + side * 3 * k, yy + 5 * k],
          ],
          PAL.bone[4 + (i % 2)]!,
        );
      }
  };
  switch (gesture) {
    case 'pyre':
    case 'comets': {
      // A body catching fire: tongues licking up from where the fire took (style rules v2 #17), tall thin ribbons
      // that taper and lean — never teardrop balloons, which hide the figure they burn on once magnified.
      if (gesture === 'pyre')
        for (let i = 0; i < 17; i++) {
          const x = C + rng.jitter(24),
            y = C + 19 + rng.jitter(8),
            tall = rng.range(15, 40) * (0.55 + wave * 0.45),
            wide = rng.range(1.5, 2.9);
          flameRibbon(b, x, y, tall, wide, turn * 2 + i * 1.9);
        }
      for (let i = 0; i < (gesture === 'pyre' ? 0 : 3); i++) {
        const x = C + (i - 1) * 22 + Math.sin(turn + i) * 3,
          y = C + 13 - i * 10;
        const size = 16;
        drawFlame(b, Math.round(x), Math.round(y), size, frame * 85, 71 + i);
        if (gesture === 'comets') {
          b.capsule(x + 4, y - 7, x - 3, y + 3, 1.4, 3.5, (s) => (s > 0.22 ? PAL.gold[7]! : PAL.gold[5]!));
          for (let k = 0; k < 8; k++) {
            const v = (p + k / 8) % 1;
            b.fillCircle(x + v * 13, y - v * 21, 1.6 - v, PAL.gold[3 + (k % 3)]!);
          }
        }
      }
      burst(23, 0.72, -1.57, 47, 0);
      break;
    }
    case 'lance': {
      // Braided rivulets twist into a needle. Some peel from the wake as heavy drops.
      for (let j = 0; j < 5; j++) {
        let x = 19,
          y = 82;
        for (let i = 1; i < 30; i++) {
          const v = i / 29,
            nx = 19 + v * 79,
            ny = 82 - 55 * v + Math.sin(v * 15 + turn + j) * 6 * (1 - v);
          b.capsule(x, y, nx, ny, (1 - v) * 2 + 0.35, (1 - v) * 2 + 0.25, (s) => (s > 0.7 ? lit : s > -0.3 ? mid : dark));
          x = nx;
          y = ny;
        }
      }
      for (let j = 0; j < 19; j++) {
        const x = rng.range(20, 64),
          y = 79 - (x - 20) * 0.66 + rng.range(2, 15);
        b.fillCircle(x, y, 1.5, mid).plot(Math.round(x) - 1, Math.round(y) - 1, hi);
      }
      break;
    }
    case 'shrapnel': {
      for (let j = 0; j < 31; j++) {
        const a = rng.range(0, TAU),
          v = rng.next(),
          d = (0.16 + 0.84 * p) * rng.range(15, 53),
          x = C + Math.cos(a) * d,
          y = C + Math.sin(a) * d + 10 * p * p;
        if (j % 5 === 0) {
          const s = rng.range(3, 8);
          b.capsule(x, y, x + s, y - 3, 2, 1.2, (n) => (n > 0.45 ? PAL.bone[6]! : PAL.bone[3]!)).fillCircle(
            x + s,
            y - 3,
            2,
            PAL.bone[4]!,
          );
        } else
          b.capsule(x, y, x - 3 * Math.cos(a), y - 3 * Math.sin(a), 1, 2 + v * 2, (s) =>
            s > 0.65 ? PAL.blood[6]! : s > 0 ? PAL.blood[4]! : PAL.blood[2]!,
          );
      }
      break;
    }
    case 'crystal':
    case 'hoarfrost': {
      const fan = gesture === 'hoarfrost';
      for (let i = 0; i < 12; i++) {
        const a = fan ? -1.57 + rng.jitter(1.1) : -0.65 + rng.jitter(0.25),
          d = rng.jitter(19),
          x = fan ? C + rng.jitter(36) : C + Math.cos(a) * d + rng.jitter(9),
          y = fan ? C + 21 + rng.jitter(6) : C + Math.sin(a) * d + rng.jitter(9);
        shard(x, y, a, rng.range(12, 32) * (0.65 + 0.35 * wave), rng.range(2, 6), i % 4 === 0);
      }
      burst(21, fan ? 1.1 : 2.9, fan ? -1.57 : 2.5, 47, 5);
      break;
    }
    case 'bolt': {
      for (let j = 0; j < 3; j++) {
        let x = C + j * 8 - 9,
          y = 13;
        for (let i = 0; i < 8; i++) {
          const nx = C + (j - 1) * 9 + rng.jitter(11) + 4 * Math.sin(i + frame * 0.8),
            ny = y + 9;
          b.capsule(x, y, nx, ny, j === 1 ? 2 : 1, 0.8, () => lit).line(x, y, nx, ny, j === 1 ? PAL.steel[8]! : mid);
          const side = i % 2 ? 1 : -1;
          b.polyline(
            [
              [nx, ny],
              [nx + side * 9, ny - 2],
              [nx + side * 7, ny + 4],
              [nx + side * 18, ny + 7],
            ],
            mid,
          );
          x = nx;
          y = ny;
        }
      }
      break;
    }
    case 'sun':
    case 'seal':
    case 'ward':
    case 'pact': {
      const ground = gesture === 'seal' || gesture === 'ward',
        sy = ground ? 0.32 : 1,
        r = 19 + wave * 11,
        cy = ground ? 75 : C;
      ring(r, sy, 12, turn * 0.15, cy);
      ring(r + 4, sy, 8, -turn * 0.2, cy);
      for (let i = 0; i < 12; i++) {
        const a = (i * TAU) / 12,
          x = C + r * Math.cos(a),
          y = cy + r * sy * Math.sin(a);
        if (ground) {
          shard(x, y, -1.57, 8 + Math.abs(Math.sin(i * 3.3 + turn)) * 23, 1.3, true);
          continue;
        }
        shard(x, y, a, i % 3 === 0 ? 16 : 7, 2, true);
        const [xx, yy] = coord(a + Math.PI * 0.68, r * 0.79);
        b.line(x, y, xx, yy, dark);
      }
      if (gesture === 'ward') {
        // An open rib-vault joins the quatrefoil over the sheltered body.
        for (const side of [-1, 1])
          for (let j = 0; j < 3; j++) {
            const pts: XY[] = [];
            for (let i = 0; i <= 18; i++) {
              const v = i / 18;
              pts.push([C + side * r * (1 - v * v) * (1 - j * 0.27), cy - 55 * v]);
            }
            b.polyline(pts, j === 0 ? lit : dark);
          }
        glint(C, cy - 55, 4);
      }
      if (gesture === 'pact') shard(C, C, 1.57, 19, 7, true);
      else if (!ground) {
        for (let i = 0; i < 5; i++) {
          const x = C + (i - 2) * 7,
            h = 14 + (i % 3) * 8 + wave * 4;
          shard(x, C + 6, -1.57, h, 1.1, true);
        }
        b.fillCircle(C, C, 11, mid)
          .fillCircle(C, C - 1, 8, lit)
          .fillCircle(C - 1, C - 1, 5, hi);
        glint(C - 2, C - 2, 6);
      } else
        for (let i = 0; i < 4; i++) {
          const a = (i * TAU) / 4 + 0.3;
          b.line(
            C + r * Math.cos(a),
            cy + r * sy * Math.sin(a),
            C + r * Math.cos(a + Math.PI / 2),
            cy + r * sy * Math.sin(a + Math.PI / 2),
            mid,
          );
        }
      break;
    }
    case 'eye':
    case 'iris':
    case 'vortex': {
      for (let j = 0; j < 7; j++) {
        let last: XY = coord((j * TAU) / 7, 11, 0.65);
        for (let k = 1; k < 24; k++) {
          const a = (j * TAU) / 7 + k * 0.058 + turn * 0.36,
            r = 12 + k * 1.15,
            xy = coord(a, r, 0.78);
          b.line(...last, ...xy, k % 8 === 1 ? lit : mid);
          if (k % 5 === 0) shard(...xy, a - 0.7, 6, 1.7);
          last = xy;
        }
      }
      if (gesture === 'vortex') {
        for (let i = 0; i < 4; i++) {
          const [x, y] = coord((i * TAU) / 4 + turn * 0.4, 23, 0.8);
          b.fillEllipse(x - 5, y - 2, 10, 5, lit).vline(Math.round(x), Math.round(y - 2), Math.round(y + 2), ink);
        }
        b.fillEllipse(C - 14, C - 10, 28, 20, ink).strokeEllipse(C - 14, C - 10, 28, 20, dark);
        break;
      }
      const h = gesture === 'iris' ? 10 : 6 + wave * 5;
      b.fillPolygon(
        [
          [C - 20, C],
          [C - 8, C - h],
          [C + 6, C - h],
          [C + 21, C],
          [C + 6, C + h],
          [C - 6, C + h],
        ],
        mid,
      );
      b.fillEllipse(C - 10, C - h, 20, h * 2, lit)
        .fillEllipse(C - 4, C - h, 8, h * 2, ink)
        .fillCircle(C - 5, C - 4, 1, PAL.bone[7]!);
      break;
    }
    case 'rain':
    case 'cut':
    case 'puncture':
    case 'crush':
    case 'sparks':
    case 'splash': {
      if (gesture === 'rain')
        for (let i = 0; i < 43; i++) {
          const x = C + rng.jitter(41),
            y = 12 + ((p + rng.next()) % 1) * 81;
          b.capsule(x - 2, y - 9, x, y, 0.4, 1.8, (s) => (s > 0.5 ? lit : mid));
          if (i % 4 === 0) b.plot(Math.round(x) - 1, Math.round(y) - 1, hi);
          if (id === 'hemoplague' && i % 5 === 0) b.fillCircle(x + 2, y + 3, 2, PAL.sick[4]!);
        }
      else {
        const a = gesture === 'cut' ? -0.63 : gesture === 'puncture' ? -0.15 : -1.57;
        if (mat === 'blood' || gesture === 'splash') {
          // Gravity acts on each jet, not on a star-shaped decal. Broad meniscus near
          // the wound separates into beads; only the upper lip catches a wet glint.
          // (Style rules v2 #15: a drop in flight is stretched along its way, never a ball; the spray is thick at
          // the wound and thins outward. The sprite is seen magnified two to three times on a near enemy, so a jet
          // is a hair here — about a pixel wide at its root, half that at its tip — and most jets are short.)
          const jets = gesture === 'splash' ? 14 : 26;
          for (let j = 0; j < jets; j++) {
            const far = j % 3 === 0;
            const ray = a + rng.jitter(gesture === 'splash' ? 2 : gesture === 'cut' ? 0.99 : 0.53),
              speed = far ? rng.range(34, 60) : rng.range(12, 30),
              u = (p * 0.8 + rng.next() * 0.65) % 1;
            let last: XY = [C, C];
            let before: XY = last;
            for (let k = 0; k < 7; k++) {
              const v = (u * (k + 1)) / 7,
                xy: XY = [C + Math.cos(ray) * v * speed, C + Math.sin(ray) * v * speed + 19 * v * v];
              // the jet breaks into beads on its way: every other stretch of it is air
              if (k < 3 || k === 5)
                b.capsule(...last, ...xy, Math.max(0.35, 1.05 - k * 0.14), Math.max(0.3, 0.9 - k * 0.12), (s) => (s > 0.64 ? lit : s > -0.25 ? mid : dark));
              before = last;
              last = xy;
            }
            // the leading drop: a short streak along its flight with a wet point at its head
            const dx = last[0] - before[0],
              dy = last[1] - before[1],
              len = Math.hypot(dx, dy) || 1,
              reach = far ? 3.2 : 2;
            b.capsule(last[0] - (dx / len) * reach, last[1] - (dy / len) * reach, ...last, 0.3, far ? 0.75 : 0.55, (s) => (s > 0.3 ? lit : mid));
            if (j % 4 === 0) b.plot(Math.round(last[0]), Math.round(last[1]), hi);
          }
        } else if (id === 'kick' || id === 'shoulder_charge') {
          const dir = id === 'kick' ? -1.17 : -0.24;
          burst(id === 'kick' ? 27 : 40, 0.55, dir, 48, 15);
          for (let i = 0; i < 9; i++) {
            const v = i / 9;
            b.polyline(
              [
                [C - 15 + v * 26, C + 17],
                [C - 11 + v * 25, C + 10],
                [C - 9 + v * 21, C + 3],
              ],
              i % 3 ? dark : mid,
            );
          }
        } else if (id === 'punch') {
          burst(14, 0.64, -0.25, 19, 5);
          for (let i = 0; i < 4; i++) b.fillCircle(C - 7 + i * 4, C - 2 - (i % 2), 2, PAL.blood[i % 2 ? 4 : 6]!);
        } else if (id === 'headbutt') {
          ring(7 + 19 * p, 0.72, 6);
          ring(5 + 13 * p, 0.71, 4);
          for (let i = 0; i < 6; i++) {
            const [x, y] = coord(i * 0.83 + 1.5, 12 + p * 20);
            b.capsule(x, y, x + 1, y + 4, 1.8, 0.4, (s) => (s > 0.4 ? PAL.bone[6]! : PAL.bone[3]!));
          }
        } else burst(gesture === 'sparks' ? 54 : 39, 2.65, a, 48, 17);
        if (gesture === 'cut' && frame < 4) {
          // The cut itself: a hairline of light along the wound for the first cels, tapering to both ends. Not a
          // second blade — in first person the swing is the hero's own smear, and a white crescent at the wound
          // read as a stray weapon beside it.
          const glint = (s: number) => (s > 0.1 ? PAL.bone[7]! : PAL.steel[6]!);
          const k = 1 - frame * 0.22;
          b.capsule(C - 19 * k, C + 14 * k, C, C - 2, 0.3, 1.1, glint).capsule(C, C - 2, C + 21 * k, C - 17 * k, 1.1, 0.3, glint);
        } else if (gesture === 'puncture') {
          shard(C - 3, C + 1, -0.22, 17, 1.4);
          b.line(C - 7, C + 2, C + 9, C - 2, PAL.steel[7]!);
        } else if (gesture === 'crush' && !['kick', 'punch', 'headbutt', 'shoulder_charge'].includes(id)) {
          ring(5 + 18 * p, 0.52, 6);
          burst(9, 1.2, -1.57, 21, 3);
          if (frame < 7) glint(C, C, 6);
        } else if (gesture === 'splash') {
          for (let j = 0; j < 5; j++) {
            const a = rng.range(0, TAU),
              [x, y] = coord(a, 8 + 21 * p);
            b.polyline(
              [
                [x, y],
                [x + 4, y - 3],
                [x + 2, y + 4],
                [x, y],
              ],
              PAL.teal[7]!,
            );
          }
        } else if (gesture === 'sparks') glint(C, C, 10);
      }
      break;
    }
    case 'suture': {
      const gap = (1 - p) * 5;
      b.fillPolygon(
        [
          [36, 75],
          [52 - gap, 54],
          [64, 46],
          [76, 33],
          [60 + gap, 57],
        ],
        PAL.teal[2]!,
      );
      for (let i = 0; i < 9; i++) {
        const x = 38 + i * 4.3,
          y = 73 - i * 4.4;
        b.polyline(
          [
            [x - 4, y - 2],
            [x - 2, y - 3],
            [x + 3, y + 2],
            [x + 5, y],
          ],
          i / 9 < p ? lit : dark,
        );
      }
      ring(23, 0.19, 5, turn * 0.2, 77 - 40 * p);
      for (let i = 0; i < 17; i++) glint(C + rng.jitter(27), 83 - ((p + rng.next()) % 1) * 62, rng.range(0.5, 2));
      break;
    }
    case 'echo':
    case 'cinders': {
      for (let j = 0; j < 3; j++) {
        const x = 36 + j * 12,
          y = 39 - j * 2;
        const outline: XY[] = [
          [x - 11, y + 36],
          [x - 9, y + 16],
          [x - 4, y + 10],
          [x - 5, y + 3],
          [x + 1, y - 6],
          [x + 8, y],
          [x + 7, y + 9],
          [x + 15, y + 16],
          [x + 19, y + 36],
        ];
        for (let k = 1; k < outline.length; k++) {
          const [x0, y0] = outline[k - 1]!,
            [x1, y1] = outline[k]!;
          b.line(x0, y0, x1, y1, (xx, yy) =>
            hash3(xx, yy, 11) % 19 > frame * (gesture === 'cinders' ? 1 : 0.45) ? (j === 2 ? lit : dark) : 0,
          );
        }
      }
      burst(30, 1, gesture === 'echo' ? 3.05 : -1.57, 46, 0);
      break;
    }
    case 'ossify': {
      const y = 39 - 7 * p;
      drawSkull(b, C - 9, Math.round(y), 18, { jaw: true, seed: 17 });
      ribs(C, y + 20, 1.1);
      ring(22, 0.25, 8, turn * 0.2, 82);
      break;
    }
    case 'buckler': {
      b.fillPolygon(
        [
          [25, 76],
          [38, 53],
          [57, 38],
          [79, 28],
          [94, 25],
          [76, 32],
          [56, 43],
          [41, 56],
        ],
        mid,
      ).polyline(
        [
          [25, 76],
          [38, 53],
          [57, 38],
          [79, 28],
          [94, 25],
        ],
        hi,
      );
      burst(34, 0.94, -2.1, 46, 14);
      glint(C, 48, 7);
      break;
    }
    case 'cloud': {
      for (let i = 0; i < 31; i++) {
        const x = C + rng.jitter(33) + Math.sin(turn + i) * 4,
          y = C + rng.jitter(15) + Math.cos(turn + i) * 3,
          r = rng.range(4, 10);
        b.fillCircle(x, y, r, dark).fillEllipse(x - r * 0.8, y - r, r * 1.4, r * 0.9, mid);
        if (i % 6 === 0) b.strokeEllipse(x - 2, y - 3, 4, 4, lit);
      }
      b.map((c, x, y) => {
        if (!c) return 0;
        const n = fbm2((x + frame * 0.7) / 8, y / 7, 213, 3);
        return n < 0.32 ? 0 : ramp[Math.min(6, (c === mid ? 2 : 1) + Math.floor(n * 4))]!;
      });
      drawSkull(b, C - 6, C - 7, 12, { shift: -3, seed: 9 });
      break;
    }
    case 'orbit': {
      aura(b, id, frame);
      break;
    }
  }
  // Embers and magic stay vivid in fog. Bone debris and blood retain their local modelling.
  // A thin coloured corona at hot tips, never a blurred rectangle around the sprite. Deduplicate
  // contours via the source mask; Bayer only at the outer transition, not on moving interiors.
  if (['sun', 'bolt', 'sparks', 'pyre', 'comets', 'crystal', 'suture', 'iris'].includes(gesture)) {
    const hot = Uint8Array.from(b.data, (c) => +(c === hi || c === PAL.steel[8]));
    const w = b.w;
    for (let y = 2; y < b.h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        if (b.data[i]) continue;
        if (hot[i - 1] || hot[i + 1] || hot[i - w] || hot[i + w]) b.data[i] = mid;
        else if ((hot[i - 2] || hot[i + 2] || hot[i - 2 * w] || hot[i + 2 * w]) && bayer4(x, y) < 0.5) b.data[i] = dark;
      }
  }
  const emissive = Uint8Array.from(b.data, (c) => +(c !== 0 && c !== ink && c !== dark));
  return { buf: b, ox: C, oy: C, pxPerUnit: 126, emissive };
}
