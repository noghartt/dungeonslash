/**
 * `<ItemTooltip>`: everything about one item, read from sim/items (never recomputed here): name in its rarity
 * colour, base stats, implicit, affixes with tiers, relic powers, sockets, tags, set pieces and the synergies they
 * light up, requirements (unmet in red), size, value, flavour. Hold Shift to compare with what is equipped.
 */
import { state } from '../../app/store';
import { ATTRIBUTES } from '../../data/ids';
import type { AttributeId, EquipSlot } from '../../data/ids';
import { getAffix } from '../../data/affixes';
import { getItemBase, getRelic } from '../../data/items';
import { getSet } from '../../data/sets';
import { findItem } from '../../sim/inventory';
import { affixModifiers, baseOf, equipmentSynergies, formatModifier, foundUnitsOf, itemArmor, itemBonusParts, itemName, itemTags, itemValue } from '../../sim/items';
import { computeStats } from '../../sim/stats';
import { describeSpell } from '../../sim/combat';
import type { Hero, InstanceId, ItemInstance } from '../../sim/types';
import { activeShop, compareHeld } from './feedback';
import { LinkedText, Term, inputKind } from '../base';
import { attrTermId, rarityTermId } from '../../data/glossary';
import { sellPrice } from '../../sim/village';
import { KIND_LABELS, SLOT_LABELS } from './labels';
import { FleaTooltipLine } from './flea';
import { DurabilityBlock } from './durability';

const PART_WORDS: Record<string, string> = { head: 'head', torso: 'torso', armL: 'left arm', armR: 'right arm', legL: 'left leg', legR: 'right leg' };

const RARITY_NAMES = { common: 'Common', magic: 'Magic', rare: 'Rare', cursed: 'Cursed', relic: 'Relic' } as const;
const AFFIX_TYPE = { prefix: 'P', suffix: 'S', curse: 'C' } as const;

export interface ItemTooltipProps {
  /** An item to describe (shop offers, ghosts); with `itemId` the fresh owned item is looked up instead. */
  item?: ItemInstance;
  itemId?: InstanceId;
  /** A price line (shop): "Buy 40", "Sells for 12". */
  price?: { label: string; amount: number; affordable?: boolean };
  /** Show the compare column on Shift (off inside the compare column itself). */
  compare?: boolean;
  /** Small caption above the name ("Equipped"). */
  caption?: string;
  /** A red line under the name (a sealed scroll slot). */
  warning?: string;
}

function equippedSlotOf(hero: Hero | null, itemId: InstanceId): EquipSlot | null {
  if (!hero) return null;
  for (const [slot, it] of Object.entries(hero.inventory.equipment)) if (it?.id === itemId) return slot as EquipSlot;
  return null;
}

function subtitle(item: ItemInstance): string {
  const base = baseOf(item);
  const parts: string[] = [];
  if (base.weapon) parts.push(`${base.weapon.type}, ${base.weapon.hands === 2 ? 'two-handed' : 'one-handed'}`);
  else if (base.slots?.length) parts.push(SLOT_LABELS[base.slots[0] as EquipSlot] ?? KIND_LABELS[base.kind]);
  else parts.push(KIND_LABELS[base.kind]);
  return `${RARITY_NAMES[item.rarity]} ${parts.join(' ')}`.trim();
}

function Lines({ lines, cls }: { lines: string[]; cls?: string }) {
  if (!lines.length) return null;
  return (
    <div class={`inv-tip__lines ${cls ?? ''}`}>
      {lines.map((l, i) => (
        <div key={i}>
          <LinkedText text={l} />
        </div>
      ))}
    </div>
  );
}

