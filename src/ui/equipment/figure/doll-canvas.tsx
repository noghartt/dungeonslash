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

export function composeDoll(look: FigureLook): HTMLCanvasElement {
  const key = figureKey(look);
  const hit = cache.get(key);
  if (hit) return hit;
  niche ??= bufferToCanvas(paintNiche());
  const fig = paintHero(look);
  const out = createCanvas(FIG_W, FIG_H);
  const g = out.getContext('2d');
  if (!g) return out;
  g.imageSmoothingEnabled = false;
  g.drawImage(niche, 0, 0);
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
