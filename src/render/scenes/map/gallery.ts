// Gallery group `map` (ui-run): the level map's sigils in every state and a chart of a generated level.
import type { GalleryEntry } from '../../pixel/gallery-types';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { drawText } from '../../pixel/font';
import { PAL } from '../../pixel/palette';
import { generateLevel, availableMoves } from '../../../sim/dungeon';
import { drawChart } from './draw';
import { glyph } from './glyphs';
import type { GlyphKind } from './glyphs';
import { MAP_RECT, layoutChart } from './model';
import type { NodeState } from './model';

const KINDS: GlyphKind[] = ['combat', 'elite', 'treasure', 'curio', 'trap', 'shrine', 'rest', 'merchant', 'event', 'exit', 'boss', 'unknown'];
const STATES: NodeState[] = ['known', 'reachable', 'current', 'visited', 'fled', 'unknown'];

function sigilSheet(): PixelBuffer {
  const cell = 34;
  const g = new PixelBuffer(60 + cell * KINDS.length, 14 + cell * STATES.length).fillRect(0, 0, 60 + cell * KINDS.length, 14 + cell * STATES.length, PAL.bone[5]!);
  STATES.forEach((st, row) => {
    drawText(g, st.toUpperCase(), 3, 14 + row * cell + 14, PAL.rust[1]!);
    KINDS.forEach((k, col) => {
      const b = glyph(k, st);
      g.blit(b, 60 + col * cell + Math.floor((cell - b.w) / 2), 14 + row * cell + Math.floor((cell - b.h) / 2));
    });
  });
  return g;
}

function sampleChart(): PixelBuffer {
  const map = generateLevel('ossuary', 2, 4242);
  // a walk of three rooms, the last one slipped past (fled)
  let pos: string | null = null as string | null;
  for (let i = 0; i < 3; i++) {
    const next: string = availableMoves(map, pos)[0]!;
    const n = map.nodes.find((x) => x.id === next)!;
    n.visited = true;
    if (i === 1) (n as typeof n & { fled?: boolean }).fled = true;
    pos = next;
  }
  for (const n of map.nodes) if (n.row <= 4) n.revealed = true;
  const chart = layoutChart(map, pos, availableMoves(map, pos));
  return drawChart(chart, { seed: 4242, title: 'THE RAT MOTHER' });
}

export const galleryEntries: GalleryEntry[] = [
  {
    id: 'map_sigils',
    group: 'map',
    w: 60 + 34 * KINDS.length,
    h: 14 + 34 * STATES.length,
    label: 'level-map sigils: room types × node states (fled = slipped past)',
    draw: (ctx) => putBuffer(ctx, sigilSheet()),
  },
  {
    id: 'map_chart',
    group: 'map',
    w: MAP_RECT.w,
    h: MAP_RECT.h,
    scale: 2,
    label: 'chart of an Ossuary level 2: walked trail, a fled room, fog',
    draw: (ctx) => putBuffer(ctx, sampleChart()),
  },
];