function ItemCard({ item, hero, price, caption, warning, sells = null, flea = false }: { item: ItemInstance; hero: Hero | null; price?: ItemTooltipProps['price']; caption?: string; warning?: string; sells?: number | null; flea?: boolean }) {
  const base = baseOf(item);
  const name = itemName(item);
  const parts = itemBonusParts(item);

  // base block: damage, armour, capacity, light
  const core: string[] = [];
  if (base.weapon && base.weapon.damage[1] > 0) core.push(`${base.weapon.damage[0]}–${base.weapon.damage[1]} ${base.weapon.damageType} damage`);
  if (base.weapon?.ammo) core.push(`Fires ${getItemBase(base.weapon.ammo).name}`);
  if (base.armor) {
    const covers = Object.entries(base.armor.covers)
      .map(([p, f]) => (f === 1 ? (PART_WORDS[p] ?? p) : `${PART_WORDS[p] ?? p} ×${f}`))
      .join(', ');
    core.push(`Armour ${itemArmor(item)} (${covers})`);
  }
  if (base.container) {
    const c = base.container;
    const inside = item.contents?.items.length ?? 0;
    core.push(`${c.mode === 'slots' ? `${c.w * c.h} slots` : `Holds ${c.w}×${c.h}`}${inside ? `, ${inside} inside` : ''}`);
    if (c.stackLimit) core.push(`Stacks up to ${c.stackLimit}`);
    if (c.stashOnly) core.push('Vault only');
  }
  if (base.spell) core.push(base.spell.form === 'scroll' ? `Charges ${item.charges ?? 0}` : 'Unlimited casts, cooldown and essence');
  if (base.maxStack > 1) core.push(`Stack ${item.stack}/${base.maxStack}`);

  const implicit = parts.filter((p) => p.source.kind === 'item' && p.source.id === base.id).flatMap((p) => (p.bonus.modifiers ?? []).map(formatModifier));
  // a relic: its own powers, then each keystone it grants as one line (the keystone's rule is not repeated)
  const isRelic = item.rarity === 'relic' && !!item.relicId;
  const relicOwn = isRelic ? parts.filter((p) => p.source.kind === 'item' && p.source.id === item.relicId) : [];
  const keystones = isRelic ? parts.filter((p) => p.source.kind === 'item' && p.source.id.startsWith('keystone:')) : [];
  const keystoneRules = new Set(keystones.flatMap((k) => k.bonus.rules ?? []));
  const words = (r: string): string => r.replace(/_/g, ' ');
  const relicLines = relicOwn.flatMap((p) => [
    ...(p.bonus.modifiers ?? []).map(formatModifier),
    ...(p.bonus.rules ?? []).filter((r) => !keystoneRules.has(r)).map((r) => `Grants ${words(r)}`),
    ...(p.bonus.skills ?? []).map((s) => `Grants the skill ${words(s)}`),
    ...(p.bonus.triggers ?? []).map((t) => `On ${t.on}: ${t.effects.map((e) => e.kind).join(', ')}`),
  ]);
  const keystoneLines = keystones.map((k) => {
    const own = (k.bonus.rules ?? [])[0];
    const effects = [...(k.bonus.modifiers ?? []).map(formatModifier), ...(k.bonus.rules ?? []).slice(1).map((r) => `grants ${words(r)}`)];
    return `Keystone ${k.source.label}${own && words(own).toLowerCase() !== k.source.label.toLowerCase() ? ` (${words(own)})` : ''}${effects.length ? `: ${effects.join('; ')}` : ''}`;
  });

  const extra: string[] = [];
  if (base.weapon && base.weapon.sockets > 0) {
    for (let i = 0; i < base.weapon.sockets; i++) {
      const rune = item.sockets?.[i] ?? null;
      extra.push(rune ? `Socket: ${getItemBase(rune).name}` : 'Empty rune socket');
    }
  }
  if (base.rune) extra.push(`Socket into a weapon: ${base.rune.element} hits, ${base.rune.skill.replace(/_/g, ' ')}`);
  if (item.coating) extra.push(`Coated: ${getItemBase(item.coating.oil).name} (${item.coating.fightsLeft} fights)`);
  if (base.consumable) {
    const where = base.consumable.usableIn.map((u) => (u === 'combat' ? 'in a fight (from the belt)' : u === 'dungeon' ? 'in the dungeon (from anywhere you carry it)' : 'in the village'));
    extra.push(`Use ${where.join('; ')}`);
  }
  if (base.prosthetic) extra.push(`Fits ${base.prosthetic.sockets.join(' / ')} at the Surgeon (${base.prosthetic.fitCost} gold)`);
  // contract-8: the burial kit the Gravedigger hands a dead hero (worth 1 gold per unit to any merchant)
  if (item.charity) extra.push("The Gravedigger's charity: worth nothing to a merchant");
  // a stack that merged found and carried-in units (sim/items foundUnitsOf)
  if (item.foundThisRun) {
    const f = foundUnitsOf(item);
    extra.push(f >= item.stack ? 'Found this expedition' : `${f} of ${item.stack} found this expedition`);
  }
  if (base.carriedStressPerRoom) extra.push(`While carried: +${base.carriedStressPerRoom} stress per room`);
  for (const mod of base.carriedBonus?.modifiers ?? []) extra.push(`While carried: ${formatModifier(mod)}`);

  // tags, set, synergies of the hero's current gear
  const tags = itemTags(item);
  const syn = hero ? equipmentSynergies(hero.inventory.equipment) : null;
  const set = base.set ? getSet(base.set) : null;
  const equippedBases = new Set(hero ? Object.values(hero.inventory.equipment).filter(Boolean).map((i) => (i as ItemInstance).baseId) : []);
  const activeSyn = syn ? syn.active.filter((a) => (a.source.kind === 'synergy' && tags.some((t) => a.source.id.startsWith(`${t}_`))) || (set && a.source.kind === 'set' && a.source.id.startsWith(`${set.id}_`))) : [];

  // requirements against the hero's final attributes
  const req = base.requirements ? (Object.entries(base.requirements) as [AttributeId, number][]) : [];
  const attrs = hero && req.length ? computeStats(hero).attributes : null;

  const flavour = item.rarity === 'relic' && item.relicId ? getRelic(item.relicId).description : base.description;

  // scrolls and tomes say what the spell does, for this hero (sim/combat describeSpell); a prepared copy is asked
  // about its own slot so a sealed one shows the unmet line
  let spell: ReturnType<typeof describeSpell> | null = null;
  if (base.spell) {
    const slot = hero ? hero.inventory.scrolls.findIndex((x) => x?.id === item.id) : -1;
    try {
      spell = describeSpell(base.spell.spellId, base.spell.form, hero ?? undefined, slot >= 0 ? slot : undefined);
    } catch {
      spell = null;
    }
  }

  return (
    <div class={`inv-tip__card inv-tip__card--${item.rarity}`}>
      {caption && <div class="inv-tip__caption">{caption}</div>}
      <div class={`inv-tip__name inv-rarity--${item.rarity}`}>{name}</div>
      <div class="inv-tip__sub">
        <Term id={rarityTermId(item.rarity)} class="ds-term--quiet" label={RARITY_NAMES[item.rarity]} />
        {subtitle(item).slice(RARITY_NAMES[item.rarity].length)}
        {name !== base.name ? ` · ${base.name}` : ''}
      </div>
      {warning && (
        <div class="inv-tip__warning" data-testid="item-tooltip-warning">
          {warning}
        </div>
      )}
      <Lines lines={core} cls="inv-tip__core" />
      <DurabilityBlock item={item} />
      {spell && (
        <div class="inv-tip__lines inv-tip__spell" data-testid="item-tooltip-spell">
          {spell.summary && (
            <div class="inv-tip__spell-summary">
              <LinkedText text={spell.summary} />
            </div>
          )}
          {spell.lines.map((l, i) => (
            <div key={i} class={`inv-tip__spell-${l.kind} ${l.met === false ? 'inv-unmet' : ''}`} data-met={l.met === undefined ? undefined : String(l.met)}>
              <LinkedText text={l.text} />
            </div>
          ))}
        </div>
      )}
      {isRelic && implicit.length > 0 && <div class="inv-tip__label">{base.name}</div>}
      <Lines lines={implicit} cls="inv-tip__implicit" />
      {item.affixes.length > 0 && (
        <div class="inv-tip__lines">
          {item.affixes.map((a, i) => {
            const def = getAffix(a.affixId);
            return (
              <div key={i} class={`inv-tip__affix inv-tip__affix--${def.type}`}>
                <span class="inv-tip__tier" title={`${def.name}, tier ${a.tier}`}>
                  {AFFIX_TYPE[def.type]}
                  {a.tier}
                </span>
                <span>
                  <LinkedText text={affixModifiers(a).map(formatModifier).join('; ')} />
                </span>
              </div>
            );
          })}
        </div>
      )}
      {relicLines.length + keystoneLines.length > 0 && <div class="inv-tip__label inv-tip__label--relic">{getRelic(item.relicId as NonNullable<typeof item.relicId>).name}</div>}
      <Lines lines={relicLines} cls="inv-tip__relic" />
      <Lines lines={keystoneLines} cls="inv-tip__relic inv-tip__keystone" />
      <Lines lines={extra} cls="inv-tip__extra" />
      {tags.length > 0 && (
        <div class="inv-tip__tags">
          {tags.map((t) => (
            <Term key={t} id="tags" class={`ds-term--quiet inv-tag inv-tag--${t}`}>
              {t}
              {syn && syn.tagCounts[t] > 0 ? ` ${syn.tagCounts[t]}` : ''}
            </Term>
          ))}
        </div>
      )}
      {set && (
        <div class="inv-tip__set">
          <div class="inv-tip__set-name">
            <Term id="sets" class="ds-term--quiet">
              {set.name}
            </Term>{' '}
            ({syn?.setCounts[set.id] ?? 0}/{set.pieces.length})
          </div>
          <div class="inv-tip__set-pieces">
            {set.pieces.map((p) => (
              <span key={p} class={equippedBases.has(p) ? 'inv-on' : 'inv-off'}>
                {getItemBase(p).name}
              </span>
            ))}
          </div>
        </div>
      )}
      {activeSyn.length > 0 && <Lines lines={activeSyn.map((a) => `${a.source.label}: ${a.description}`)} cls="inv-tip__syn" />}
      {req.length > 0 && (
        <div class="inv-tip__req">
          Requires{' '}
          {req.map(([a, need], i) => (
            <span key={a} class={attrs && attrs[a] < need ? 'inv-unmet' : 'inv-met'}>
              {i ? ', ' : ''}
              <Term id={attrTermId(a)} class="ds-term--quiet" label={a} /> {need}
            </span>
          ))}
        </div>
      )}
      <div class="inv-tip__foot">
        <span>
          {base.size.w}×{base.size.h}
        </span>
        <span class="inv-gold">{itemValue(item)} g</span>
      </div>
      {price && (
        <div class={`inv-tip__price ${price.affordable === false ? 'inv-unmet' : ''}`}>
          {price.label} {price.amount} gold
        </div>
      )}
      {sells !== null && (
        <div class={`inv-tip__price ${sells ? '' : 'inv-unmet'}`} data-testid="item-tooltip-sells">
          {sells ? `Sells here for ${sells} gold` : 'They will not buy this'}
        </div>
      )}
      {flea && <FleaTooltipLine item={item} />}
      {flavour && <div class="inv-tip__flavour">{flavour}</div>}
    </div>
  );
}

