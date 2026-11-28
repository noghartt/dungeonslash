/**
 * Shared pieces of the aftermath, death and extraction screens: a "haul" of item icons with counts (brought home,
 * lost below, kept in the pouch) and labelled stat lines.
 *
 * Test ids: `<testid>` on the haul (data-count = rows, data-units = Σ counts), `<testid>-item-<baseId>`.
 */
import type { ComponentChildren } from 'preact';
import { itemIcon } from '../../render/icons';
import { Icon, Tooltip } from '../base';
import { itemName } from './labels';
import type { ItemRow } from './model';

export function Haul({ rows, testid, tone = 'kept', empty, max = 18 }: { rows: ItemRow[]; testid: string; tone?: 'kept' | 'lost' | 'found'; empty: string; max?: number }) {
  const shown = rows.slice(0, max);
  const units = rows.reduce((n, r) => n + r.count, 0);
  return (
    <div class={`run-haul run-haul--${tone}`} data-testid={testid} data-count={rows.length} data-units={units}>
      {shown.map((r) => (
        <Tooltip key={`${r.baseId}|${r.rarity}`} title={itemName(r.baseId)} content={<div class="run-tip">{`${r.count > 1 ? `${r.count} × ` : ''}${r.rarity}${r.value ? ` · worth ${r.value} gold` : ''}`}</div>}>
          <span class={`run-haul__item run-haul__item--${r.rarity}`} data-testid={`${testid}-item-${r.baseId}`}>
            <Icon source={itemIcon(r.baseId, { rarity: r.rarity })} />
            {r.count > 1 && <span class="run-haul__count">{r.count}</span>}
          </span>
        </Tooltip>
      ))}
      {rows.length > max && <span class="run-haul__more">{`+${rows.length - max} more`}</span>}
      {!rows.length && <span class="run-haul__empty">{empty}</span>}
    </div>
  );
}

export function StatLine({ label, children, tone, testid }: { label: string; children: ComponentChildren; tone?: string; testid?: string }) {
  return (
    <div class={`run-stat ${tone ? `run-tone--${tone}` : ''}`} data-testid={testid}>
      <span class="run-stat__label">{label}</span>
      <span class="run-stat__value">{children}</span>
    </div>
  );
}
