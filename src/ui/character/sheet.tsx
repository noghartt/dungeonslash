/**
 * Character sheet tab: portrait, name / origin / level / XP, the 7 attributes, every derived stat by group with
 * a breakdown tooltip (from `computeStats(...).breakdown`), active synergies and set bonuses, rule flags.
 */
import { navigate } from '../../app/game';
import { hero as heroSignal, run as runSignal } from '../../app/store';
import { MAX_LEVEL } from '../../data/ids';
import type { AttributeId, StatKey } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { TREE_NODES } from '../../data/tree';
import { equipmentSynergies } from '../../sim/items';
import { ATTRIBUTE_LABELS, STAT_LABELS, computeStats, effectiveEquipment, formatModifier, xpToNext } from '../../sim/stats';
import { heroVirtueChance } from '../../sim/body';
import type { ComputedStats, Hero, ModTarget, StatContext } from '../../sim/types';
import { Bar, Button, Icon, RichText, Tooltip } from '../base';
import { attrTermId, glossaryLines, statTermId } from '../../data/glossary';
import { attributeIcon } from '../../render/icons';
import { nodeText } from '../tree';
import { Portrait } from './portrait';
import { ATTRIBUTE_ORDER, STAT_GROUPS, breakdownOf, formatStatValue, signed } from './stat-groups';
import { words } from './tactics-model';

const PART_NAMES = { head: 'Head', torso: 'Torso', armL: 'Left arm', armR: 'Right arm', legL: 'Left leg', legR: 'Right leg' } as const;

export function StatBreakdown({ computed, target, label, value, baseAttr }: { computed: ComputedStats; target: ModTarget; label: string; value: number; baseAttr?: number }) {
  const b = breakdownOf(computed, target, baseAttr);
  const line = (m: { value: number; kind: string; source: { label: string; kind: string } }, i: number, text: string) => (
    <div class="ds-breakdown__line" key={`${m.source.kind}-${m.source.label}-${i}`}>
      <span class="ds-breakdown__src">{m.source.label}</span>
      <span class={m.value < 0 ? 'ds-breakdown__neg' : 'ds-breakdown__pos'}>{text}</span>
    </div>
  );
  return (
    <div class="ds-breakdown" data-testid="sheet-breakdown" data-stat={target}>
      <div class="ds-breakdown__line ds-breakdown__base">
        <span>{baseAttr !== undefined ? 'Base (origin)' : 'Base'}</span>
        <span>{formatStatValue(target, b.base)}</span>
      </div>
      {b.flat.length > 0 && <div class="ds-breakdown__head">Flat</div>}
      {b.flat.map((m, i) => line(m, i, signed(target, m.value)))}
      {b.increased.length > 0 && <div class="ds-breakdown__head">Increased / reduced</div>}
      {b.increased.map((m, i) => line(m, i, `${m.value < 0 ? '−' : '+'}${Math.abs(m.value)}%`))}
      {b.more.length > 0 && <div class="ds-breakdown__head">More / less</div>}
      {b.more.map((m, i) => line(m, i, `×${Math.round((1 + m.value / 100) * 100) / 100}`))}
      {target === 'armor' && (
        <>
          <div class="ds-breakdown__head">Armour per part</div>
          {(Object.keys(PART_NAMES) as (keyof typeof PART_NAMES)[]).map((p) => (
            <div class="ds-breakdown__line" key={p}>
              <span class="ds-breakdown__src">{PART_NAMES[p]}</span>
              <span>{computed.armorByPart[p]}</span>
            </div>
          ))}
        </>
      )}
      {b.conditional.length > 0 && <div class="ds-breakdown__head">Situational</div>}
      {b.conditional.map((m, i) => (
        <div class="ds-breakdown__cond" key={`c${i}`}>
          {formatModifier(m)} <span class="ds-dim">({m.source.label})</span>
        </div>
      ))}
      <div class="ds-breakdown__line ds-breakdown__total">
        <span>{label}</span>
        <span>{formatStatValue(target, value)}</span>
      </div>
    </div>
  );
}

/**
 * What a stat or an attribute is, from the glossary (ADR 0034): its lines in glossary markup, so the words in them
 * are terms (hover, wait for the lock, move in). Numbers the breakdown shows anyway (base, cap) are left out.
 */
export function GlossaryLead({ id, skip = /^(Base |Never above|Attributes start)/ }: { id: string; skip?: RegExp }) {
  const lines = glossaryLines(id).filter((l) => !skip.test(l));
  if (!lines.length) return null;
  return (
    <div class="ds-dim ds-sheet-lead" data-testid={`sheet-lead-${id}`}>
      <RichText text={lines.join('\n')} />
    </div>
  );
}

function StatRow({ computed, k }: { computed: ComputedStats; k: StatKey }) {
  const value = computed.stats[k];
  const label = STAT_LABELS[k];
  return (
    <Tooltip
      title={label}
      content={
        <>
          <GlossaryLead id={statTermId(k)} />
          <StatBreakdown computed={computed} target={k} label={label} value={value} />
        </>
      }
      class="ds-sheet-stat-anchor"
    >
      <div class="ds-sheet-stat" data-testid={`sheet-stat-${k}`} data-value={value} tabIndex={0}>
        <span class="ds-sheet-stat__label">{label}</span>
        <span class="ds-sheet-stat__value">{formatStatValue(k, value)}</span>
      </div>
    </Tooltip>
  );
}

