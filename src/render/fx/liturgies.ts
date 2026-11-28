import { PixelBuffer } from '../pixel/buffer';
import { ramp } from '../pixel/palette';
import { noise3 } from '../pixel/prng';
import { arc, blade, clamp, cos, lightning, mix, path, seal, sin, socket, stripe, TAU, tongue, wisp } from './etch';
import { target, type Sequence } from './sequence-types';
import { elements, spells } from './spells';
import type { SpellId } from '../../data/ids';
const R = ramp,
  bump = (u: number) => sin(Math.PI * clamp(u));
function drawBones(g: PixelBuffer, x: number, floor: number, u: number) {
  // The ossuary's splinters drag in first, then hang together on a cord of teal witch-fire.
  const skullY = floor - 64 * u;
  const bones: readonly [number, number, number, number][] = [
    [-5, -3, -7, -17],
    [5, -3, 7, -17],
    [-7, -17, -5, -32],
    [7, -17, 5, -32],
    [-5, -32, 5, -32],
    [0, -34, 0, -53],
    [-2, -52, -11, -49],
    [2, -52, 11, -49],
    [-11, -49, -16, -37],
    [11, -49, 16, -37],
    [-16, -37, -12, -25],
    [16, -37, 20, -27],
  ];
  for (let i = 0; i < bones.length; i++) {
    const [a, b, c, d] = bones[i]!,
      k = clamp(u * 1.8 - i * 0.055),
      start = (i % 2 ? 1 : -1) * (28 + i * 3);
    const xx = x + mix(start, a, k),
      yy = floor + mix(i % 4, b, k),
      ex = x + mix(start + 9, c, k),
      ey = floor + mix((i % 4) - 1, d, k);
    g.line(xx, yy + 1, ex, ey + 1, R('bone', 2)).line(xx, yy, ex, ey, R('bone', 5));
    g.set(ex, ey - 1, R('bone', 7));
  }
  for (let i = 0; i < 5; i++) arc(g, x, floor - (50 - i * 3) * u, 8 * u, 3, 0.1, Math.PI - 0.1, R('bone', 5));
  const sx = x - (1 - u) * 39;
  g.fillEllipse(sx - 5, skullY - 4, 11, 9, R('bone', 3));
  g.fillEllipse(sx - 4, skullY - 4, 8, 6, R('bone', 6));
  g.fillRect(sx - 3, skullY, 2, 2, R('teal', 6));
  g.fillRect(sx + 2, skullY, 2, 2, R('stone', 0));
  g.hline(sx - 2, sx + 2, skullY + 4, R('bone', 6));
}

/** Back pass: effects that actors must occlude. Boss-sized eyes and the chapels of light
 * are part of the room, not badges pinned to a combatant's forehead. */
