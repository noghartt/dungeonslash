// Exploration HUD (STYLE.md §9, GDD §11): light meter top-left, counts, compass + level-DAG minimap card top-right,
// a slim bottom deck with the belt quick slots and the off-hand slot. Draws over a finished 480×270 frame.

import type { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { divider, waxSeal } from '../../pixel/frames';
import { INK } from '../../pixel/palette';
import { FP_H, FP_W, lightBand } from '../types';
import { CELL } from './items';
import { BL, BN, GO, RU, S, ST, VI } from './paint';
import { ICON, drawSlot, inkText, lightMeter, panel, plaque, text, type SlotEntry } from './widgets';

export type Compass = 'N' | 'E' | 'S' | 'W';
export type RoomKind = 'combat' | 'elite' | 'treasure' | 'curio' | 'trap' | 'shrine' | 'rest' | 'merchant' | 'event' | 'exit' | 'boss' | 'start';

export interface MinimapNode {
  kind: RoomKind;
  /** indices of the nodes in the next row (upward) this node links to */
  next?: number[];
  visited?: boolean;
  current?: boolean;
}

export interface Minimap {
  /** rows from the entrance (index 0, bottom) to the boss (last, top) */
  rows: MinimapNode[][];
}

export interface ExplorationHud {
  /** light meter 0..100 */
  light: number;
  depth: number;
  /** the hero's level */
  level: number;
  rations: number;
  torches: number;
  gold: number;
  compass: Compass;
  minimap?: Minimap;
  /** belt quick slots (2–6); null = empty slot */
  belt?: SlotEntry[];
  offHand?: SlotEntry;
  /** biome name for the card title */
  where?: string;
}

/** Height of the bottom deck band (y 216–270). */
export const DECK_Y = 216;

// ---- the light plaque and counts ----------------------------------------------------------------------------

function lightPlaque(buf: PixelBuffer, h: ExplorationHud): void {
  const band = lightBand(h.light);
  const x = 3;
  const y = 3;
  panel(buf, 'iron', x, y, 104, 32);
  lightMeter(buf, x + 6, y + 6, h.light, band);
  // counts row under the plaque, on a dithered backing so it reads over the vault
  const cy = y + 35;
  plaque(buf, x + 1, cy, 102, 11, { fill: S[1]!, rim: ST[3]! });
  let cx = x + 4;
  buf.blit(ICON.ration(), cx, cy + 2);
  cx += 10;
  cx += inkText(buf, String(h.rations), cx, cy + 3, h.rations > 0 ? BN[6]! : BL[6]!) + 6;
  buf.blit(ICON.torches(), cx, cy + 1);
  cx += 9;
  cx += inkText(buf, String(h.torches), cx, cy + 3, BN[6]!) + 6;
  buf.blit(ICON.coin(), cx, cy + 2);
  cx += 9;
  inkText(buf, String(h.gold), cx, cy + 3, GO[6]!);
  inkText(buf, `LV ${h.level}`, x + 100, cy + 3, BN[4]!, { align: 'right' });
}

// ---- compass and minimap ---------------------------------------------------------------------------------------

const NODE_GLYPH: Record<RoomKind, string> = {
  combat: '#...#/.#.#./..#../.#.#./#...#',
  elite: '.###./#.#.#/#####/.###./.#.#.',
  boss: '#.#.#/#####/#.#.#/#####/.###.',
  treasure: '.###./#####/#.#.#/#####/#####',
  curio: '.###./#...#/..##./...../..#..',
  trap: '..#../.#.#./#...#/.#.#./..#..',
  shrine: '..#../#####/..#../..#../..#..',
  rest: '..#../.###./.###./#.#.#/#####',
  merchant: '.###./#.#../.###./..#.#/.###.',
  event: '..#../..#../..#../...../..#..',
  exit: '#...#/#####/#...#/#####/#...#',
  start: '...../.###./.###./.###./.....',
};

function nodeGlyph(buf: PixelBuffer, kind: RoomKind, cx: number, cy: number, color: number): void {
  NODE_GLYPH[kind].split('/').forEach((r, y) => {
    for (let x = 0; x < r.length; x++) if (r[x] === '#') buf.set(cx - 2 + x, cy - 2 + y, color);
  });
}

/** The iron compass roundel with a bone needle pointing to the facing; letters on the rim. 23×23. */
function compassRose(buf: PixelBuffer, x: number, y: number, facing: Compass): void {
  const r = 11;
  const cx = x + r;
  const cy = y + r;
  buf.fillCircle(cx + 0.5, cy + 0.5, r + 0.5, INK);
  buf.fillCircle(cx + 0.5, cy + 0.5, r - 0.5, (px, py) => {
    const d = Math.hypot(px - cx, py - cy);
    if (d > r - 3) return px + py < cx + cy ? ST[5]! : ST[2]!;
    return d < 3 ? S[3]! : bayer4(px, py) < 0.2 ? S[2]! : S[1]!;
  });
  // ticks
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    buf.set(Math.round(cx + Math.sin(a) * (r - 4)), Math.round(cy - Math.cos(a) * (r - 4)), i % 2 ? S[4]! : BN[3]!);
  }
  // the needle swings to north: facing E puts north on the left of the dial
  const order: Compass[] = ['N', 'E', 'S', 'W'];
  const k = order.indexOf(facing);
  const a = (-k * Math.PI) / 2;
  const ux = Math.round(Math.sin(a));
  const uy = -Math.round(Math.cos(a));
  const px = -uy;
  const py = ux;
  const tip = (d: number, s: number): [number, number] => [cx + ux * d + px * s, cy + uy * d + py * s];
  buf.fillPolygon([tip(7, 0), tip(0, 2), tip(-1, 0), tip(0, -2)], (qx, qy) => ((qx - cx) * 1 + (qy - cy) * 1 <= 0 ? BL[6]! : BL[4]!));
  buf.fillPolygon([tip(-7, 0), tip(0, 2), tip(0, -2)], (qx, qy) => ((qx - cx) + (qy - cy) <= 0 ? BN[5]! : BN[3]!));
  buf.set(cx, cy, GO[6]!);
  const [nx, ny] = tip(9, 0);
  buf.set(nx, ny, BL[6]!);
  // the facing letter rides a bone tab on top of the roundel (the way we look)
  buf.fillRect(cx - 4, y - 6, 9, 9, INK);
  buf.fillRect(cx - 3, y - 5, 7, 7, BN[5]!);
  buf.hline(cx - 3, cx + 3, y - 5, BN[6]!);
  buf.hline(cx - 3, cx + 3, y + 1, BN[3]!);
  text(buf, facing, cx - 1, y - 4, facing === 'N' ? BL[4]! : RU[1]!);
}