export function ItemTooltip({ item, itemId, price, compare = true, caption, warning }: ItemTooltipProps) {
  const s = state.value;
  const hero = s.hero;
  const it = (itemId ? findItem(s, itemId)?.item : undefined) ?? item;
  if (!it) return null;
  const base = baseOf(it);
  const slots = base.slots ?? [];
  const mine = hero ? equippedSlotOf(hero, it.id) : null;
  const others = compare && hero && !mine ? slots.map((sl) => hero.inventory.equipment[sl]).filter((x): x is ItemInstance => !!x && x.id !== it.id) : [];
  // no Shift on a phone: a finger's tooltip compares at once
  const showCompare = others.length > 0 && (compareHeld.value || inputKind.value === 'touch');
  // on a shop screen an owned item says what this shop pays for it (shops pay a share of the value)
  const shop = activeShop.value;
  let sells: number | null = null;
  if (shop && itemId && !price) {
    try {
      sells = sellPrice(s, shop, it);
    } catch {
      sells = null;
    }
  }
  return (
    <div class={`inv-tip ${showCompare ? 'inv-tip--compare' : ''}`} data-testid="item-tooltip" data-item={it.id}>
      <ItemCard item={it} hero={hero} sells={sells} flea={shop === 'market' && !s.run} {...(price ? { price } : {})} {...(warning ? { warning } : {})} {...(caption ? { caption } : mine ? { caption: `Equipped: ${SLOT_LABELS[mine]}` } : {})} />
      {showCompare &&
        others.map((o) => <ItemCard key={o.id} item={o} hero={hero} caption={`Equipped: ${SLOT_LABELS[(equippedSlotOf(hero, o.id) ?? slots[0]) as EquipSlot]}`} />)}
      {others.length > 0 && !showCompare && <div class="inv-tip__hint">Shift: compare</div>}
    </div>
  );
}

/** Attribute ids in display order (for other components that show requirements). */
export const ATTRIBUTE_ORDER: readonly AttributeId[] = ATTRIBUTES;