export function liturgyBack(g: PixelBuffer, id: SpellId, s: Sequence) {
  const u = s.age / s.duration,
    t = s.age * 0.009,
    k = bump((u - 0.08) / 0.92),
    { x, y, feet, sx, sy, dir } = s;
  if (k <= 0) return;
  switch (id) {
    case 'pyre': {
      const power = bump((u - 0.22) / 0.78);
      for (let i = 0; i < 7; i++) {
        const xx = x + (i - 3) * 7;
        wisp(g, xx, feet - 41 - power * 56, 9 + power * 10, 10 + power * 8, 'stone', 0.22 * power, i);
        if (power > 0.01)
          tongue(g, xx, feet - 1, 6 + (i % 3), power * (74 + 37 * cos((i - 3) * 0.67) + 13 * sin(t + i)), t + i);
      }
      break;
    }
    case 'grave_chill':
    case 'hemoplague': {
      const rot = id === 'grave_chill' ? 'teal' : s.gory ? 'blood' : 'sick',
        cold = id === 'grave_chill';
      const reach = clamp((u - 0.12) * 2.2);
      for (let i = 0; i < 12; i++) {
        const a = i / 11,
          aim = target(s, Math.min(s.aims.length - 1, Math.floor(a * s.aims.length)));
        const end = target(s, s.aims.length - 1),
          xx = mix(sx, end.x + dir * 21, a * reach),
          h = cold ? 7 + 5 * sin(a * 5 + t * 0.25) : 9 + 10 * sin(a * 5) ** 2;
        wisp(g, xx, aim.feet - 5 - (i % 3) * 5, h * 2, h, rot, (cold ? 0.38 : 0.55) * k, i + s.seed);
      }
      break;
    }
    case 'lux_benedicta': {
      for (const [i, a] of s.aims.entries()) {
        stripe(g, a.x - 52, 16, a.x, a.feet, 19 + (i % 2) * 4, 'bone', k * 0.7);
        stripe(g, a.x - 62, 16, a.x - 9, a.feet, 2, 'gold', k * 0.8);
        arc(g, a.x, a.feet, 21, 5, 0, TAU, R('gold', 3));
      }
      break;
    }
    case 'consecrate': {
      const end = target(s, s.aims.length - 1),
        cx = (end.x + x) / 2,
        w = (30 + Math.abs(end.x - x) / 2) * clamp(u * 3.8);
      seal(g, cx, feet, w, Math.min(14, w * 0.19), 'gold', u * Math.PI, 12);
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        let px = cx + cos(a) * w,
          py = feet + sin(a) * 11;
        tongue(g, px, py, 2, (5 + (i % 3) * 3) * k, t + i);
      }
      break;
    }
    case 'eldritch_gaze': {
      const xx = x - 9,
        yy = Math.max(61, y - 78),
        open = bump((u - 0.08) / 0.92);
      const w = 56 * clamp(u * 4);
      socket(g, xx, yy, w, 16 * open, 'violet', sin(t * 0.18) * 5);
      for (let i = 0; i < 17; i++) {
        const a = (i / 16) * Math.PI,
          dx = cos(a) * w,
          dy = -sin(a) * 18 * open;
        const xx2 = xx + dx * 1.18,
          yy2 = yy + dy - 5 - 7 * sin(i * 1.71) ** 2;
        path(
          g,
          [
            [xx + dx, yy + dy],
            [xx2, yy2],
            [xx2 + dx * 0.09, yy2 - 3],
          ],
          R('violet', i % 2 ? 3 : 5),
        );
      }
      for (let j = 0; j < 3; j++)
        arc(g, xx, yy, w * (1 + j * 0.13), open * (21 + j * 6), 0.2, Math.PI - 0.2, R('violet', 3 - j * 0.5));
      break;
    }
    case 'whispers_of_the_void': {
      for (const [j, v] of s.aims.entries())
        for (let i = 0; i < 3; i++) {
          const xx = v.x + (i - 1) * 22,
            yy = v.y - 22 - (i % 2) * 22,
            opening = bump((u - 0.1 - 0.045 * i) / (0.87 - 0.04 * i));
          if (!opening) continue;
          let px = v.x,
            py = v.feet + 2;
          for (let q = 1; q <= 12; q++) {
            const k = q / 12,
              an = (i - 1) * 2;
            const nx = mix(v.x, xx, k) + sin(k * 10 + t + an) * 7 * k,
              ny = mix(v.feet, yy, k);
            g.line(px, py, nx, ny, R('violet', 2)).line(px + 1, py, nx + 1, ny, R('violet', 4));
            px = nx;
            py = ny;
          }
          socket(g, xx, yy, (8 + i * 2) * opening, 4 * opening, 'violet', 0, true);
          g.set(xx + i, yy + 6, R('blood', 4 + (j % 2)));
        }
      break;
    }
    case 'bone_thrall': {
      const k = clamp((u - 0.11) / 0.71),
        xx = s.summonX ?? sx + dir * 48;
      seal(g, xx, feet, 27, 6, 'teal', t * 0.05, 6);
      drawBones(g, xx, feet, k);
      break;
    }
    case 'sanctuary': {
      const xx = x,
        yy = feet - 2,
        p = clamp((u - 0.09) * 3.6),
        hh = (83 + sin(t * 0.35) * 2) * p,
        w = 39 * p;
      arc(g, xx, yy, w, hh, Math.PI, TAU, R('bone', 4));
      arc(g, xx, yy, w + 2, hh + 2, Math.PI, TAU, R('teal', 3));
      for (let i = -2; i <= 2; i++) {
        let xx2 = xx + i * w * 0.48;
        path(
          g,
          [
            [xx2, yy],
            [mix(xx2, xx, 0.08), yy - hh * 0.52],
            [mix(xx2, xx, 0.35), yy - hh * 0.82],
            [xx, yy - hh],
          ],
          R('bone', 4 + (Math.abs(i) % 2)),
        );
      }
      seal(g, xx, feet, w, 6, 'teal', 0.8, 6);
      break;
    }
    case 'umbral_step': {
      const src = s.actorImage;
      if (src) {
        const leap = dir * sin(Math.PI * u) * 23;
        g.blitDithered(src.buf, Math.round(x - src.pivot[0] - leap), Math.round(feet - src.pivot[1]), 0.4 * k, {
          map: () => R('violet', 3),
        });
      }
      for (let i = 0; i < 7; i++) {
        const a = i / 6;
        wisp(g, x - dir * 21 * a, feet - 8 - a * 51, 6 + a * 3, 7, 'violet', k * 0.27, i);
      }
      break;
    }
    default:
      break;
  }
}

