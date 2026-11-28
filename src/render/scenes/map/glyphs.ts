/**
 * Ink sigils of the level map, one per room type (+ the unknown "?"), 13×13 (the boss 17×17), drawn like a
 * cartographer's marks on parchment. Each is recoloured per node state by `glyph(kind, state)` (cached).
 */
import { PixelBuffer } from '../../pixel/buffer';
import { cachedBuffer } from '../../pixel/cache';
import { INK, PAL } from '../../pixel/palette';
import { parseSprite } from '../../pixel/sprite';
import { outline } from '../../pixel/post';
import type { RoomType } from '../../../data/ids';
import type { NodeState } from './model';

export type GlyphKind = RoomType | 'unknown';

// s = main stroke, a = accent (blood / gold), h = highlight, d = dark detail
const ROWS: Record<GlyphKind, string> = {
  combat: `
    s...........s
    ss.........ss
    .ss.......ss.
    ..ss.....ss..
    ...ss...ss...
    ....ss.ss....
    .....sss.....
    ....ss.ss....
    ..ass...ssa..
    ...a.....a...
    ..d.......d..
    .d.........d.
    .............`,
  elite: `
    a...........a
    aa.........aa
    .aa.......aa.
    ..asssssssa..
    ..sssssssss..
    ..sdddsdddss.
    ..sdddsdddss.
    ..ssss.ssss..
    ...sssssss...
    ...s.s.s.s...
    ....sssss....
    .............
    .............`,
  boss: `
    ..a...a...a......
    ..aa.aaa.aa......
    ..aaaaaaaaa......
    ..sssssssss......
    .sssssssssss.....
    sssssssssssss....
    sddddsssddddss...
    sdddhsssdhddss...
    sddddsssddddss...
    ssssss.ssssss....
    .sssss.sssss.....
    ..sssssssss......
    ..s.s.s.s.s......
    ..sasasasas......
    ...sssssss.......
    .................
    .................`,
  treasure: `
    .............
    ..sssssssss..
    .shhhhhhhhhs.
    .shdddddddhs.
    .sssssssssss.
    .shhhhahhhhs.
    .shhhadahhhs.
    .shhhhahhhhs.
    .shdddddddhs.
    .sssssssssss.
    .............
    .............
    .............`,
  curio: `
    .............
    .............
    ....sssss....
    ..ss.....ss..
    .s...aaa...s.
    s...aadaa...s
    .s...aaa...s.
    ..ss.....ss..
    ....sssss....
    .............
    ...s.s.s.s...
    .............
    .............`,
  trap: `
    .............
    ......s......
    ..s...s...s..
    ..s..sss..s..
    .sss.sss.sss.
    .sss.sss.sss.
    .sas.sas.sas.
    sssssssssssss
    .d.d.d.d.d.d.
    .............
    .............
    .............
    .............`,
  shrine: `
    ....aaaaa....
    ...a.....a...
    ......s......
    ....sssss....
    ......s......
    ......s......
    ......s......
    ......s......
    ...sssssss...
    ..sdddddddds.
    .sssssssssss.
    .............
    .............`,
  rest: `
    ......a......
    .....aha.....
    ....ahha.....
    ....ahhaa....
    ...aahhhaa...
    ...ahhhhha...
    ...sahhhas...
    .sssssssssss.
    ..ss.....ss..
    .............
    .............
    .............
    .............`,
  merchant: `
    .....sss.....
    ......s......
    ....sssss....
    ...sdddddss..
    ..sddaaadds..
    ..sdaa.dddsa.
    ..sddaaddds..
    ..sdddd.ads..
    ..sddaaadds..
    ...sdddddss..
    ....sssss....
    .............
    .............`,
  event: `
    .............
    .sssss.sssss.
    sdddddsdddddss
    sdsssdsddssds.
    sdddddsdddddss
    sdssddsdsssds.
    sdddddsdddddss
    ssssssassssss.
    ......a......
    .............
    .............
    .............
    .............`,
  exit: `
    ...s.....s...
    ...sssssss...
    ...s.....s...
    ...s.....s...
    ...sssssss...
    ...s.....s...
    ...s.....s...
    ...sssssss...
    ...s.....s...
    ...s.....s...
    ...sssssss...
    ..a.......a..
    .............`,
  unknown: `
    .............
    .....sss.....
    ....s...s....
    ........s....
    .......s.....
    ......s......
    ......s......
    .............
    ......s......
    .............
    .............
    .............
    .............`,
};

/** Colours per state: stroke, accent, highlight, detail, disc fill (0 = none), ring. */
interface Look {
  s: number;
  a: number;
  h: number;
  d: number;
  disc: number;
  ring: number;
}

const B = PAL.bone;
const R = PAL.rust;
const BL = PAL.blood;
const G = PAL.gold;

const ACCENT: Partial<Record<GlyphKind, number>> = {
  treasure: G[4]!,
  rest: G[4]!,
  shrine: G[3]!,
  merchant: G[3]!,
  exit: R[4]!,
  curio: BL[4]!,
};

