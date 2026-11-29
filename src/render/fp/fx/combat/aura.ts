// Each affliction has a locus: a bandage cannot be mistaken for a crown of stars in silhouette.
import type { PixelBuffer } from '../../../pixel/buffer';
import { PAL } from '../../../pixel/palette';
import { prng } from '../../../pixel/prng';
import { drawFlame } from '../../env/flame';
import { EFFECTS, type EffectId } from './registry';
export function aura(b: PixelBuffer, id: EffectId, frame: number) {
  const C = 56,
    p = frame / 16,
    angle = p * Math.PI * 2,
    rng = prng(id),
    name = id.replace('enchant_', ''),
    weapon = id.startsWith('enchant_'),
    r = PAL[EFFECTS[id][1]],
    lo = r[2]!,
    mid = r[4]!,
    lit = r[6]!,
    hi = r.at(-1)!;
  const star = (x: number, y: number, k: number) => {
    b.line(x - k, y, x + k, y, lit)
      .line(x, y - k * 1.6, x, y + k * 1.6, lit)
      .fillCircle(x, y, 1, hi);
  };
  const mesh = (x: number, y: number, k: number) => {
    b.polyline(
      [
        [x - k, y],
        [x - 1, y - k],
        [x + k, y - 1],
        [x + 1, y + k],
      ],
      mid,
      true,
    ).line(x - k, y, x - 1, y - k, lit);
  };
  // Enchants run UP the weapon instead of around the whole actor. The caller places the
  // centre of this small sprite on the blade and can orient it with the view-model layer.
  if (weapon) {
    for (let i = 0; i < 12; i++) {
      const v = (p + i / 12) % 1,
        x = C + (v - 0.5) * 23 + Math.sin(v * 12 + angle) * 3,
        y = C - (v - 0.5) * 48;
      switch (name) {
        case 'fire':
          drawFlame(b, x, y, 6 + (i % 4), frame * 76, i);
          break;
        case 'holy':
          star(x, y, 1 + (i % 3));
          break;
        case 'poison':
        case 'blood':
          b.capsule(x, y - 3, x + 1, y + 3, 0.5, 1.7, (s) => (s > 0.4 ? lit : mid));
          break;
        case 'frost':
          b.fillPolygon(
            [
              [x - 3, y + 3],
              [x - 1, y - 3],
              [x + 4, y - 5],
              [x + 1, y + 2],
            ],
            mid,
          ).line(x - 3, y + 3, x + 4, y - 5, hi);
          break;
        case 'shock':
          b.polyline(
            [
              [x - 2, y + 5],
              [x + 4, y],
              [x, y - 1],
              [x + 4, y - 5],
            ],
            lit,
          );
          break;
        case 'void':
          b.strokeEllipse(x - 3, y - 2, 7, 4, mid);
          break;
        default:
          mesh(x, y, 2);
      }
    }
    return;
  }
  switch (id) {
    case 'bleed':
      for (let i = 0; i < 16; i++) {
        const u = (p + i * 0.17) % 1,
          x = C + (i % 2 ? -13 : 10) + rng.jitter(7),
          y = 47 + u * u * 42;
        b.capsule(x - 1, y - 4 - u * 4, x, y, 0.6, 1.5, (s) => (s > 0.6 ? lit : mid));
        if (i % 4 === 0) b.plot(Math.round(x) - 1, Math.round(y), hi);
      }
      break;
    case 'blight':
      for (let i = 0; i < 15; i++) {
        const u = (p + i / 15) % 1,
          x = C + Math.sin(i * 0.8 + u * 4) * (6 + u * 11),
          y = 31 + u * 33,
          radius = 1 + (i % 4) * 0.65;
        b.fillCircle(x, y, radius, lo)
          .strokeEllipse(x - radius, y - radius, radius * 2, radius * 2, mid)
          .plot(Math.round(x - 1), Math.round(y - 1), hi);
      }
      break;
    case 'burn':
      for (let i = 0; i < 13; i++)
        drawFlame(b, C + rng.jitter(21), 79 - (i % 4) * 6, 9 + Math.abs(Math.sin(i + angle)) * 15, frame * 76, i);
      break;
    case 'frostbite':
      for (let i = 0; i < 17; i++) {
        const x = C + (i % 2 ? -1 : 1) * rng.range(7, 22),
          y = 37 + rng.jitter(5),
          k = rng.range(4, 12) + Math.sin(angle) * 2;
        b.fillPolygon(
          [
            [x - 2, y + 1],
            [x, y - 2],
            [x + 4, y - 1],
            [x + 1, y + k],
          ],
          mid,
        ).line(x - 2, y + 1, x + 1, y + k, hi);
      }
      break;
    case 'stun':
    case 'shocked':
      for (let i = 0; i < (id === 'stun' ? 3 : 6); i++) {
        const a = angle + i * 2.09,
          x = C + 21 * Math.cos(a),
          y = 17 + 5 * Math.sin(a);
        if (id === 'stun') star(x, y, 3);
        else
          b.polyline(
            [
              [x, y],
              [x + 6, y + 8],
              [x + 1, y + 7],
              [x + 10, y + 17],
            ],
            i % 2 ? hi : mid,
          );
      }
      break;
    case 'blind':
      b.fillPolygon(
        [
          [C - 14, 21],
          [C + 13, 22],
          [C + 12, 27],
          [C - 12, 26],
        ],
        PAL.night[0]!,
      )
        .line(C - 14, 21, C + 13, 22, PAL.violet[3]!)
        .polyline(
          [
            [C + 11, 24],
            [C + 21, 27],
            [C + 25, 35],
          ],
          PAL.violet[2]!,
        );
      break;
    case 'marked': {
      const y = 12 + Math.sin(angle) * 2;
      b.strokeEllipse(C - 8, y - 7, 16, 14, mid)
        .strokeEllipse(C - 5, y - 4, 10, 8, lit)
        .line(C, y - 11, C, y - 4, hi)
        .line(C - 12, y, C - 5, y, hi)
        .line(C + 5, y, C + 12, y, hi);
      break;
    }
    case 'cursed':
      for (let i = 0; i < 20; i++) {
        const a = (i * Math.PI) / 10 + angle;
        mesh(C + Math.cos(a) * 19, 16 + Math.sin(a) * 6, 2.3);
      }
      break;
    case 'frenzy':
      for (const s of [-1, 1])
        for (let i = 0; i < 5; i++) {
          const x = C + s * (17 + (i % 3) * 3),
            y = 28 + i * 9;
          b.fillPolygon(
            [
              [x, y],
              [x + s * 5, y - 10],
              [x + s * 7, y - 15],
              [x + s * 4, y + 2],
            ],
            mid,
          ).line(x, y, x + s * 7, y - 15, lit);
        }
      break;
    case 'guard':
    case 'riposte':
      for (const side of [-1, 1])
        for (let i = 0; i < 5; i++) {
          const y = 31 + i * 11 + Math.sin(angle) * 2,
            x = C + side * (24 + Math.sin(i * 0.8) * 4);
          if (id === 'guard')
            b.polyline(
              [
                [x, y],
                [x + side * 7, y - 3],
                [x + side * 6, y + 5],
                [x, y + 10],
              ],
              i % 2 ? mid : lit,
            );
          else
            b.polyline(
              [
                [x - 2, y + 8],
                [x + 2, y],
                [x + 8, y - 9],
                [x, y + 4],
              ],
              lit,
            );
        }
      break;
    default: {
      const y = 82 - 58 * p;
      b.strokeEllipse(C - 24, y - 4, 48, 9, mid).strokeEllipse(C - 21, y - 3, 42, 7, lit);
      for (let i = 0; i < 12; i++) star(C + rng.jitter(24), 83 - ((p + i / 12) % 1) * 58, 1 + (i % 2));
      if (id === 'hallowed') b.strokeEllipse(C - 13, 12, 26, 6, lit);
      break;
    }
  }
}
