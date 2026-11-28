/**
 * `<GridView gridId>`: one grid (stash, pockets, loot, a backpack, a belt, any container's inner grid) as 24×24
 * cells with its items on top, a drop target for drags. While an item is carried over it, the cells the sim's
 * `canPlace` reports are tinted green (fits), gold (merges into a stack / swaps) or red (refused).
 *
 * Test ids: cells `<prefix>-cell-<x>-<y>` (`cells` grids) or `<prefix>-slot-<x>` (one-row `slots` grids:
 * pockets, belts, scroll case), the grid `<prefix>-grid`, items `inv-item-<instanceId>` with `data-base`.
 */
import type { ComponentChildren } from 'preact';
import { state } from '../../app/store';
import { findGrid } from '../../sim/inventory';
import { itemSize } from '../../sim/items';
import type { GameState, GridId, ItemInstance } from '../../sim/types';
import { drag, footprint } from './drag';
import { CELL } from './icon-source';
import { ItemTile } from './item-tile';
import { useInventoryLayer } from './layer';

/** Default test-id prefix of a grid: stash, pocket, loot, belt / backpack / pouch (equipped), container-<id>. */
export function gridPrefix(s: GameState, gridId: GridId): string {
  if (gridId === 'stash') return 'stash';
  if (gridId === 'pockets') return 'pocket';
  if (gridId === 'loot') return 'loot';
  const id = gridId.slice(5);
  const eq = s.hero?.inventory.equipment;
  if (eq?.belt?.id === id) return 'belt';
  if (eq?.backpack?.id === id) return 'backpack';
  if (eq?.pouch?.id === id) return 'pouch';
  return `container-${id}`;
}

export interface GridViewProps {
  gridId: GridId;
  /** Test-id prefix (default `gridPrefix`). */
  testid?: string;
  /** Rows visible before the grid scrolls vertically (the stash). */
  rows?: number;
  /** Search / filter: false = dimmed, true = highlighted, null = neutral. */
  match?: ((item: ItemInstance) => boolean | null) | null;
  /** Shown instead of the grid when it does not exist (no backpack equipped). */
  empty?: ComponentChildren;
  class?: string;
}

export function GridView({ gridId, testid, rows, match, empty, class: cls }: GridViewProps) {
  const layer = useInventoryLayer();
  const s = state.value;
  const grid = findGrid(s, gridId);
  if (!grid) return (
    <>
      {empty ?? null}
      {layer}
    </>
  );
  const prefix = testid ?? gridPrefix(s, gridId);
  const slots = grid.mode === 'slots';
  const d = drag.value;
  const over = d?.target?.kind === 'grid' && d.target.gridId === gridId ? d : null;
  const check = over?.check ?? null;

  const cells: ComponentChildren[] = [];
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      const tid = slots ? (grid.h === 1 ? `${prefix}-slot-${x}` : `${prefix}-slot-${x}-${y}`) : `${prefix}-cell-${x}-${y}`;
      cells.push(<div key={`c${x}-${y}`} class={`inv-cell ${slots ? 'inv-cell--slot' : ''}`} data-testid={tid} data-x={x} data-y={y} style={{ left: `${x * CELL}px`, top: `${y * CELL}px` }} />);
    }
  }

  const hints: ComponentChildren[] = [];
  if (check) {
    const tone = !check.ok ? 'bad' : check.mergeInto || check.swapWith ? 'merge' : 'ok';
    for (const c of check.cells) {
      if (c.x < 0 || c.y < 0 || c.x >= grid.w || c.y >= grid.h) continue;
      hints.push(<div key={`h${c.x}-${c.y}`} class={`inv-hint inv-hint--${tone}`} style={{ left: `${c.x * CELL}px`, top: `${c.y * CELL}px` }} />);
    }
    // the whole footprint outlined, also where it hangs over the edge
    if (over?.target?.kind === 'grid' && !check.mergeInto) {
      const f = slots ? { w: 1, h: 1 } : footprint(over.item, over.rotated);
      hints.push(
        <div
          key="foot"
          class={`inv-foot inv-foot--${tone}`}
          data-testid={`${prefix}-footprint`}
          data-ok={check.ok ? 'true' : 'false'}
          style={{ left: `${over.target.x * CELL}px`, top: `${over.target.y * CELL}px`, width: `${f.w * CELL}px`, height: `${f.h * CELL}px` }}
        />,
      );
    }
  }

  const height = grid.h * CELL;
  const viewport = rows !== undefined && rows < grid.h ? rows * CELL : undefined;
  return (
    <div class={`inv-grid ${slots ? 'inv-grid--slots' : ''} ${cls ?? ''}`} data-testid={`${prefix}-grid`} data-grid-id={gridId}>
      <div class={`inv-grid__scroll ${viewport ? 'ds-scroll inv-grid__scroll--y' : ''}`} style={viewport ? { height: `${viewport}px` } : undefined} data-autoscroll={viewport ? '' : undefined}>
        <div
          class="inv-grid__body"
          data-drop="grid"
          data-grid={gridId}
          data-w={grid.w}
          data-h={grid.h}
          data-mode={grid.mode}
          style={{ width: `${grid.w * CELL}px`, height: `${height}px` }}
        >
          {cells}
          {grid.items.map((p) => {
            const f = slots ? { w: 1, h: 1 } : itemSize(p.item);
            const m = match ? match(p.item) : null;
            return (
              <ItemTile
                key={p.item.id}
                item={p.item}
                slot={slots}
                w={f.w * CELL}
                h={f.h * CELL}
                dim={m === false}
                mark={m === true}
                style={{ position: 'absolute', left: `${p.x * CELL}px`, top: `${p.y * CELL}px` }}
              />
            );
          })}
          {hints}
        </div>
      </div>
      {layer}
    </div>
  );
}
