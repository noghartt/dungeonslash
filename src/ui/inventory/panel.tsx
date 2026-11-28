/**
 * Composed pieces: `<InventoryPanel>` (paper doll + pockets + belt + backpack + secure pouch + prepared scrolls)
 * and `<LootPanel>` (a loot pile with Take all). Test ids: `inventory-panel`, `loot-panel`, `loot-take-all`.
 */
import type { ComponentChildren } from 'preact';
import { hero as heroSignal, state } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import { countItems, findGrid, quickMove } from '../../sim/inventory';
import { uiIcon } from '../../render/icons';
import type { UiIconName } from '../../render/icons';
import type { ItemBaseId } from '../../data/ids';
import type { Hero } from '../../sim/types';
import { baseOf, itemName } from '../../sim/items';
import type { GridId, ItemInstance, Result } from '../../sim/types';
import { Button, Icon, Panel, hideTooltip, showTooltip } from '../base';
import { perform } from './actions';
import { flash } from './feedback';
import { reasonText } from './labels';
import { BeltSlots, EquipmentDoll, Pockets, ScrollSlots } from './equipment';
import { GridView } from './grid-view';

export function Well({ label, extra, children, class: cls, testid }: { label: ComponentChildren; extra?: ComponentChildren; children: ComponentChildren; class?: string; testid?: string }) {
  return (
    <div class={`inv-well ${cls ?? ''}`} data-testid={testid}>
      <div class="inv-well__label">
        <span>{label}</span>
        {extra !== undefined && <span class="inv-well__extra">{extra}</span>}
      </div>
      {children}
    </div>
  );
}

export interface InventoryPanelProps {
  title?: ComponentChildren;
  actions?: ComponentChildren;
  /** Search / filter highlight passed to every grid. */
  match?: ((item: ItemInstance) => boolean | null) | null;
  /** Without the panel frame (embedded in another panel, e.g. the character screen's Gear tab). */
  bare?: boolean;
  class?: string;
}

/** Everything the hero wears and carries, in one framed panel (≈ 366×280 view px; bare ≈ 356×250). */
export function InventoryPanel({ title, actions, match, bare = false, class: cls }: InventoryPanelProps) {
  const h = heroSignal.value;
  if (!h) return null;
  const eq = h.inventory.equipment;
  const belt = eq.belt;
  const pack = eq.backpack;
  const pouch = eq.pouch;
  const m = match ?? null;
  const body = (
      <div class="inv-panel__cols">
        <EquipmentDoll />
        <div class="inv-panel__bags">
          <div class="inv-panel__row">
            <Well label="Pockets">
              <Pockets />
            </Well>
            <Well label="Belt" extra={belt?.contents ? `${belt.contents.w}` : undefined} class="inv-grow">
              <BeltSlots />
            </Well>
          </div>
          <div class="inv-panel__row inv-panel__row--top">
            <Well label={pack ? baseOf(pack).name : 'Backpack'} extra={pack?.contents ? `${pack.contents.w}×${pack.contents.h}` : undefined} testid="backpack-well">
              {pack?.contents ? <GridView gridId={pack.contents.id} testid="backpack" match={m} /> : <div class="inv-none inv-none--pack">No backpack</div>}
            </Well>
            <Well label="Pouch" extra="safe" testid="pouch-well">
              {pouch?.contents ? <GridView gridId={pouch.contents.id} testid="pouch" match={m} /> : <div class="inv-none">None</div>}
            </Well>
          </div>
          <div class="inv-panel__row">
            <Well label="Prepared scrolls" extra={`${h.inventory.scrolls.filter(Boolean).length}/${h.inventory.scrolls.length}`}>
              <ScrollSlots />
            </Well>
          </div>
          <Supplies hero={h} />
        </div>
      </div>
  );
  if (bare) {
    return (
      <div class={`inv-panel inv-panel--bare ${cls ?? ''}`} data-testid="inventory-panel">
        {body}
      </div>
    );
  }
  return (
    <Panel title={title ?? h.name} actions={actions} class={`inv-panel ${cls ?? ''}`} testid="inventory-panel">
      {body}
    </Panel>
  );
}

