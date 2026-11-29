/**
 * `<ContainerModal itemId>`: a nested container's inner grid in a small floating window (not a blocking modal:
 * several can be open, items are dragged in and out of them, and the grids behind stay reachable). Move it by
 * its title bar; Esc closes the top one. Test ids: `container-<itemId>`, `container-<itemId>-close`, cells
 * `container-<itemId>-cell-<x>-<y>` / `-slot-<x>`.
 */
import { useEffect } from 'preact/hooks';
import { state } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import { findItem } from '../../sim/inventory';
import { baseOf, itemName } from '../../sim/items';
import type { InstanceId, ItemFilter } from '../../sim/types';
import { Button, Panel, hintSuffix } from '../base';
import { closeContainer, moveContainer, openContainers } from './containers-state';
import { stageScale } from './feedback';
import { GridView } from './grid-view';
import { CELL } from './icon-source';
import { KIND_LABELS } from './labels';

function filterText(filter: ItemFilter | undefined): string {
  if (!filter) return 'Holds anything that fits';
  const kinds = (filter.kinds ?? []).map((k) => KIND_LABELS[k].toLowerCase());
  const bases = (filter.baseIds ?? []).map((b) => b.replace(/_/g, ' '));
  const all = [...kinds, ...bases];
  return all.length ? `Holds ${all.join(', ')}` : 'Holds anything that fits';
}

export interface ContainerModalProps {
  itemId: InstanceId;
  x?: number;
  y?: number;
  onClose?: () => void;
}

export function ContainerModal({ itemId, x = 160, y = 40, onClose }: ContainerModalProps) {
  const found = findItem(state.value, itemId);
  const close = onClose ?? (() => closeContainer(itemId));
  const gone = !found?.item.contents;
  useEffect(() => {
    if (gone) close();
  }, [gone]);
  if (!found || !found.item.contents) return null;
  const grid = found.item.contents;
  const width = Math.max(110, grid.w * CELL + 18);
  const startMove = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    const scale = stageScale();
    const move = (ev: PointerEvent): void => {
      const nx = Math.round(x + (ev.clientX - sx) / scale);
      const ny = Math.round(y + (ev.clientY - sy) / scale);
      moveContainer(itemId, Math.max(0, Math.min(640 - width, nx)), Math.max(0, Math.min(340, ny)));
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  };
  return (
    <div class="inv-window" style={{ left: `${x}px`, top: `${y}px`, width: `${width}px` }} data-testid={`container-${itemId}`}>
      <Panel
        title={
          <span class="inv-window__handle" onPointerDown={startMove}>
            <span class={`inv-rarity--${found.item.rarity}`}>{itemName(found.item)}</span>
          </span>
        }
        actions={
          <Button testid={`container-${itemId}-close`} size="small" variant="ghost" sound="close" onClick={close} title={`Close${hintSuffix('back')}`}>
            x
          </Button>
        }
      >
        <GridView gridId={grid.id} testid={`container-${itemId}`} />
        <div class="inv-window__note">
          {filterText(grid.filter)}
          {baseOf(found.item).container?.stackLimit ? ` · stacks to ${baseOf(found.item).container?.stackLimit}` : ''}
        </div>
      </Panel>
    </div>
  );
}

/** Every open container window (rendered by the inventory layer). */
export function ContainerWindows() {
  const list = openContainers.value;
  return (
    <>
      {list.map((c) => (
        <ContainerModal key={c.itemId} itemId={c.itemId} x={c.x} y={c.y} />
      ))}
    </>
  );
}

/** Close every window (screen change). */
export function closeAllContainers(): void {
  if (openContainers.peek().length) {
    uiSound('close');
    openContainers.value = [];
  }
}
