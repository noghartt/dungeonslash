import { PixelBuffer } from '../../pixel/buffer';
import { PAL, INK } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { itemArtRaw } from '../../icons/art/items';
import { M, orb, polyD } from '../../icons/art/kit';
import { gem } from '../../icons/art/parts';
const { bone: b, steel: s, blood: d, rust: r, gold: a, teal: t } = PAL;
export function curio(id: string): PixelBuffer | undefined {
  const g = new PixelBuffer(id === 'wall_roast' ? 48 : 24, id === 'madmans_notes' ? 48 : 24);
  switch (id) {
    case 'saints_last_breath':
    case 'old_blood_ichor': {
      const saint = id === 'saints_last_breath';
      g.blit(itemArtRaw(saint ? 'holy_water' : 'blood_vial'), 0, 0);
      if (saint) {
        g.fillEllipse(7, 12, 11, 7, t[3]!);
        g.strokeEllipse(7, 12, 10, 4, b[5]!);
        g.line(9, 16, 14, 15, t[6]!);
      } else {
        g.fillCircle(16, 12, 4, d[3]!);
        g.fillEllipse(13, 11, 6, 3, b[4]!);
        g.set(16, 12, INK);
        g.vline(15, 14, 18, d[5]!);
      }
      return g;
    }
    case 'madmans_notes':
      g.blit(itemArtRaw('scroll_pyre'), 0, 0);
      for (let y = 10; y < 36; y += 8) {
        g.fillEllipse(7, y, 8, 4, d[3]!);
        g.fillEllipse(9, y + 1, 4, 2, b[6]!);
        g.set(11, y + 1, INK);
        g.line(9, y + 4, 15, y + 6, r[3]!);
      }
      return g;
    case 'grey_cartridge':
      polyD(
        g,
        [
          [3, 4],
          [17, 3],
          [20, 6],
          [20, 20],
          [3, 20],
        ],
        M.steel,
      );
      g.fillRect(6, 6, 11, 7, b[4]!);
      g.line(7, 11, 13, 8, r[3]!);
      g.line(10, 10, 15, 11, d[3]!);
      for (let x = 6; x <= 16; x += 2) g.vline(x, 16, 19, a[3]!);
      break;
    case 'the_lost_lunch':
      polyD(
        g,
        [
          [3, 15],
          [10, 5],
          [20, 11],
          [21, 17],
          [7, 20],
        ],
        M.parchment,
      );
      g.line(4, 15, 12, 16, d[3]!);
      g.line(13, 16, 20, 12, r[5]!);
      polyD(
        g,
        [
          [8, 9],
          [14, 6],
          [19, 10],
          [12, 14],
        ],
        M.bone,
      );
      g.line(10, 10, 14, 8, r[3]!);
      g.set(14, 7, s[6]!);
      break;
    case 'wall_roast':
      orb(g, 24, 17, 21, 4, M.silver);
      orb(g, 24, 13, 14, 6, M.leather);
      orb(g, 16, 14, 8, 5, M.wood);
      g.capsule(10, 13, 5, 8, 2, 1, () => b[5]!);
      g.fillCircle(4, 7, 2, b[6]!);
      for (let x = 21; x <= 30; x += 4) g.line(x, 10, x + 3, 12, r[2]!);
      break;
    case 'pile_of_secrets':
      for (let j = 0; j < 3; j++) {
        const x = 2 + j * 2,
          y = 12 - j * 3;
        polyD(
          g,
          [
            [x, y],
            [x + 10, y - 2],
            [x + 14, y + 4],
            [x + 3, y + 7],
          ],
          M.parchment,
        );
        g.line(x + 1, y, x + 7, y + 3, b[2]!);
        gem(g, x + 8, y + 2, 2, 2, 'blood', 4);
      }
      g.fillPolygon(
        [
          [15, 14],
          [20, 13],
          [18, 20],
        ],
        b[5]!,
      );
      break;
    default:
      return undefined;
  }
  return outline(g);
}
