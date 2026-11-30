/**
 * One item as the player sees it in a grid, an equipment slot or a shop: its art (rotated, scaled to fit), the
 * rarity glow, the stack count, scroll charges. Pressing it starts a drag; double / ctrl click quick-moves; right
 * click opens the context menu; hover shows `<ItemTooltip>`.
 *
 * Touch: a tap shows the tooltip (a second tap, or a press elsewhere, hides it); a long press on an owned item opens
 * its menu (Take / To the Vault is the double click, Split… the shift-drag, Rotate the R key); a long press on a
 * tile with its own right-click action (`onMenu`: a shop offer buys) only INSPECTS it — a hold never buys;
 * moving the finger picks the item up (drawn above the finger). A double tap does nothing more (the second tap
 * closes the tooltip the first opened).
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { baseOf, isBroken } from '../../sim/items';
import type { InstanceId, ItemInstance } from '../../sim/types';
import { Icon, useIconsVersion, clickFromTouch, hideTooltip, isTouch, pressGesture, showTooltip, touchTipOf, viewPoint } from '../base';
import { inv } from './actions';
import { armDrag, drag } from './drag';
import type { DragSource } from './drag';
import { hoveredItem, pointedItem } from './feedback';
import { fitScale } from './geometry';
import { CELL, itemArt } from './icon-source';
import { openMenu } from './menu';
import { ItemTooltip } from './tooltip';
import { WearPip } from './durability';
import type { ItemTooltipProps } from './tooltip';

export { fitScale };

export interface ItemArtProps {
  item: Pick<ItemInstance, 'baseId' | 'rarity' | 'relicId'>;
  rotated?: boolean;
  scale?: number;
  class?: string;
}

/**
 * The item's picture at native resolution × `scale`, rotated 90° clockwise when `rotated`. Whole scales go through
 * `<Icon>` (ui/base); a smaller fit (equipment slots) is blitted down nearest-neighbour here.
 */
export function ItemArt({ item, rotated = false, scale = 1, class: cls }: ItemArtProps) {
  const src = itemArt(item.baseId, item.rarity, item.relicId);
  if (scale >= 1) return <Icon source={src} rotated={rotated} scale={Math.round(scale)} class={`inv-art ${cls ?? ''}`} />;
  return <ScaledArt src={src} rotated={rotated} scale={scale} {...(cls ? { cls } : {})} />;
}

function ScaledArt({ src, rotated, scale, cls }: { src: HTMLCanvasElement; rotated: boolean; scale: number; cls?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sw = Math.max(1, Math.round(src.width * scale));
  const sh = Math.max(1, Math.round(src.height * scale));
  const w = rotated ? sh : sw;
  const h = rotated ? sw : sh;
  // the shared icon canvas is repainted in place when the art set changes (src/render/icons)
  const art = useIconsVersion();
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
  }, [src, rotated, sw, sh, w, art]);
  return <canvas ref={ref} class={`inv-art ${cls ?? ''}`} width={w} height={h} style={{ width: `${w}px`, height: `${h}px` }} />;
}

/** What a tile element carries when picked up without a pointer (the gamepad, `pad.ts`). */
export interface TileInfo {
  source: DragSource;
  item: ItemInstance;
  slot: boolean;
}
const tiles = new WeakMap<Element, TileInfo>();

/** The tile info of an `.inv-item` element (null for anything else). */
export function tileInfo(el: Element | null): TileInfo | null {
  return (el && tiles.get(el)) ?? null;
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
  /** Right click (default: the item's context menu). Mouse only: a long press on such a tile shows its tooltip. */
  onMenu?: (item: ItemInstance, at: { clientX: number; clientY: number }) => void;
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
  const pointed = pointedItem.value === item.id;
  const classes = ['inv-item', `inv-item--${item.rarity}`, dim ? 'inv-item--dim' : '', mark || pointed ? 'inv-item--mark' : '', pointed ? 'inv-item--pointed' : '', lifted ? 'inv-item--lifted' : '', item.foundThisRun ? 'inv-item--found' : '', isBroken(item) ? 'inv-item--broken' : '']
    .filter(Boolean)
    .join(' ');
  const showTip = (el: HTMLElement, touch?: { x: number; y: number }): void => {
    if (drag.peek()) return;
    showTooltip(el, owned ? <ItemTooltip itemId={item.id} {...tip} /> : <ItemTooltip item={item} {...tip} />, undefined, el, { rarity: item.rarity, lock: 'key', ...(touch ? { touch } : {}) });
  };
  const openItemMenu = (clientX: number, clientY: number, touch: boolean): void => {
    hideTooltip();
    if (onMenu) onMenu(item, { clientX, clientY });
    else if (owned) openMenu(item.id, clientX, clientY, touch);
  };
  return (
    <div
      ref={(el) => {
        if (el) tiles.set(el, { source: src, item, slot });
      }}
      class={classes}
      style={{ width: `${w}px`, height: `${h}px`, ...style }}
      data-testid={testid ?? `inv-item-${item.id}`}
      data-item={item.id}
      data-base={item.baseId}
      data-rarity={item.rarity}
      data-stack={item.stack}
      data-rotated={rotated ? 'true' : 'false'}
      onPointerDown={(e) => {
        // only the first finger on the glass works an item; a second one is for the touch bar
        if (isTouch(e) && !e.isPrimary) return;
        const disarm = armDrag(e, src, item, { slots: slot });
        if (!isTouch(e) || drag.peek()) return;
        const el = e.currentTarget as HTMLElement;
        const wasOpen = touchTipOf(el);
        pressGesture(e, {
          onHold: (x, y) => {
            disarm();
            // the touch spelling of a right click opens the item menu; a custom right-click action (buying) is
            // never taken by a finger held still: it inspects
            if (owned && !onMenu) openItemMenu(x, y, true);
            else showTip(el, viewPoint(x, y));
          },
          onTap: (x, y) => {
            if (wasOpen) hideTooltip(el);
            else showTip(el, viewPoint(x, y));
          },
        });
      }}
      onDblClick={(e) => {
        e.preventDefault();
        // a finger's second tap closes the tooltip it opened: moving the item then would be a nasty surprise
        // (Take / To the Vault is in the long-press menu)
        if (clickFromTouch(e)) return;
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
        // a long press on Android also says `contextmenu`: the long-press recogniser answers it
        if (isTouch(e as MouseEvent & { pointerType?: string })) return;
        openItemMenu(e.clientX, e.clientY, false);
      }}
      onPointerEnter={(e) => {
        if (isTouch(e)) return;
        hoveredItem.value = item.id as InstanceId;
        showTip(e.currentTarget as HTMLElement);
      }}
      onPointerLeave={(e) => {
        if (isTouch(e)) return;
        if (hoveredItem.peek() === item.id) hoveredItem.value = null;
        hideTooltip(e.currentTarget);
      }}
    >
      <ItemArt item={item} rotated={rotated} scale={scale} />
      {base.maxStack > 1 && item.stack > 1 && <span class="inv-item__stack">{item.stack}</span>}
      {base.spell?.form === 'scroll' && item.charges !== undefined && <span class="inv-item__charges">{item.charges}</span>}
      <WearPip item={item} />
      {children}
    </div>
  );
}