function minimapCard(buf: PixelBuffer, h: ExplorationHud): void {
  const w = 92;
  const ht = 92;
  const x = FP_W - w - 3;
  const y = 3;
  panel(buf, 'parchment', x, y, w, ht);
  text(buf, `DEPTH ${h.depth}`, x + w / 2 + 4, y + 6, RU[2]!, { align: 'center' });
  buf.blit(divider(w - 18, 'bone'), x + 9, y + 11);
  const ink = RU[1]!;
  const faded = BN[3]!;
  // map area
  const mx = x + 8;
  const my = y + 19;
  const mw = w - 16;
  const mh = ht - 26;
  const rows = h.minimap?.rows ?? [];
  if (rows.length) {
    const curRow = Math.max(0, rows.findIndex((r) => r.some((n) => n.current)));
    const show = 5;
    const top = Math.min(rows.length - 1, Math.max(show - 1, curRow + 3));
    const bottom = Math.max(0, top - (show - 1));
    const rowY = (ri: number) => my + mh - 6 - Math.round(((ri - bottom) / (show - 1)) * (mh - 12));
    const nodeX = (ri: number, i: number) => {
      const n = rows[ri]!.length;
      return mx + Math.round(((i + 1) / (n + 1)) * mw);
    };
    // links first (dotted ink)
    for (let ri = bottom; ri < top; ri++) {
      rows[ri]!.forEach((n, i) => {
        for (const j of n.next ?? []) {
          if (j >= rows[ri + 1]!.length) continue;
          const x0 = nodeX(ri, i);
          const y0 = rowY(ri) - 4;
          const x1 = nodeX(ri + 1, j);
          const y1 = rowY(ri + 1) + 4;
          const walked = n.visited && rows[ri + 1]![j]!.visited;
          const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
          for (let s = 0; s <= steps; s++) {
            if (!walked && s % 2) continue;
            buf.set(Math.round(x0 + ((x1 - x0) * s) / steps), Math.round(y0 + ((y1 - y0) * s) / steps), walked ? BL[4]! : RU[3]!);
          }
        }
      });
    }
    for (let ri = bottom; ri <= top; ri++) {
      rows[ri]!.forEach((n, i) => {
        const cx = nodeX(ri, i);
        const cy = rowY(ri);
        if (n.current) {
          const seal = waxSeal();
          buf.blit(seal, cx - 6, cy - 6);
          nodeGlyph(buf, n.kind, cx, cy, BN[7]!);
        } else {
          nodeGlyph(buf, n.kind, cx, cy, n.kind === 'boss' || n.kind === 'elite' ? BL[3]! : n.visited ? faded : ink);
        }
      });
    }
    if (top < rows.length - 1) {
      for (let i = 0; i < 3; i++) buf.set(mx + mw / 2 - 2 + i * 2, my - 1, ink);
    }
  }
  // compass sits on the card's left edge, half over the view
  compassRose(buf, x - 14, y + 8, h.compass);
}

