/**
 * Loot rolls (GDD §9.1: lower light and higher magic find improve rarity; gold find scales coins).
 */
import { rngFrom } from '../../core/rng';
import type { Rng } from '../../core/rng';
import { LIGHT_BAND_MIN, LIGHT_BANDS } from '../../data/ids';
import type { ItemBaseId, LightBand } from '../../data/ids';
import { findRelic, getItemBase, getLootTable, itemBasesOfKind } from '../../data/items';
import type { GenContext, ItemInstance, LootEntry, LootTableId } from '../types';
import { generateItem } from './create';

/** Light band of a light value (same thresholds as sim/dungeon `lightBand`). */
export function bandOfLight(light: number): LightBand {
  for (const band of LIGHT_BANDS) if (light >= LIGHT_BAND_MIN[band]) return band;
  return 'pitch_black';
}

/** Magic find added by darkness (percent points) and extra rolls per light band. */
export const LIGHT_LOOT: Record<LightBand, { magicFind: number; extraRolls: number }> = {
  radiant: { magicFind: 0, extraRolls: 0 },
  dim: { magicFind: 10, extraRolls: 0 },
  shadowy: { magicFind: 25, extraRolls: 0 },
  dark: { magicFind: 45, extraRolls: 1 },
  pitch_black: { magicFind: 75, extraRolls: 1 },
};

/** Gold scales with depth: +25% per level below the first. */
export const GOLD_PER_DEPTH = 0.25;

/** A base of a kind for a depth, weighted by drop weight (minIlvl ≤ depth, weight > 0). Null when none. */
export function pickBaseOfKind(rng: Rng, kind: LootEntry['kind'], depth: number): ItemBaseId | null {
  if (!kind) return null;
  const pool = itemBasesOfKind(kind).filter((b) => b.dropWeight > 0 && (b.minIlvl ?? 1) <= depth);
  if (!pool.length) return null;
  return rng.weighted(pool, (b) => b.dropWeight).id;
}

/** Splits `count` units of a stackable base into stacks of at most `maxStack`. */
function stacksOf(baseId: ItemBaseId, count: number, ctx: GenContext, ilvl: number, magicFind: number): ItemInstance[] {
  const max = getItemBase(baseId).maxStack;
  const out: ItemInstance[] = [];
  let left = Math.max(1, count);
  while (left > 0) {
    const n = Math.min(max, left);
    out.push(generateItem(baseId, ctx, { ilvl, magicFind, count: n }));
    left -= n;
  }
  return out;
}

/**
 * Roll a loot table: `rolls` entries (+1 in dark / pitch black) chosen by weight among the active ones
 * (`lootEntryActive`); a `relicId` entry drops that unique; kind entries pick a base by drop weight among bases with `minIlvl ≤ depth`; item level =
 * depth; magic find = `magicFind` + darkness bonus (LIGHT_LOOT). Gold: `gold` range × (1 + 0.25 × (depth − 1)) ×
 * (1 + goldFind / 100) as `gold_coins` stacks. Advances `ctx.rng` and `ctx.ids`.
 */
/**
 * Is a loot entry live for this roll? `minDepth` / `maxDepth`, the base's `minIlvl` (base entries), the named
 * unique's `minIlvl` (relic entries), the light band (`lightBands`) and the save seed (`secret`: never without one).
 */
export function lootEntryActive(e: LootEntry, depth: number, band: LightBand, seed?: number): boolean {
  if ((e.minDepth ?? 1) > depth) return false;
  if (e.maxDepth !== undefined && depth > e.maxDepth) return false;
  if (e.baseId && (getItemBase(e.baseId).minIlvl ?? 1) > depth) return false;
  if (e.relicId) {
    const relic = findRelic(e.relicId);
    if (!relic || relic.baseId !== e.baseId || relic.minIlvl > depth) return false;
  }
  if (e.lightBands && !e.lightBands.includes(band)) return false;
  if (e.secret) {
    if (seed === undefined || e.secret.mod <= 0) return false;
    if ((((Math.floor(seed) % e.secret.mod) + e.secret.mod) % e.secret.mod) !== e.secret.rem) return false;
  }
  return true;
}

export function rollLoot(
  table: LootTableId,
  ctx: GenContext,
  opts: { depth: number; light: number; magicFind: number; goldFind: number; seed?: number },
): ItemInstance[] {
  const def = getLootTable(table);
  const rng = rngFrom(ctx.rng);
  const depth = Math.max(1, Math.floor(opts.depth));
  const band = bandOfLight(opts.light);
  const magicFind = opts.magicFind + LIGHT_LOOT[band].magicFind;
  const entries = def.entries.filter((e) => lootEntryActive(e, depth, band, opts.seed));
  const out: ItemInstance[] = [];
  const rolls = rng.int(def.rolls[0], def.rolls[1]) + (def.rolls[1] > 0 ? LIGHT_LOOT[band].extraRolls : 0);
  for (let i = 0; i < rolls && entries.length; i++) {
    const entry = rng.weighted(entries, (e) => e.weight);
    const baseId = entry.baseId ?? pickBaseOfKind(rng, entry.kind, depth);
    if (!baseId) continue;
    if (entry.relicId) {
      out.push(generateItem(baseId, ctx, { ilvl: depth, magicFind, rarity: 'relic', relicId: entry.relicId }));
      continue;
    }
    const count = entry.count ? rng.int(entry.count[0], entry.count[1]) : 1;
    if (count <= 0) continue;
    out.push(...stacksOf(baseId, count, ctx, depth, magicFind));
  }
  if (def.gold) {
    const raw = rng.int(def.gold[0], def.gold[1]);
    const gold = Math.round(raw * (1 + GOLD_PER_DEPTH * (depth - 1)) * (1 + Math.max(-100, opts.goldFind) / 100));
    if (gold > 0) out.push(...stacksOf('gold_coins', gold, ctx, depth, 0));
  }
  return out;
}
