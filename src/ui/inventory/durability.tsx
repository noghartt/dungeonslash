/**
 * Item durability in the UI (post-MVP, ADR 0031): the tooltip's durability bar and the small wear pip on item
 * tiles (grids, the paper doll, shop rows). Reads sim/items only; the rules live there.
 */
import { baseOf, durabilityOf, maxDurability, wearState } from '../../sim/items';
import type { ItemInstance, WearState } from '../../sim/types';

const STATE_WORDS: Record<WearState, string> = { whole: 'Sound', worn: 'Worn', broken: 'Broken' };

/** Tooltip block: "Durability 31/45" with a bar and what wear costs, for items that wear. */
export function DurabilityBlock({ item }: { item: ItemInstance }) {
  const max = maxDurability(item);
  const state = wearState(item);
  if (max <= 0 || !state) return null;
  const current = durabilityOf(item);
  const pct = Math.round((100 * current) / max);
  const base = baseOf(item);
  const what = base.armor ? 'armour' : 'damage';
  const note = state === 'broken' ? 'Broken: gives nothing until a smith mends it' : state === 'worn' ? `Worn: 10% less ${what}` : null;
  return (
    <div class={`inv-tip__lines inv-dur inv-dur--${state}`} data-testid="item-tooltip-durability" data-durability={current} data-max={max} data-state={state}>
      <div class="inv-dur__row">
        <span>
          Durability {current}/{max}
        </span>
        <span class="inv-dur__state">{STATE_WORDS[state]}</span>
      </div>
      <div class="inv-dur__bar">
        <div class="inv-dur__fill" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
      {note && <div class="inv-dur__note">{note}</div>}
    </div>
  );
}

/**
 * The wear pip on a tile: nothing for a sound item, a short amber bar for a scuffed one (below 75 %), red when
 * worn, and a broken item gets a red cross over its art. `testid` names it for the e2e driver.
 */
export function WearPip({ item, testid }: { item: ItemInstance; testid?: string }) {
  const max = maxDurability(item);
  const state = wearState(item);
  if (max <= 0 || !state) return null;
  const current = durabilityOf(item);
  if (state === 'whole' && current >= max * 0.75) return null;
  const pct = Math.max(0, Math.min(100, Math.round((100 * current) / max)));
  const id = testid ?? `inv-wear-${item.id}`;
  if (state === 'broken') return <span class="inv-wear inv-wear--broken" data-testid={id} data-state="broken" title="Broken" />;
  return (
    <span class={`inv-wear inv-wear--${state}`} data-testid={id} data-state={state} title={`Durability ${current}/${max}`}>
      <span class="inv-wear__fill" style={{ width: `${pct}%` }} />
    </span>
  );
}