// ---- deck ------------------------------------------------------------------------------------------------------

/** Engraved small caps label on iron. */
function engrave(buf: PixelBuffer, s: string, x: number, y: number, align: 'left' | 'center' = 'left'): void {
  text(buf, s, x, y + 1, INK, { align });
  text(buf, s, x, y, ST[5]!, { align });
}

function deck(buf: PixelBuffer, h: ExplorationHud): void {
  const belt = h.belt ?? [];
  const slot = CELL + 2;
  const gap = 4;
  const beltW = belt.length * (slot + gap) - gap;
  const offW = slot;
  const inner = offW + 14 + beltW;
  const w = inner + 22;
  const x = Math.round((FP_W - w) / 2);
  const y = DECK_Y + 6;
  // the low iron rail along the bottom edge, and the central plaque rising from it
  panel(buf, 'iron', -9, FP_H - 12, FP_W + 18, 21);
  panel(buf, 'iron', x, y, w, FP_H - y + 9);
  // a strip of rust-leather under the slots, like a belt
  buf.fillRect(x + 6, y + 17, w - 12, 10, (px, py) => (py === y + 17 ? RU[3]! : py === y + 26 ? RU[0]! : (px + py) % 7 === 0 ? RU[1]! : RU[2]!));
  const sy = y + 9;
  let sx = x + 11;
  drawSlot(buf, sx, sy, h.offHand, { empty: '-' });
  engrave(buf, 'OFF', sx + slot / 2, sy + slot + 3, 'center');
  sx += slot + 6;
  buf.vline(sx, sy - 2, sy + slot + 1, ST[1]!);
  buf.vline(sx + 1, sy - 2, sy + slot + 1, ST[4]!);
  sx += 8;
  belt.forEach((e, i) => {
    drawSlot(buf, sx, sy, e, { hotkey: String(i + 1) });
    sx += slot + gap;
  });
  engrave(buf, 'BELT', x + 11 + slot + 14 + beltW / 2, sy + slot + 3, 'center');
  // stud the plaque
  for (const px of [x + 4, x + w - 5]) {
    buf.set(px, y + 30, ST[6]!);
    buf.set(px, y + 31, ST[2]!);
  }
}

/** Purely decorative: a strip of the light colour along the top edge when the light runs out (warning glow). */
function lowLightVignette(buf: PixelBuffer, light: number): void {
  if (light > 25) return;
  const strength = light <= 0 ? 0.55 : 0.3;
  for (let y = 0; y < FP_H; y++) {
    for (let x = 0; x < FP_W; x++) {
      const e = Math.min(x, y, FP_W - 1 - x, FP_H - 1 - y);
      const t = (1 - e / 26) * strength;
      if (t > bayer4(x, y)) buf.set(x, y, light <= 0 ? VI[0]! : S[0]!);
    }
  }
}

/** Draw the exploration HUD over a 480×270 frame. */
export function drawExplorationHud(buf: PixelBuffer, h: ExplorationHud): void {
  lowLightVignette(buf, h.light);
  lightPlaque(buf, h);
  minimapCard(buf, h);
  deck(buf, h);
}
