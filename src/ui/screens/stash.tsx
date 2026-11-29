import { useState } from 'preact/hooks';
import { back, game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { gameStore, hero, state, village } from '../../app/store';
import { STASH_MAX_ROWS } from '../../data/ids';
import type { ItemKind } from '../../data/ids';
import { sortGrid } from '../../sim/inventory';
import type { SortKey } from '../../sim/inventory';
import { baseOf, itemName, itemTags } from '../../sim/items';
import { depositCoins, listServices, upgradePouch, upgradeVault, vaultUpgrade } from '../../sim/village';
import type { ItemInstance } from '../../sim/types';
import { Button, Panel, hintSuffix } from '../base';
import { GridView, InventoryPanel, KIND_LABELS, ask, flash, perform, reasonText } from '../inventory';

const FILTERS: { id: string; label: string; kinds: ItemKind[] | null }[] = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'gear', label: 'Gear', kinds: ['weapon', 'offhand', 'armor', 'jewelry'] },
  { id: 'supplies', label: 'Supplies', kinds: ['consumable', 'ammo', 'oil'] },
  { id: 'arcana', label: 'Arcana', kinds: ['scroll', 'tome', 'rune'] },
  { id: 'loot', label: 'Valuables', kinds: ['valuable', 'currency', 'key'] },
  { id: 'bags', label: 'Bags', kinds: ['belt', 'backpack', 'pouch', 'container', 'prosthetic'] },
];

const SORT_KEYS: { id: SortKey; label: string }[] = [
  { id: 'kind', label: 'Kind' },
  { id: 'size', label: 'Size' },
  { id: 'name', label: 'Name' },
  { id: 'value', label: 'Value' },
];

/** The Vault (GDD §7.1, §10, §11): the stash grid side by side with everything the hero carries. */
export function StashScreen(_props: ScreenProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sortBy, setSortBy] = useState(0);
  const sortKey = SORT_KEYS[sortBy % SORT_KEYS.length] ?? SORT_KEYS[0]!;
  const v = village.value;
  const h = hero.value;
  const stash = v.stash;
  const q = query.trim().toLowerCase();
  const kinds = FILTERS.find((f) => f.id === filter)?.kinds ?? null;
  const active = q.length > 0 || kinds !== null;
  const match = active
    ? (item: ItemInstance): boolean | null => {
        const base = baseOf(item);
        if (kinds && !kinds.includes(base.kind)) return false;
        if (!q) return null;
        const text = `${itemName(item)} ${base.name} ${KIND_LABELS[base.kind]} ${itemTags(item).join(' ')} ${item.rarity}`.toLowerCase();
        return text.includes(q) ? true : false;
      }
    : null;
  const hits = match ? stash.items.filter((p) => match(p.item) !== false).length : stash.items.length;

  const upgrade = ask(() => vaultUpgrade(v.vaultLevel), null);
  const pouchBig = v.pouchLevel >= 1;
  const pouchOffer = ask(() => listServices(state.value, 'vault'), []).find((o) => o.service === 'pouch_upgrade') ?? null;
  const vaultCost = upgrade?.nextCost ?? null;

  return (
    <div class="ds-screen stash-screen">
      <Panel
        title="The Vault"
        class="stash-panel"
        testid="stash-panel"
        actions={
          <span class="stash-gold" data-testid="stash-gold" title="Banked gold: never at risk">
            {v.gold} g
          </span>
        }
      >
        <div class="stash-tools">
          <input
            class="ds-input stash-search"
            type="search"
            placeholder="Search"
            value={query}
            data-testid="stash-search"
            onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
          />
          <Button testid="stash-sort" size="small" title={`Repack the stash by ${sortKey.label.toLowerCase()}`} onClick={() => perform('sortGrid', (s) => sortGrid(s, 'stash', sortKey.id), 'drop')}>
            Sort
          </Button>
          <Button testid="stash-sort-by" size="small" variant="ghost" title="Sort order" onClick={() => setSortBy((n) => (n + 1) % SORT_KEYS.length)}>
            by {sortKey.label.toLowerCase()}
          </Button>
          <span class="stash-count" data-testid="stash-count">
            {active ? `${hits} found` : `${stash.items.length} items`}
          </span>
        </div>
        <div class="stash-filters" role="tablist">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" class={`stash-filter ${filter === f.id ? 'stash-filter--on' : ''}`} data-testid={`stash-filter-${f.id}`} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <GridView gridId="stash" testid="stash" rows={11} match={match} />
        <div class="stash-foot">
          <span class="ds-label" data-testid="stash-rows" title="Stash rows (max 40)">
            {stash.h}/{STASH_MAX_ROWS}
          </span>
          <Button
            testid="stash-upgrade"
            size="small"
            disabled={!upgrade || vaultCost === null}
            title={upgrade ? (vaultCost === null ? 'The Vault is as deep as it goes (40 rows)' : `Dig four more rows for ${vaultCost} gold${vaultCost > v.gold ? ' (not enough gold)' : ''}`) : 'The Vault keeper is away'}
            class={vaultCost !== null && vaultCost > v.gold ? 'stash-poor' : ''}
            onClick={() => perform('upgradeVault', (s) => upgradeVault(s), 'purchase', true)}
          >
            {upgrade && vaultCost === null ? 'Rows max' : `+4 rows${vaultCost !== null ? ` ${vaultCost}g` : ''}`}
          </Button>
          <Button
            testid="stash-upgrade-pouch"
            size="small"
            disabled={pouchBig || !pouchOffer}
            title={pouchBig ? 'The secure pouch is 3×3: as large as it grows' : pouchOffer ? `Grow the secure pouch to 3×3 for ${pouchOffer.price} gold${pouchOffer.enabled ? '' : ` (${reasonText(pouchOffer.disabledReason)})`}` : 'The Vault keeper is away'}
            class={pouchOffer && !pouchBig && pouchOffer.price > v.gold ? 'stash-poor' : ''}
            onClick={() => perform('upgradePouch', (s) => upgradePouch(s), 'purchase', true)}
          >
            {pouchBig ? 'Pouch max' : `Pouch${pouchOffer ? ` ${pouchOffer.price}g` : ''}`}
          </Button>
          <Button
            testid="stash-deposit"
            size="small"
            title="Bank coins: every gold coin you carry goes into the Vault"
            onClick={() => {
              // a stub must not reach game.act (it would switch the app to skeleton mode): try a copy first
              try {
                depositCoins(structuredClone(gameStore.get()));
              } catch {
                flash('The Vault keeper is away');
                return;
              }
              const n = game.act((s) => depositCoins(s), 'depositCoins');
              flash(n ? `Banked ${n} gold` : 'No coins to bank', n ? 'ok' : 'bad');
            }}
          >
            Bank
          </Button>
        </div>
      </Panel>
      <InventoryPanel
        class="stash-inv"
        match={match}
        title={h ? `${h.name}` : 'Hero'}
        actions={
          <Button testid="stash-back" size="small" variant="ghost" sound="close" onClick={() => back()} title={`Back to Gravenhold${hintSuffix('back')}`}>
            Leave
          </Button>
        }
      />
    </div>
  );
}
