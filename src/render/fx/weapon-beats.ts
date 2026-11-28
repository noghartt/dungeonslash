import type { PixelBuffer } from '../pixel/buffer';
import { ramp } from '../pixel/palette';
import { arc, blade, clamp, cos, lightning, mix, path, seal, sin, socket, tongue, wisp } from './etch';
import { type SignatureSkill, type Sequence, type BossBeat, target } from './sequence-types';
const R = ramp;
function swing(
  g: PixelBuffer,
  s: Sequence,
  u: number,
  reach: number,
  depth: number,
  tilt: number,
  n: Parameters<typeof blade>[7] = 'steel',
  wide = 4,
) {
  const a = s.dir > 0 ? -1.85 : Math.PI + 1.85,
    b = a + (s.dir > 0 ? 1 : -1) * (1.3 + 2 * clamp(u * 2));
  blade(g, s.x - s.dir * reach * 0.7, s.y, reach, depth, mix(a, b, clamp((u - 0.45) / 0.52)), b, n, wide, tilt);
}
export function weaponBack(g: PixelBuffer, id: SignatureSkill, s: Sequence) {
  const u = s.age / s.duration,
    k = sin(Math.PI * u);
  if (id === 'shoot' || id === 'point_blank') {
    for (let i = 0; i < 4; i++) {
      const p = clamp(u * 1.8 - i * 0.08);
      if (!p) continue;
      wisp(
        g,
        s.sx + s.dir * (8 + i * 6 + p * 22),
        s.sy - i * 2 - p * 14,
        4 + 11 * p,
        4 + 7 * p,
        'stone',
        k * 0.48,
        i,
      );
    }
  }
  if (id === 'overhead_smash' || id === 'shield_bash') {
    const p = clamp((u - 0.3) * 2.4);
    for (let j = -1; j <= 1; j += 2)
      wisp(g, s.x + p * j * 24, s.feet - 2 - p * 3, 4 + 13 * p, 3 + 2 * p, 'bone', k * 0.43, j);
  }
}
export function weaponGlow(g: PixelBuffer, id: SignatureSkill, s: Sequence) {
  const { x, y, sx, sy, dir: d, feet } = s,
    u = s.age / s.duration,
    k = sin(Math.PI * u),
    rampBlood = s.gory ? 'blood' : 'rust';
  if (u < 0.1) {
    g.line(sx - d * 6, sy + 3, sx, sy, R('steel', 6));
    return;
  }
  switch (id) {
    case 'cleave': {
      const end = target(s, s.aims.length - 1),
        near = x - d * 30,
        far = end.x + d * 18,
        cx = (near + far) * 0.5,
        w = Math.abs(far - near) * 0.5;
      // The lower cut follows the first across the second rank. The long side of the
      // ellipse is aligned with the actual target span, not the caster's pivot.
      for (let j = 0; j < 2; j++) {
        const p = clamp((u - 0.05 - j * 0.12) * 2.9),
          tail = clamp((u - 0.45 - j * 0.09) * 2.3),
          a = d > 0 ? Math.PI : 0;
        blade(
          g,
          cx,
          y - 9 + j * 11,
          w,
          23 - j * 5,
          a - d * Math.PI * tail,
          a - d * Math.PI * p,
          j ? 'bone' : 'steel',
          j ? 2 : 4,
          d * -0.22,
        );
      }
      break;
    }
    case 'overhead_smash': {
      const p = clamp((u - 0.09) * 2.9);
      if (u < 0.63) {
        blade(g, x - d * 16, feet - 28, 28, 67, -2.6, -2.6 + 3.5 * p, 'steel', 7, -0.2 * d);
        for (let j = 0; j < 5; j++) {
          const yy = mix(y - 58, feet - 6, p) - j * 6;
          g.line(x + j * d - 3, yy - 12, x + j * d, yy, R('bone', 4 + (j % 2)));
        }
      }
      if (u > 0.31) arc(g, x, feet, 9 + p * 27, 4 + p * 4, 0, Math.PI * 1.93, R('bone', 4));
      break;
    }
    case 'rend_limb': {
      swing(g, s, u, 35, 24, -0.59 * d, 'steel', 5);
      for (let i = 0; i < 3; i++) {
        const xx = x + d * (i * 5 - 9),
          yy = y + i * 3;
        path(
          g,
          [
            [xx - 6 * d, yy - 7],
            [xx + 2 * d, yy - 1],
            [xx - d, yy + 3],
            [xx + 10 * d, yy + 8],
          ],
          R(rampBlood, 6 - i),
        );
      }
      break;
    }
    case 'skull_bash': {
      const yy = y - 7,
        rr = 9 + u * 19;
      for (let i = 0; i < 9; i++) {
        const a = i * 0.698 + 0.3,
          w = i % 2 ? 5 : 11;
        path(
          g,
          [
            [x + cos(a) * rr, yy + sin(a) * rr],
            [x + cos(a) * (rr + w), yy + sin(a) * (rr + w)],
          ],
          R('bone', 6 - (i % 3)),
        );
      }
      if (u < 0.6) {
        g.fillCircle(x, yy, 4, R('bone', 7));
        g.line(x - 9 * d, yy - 15, x + 2 * d, yy + 7, R('steel', 6));
      }
      break;
    }
    case 'impale': {
      const p = clamp(u * 2.8),
        xx = mix(sx, x + d * 34, p),
        yy = mix(sy, y - 3, p);
      g.fillPolygon(
        [
          [sx, sy + 3],
          [xx - 14 * d, yy - 2],
          [xx + 3 * d, yy],
          [xx - 12 * d, yy + 4],
        ],
        R('steel', 4),
      );
      g.line(sx, sy + 1, xx + 2 * d, yy, R('steel', 7));
      for (let i = 0; i < 4; i++) {
        const xx2 = x + d * (7 + u * 31 + i * 2);
        g.line(xx2, y + i, xx2 + d * 8, y + i + 3, R(rampBlood, 5 + (i % 2)));
      }
      break;
    }
    case 'gouge_eye': {
      const p = clamp(u * 3),
        xx = x + d * (8 * p - 6);
      g.line(xx - 15 * d, y + 7, xx + 4 * d, y - 1, R('steel', 7));
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + 0.6;
        g.line(xx + cos(a) * 3, y + sin(a) * 3, xx + cos(a) * (9 * k), y + sin(a) * (9 * k), R('bone', 6));
      }
      if (s.gory) g.set(x + d * 9, y + 1, R('blood', 7));
      break;
    }
    case 'reap': {
      const end = target(s, s.aims.length - 1),
        span = Math.max(85, Math.abs(end.x - x) + 42),
        p = clamp(u * 1.85);
      blade(
        g,
        x + d * (span / 2 - 22),
        y + 3,
        span * 0.5,
        29,
        d > 0 ? Math.PI : 0,
        d > 0 ? Math.PI * (1 - p) : Math.PI * p,
        'steel',
        5,
        -0.11 * d,
      );
      for (let j = 1; j < 5; j++) {
        const xx = x + d * ((j * span) / 5);
        g.line(xx, y + 12, xx + 7 * d, y + 10, R('steel', 4));
      }
      break;
    }
    case 'harvest': {
      swing(g, s, u, 50, 42, 0.54 * d, 'bone', 4);
      const r = 22 * k;
      arc(g, x, y, r, r, -2.4, -2.4 + u * 5, R('blood', 4));
      path(
        g,
        [
          [x - 9, y - 15],
          [x + 5, y + 6],
          [x + 12, y + 11],
        ],
        R('blood', 6),
      );
      break;
    }
    case 'saw': {
      const grip = sin(s.age * 0.032) * 6;
      for (let i = 0; i < 7; i++) {
        const xx = x + d * (-23 + i * 5 + grip),
          yy = y + 8 - i * 2;
        g.fillPolygon(
          [
            [xx, yy],
            [xx + d * 6, yy - 2],
            [xx + d * 4, yy + 4],
          ],
          R('steel', 6 - (i % 2)),
        );
        g.set(xx, yy + 2, R(rampBlood, 5));
      }
      for (let i = 0; i < 4; i++) {
        const yy = y + sin(tick(s) + i) * 7;
        g.line(x + d * 10, yy, x + d * (14 + i * 2), yy + i, R(rampBlood, 4));
      }
      break;
    }
    case 'shoot':
    case 'point_blank': {
      const heavy = id === 'point_blank',
        f = Math.max(0, 1 - (u - 0.1) * 2.25);
      if (f > 0) {
        const w = heavy ? 58 : 31,
          h = heavy ? 16 : 6;
        if (heavy)
          for (let i = 0; i < 6; i++) {
            const a = -0.72 + i * 0.29,
              len = (24 + (i % 3) * 11) * f;
            g.line(sx + d * 8, sy, sx + d * len * cos(a), sy + len * sin(a), R('gold', 4 + (i % 3)));
          }
        g.fillPolygon(
          [
            [sx, sy],
            [sx + d * w * 0.36, sy - h * f],
            [sx + d * w * 0.3, sy - h * 0.27],
            [sx + d * w * f, sy + 1],
            [sx + d * w * 0.42, sy + 2],
            [sx + d * w * 0.55, sy + h * f],
            [sx + d * 7, sy + 3],
          ],
          R('gold', 5),
        );
        g.fillPolygon(
          [
            [sx, sy],
            [sx + d * w * 0.28, sy - 3],
            [sx + d * w * 0.56 * f, sy],
            [sx + d * w * 0.28, sy + 2],
          ],
          R('gold', 7),
        );
      }
      if (!heavy && u < 0.72) {
        const p = clamp((u - 0.13) * 4.4);
        g.line(
          mix(sx, x, Math.max(0, p - 0.32)),
          mix(sy, y, Math.max(0, p - 0.32)),
          mix(sx, x, p),
          mix(sy, y, p),
          R('bone', 7),
        );
        if (u > 0.36 && s.contact !== false) {
          for (let j = 0; j < 5; j++) {
            const a = j * 1.25,
              rr = (u - 0.36) * 42;
            g.line(x + cos(a) * rr, y + sin(a) * rr, x + cos(a) * (rr + 5), y + sin(a) * (rr + 5), R('gold', 6));
          }
        }
      }
      if (heavy && s.contact !== false && u > 0.27 && u < 0.69) {
        const p = clamp((u - 0.27) * 3.3);
        for (let j = -2; j <= 2; j++) {
          const ex = x + d * (6 + p * 34),
            ey = y + j * (3 + p * 8);
          g.line(x + d * 3, y + j * 2, ex, ey, R(j % 2 ? 'steel' : rampBlood, j % 2 ? 5 : 4));
        }
      }
      for (let i = 0; i < (heavy ? 7 : 1); i++) {
        const q = clamp((u - 0.15) * 3.4),
          xx = mix(sx, x, q),
          yy = mix(sy, y + (heavy ? (i - 3) * 3 : 0), q);
        g.line(xx - 8 * d, yy, xx, yy, R('steel', 5));
      }
      break;
    }
    case 'shield_bash': {
      const cx = x - 8 * d,
        cy = y + 2;
      for (let j = 0; j < 3; j++) {
        arc(g, cx - d * j * 6, cy, 11 + j * 3, 16 + j * 2, d > 0 ? -1.1 : 2.0, d > 0 ? 1.1 : 4.3, R('steel', 6 - j));
      }
      for (let i = 0; i < 6; i++) {
        const a = i * 0.46 - 1.15;
        g.line(
          cx + d * (15 + 9 * u) * cos(a),
          cy + 17 * sin(a),
          cx + d * (24 + 13 * u) * cos(a),
          cy + 23 * sin(a),
          R('gold', 4 + (i % 3)),
        );
      }
      break;
    }
    case 'burn': {
      const p = clamp((u - 0.08) * 2.6),
        xx = mix(sx, x, p),
        yy = mix(sy, y + 10, p) - sin(p * Math.PI) * 15;
      if (u < 0.62) {
        g.line(xx - d * 9, yy + 11, xx, yy, R('rust', 5));
        g.fillEllipse(xx - 3, yy - 2, 7, 5, R('rust', 3));
        tongue(g, xx, yy, 6, 28 * k, tick(s));
      }
      for (let j = 0; j < 5; j++) {
        const a = p - j * 0.065;
        if (a < 0 || u > 0.68) continue;
        const tx = mix(sx, x, a),
          ty = mix(sy, y + 10, a) - sin(a * Math.PI) * 15;
        tongue(g, tx, ty, 3, 10 + j * 2, tick(s) + j);
      }
      if (s.contact !== false && u > 0.38)
        for (let j = 0; j < 3; j++)
          tongue(g, x + d * (j * 4 - 4), y + 13 - j * 3, 3.6, (12 + j * 4) * k, tick(s) + j);
      break;
    }
    case 'ember_strike': {
      const cx = (sx + x) / 2,
        w = Math.max(20, Math.abs(x - sx) * 0.59),
        a = d > 0 ? Math.PI : 0,
        p = clamp((u - 0.08) * 2.8),
        end = a + d * Math.PI * p;
      blade(g, cx, y + 5, w, 28, a + d * clamp((u - 0.53) * 2) * Math.PI, end, 'gold', 5, -0.2 * d);
      arc(g, cx, y + 4, w * 0.96, 26, a + d * 0.2, end, R('bone', 6));
      if (s.contact !== false && u > 0.37) {
        const dist = 5 + (u - 0.37) * 59;
        for (let j = 0; j < 16; j++) {
          const a = j * 0.58 - 2.2,
            dx = d * cos(a) * (j % 2 ? 0.7 : 1),
            dy = sin(a) - 0.4;
          const xx = x + dx * dist,
            yy = y + dy * dist + dist * dist * 0.008;
          g.line(xx - dx * 4, yy - dy * 3, xx, yy, R('gold', (j % 4) + 3));
        }
      }
      break;
    }
    case 'rime_cut': {
      const cx = (x + sx) / 2,
        rx = Math.abs(x - sx) * 0.57;
      blade(
        g,
        cx,
        y + 3,
        rx,
        22,
        d > 0 ? Math.PI : 0,
        d > 0 ? Math.PI * (1 - clamp(u * 2.8)) : Math.PI * clamp(u * 2.8),
        'teal',
        4,
        -0.18 * d,
      );
      for (let i = 0; i < 7; i++) {
        let xx = x - 17 * d + d * i * 6,
          yy = y + 14 - i * 3;
        g.fillPolygon(
          [
            [xx, yy],
            [xx + 3 * d, yy + 1],
            [xx - 2 * d, yy + 9 + (i % 3)],
          ],
          R('teal', 7 - (i % 3)),
        );
      }
      break;
    }
    case 'arc_lash': {
      const bend = mix(sx, x, 0.57),
        yy = mix(sy, y, 0.57) - 27 * k;
      lightning(g, sx, sy, bend, yy, s.seed + Math.floor(u * 7), 'steel', 2);
      lightning(g, bend, yy, x + d * 13, y - 8, s.seed + 17 + Math.floor(u * 7), 'teal', 2);
      blade(g, x - 9 * d, y, 31, 18, -1.7, 0.7, 'steel', 3);
      break;
    }
    case 'blood_spray': {
      for (let j = 0; j < 3; j++)
        blade(g, x - 8 * d, y, 25 + j * 7, 15 + j * 4, -1.8, 0.4 + u, rampBlood, 3, -0.25 * d);
      break;
    }
    case 'smite': {
      swing(g, s, u, 30, 22, -0.2 * d, 'gold', 3);
      g.vline(x, y - 38 * k, y + 17 * k, R('bone', 7));
      g.hline(x - 12 * k, x + 12 * k, y - 8, R('gold', 6));
      arc(g, x, y - 19, 12, 4, 0, 6.28, R('gold', 5));
      break;
    }
    case 'void_rend': {
      const xx = x + d * 7;
      g.fillPolygon(
        [
          [xx - 12 * d, y - 21],
          [xx + 4 * d, y - 5],
          [xx - d * 3, y],
          [xx + d * 11, y + 18],
          [xx - 8 * d, y + 3],
          [xx - 3 * d, y - 4],
        ],
        R('violet', 1),
      );
      path(
        g,
        [
          [xx - 12 * d, y - 21],
          [xx + 4 * d, y - 5],
          [xx - d * 3, y],
          [xx + d * 11, y + 18],
        ],
        R('violet', 6),
      );
      for (let i = 0; i < 4; i++)
        arc(g, xx, y, 10 + i * 4, 8 + i * 3, i + u * 2, i + u * 2 + 1.1, R('violet', 3 + (i % 2)));
      break;
    }
  }
}
const tick = (s: Sequence) => s.age * 0.012;
export function bossBack(g: PixelBuffer, id: BossBeat, s: Sequence) {
  const u = s.age / s.duration,
    k = sin(Math.PI * u);
  if (id === 'vicar_transform') {
    for (let j = -1; j <= 1; j += 2)
      for (let i = 0; i < 4; i++) {
        const xx = s.x + j * (9 + i * 6),
          yy = s.feet - 48;
        path(
          g,
          [
            [xx, yy],
            [xx + j * 6, yy - 18 * k],
            [xx + j * 10, yy - 37 * k],
            [xx + j * 16, yy - 48 * k],
          ],
          R('blood', 3 + (i % 3)),
        );
      }
  }
  if (id === 'boss_death')
    for (let i = 0; i < 10; i++) {
      wisp(g, s.x + (i - 4) * 9, s.feet - 8 - (i % 3) * 5, 12, 6, 'stone', k * 0.3, i);
    }
}
export function bossGlow(g: PixelBuffer, id: BossBeat, s: Sequence) {
  const u = s.age / s.duration,
    k = sin(Math.PI * u),
    n = id === 'vicar_transform' ? 'blood' : id === 'phase_change' ? 'violet' : 'bone';
  for (let j = 0; j < 3; j++) {
    const p = clamp(u * 1.9 - j * 0.22);
    if (p <= 0 || p >= 1) continue;
    arc(g, s.x, s.feet, 9 + p * (id === 'boss_death' ? 153 : 91), 3 + p * 15, 0.05, 6.19, R(n, 5 - j));
  }
  if (id === 'vicar_transform') {
    socket(g, s.x, s.y - 15, 16 * k, 9 * k, 'blood', 0, true);
    for (let j = 0; j < 9; j++) {
      const a = j * 0.69,
        dx = cos(a),
        dy = sin(a);
      g.line(
        s.x + dx * 12,
        s.y + dy * 12,
        s.x + dx * (18 + u * 37),
        s.y + dy * (18 + u * 37),
        R('blood', 4 + (j % 3)),
      );
    }
  } else if (id === 'boss_death') {
    for (let i = 0; i < 9; i++) {
      const xx = s.x + (i - 4) * 7,
        yy = s.feet - 8 - u * (30 + (i % 3) * 21);
      g.line(xx, yy, xx + sin(u * 6 + i) * 4, yy - 6, R('bone', 3 + (i % 3)));
    }
    seal(g, s.x, s.feet, 20 + 21 * k, 6, n, 0, 6);
  }
}