function look(kind: GlyphKind, state: NodeState): Look {
  const accent = ACCENT[kind] ?? BL[4]!;
  switch (state) {
    case 'current':
      return { s: B[6]!, a: B[7]!, h: B[5]!, d: BL[2]!, disc: BL[4]!, ring: INK };
    case 'reachable':
      return { s: R[0]!, a: kind === 'rest' || kind === 'treasure' ? G[3]! : BL[4]!, h: B[6]!, d: R[2]!, disc: B[6]!, ring: BL[3]! };
    case 'visited':
      return { s: R[3]!, a: R[3]!, h: B[3]!, d: R[3]!, disc: B[3]!, ring: R[3]! };
    case 'fled':
      return { s: R[3]!, a: R[3]!, h: B[4]!, d: R[3]!, disc: B[4]!, ring: R[2]! };
    case 'unknown':
      return { s: R[2]!, a: R[2]!, h: B[4]!, d: R[2]!, disc: 0, ring: R[2]! };
    case 'known':
    default:
      return { s: R[1]!, a: accent, h: B[5]!, d: R[3]!, disc: B[5]!, ring: R[1]! };
  }
}

/** Radius of a node's disc. */
export const nodeRadius = (kind: GlyphKind): number => (kind === 'boss' ? 14 : 9);

/** The sigil on its disc, centred in a square buffer of side 2r+3 (ink ring and drop shadow included). */
export function glyph(kind: GlyphKind, state: NodeState): PixelBuffer {
  return cachedBuffer(`map/glyph/${kind}/${state}`, () => {
    const r = nodeRadius(kind);
    const size = r * 2 + 3;
    const g = new PixelBuffer(size, size);
    const c = r + 1;
    const L = look(kind, state);
    // a soft inked shadow down-right, the disc, the ring
    if (state !== 'unknown') g.fillCircle(c + 1, c + 1, r, R[2]!);
    if (L.disc) g.fillCircle(c, c, r, L.disc);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      if (state === 'unknown' && i % 4 >= 2) continue;
      g.set(Math.round(c + Math.cos(a) * r), Math.round(c + Math.sin(a) * r), L.ring);
    }
    if (kind === 'boss' && state !== 'unknown') {
      for (let i = 0; i < 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        g.set(Math.round(c + Math.cos(a) * (r - 2)), Math.round(c + Math.sin(a) * (r - 2)), L.ring);
      }
    }
    const sigil = parseSprite(ROWS[kind], { s: L.s, a: L.a, h: L.h, d: L.d });
    const b = sigil.bounds();
    if (b) {
      const ox = Math.round(c - (b.x + b.w / 2) + 0.5);
      const oy = Math.round(c - (b.y + b.h / 2) + 0.5);
      g.blit(sigil, ox, oy);
    }
    if (state === 'visited') {
      // the cartographer's strike: a blood-brown slash through a room already walked
      for (let i = -r + 3; i <= r - 3; i++) g.set(c + i, c - i, BL[2]!);
    }
    if (state === 'fled') {
      // slipped past, not won: no strike through it, the ring broken at the right and a bold ink "»" running past
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2 - Math.PI / 4;
        if (a > -Math.PI / 4 && a < Math.PI / 4) g.set(Math.round(c + Math.cos(a) * r), Math.round(c + Math.sin(a) * r), 0);
      }
      for (const ox of [-2, 2]) {
        for (let k = 0; k < 4; k++) {
          for (const dy of [-k, k]) {
            g.set(c + ox + 1 + k - 3 + 3, c + r - 4 + dy - 0 + 0, R[0]!);
            g.set(c + ox + 2 + k - 3 + 3, c + r - 4 + dy, R[0]!);
          }
        }
      }
    }
    return g;
  });
}

/** The hero's mark over the current node: a little hooded figure with a lantern (ink on parchment). */
export function heroMark(): PixelBuffer {
  return cachedBuffer('map/hero-mark', () =>
    parseSprite(
      `
      ...ooo...
      ..oBBBo..
      ..oBkBo..
      ...oBo...
      ..oBBBoG.
      .oBBBBBoG
      .oBBBBBo.
      ..oBoBo..
      ..oo.oo..
      `,
      { o: INK, B: PAL.stone[3]!, k: B[6]!, G: G[5]! },
    ),
  );
}

/** The bare ink sigil of a room type, no disc (legend, lists): 13×13, the boss 17×17, outlined in ink. */
export function sigil(kind: GlyphKind): PixelBuffer {
  return cachedBuffer(`map/sigil/${kind}`, () => {
    const L = look(kind, 'known');
    const raw = parseSprite(ROWS[kind], { s: B[6]!, a: L.a === R[1] ? BL[5]! : L.a, h: B[4]!, d: R[3]! });
    const g = new PixelBuffer(raw.w + 2, raw.h + 2);
    g.blit(raw, 1, 1);
    return outline(g);
  });
}