const SUPPLIES: { label: string; icon: UiIconName; bases: ItemBaseId[] }[] = [
  { label: 'Rations', icon: 'ration', bases: ['ration'] },
  { label: 'Torch bundles', icon: 'torch', bases: ['torch_bundle'] },
  { label: 'Blood vials', icon: 'heart', bases: ['blood_vial', 'greater_blood_vial'] },
  { label: 'Bandages, tourniquets, splints, antiseptic', icon: 'plus', bases: ['bandage', 'tourniquet', 'splint', 'antiseptic'] },
  { label: 'Crypt keys', icon: 'key', bases: ['crypt_key'] },
  { label: 'Gold coins carried (lost on death unless in the pouch)', icon: 'gold', bases: ['gold_coins'] },
];

/** What keeps the hero alive down there, counted over everything carried (sim `countItems`). */
export function Supplies({ hero }: { hero: Hero }) {
  return (
    <div class="inv-supplies" data-testid="inv-supplies">
      {SUPPLIES.map((s) => {
        const n = s.bases.reduce((sum, b) => sum + countItems(hero, b), 0);
        return (
          <span
            key={s.label}
            class={`inv-supply ${n ? '' : 'inv-supply--none'}`}
            data-testid={`inv-supply-${s.icon}`}
            data-count={n}
            onPointerEnter={(e) => showTooltip(e.currentTarget, <div class="inv-tip inv-tip--small">{`${n} carried, everywhere on you`}</div>, s.label, e.currentTarget)}
            onPointerLeave={(e) => hideTooltip(e.currentTarget)}
          >
            <Icon source={uiIcon(s.icon)} />
            <span>{n}</span>
          </span>
        );
      })}
    </div>
  );
}

/**
 * Take everything that fits from a loot pile (Take all): every item is tried (a big one that does not fit does not
 * stop the small ones), each first on a copy so a refusal costs no error sound per item, then committed through
 * game.act; one note says how many stayed and why. Returns the counts.
 */
export function takeAllFrom(gridId: GridId): { took: number; left: number } {
  // try every item (a big one that does not fit must not stop the small ones); each move is first tried on a
  // copy so a refusal costs no error sound per item, then committed through game.act
  const ids = (findGrid(state.peek(), gridId)?.items ?? []).map((p) => p.item.id);
  const copy = structuredClone(state.peek());
  let took = 0;
  let left = 0;
  let why: Result<unknown> | null = null;
  for (const id of ids) {
    const trial = quickMove(copy, id);
    if (!trial.ok) {
      left += 1;
      why = trial;
      continue;
    }
    const res = perform('quickMove', (s) => quickMove(s, id), null);
    if (res?.ok) took += 1;
  }
  if (took) uiSound('pickup');
  if (left && why && !why.ok) flash(`${left} left behind: ${reasonText(why.reason, why.message)}`);
  return { took, left };
}

export interface LootPanelProps {
  gridId?: GridId;
  title?: ComponentChildren;
  /** Visible rows before scrolling. */
  rows?: number;
  class?: string;
}

/** A loot pile: drag items out, double click to take one, Take all to stow everything that fits. */
export function LootPanel({ gridId = 'loot', title = 'Spoils', rows, class: cls }: LootPanelProps) {
  const grid = findGrid(state.value, gridId);
  const count = grid?.items.length ?? 0;
  const takeAll = (): void => {
    takeAllFrom(gridId);
  };
  return (
    <Panel
      title={title}
      class={`inv-loot ${cls ?? ''}`}
      testid="loot-panel"
      actions={
        <Button testid="loot-take-all" size="small" disabled={!count} onClick={takeAll} sound={null} title="Stow everything that fits">
          Take all
        </Button>
      }
    >
      {grid ? <GridView gridId={gridId} testid="loot" {...(rows !== undefined ? { rows } : {})} /> : <div class="inv-none">Nothing here</div>}
      {grid && !count && <div class="inv-none">Picked clean</div>}
    </Panel>
  );
}

/** "Name ×3" for logs and labels. */
export const itemLabel = (item: ItemInstance): string => `${itemName(item)}${item.stack > 1 ? ` ×${item.stack}` : ''}`;
