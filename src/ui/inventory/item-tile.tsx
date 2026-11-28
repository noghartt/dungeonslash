/**
 * One item as the player sees it in a grid, an equipment slot or a shop: its art (rotated, scaled to fit), the
 * rarity glow, the stack count, scroll charges. Pressing it starts a drag; double / ctrl click quick-moves; right
 * click opens the context menu; hover shows `<ItemTooltip>`.
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { baseOf } from '../../sim/items';
import type { InstanceId, ItemInstance } from '../../sim/types';
import { Icon, hideTooltip, showTooltip } from '../base';
import { inv } from './actions';
import { armDrag, drag } from './drag';
import type { DragSource } from './drag';
import { hoveredItem } from './feedback';
import { CELL, itemArt } from './icon-source';
import { openMenu } from './menu';
import { ItemTooltip } from './tooltip';
import type { ItemTooltipProps } from './tooltip';

const SCALES = [1, 0.75, 0.5, 0.375, 0.25];

/** Largest pixel-friendly scale at which a w×h picture fits a box (1 when it fits as is). */
export function fitScale(w: number, h: number, boxW: number, boxH: number): number {
  for (const s of SCALES) if (w * s <= boxW && h * s <= boxH) return s;
  return SCALES[SCALES.length - 1] ?? 0.25;
}

export interface ItemArtProps {
  item: Pick<ItemInstance, 'baseId' | 'rarity'>;
  rotated?: boolean;
  scale?: number;
  class?: string;
}

/**
 * The item's picture at native resolution × `scale`, rotated 90° clockwise when `rotated`. Whole scales go through
 * `<Icon>` (ui/base); a smaller fit (equipment slots) is blitted down nearest-neighbour here.
 */
export function ItemArt({ item, rotated = false, scale = 1, class: cls }: ItemArtProps) {
  const src = itemArt(item.baseId, item.rarity);
  if (scale >= 1) return <Icon source={src} rotated={rotated} scale={Math.round(scale)} class={`inv-art ${cls ?? ''}`} />;
  return <ScaledArt src={src} rotated={rotated} scale={scale} {...(cls ? { cls } : {})} />;
}

function ScaledArt({ src, rotated, scale, cls }: { src: HTMLCanvasElement; rotated: boolean; scale: number; cls?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sw = Math.max(1, Math.round(src.width * scale));
  const sh = Math.max(1, Math.round(src.height * scale));
  const w = rotated ? sh : sw;
  const h = rotated ? sw : sh;
  useLayoutEffect(() => {
    const c = ref.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    g.clearRect(0, 0, c.width, c.height);
    g.imageSmoothingEnabled = false;
    g.save();
    if (rotated) {
      g.translate(w, 0);
      g.rotate(Math.PI / 2);
    }
    g.drawImage(src, 0, 0, sw, sh);
    g.restore();
  }, [src, rotated, sw, sh, w]);
  return <canvas ref={ref} class={`inv-art ${cls ?? ''}`} width={w} height={h} style={{ width: `${w}px`, height: `${h}px` }} />;
}

export interface ItemTileProps {
  item: ItemInstance;
  /** What dragging it carries (default: the owned item). */
  source?: DragSource;
  /** Box in view pixels; the art is scaled down to fit when larger. */
  w: number;
  h: number;
  /** Slot-like place: drawn unrotated, picked up by its top-left cell. */
  slot?: boolean;
  dim?: boolean;
  mark?: boolean;
  /** Tooltip extras (price). */
  tip?: Omit<ItemTooltipProps, 'item' | 'itemId'>;
  testid?: string;
  /** Double / ctrl click (default: quick-move an owned item). */
  onActivate?: (item: ItemInstance) => void;
  /** Right click (default: the item's context menu). */
  onMenu?: (item: ItemInstance, e: MouseEvent) => void;
  style?: Record<string, string>;
  children?: ComponentChildren;
}

export function ItemTile({ item, source, w, h, slot = false, dim = false, mark = false, tip, testid, onActivate, onMenu, style, children }: ItemTileProps) {
  const base = baseOf(item);
  const rotated = !slot && item.rotated;
  const art = rotated ? { w: base.size.h * CELL, h: base.size.w * CELL } : { w: base.size.w * CELL, h: base.size.h * CELL };
  const scale = fitScale(art.w, art.h, w, h);
  const src: DragSource = source ?? { kind: 'item', itemId: item.id };
  const carried = drag.value;
  const lifted = !!carried && carried.source.itemId === item.id && carried.source.kind === src.kind && carried.count === undefined && !carried.split;
  const owned = src.kind === 'item';
  const activate = (): void => {
    if (onActivate) onActivate(item);
    else if (owned) inv.quickMove(item.id);
  };
  const classes = ['inv-item', `inv-item--${item.rarity}`, dim ? 'inv-item--dim' : '', mark ? 'inv-item--mark' : '', lifted ? 'inv-item--lifted' : '', item.foundThisRun ? 'inv-item--found' : '']
    .filter(Boolean)
    .join(' ');
  const showTip = (el: HTMLElement): void => {
    if (drag.peek()) return;
    showTooltip(el, owned ? <ItemTooltip itemId={item.id} {...tip} /> : <ItemTooltip item={item} {...tip} />, undefined, el);
  };
  return (
    <div
      class={classes}
      style={{ width: `${w}px`, height: `${h}px`, ...style }}
      data-testid={testid ?? `inv-item-${item.id}`}
      data-item={item.id}
      data-base={item.baseId}
      data-rarity={item.rarity}
      data-stack={item.stack}
      data-rotated={rotated ? 'true' : 'false'}
      onPointerDown={(e) => armDrag(e, src, item, { slots: slot })}
      onDblClick={(e) => {
        e.preventDefault();
        activate();
      }}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          activate();
        }
      }}
      onContextMenu={(e) => {
        if (drag.peek()) return;
        e.preventDefault();
        hideTooltip();
        if (onMenu) onMenu(item, e);
        else if (owned) openMenu(item.id, e.clientX, e.clientY);
      }}
      onPointerEnter={(e) => {
        hoveredItem.value = item.id as InstanceId;
        showTip(e.currentTarget as HTMLElement);
      }}
      onPointerLeave={(e) => {
        if (hoveredItem.peek() === item.id) hoveredItem.value = null;
        hideTooltip(e.currentTarget);
      }}
    >
      <ItemArt item={item} rotated={rotated} scale={scale} />
      {base.maxStack > 1 && <span class="inv-item__stack">{item.stack}</span>}
      {base.spell?.form === 'scroll' && item.charges !== undefined && <span class="inv-item__charges">{item.charges}</span>}
      {children}
    </div>
  );
}