export function liturgyGlow(g: PixelBuffer, id: SpellId, s: Sequence) {
  const { sx, sy, x, y, feet, dir } = s,
    u = s.age / s.duration,
    t = s.age * 0.008,
    k = bump(u),
    school = spells[id][0],
    n = elements[school][0],
    blood = s.gory ? 'blood' : 'rust';
  if (u < 0.32) {
    const p = bump(u / 0.32),
      r = 4 + p * 8;
    arc(g, sx, sy, r, r * 1.25, t, t + Math.PI * 1.45, R(n, 5));
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 - t;
      g.line(sx + cos(a) * r, sy + sin(a) * r, sx + cos(a) * (r + 4), sy + sin(a) * (r + 4), R(n, 7));
    }
  }
  switch (id) {
    case 'ember_volley':
      for (let i = 0; i < 5; i++) {
        const v = target(s, i),
          p = clamp((u - 0.05 - i * 0.078) / 0.46);
        if (!p) continue;
        if (p < 1) {
          let px = sx,
            py = sy;
          for (let j = 0; j < 9; j++) {
            const vj = Math.max(0, p - (8 - j) * 0.019),
              xx = mix(sx, v.x, vj),
              yy = mix(sy, v.y, vj) - sin(vj * Math.PI) * (36 + i * 8);
            if (j) {
              g.line(px, py + 1, xx, yy + 1, R('rust', 2 + j * 0.46));
              g.line(px, py, xx, yy, R('gold', 2 + j * 0.5));
              if (j > 4) g.line(px, py - 1, xx, yy - 1, R('gold', 4 + j * 0.22));
            }
            if (j % 3 === 0) g.set(xx - i, yy - 2, R('rust', 6));
            px = xx;
            py = yy;
          }
          // Bright almond core squeezed out of a charred shard, with two wind-torn fins.
          g.fillPolygon(
            [
              [px + dir * 6, py],
              [px + dir, py - 5],
              [px - dir * 8, py - 2],
              [px - dir * 12, py - 5],
              [px - dir * 8, py + 2],
              [px - dir * 2, py + 4],
            ],
            R('rust', 5),
          );
          g.fillEllipse(px - 5, py - 4, 10, 8, R('gold', 5));
          g.fillEllipse(px - 3, py - 2, 6, 4, R('gold', 7));
          g.set(px + dir * 4, py - 1, R('bone', 7));
        } else {
          const heat = 1 - clamp((u - 0.51 - i * 0.078) / 0.36);
          for (let j = 0; j < 6; j++) {
            let a = j * 2.4;
            g.set(
              v.x + cos(a) * (13 + 10 * (1 - heat)),
              v.y + sin(a) * 12 - (1 - heat) * 16,
              R('gold', 3 + heat * 3),
            );
          }
        }
      }
      break;
    case 'pyre': {
      const power = bump((u - 0.18) / 0.82);
      for (let i = 0; i < 5; i++) {
        const side = i % 2 ? -1 : 1,
          xx = x + side * (14 + i * 2);
        tongue(g, xx, feet - 5 - i * 2, 3 + power * 3, power * (20 + i * 7), t + i * 1.3);
      }
      for (let i = 0; i < 35; i++) {
        const a = noise3(i, 0, s.seed),
          p = (a + u * (0.8 + (i % 3) * 0.2)) % 1;
        let xx = x + (noise3(i, 2, s.seed) - 0.5) * 44 + sin(p * 8 + i) * p * 12,
          yy = feet - p * (45 + 80 * power);
        g.line(xx, yy, xx + 1, yy - 2, R('gold', 2 + 4 * (1 - p) * power));
      }
      break;
    }
    case 'rime_shard': {
      const p = clamp((u - 0.12) / 0.4),
        xx = mix(sx, x, p),
        yy = mix(sy, y, p);
      if (p < 1) {
        const w = 7 * bump(u / 0.56) + 2;
        g.fillPolygon(
          [
            [xx + dir * 23, yy - 2],
            [xx - dir * 9, yy - w],
            [xx - dir * 23, yy + 1],
            [xx - dir * 10, yy + w],
          ],
          R('teal', 4),
        );
        g.fillPolygon(
          [
            [xx + dir * 23, yy - 2],
            [xx - dir * 10, yy - w],
            [xx - dir * 21, yy],
          ],
          R('teal', 7),
        );
        g.line(xx - dir * 30, yy + 3, xx - dir * 9, yy, R('teal', 5));
      } else {
        const v = (u - 0.52) / 0.48;
        for (let i = 0; i < 16; i++) {
          const a = i * 2.4,
            dx = cos(a),
            dy = sin(a),
            xx = x + dx * (8 + v * 34),
            yy = y + dy * v * 28 + v * v * 15;
          g.fillPolygon(
            [
              [xx, yy],
              [xx - dy * 2, yy + dx * 2],
              [xx + dx * (10 - v * 7), yy + dy * (10 - v * 7)],
            ],
            R('teal', 4 + (i % 3)),
          );
        }
        for (let j = -1; j <= 1; j += 2) {
          let px = x,
            py = feet;
          for (let i = 1; i < 12 * v; i++) {
            let xx = x + j * i * 4,
              yy = feet + sin(i * 2) * 3;
            g.line(px, py, xx, yy, R('teal', 5));
            g.line(xx, yy, xx + j * 4, yy - 3, R('teal', 6));
            px = xx;
            py = yy;
          }
        }
      }
      break;
    }
    case 'grave_chill':
      // A second low pass in front of the toes. Soft volume, not an additive flat tint:
      // the cold wave layers silver edges over blue-grey hollows in the floor.
      {
        const reach = clamp((u - 0.1) * 2),
          end = target(s, s.aims.length - 1);
        for (let i = 0; i < 16; i++) {
          const a = i / 15,
            cx = mix(sx, end.x + 18 * dir, a * reach),
            cy = feet + 4 - 4 * sin(a * 11 + t * 0.2);
          wisp(g, cx, cy, 22 + 7 * sin(i * 3), 6 + 3 * sin(i), 'teal', k * 0.53, i + 5);
          if (i % 2 === 0) wisp(g, cx + 4, cy - 3, 12, 2.7, 'bone', k * 0.19, i);
        }
      }
      for (const [i, v] of s.aims.entries()) {
        const cy = v.y - 21;
        for (let j = 0; j < 8; j++) {
          const p = (j / 8 + u) % 1;
          let xx = v.x - dir * (8 + p * 24),
            yy = cy + 2 - 7 * sin(p * Math.PI) + sin(i + j) * 1.5;
          wisp(g, xx, yy, 4 + p * 5, 1.1 + p * 2, 'teal', k * (1 - p) * 0.35, i + j);
          if (j % 4 === 0) g.set(xx, yy, R('teal', 4));
        }
        for (let j = 0; j < 5; j++) {
          let xx = v.x - 16 + j * 8,
            yy = v.feet - 2;
          path(
            g,
            [
              [xx, yy],
              [xx + 1, yy - 6],
              [xx + 3, yy - 9],
            ],
            R('teal', 4),
          );
        }
      }
      break;
    case 'storm_litany': {
      const head = target(s, 0);
      const strike = (u > 0.2 && u < 0.41) || (u > 0.47 && u < 0.62);
      if (strike) {
        const seed = s.seed + Math.floor(u * 13),
          vx = mix(sx, head.x, 0.72),
          vy = 26;
        lightning(g, vx, vy, head.x, head.y, seed, 'steel', 2);
        lightning(g, vx + 20, vy + 11, vx + 4, vy + 36, seed + 11, 'teal');
        for (let i = 1; i < s.aims.length; i++) {
          const p = target(s, i - 1),
            q = target(s, i);
          lightning(g, p.x, p.y, q.x, q.y, seed + i, 'steel', 2);
        }
      }
      if (u > 0.23)
        for (const v of s.aims) {
          arc(g, v.x, v.y, 12 + 10 * u, 10, u * 12, u * 12 + 1.5, R('teal', 4));
          g.set(v.x + 2, v.y - 4, R('steel', 7));
        }
      break;
    }
    case 'lux_benedicta':
      for (const [i, q] of s.aims.entries()) {
        const yy = Math.max(53, q.y - 77),
          gain = bump((u - 0.08) / 0.92);
        arc(g, q.x - 26, yy, 16, 5, 0, TAU, R('gold', 4 + gain * 2));
        for (let j = 0; j < 13; j++) {
          const p = (u + j / 13) % 1,
            xx = q.x - 36 * (1 - p) + sin(j * 4 + i) * 10,
            yy = q.y - 82 + p * 103;
          g.set(xx, yy, R('gold', 3 + p * 3));
          if (j % 4 === 0) g.vline(xx, yy - 2, yy + 2, R('bone', 6));
        }
      }
      break;
    case 'rite_of_mending': {
      const stitch = clamp((u - 0.12) / 0.68),
        cx = x,
        cy = y;
      for (let i = 0; i < 6; i++) {
        const ax = cx - 14 + i * 5,
          ay = cy - 2 + sin(i) * 2;
        const pull = clamp(stitch * 2 - i * 0.15);
        if (pull <= 0) continue;
        const knot = 9 * (1 - pull) + 2;
        arc(g, ax, ay, knot * 0.45, knot, -1, TAU - 1, R(blood, 4 + (i % 3)));
        g.line(ax - 2, ay - 2, ax + 2, ay + 2, R('bone', 5));
      }
      if (stitch < 1) {
        let xx = mix(sx, cx + 13, stitch),
          yy = mix(sy, cy - 2, stitch) - sin(stitch * Math.PI) * 16;
        path(
          g,
          [
            [sx, sy],
            [mix(sx, xx, 0.5), yy + 6],
            [xx, yy],
          ],
          R(blood, 5),
        );
        g.line(xx - 2, yy + 5, xx + 3, yy - 5, R('steel', 7));
      }
      break;
    }
    case 'consecrate': {
      const end = target(s, s.aims.length - 1),
        rx = Math.abs(end.x - x) / 2 + 31,
        cx = (end.x + x) / 2;
      for (let i = 0; i < 11; i++) {
        const a = (i * TAU) / 11,
          xx = cx + rx * cos(a),
          yy = feet + 11 * sin(a);
        if (u > 0.24 && i % 2 === 0) {
          const h = 10 + 17 * k;
          g.vline(xx, yy - h, yy - 3, R('gold', 5));
          g.hline(xx - 2, xx + 2, yy - h + 4, R('bone', 6));
        }
      }
      break;
    }
    case 'sanguine_lance': {
      const p = clamp((u - 0.26) / 0.29),
        xx = mix(sx, x + dir * 19, p),
        yy = mix(sy, y, p),
        len = 14 + 44 * bump((u - 0.03) / 0.72);
      if (u < 0.68) {
        for (let i = 0; i < 3; i++)
          path(
            g,
            [
              [sx - 6 * dir, sy + i * 4],
              [sx + dir * i * 7, sy - 8 + i * 3],
              [xx, yy],
            ],
            R(blood, 3 + i),
          );
        g.fillPolygon(
          [
            [xx + dir * 18, yy],
            [xx - dir * len, yy + 5],
            [xx - dir * (len - 9), yy],
            [xx - dir * len, yy - 3],
          ],
          R(blood, 4),
        );
        g.line(xx - dir * len, yy - 3, xx + dir * 18, yy, R(blood, 7));
      } else
        for (let j = 0; j < 7; j++)
          g.vline(x + dir * j * 4, y + (u - 0.68) * j * 15, y + (u - 0.68) * j * 15 + 3, R(blood, 5));
      break;
    }
    case 'hemoplague': {
      for (const [j, q] of s.aims.entries()) {
        const prev = j ? target(s, j - 1) : { x: sx, y: sy };
        const p = clamp((u - 0.11 - j * 0.075) * 3.1);
        if (p <= 0) continue;
        const vx = mix(prev.x, q.x, p),
          vy = mix(prev.y, q.y, p);
        for (let i = 0; i < 6; i++) {
          const xx = vx + sin(i * 2 + t) * 11,
            yy = vy + cos(i * 2 + t) * 7 + 4;
          g.strokeEllipse(xx - 3, yy - 2, 7, 5, R(blood, 4 + (i % 3)));
          g.set(xx - 1, yy - 1, R('sick', 5));
        }
        if (p < 1) {
          let ax = prev.x,
            ay = prev.y;
          for (let i = 1; i <= 12; i++) {
            const m = i / 12,
              xx = mix(prev.x, vx, m),
              yy = mix(prev.y, vy, m) + sin(m * 13 + t) * 4;
            g.line(ax, ay, xx, yy, R(blood, 4));
            ax = xx;
            ay = yy;
          }
        }
      }
      break;
    }
    case 'blood_pact': {
      const xx = x + dir * 29,
        yy = y - 12,
        r = 23 * clamp(u * 3.7);
      arc(g, xx, yy, r, r * 1.22, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(u * 2.8), R(blood, 5));
      const points = [
        [0, -21],
        [12, 3],
        [-14, -5],
        [0, 16],
        [11, -7],
        [-11, 6],
        [0, -21],
      ] as const;
      let prev = points[0] as readonly [number, number];
      for (let i = 1; i < points.length && i < u * 12; i++) {
        const q = points[i]!;
        g.line(xx + prev[0], yy + prev[1], xx + q[0], yy + q[1], R(blood, 7));
        prev = q;
      }
      for (let i = 0; s.gory && i < 4; i++) {
        const drop = (u * 37 + i * 9) % 30;
        g.vline(xx - 8 + i * 4, yy + 13 + drop, yy + 15 + drop, R(blood, 5));
      }
      break;
    }
    case 'whispers_of_the_void':
      for (const q of s.aims)
        for (let i = 0; i < 3; i++) {
          const xx = q.x + 17 * cos(t + i * 2),
            yy = q.y - 22 + 4 * sin(t + i);
          path(
            g,
            [
              [xx - 3, yy - 2],
              [xx, yy],
              [xx + 3, yy - 2],
            ],
            R('violet', 4 + (i % 2)),
          );
        }
      break;
    case 'eldritch_gaze':
      {
        const open = bump((u - 0.08) / 0.92),
          cy = Math.max(61, y - 78),
          cx = x - 9 + sin(t * 0.18) * 5;
        if (open > 0.08) {
          const hh = 14 * open,
            mid = x - 9,
            w = 48 * clamp(u * 4);
          for (let i = -w | 0; i <= w; i++) {
            const q = i / w,
              h = hh * (1 - Math.abs(q) ** 1.5),
              xx = mid + i;
            for (let j = -h | 0; j <= h; j++) {
              const iris = ((xx - cx) / 13) ** 2 + (j / 15) ** 2;
              let c = R('violet', j < -0.55 * h ? 2 : Math.abs(q) > 0.74 ? 3 : 4);
              if (iris < 1) {
                const rays = Math.cos(Math.atan2(j, xx - cx) * 17);
                c = R('teal', iris > 0.83 ? 2 : iris > 0.58 ? 4 : rays > 0.28 ? 6 : 5);
              }
              if (Math.abs(xx - cx) < (1 - Math.abs(j) / 16) * 2.7) c = R('stone', 0);
              g.set(xx, cy + j, c);
            }
            if (Math.abs(q) < 0.76) g.set(xx, cy - h - 1, R('violet', 5));
          }
          for (const side of [-1, 1])
            for (let i = 0; i < 3; i++) {
              const xx = mid + side * (36 - i * 3),
                yy = cy - 4 + i * 3;
              path(
                g,
                [
                  [xx, yy],
                  [xx - side * 5, yy + 1],
                  [xx - side * 9, yy - 1],
                ],
                R('blood', 3),
              );
            }
          g.hline(cx - 4, cx - 2, cy - 4 * open, R('bone', 7));
          g.set(cx - 2, cy - 4 * open - 1, R('teal', 7));
        }
      }
      if (u > 0.23 && u < 0.73) {
        const yy = Math.max(61, y - 78);
        for (let i = -1; i <= 1; i += 2)
          path(
            g,
            [
              [x - 9 + i * 3, yy + 7],
              [x + i * 8, mix(y, yy, 0.5)],
              [x + i * 3, y],
            ],
            R('violet', 3),
          );
      }
      break;
    case 'corpse_explosion': {
      const p = clamp((u - 0.27) / 0.73);
      if (p) {
        const rr = 5 + p * 45;
        arc(g, x, feet, rr, rr * 0.2, 0, TAU, R('sick', 3 + 2 * (1 - p)));
        for (let j = 0; j < 8; j++) {
          const a = j * 2.4,
            xx = x + cos(a) * rr * 0.85,
            yy = y + sin(a) * rr * 0.6 - p * 15;
          arc(g, xx, yy, 2 + p * 3, 2 + p * 2, a, a + 4, R('sick', 4 + (j % 2)));
        }
      }
      break;
    }
    case 'bone_thrall': {
      const xx = s.summonX ?? sx + dir * 48;
      for (let j = 0; j < 12; j++) {
        const v = (u + j / 12) % 1,
          px = xx + cos(v * 7 + j) * 22 * (1 - v),
          py = feet - v * 54;
        g.set(px, py, R('teal', 3 + v * 3));
      }
      break;
    }
    case 'sanctuary': {
      const p = clamp((u - 0.1) * 3.3);
      if (p > 0.2) {
        const top = feet - 84 * p;
        for (let side of [-1, 1]) {
          const xx = x + side * 21 * p;
          path(
            g,
            [
              [xx, feet - 2],
              [xx, feet - 40 * p],
              [xx - side * 3 * p, feet - 50 * p],
              [x + side * 9 * p, feet - 62 * p],
              [x, top + 12 * p],
            ],
            R('bone', 5),
          );
          arc(g, xx, feet - 52 * p, 5 * p, 9 * p, Math.PI * 0.98, TAU, R('teal', 5));
        }
        for (let i = 0; i < 4; i++) {
          const a = i * 1.57;
          arc(g, x + cos(a) * 3, top + 5 + sin(a) * 3, 3, 3, 0, TAU, R('gold', 5));
        }
      }
      for (let i = 0; i < 6; i++) {
        const a = Math.PI * (1 + i / 5),
          xx = x + cos(a) * 39 * p,
          yy = feet + sin(a) * 83 * p;
        arc(g, xx, yy, 3, 3, a, a + 4, R('gold', 5));
        g.set(xx, yy, R('bone', 7));
      }
      break;
    }
    case 'sight_beyond': {
      const xx = x,
        yy = y - 34;
      socket(g, xx, yy, 17 * clamp(u * 4), 5 * k, 'teal', 0);
      for (let i = 0; i < 11; i++) {
        const a = Math.PI + (i * Math.PI) / 10;
        const lo = 19 + 6 * k,
          hi = lo + (i % 2 ? 5 : 11) * k;
        g.line(xx + cos(a) * lo, yy + sin(a) * lo * 0.65, xx + cos(a) * hi, yy + sin(a) * hi, R('teal', 5 + (i % 2)));
      }
      for (const q of s.aims) arc(g, q.x, q.y - 26, 9 + k * 13, 6 + k * 5, u * 8, u * 8 + 1.9, R('teal', 4));
      break;
    }
    case 'umbral_step': {
      const span = sin(Math.PI * u) * 43;
      for (let i = 0; i < 25; i++) {
        let v = (i * 0.218 + u) % 1,
          xx = x - dir * span * (1 - v) + sin(i * 8) * 5,
          yy = feet - v * 75;
        g.line(xx, yy, xx - dir * (2 + k * 4), yy + 1, R('violet', 2 + (i % 4)));
      }
      break;
    }
  }
}
