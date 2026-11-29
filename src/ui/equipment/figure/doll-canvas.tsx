/**
 * `<DollFigure>`: the niche, the hero wearing their gear and the items in their hands, composited into one canvas
 * (108×232 view px). Layers: niche → items leaning on the wall → backpack → body → held items → gripping hands →
 * a lantern hung on the belt. Cached per figure look.
 */
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { ItemBaseId } from '../../../data/ids';
import { bufferToCanvas, createCanvas } from '../../../render/pixel/canvas';
import type { Hero } from '../../../sim/types';
import { equipmentIcon } from '../icons';
import { FIG_H, FIG_W, paintHero, placeHeld } from './hero';
import type { HeldPlacement } from './hero';
import { figureKey, figureLook } from './look';
import type { FigureLook, GearLook } from './look';
import { paintNiche } from './niche';

let niche: HTMLCanvasElement | null = null;
const cache = new Map<string, HTMLCanvasElement>();

function icon(g: GearLook): HTMLCanvasElement {
  return equipmentIcon(g.base as ItemBaseId, g.rarity, g.relicId);
}

export function composeDoll(look: FigureLook, opts: { niche?: boolean } = {}): HTMLCanvasElement {
  const bare = opts.niche === false;
  const key = `${bare ? 'bare:' : ''}${figureKey(look)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const fig = paintHero(look);
  const out = createCanvas(FIG_W, FIG_H);
  const g = out.getContext('2d', bare ? { willReadFrequently: true } : undefined);
  if (!g) return out;
  g.imageSmoothingEnabled = false;
  if (!bare) {
    niche ??= bufferToCanvas(paintNiche());
    g.drawImage(niche, 0, 0);
  }
  const held: { c: HTMLCanvasElement; at: HeldPlacement }[] = [];
  for (const [slot, side, usable] of [
    ['mainHand', look.mainSide, look.mainHeld],
    ['offHand', 'L', look.offHeld],
  ] as const) {
    const it = look.gear[slot];
    if (!it) continue;
    const c = icon(it);
    const grip = fig.grips[side];
    held.push({ c, at: placeHeld(it.base, c.width, c.height, grip, side, usable && grip.present) });
  }
  const draw = (h: { c: HTMLCanvasElement; at: HeldPlacement }): void => {
    if (!h.at.rotate) {
      g.drawImage(h.c, h.at.x, h.at.y);
      return;
    }
    g.save();
    // 90° counter-clockwise: the right end of the icon goes to the top
    g.translate(h.at.x, h.at.y + h.c.width);
    g.rotate(-Math.PI / 2);
    g.drawImage(h.c, 0, 0);
    g.restore();
  };
  for (const h of held) if (h.at.mode === 'lean') draw(h);
  g.drawImage(bufferToCanvas(fig.back), 0, 0);
  g.drawImage(bufferToCanvas(fig.body), 0, 0);
  if (look.beltLantern) {
    const c = icon(look.beltLantern);
    g.drawImage(c, Math.round(fig.beltHook.x - c.width / 2), fig.beltHook.y);
  }
  for (const h of held) if (h.at.mode !== 'lean' && !h.at.front) draw(h);
  g.drawImage(bufferToCanvas(fig.hands), 0, 0);
  for (const h of held) if (h.at.front) draw(h);
  if (cache.size > 24) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return out;
}

/** Size of `dollThumb` and the figure rows it shows (the crown of the head to the floor, at half size). */
export const THUMB_W = FIG_W / 2;
export const THUMB_H = 99;
const THUMB_TOP = 24;
const INK = 0xff080405;

/**
 * The hero as equipped at half size, without the niche (the battle deck's body bay): each 2 × 2 block of the
 * figure becomes its commonest colour, then the silhouette gets a fresh 1 px ink line, so the small figure keeps
 * a clean outline instead of half of the big one's.
 */
export function dollThumb(look: FigureLook): HTMLCanvasElement {
  const key = `thumb:${figureKey(look)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = createCanvas(THUMB_W, THUMB_H);
  const src = composeDoll(look, { niche: false }).getContext('2d', { willReadFrequently: true });
  const g = out.getContext('2d');
  if (!src || !g) return out;
  const from = new Uint32Array(src.getImageData(0, 0, FIG_W, FIG_H).data.buffer);
  const img = g.createImageData(THUMB_W, THUMB_H);
  const to = new Uint32Array(img.data.buffer);
  for (let y = 0; y < THUMB_H; y++) {
    for (let x = 0; x < THUMB_W; x++) {
      const block: number[] = [];
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const sy = THUMB_TOP + y * 2 + dy;
          if (sy >= FIG_H) continue;
          const c = from[sy * FIG_W + x * 2 + dx]!;
          if (c >>> 24 >= 128) block.push(c);
        }
      }
      if (block.length < 2) continue;
      // the commonest colour; ink only when the block is all outline
      let best = block[0]!;
      let bestN = 0;
      for (const c of block) {
        const n = block.reduce((k, o) => k + (o === c ? 1 : 0), 0) + (c === INK ? -1.5 : 0);
        if (n > bestN) {
          bestN = n;
          best = c;
        }
      }
      to[y * THUMB_W + x] = best | 0xff000000;
    }
  }
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < THUMB_W && y < THUMB_H && to[y * THUMB_W + x]! >>> 24 !== 0 && to[y * THUMB_W + x] !== INK;
  const edge: number[] = [];
  for (let y = 0; y < THUMB_H; y++) for (let x = 0; x < THUMB_W; x++) if (to[y * THUMB_W + x]! >>> 24 === 0 && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) edge.push(y * THUMB_W + x);
  for (const i of edge) to[i] = INK;
  g.putImageData(img, 0, 0);
  if (cache.size > 24) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return out;
}

/**
 * Where a body part is on `dollThumb`, in its pixels (the hero faces us: the right arm is on our left). Rectangles
 * of neighbours may overlap slightly; test the smaller part first.
 */
export function dollThumbRect(part: 'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR'): { x: number; y: number; w: number; h: number } {
  switch (part) {
    case 'head':
      return { x: 20, y: 2, w: 14, h: 15 };
    case 'torso':
      return { x: 16, y: 18, w: 22, h: 33 };
    case 'armR':
      return { x: 7, y: 19, w: 10, h: 41 };
    case 'armL':
      return { x: 37, y: 19, w: 10, h: 41 };
    case 'legR':
      return { x: 17, y: 51, w: 10, h: 44 };
    case 'legL':
      return { x: 27, y: 51, w: 10, h: 44 };
  }
}

export function DollFigure({ hero, maxHp, x, y }: { hero: Hero; maxHp: number; x: number; y: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const look = figureLook(hero, maxHp);
  const src = composeDoll(look);
  useLayoutEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, FIG_W, FIG_H);
    g.drawImage(src, 0, 0);
  }, [src]);
  return (
    <canvas
      ref={ref}
      class={`eq-doll__figure ${look.deathsDoor ? 'eq-doll__figure--dd' : ''}`}
      width={FIG_W}
      height={FIG_H}
      style={{ left: `${x}px`, top: `${y}px`, width: `${FIG_W}px`, height: `${FIG_H}px` }}
      data-testid="eq-figure"
      data-deaths-door={look.deathsDoor ? 'true' : undefined}
      data-look={figureKey(look)}
      role="img"
      aria-label="The hero as equipped"
    />
  );
}