function AttrRow({ hero, computed, a }: { hero: Hero; computed: ComputedStats; a: AttributeId }) {
  const value = computed.attributes[a];
  const base = hero.baseAttributes[a];
  const label = ATTRIBUTE_LABELS[a];
  return (
    <Tooltip
      title={label}
      content={
        <>
          <GlossaryLead id={attrTermId(a)} />
          <StatBreakdown computed={computed} target={a} label={label} value={value} baseAttr={base} />
        </>
      }
      class="ds-sheet-stat-anchor"
    >
      <div class={`ds-sheet-attr ${value > base ? 'ds-sheet-attr--up' : value < base ? 'ds-sheet-attr--down' : ''}`} data-testid={`sheet-stat-${a}`} data-value={value} tabIndex={0}>
        <Icon source={attributeIcon(a)} class="ds-sheet-attr__icon" />
        <span class="ds-sheet-attr__label">{label}</span>
        <span class="ds-sheet-attr__value">{value}</span>
      </div>
    </Tooltip>
  );
}

function ruleInfo(rule: string): { name: string; text: string } {
  const node = TREE_NODES.find((n) => n.id === rule || n.keystone === rule);
  if (node) return { name: node.name, text: nodeText(node).rule ?? '' };
  return { name: words(rule).replace(/^\w/, (c) => c.toUpperCase()), text: '' };
}

export function SheetTab() {
  const h = heroSignal.value;
  const r = runSignal.value;
  if (!h) return <div class="ds-char-empty">No hero.</div>;
  const ctx: StatContext | undefined = r ? { light: r.light, buffs: r.buffs } : undefined;
  const computed = computeStats(h, ctx);
  const origin = getOrigin(h.origin);
  const toNext = h.level >= MAX_LEVEL ? 0 : xpToNext(h.level);
  const synergies = equipmentSynergies(effectiveEquipment(h)).active;
  const rules = computed.rules;
  const virtue = heroVirtueChance(computed);
  return (
    <div class="ds-sheet" data-testid="character-sheet">
      <section class="ds-sheet__id">
        <div class="ds-row ds-sheet__who">
          <Portrait hero={h} />
          <div class="ds-col ds-sheet__names">
            <span class="ds-heading ds-sheet__name" data-testid="sheet-name">
              {h.name}
            </span>
            <span class="ds-label">{origin.name}</span>
            <span class="ds-sheet__level" data-testid="sheet-level">
              Level {h.level}
            </span>
          </div>
        </div>
        <Bar testid="sheet-xp" kind="xp" value={h.xp} max={toNext || 1} label={toNext ? `${h.xp} / ${toNext} XP` : 'Max level'} size="tall" />
        <div class="ds-row ds-between ds-sheet__points">
          <span class={h.skillPoints > 0 ? 'ds-gold' : 'ds-dim'} data-testid="sheet-points">
            {h.skillPoints} passive point{h.skillPoints === 1 ? '' : 's'}
          </span>
          <Button testid="sheet-open-tree" size="small" onClick={() => navigate('tree')}>
            Tree
          </Button>
        </div>
        <div class="ds-sheet__attrs">
          {ATTRIBUTE_ORDER.map((a) => (
            <AttrRow key={a} hero={h} computed={computed} a={a} />
          ))}
        </div>
      </section>
      <section class="ds-sheet__stats">
        {STAT_GROUPS.map((g) => (
          <div class={`ds-sheet-group ds-sheet-group--${g.id}`} key={g.id} data-testid={`sheet-group-${g.id}`}>
            <div class="ds-sheet-group__title">{g.label}</div>
            {g.keys.map((k) => (
              <StatRow key={k} computed={computed} k={k} />
            ))}
            {g.id === 'mind' && (
              <Tooltip title="Resolve" content={<RichText text="Chance that a {t:resolve|resolve test} at 100 {t:stress} ends in a {t:virtues|virtue} instead of an {t:afflictions|affliction}." />} class="ds-sheet-stat-anchor">
                <div class="ds-sheet-stat" data-testid="sheet-stat-virtueChance" data-value={virtue}>
                  <span class="ds-sheet-stat__label">Virtue Chance</span>
                  <span class="ds-sheet-stat__value">{virtue}%</span>
                </div>
              </Tooltip>
            )}
          </div>
        ))}
      </section>
      <section class="ds-sheet__extras">
        <div class="ds-sheet-extra" data-testid="sheet-synergies">
          <div class="ds-sheet-group__title">Synergies and sets</div>
          {synergies.length === 0 && <div class="ds-dim">None. Equip tagged items or set pieces.</div>}
          {synergies.map((s) => (
            <div key={s.source.id} class="ds-sheet-extra__item">
              <span class="ds-gold">{s.source.label}</span> <span class="ds-dim">{s.description}</span>
            </div>
          ))}
        </div>
        <div class="ds-sheet-extra" data-testid="sheet-rules">
          <div class="ds-sheet-group__title">Rules in effect</div>
          {rules.length === 0 && <div class="ds-dim">No keystone binds you.</div>}
          {rules.map((rule) => {
            const info = ruleInfo(rule);
            return (
              <div key={rule} class="ds-sheet-extra__item" data-testid={`sheet-rule-${rule}`}>
                <span class="ds-blood">{info.name}</span> <span class="ds-dim">{info.text}</span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
