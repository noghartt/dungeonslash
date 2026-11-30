/**
 * Body tab (GDD §4, ADR 0006): the body diagram with per-part HP, wounds with severity, timers and the items that
 * treat them (applied through sim/run `useItem`), eyes, prosthetics, Death's Door; the mind: stress 0–200 with
 * the 100 / 200 thresholds, affliction or virtue, traumas.
 */
import { useState } from 'preact/hooks';
import { isNotImplemented } from '../../core/errors';
import { appEvents, game } from '../../app/game';
import { hero as heroSignal, run as runSignal } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import { BODY_PARTS, EYES, STRESS_MAX, STRESS_RESOLVE_THRESHOLD } from '../../data/ids';
import type { BodyPartId, ItemBaseId, StatusId } from '../../data/ids';
import { SEPSIS_AFTER_ROOMS, getAfflictionDef, getTraumaDef, getVirtueDef, getWoundDef, isPositiveTrauma } from '../../data/body';
import { findItemBase } from '../../data/items';
import { BonusLines } from './bonus-lines';
import { partMaxHp } from '../../sim/body';
import { carriedItems } from '../../sim/inventory';
import { useItem } from '../../sim/run';
import { computeStats } from '../../sim/stats';
import type { Hero, ItemInstance, StatContext, StatusInstance, Wound } from '../../sim/types';
import { Bar, Button, Icon, RichText, Term, Tooltip } from '../base';
import { afflictionTermId, glossaryEntry, statusTermId, traumaTermId, virtueTermId, woundTermId } from '../../data/glossary';
import { mindIcon, statusIcon, woundIcon } from '../../render/icons';
import { BodyDiagram } from './body-diagram';
import { PART_LABEL, itemLabel, titleCase } from './tactics-model';
import { woundSeverity } from './wounds';

const EYE_LABEL = { eyeL: 'Left eye', eyeR: 'Right eye' } as const;

function locationOf(w: Wound): string {
  if (w.eye) return EYE_LABEL[w.eye];
  if (w.part) return titleCase(PART_LABEL[w.part]);
  return 'Whole body';
}

/** "Infection in 2 rooms", "Sepsis in 1 room", "3 rooms left". */
export function woundTimer(w: Wound): string | null {
  const def = getWoundDef(w.type);
  if (w.roomsLeft !== undefined) return `${w.roomsLeft} room${w.roomsLeft === 1 ? '' : 's'} left`;
  if (w.treated) return null;
  if (w.type === 'infection') {
    const left = SEPSIS_AFTER_ROOMS - w.roomsUntreated;
    return left > 0 ? `Sepsis in ${left} room${left === 1 ? '' : 's'}` : 'Turning septic';
  }
  if (def.infectsAfterRooms > 0) {
    const left = def.infectsAfterRooms - w.roomsUntreated;
    return left > 0 ? `Infection in ${left} room${left === 1 ? '' : 's'}` : 'Festering';
  }
  return null;
}

/** Carried items whose consumable effects cleanse this status (bandage for a light bleed …). */
function cleansers(items: ItemInstance[], s: StatusInstance): ItemInstance[] {
  return items.filter((i) =>
    findItemBase(i.baseId)?.consumable?.effects.some(
      (e) => e.kind === 'cleanse' && e.statuses !== 'negative' && e.statuses.includes(s.status) && !(e.maxSeverity === 'light' && s.severity === 'heavy'),
    ),
  );
}

const STATUS_NAME: Partial<Record<StatusId, string>> = { bleed: 'Bleeding', blight: 'Blighted' };

export function BodyTab() {
  const h = heroSignal.value;
  const r = runSignal.value;
  const [selected, setSelected] = useState<BodyPartId | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  if (!h) return <div class="ds-char-empty">No hero.</div>;
  const ctx: StatContext | undefined = r ? { light: r.light, buffs: r.buffs } : undefined;
  const computed = computeStats(h, ctx);
  const maxHp = computed.stats.maxHp;
  const carried = carriedItems(h);

  const apply = (item: ItemInstance, woundId?: string): void => {
    try {
      const res = game.act((s) => useItem(s, item.id, woundId ? { woundId } : undefined), 'useItem');
      if (res.ok) {
        if (res.value.length) appEvents.emit('run', res.value);
        uiSound('equip');
        setMessage({ text: `${itemLabel(item.baseId)} applied.`, ok: true });
      } else setMessage({ text: res.message ?? `Cannot use it: ${res.reason.replace(/_/g, ' ')}.`, ok: false });
    } catch (error) {
      setMessage({ text: isNotImplemented(error) ? 'Field treatment arrives with the expedition rules (not in place yet).' : 'Something went wrong.', ok: false });
    }
  };

  // timed conditions (Death's Door Recovery…) pass on their own: shown as conditions, not as wounds to treat
  const isCondition = (w: Wound): boolean => w.type === 'deathsDoorRecovery' || w.roomsLeft !== undefined;
  const wounds = h.body.wounds.filter((w) => !isCondition(w) && (!selected || w.part === selected || (selected === 'head' && !!w.eye)));
  const conditions = h.body.wounds.filter(isCondition);
  const buffs = (r?.buffs ?? []).filter((b) => b.roomsLeft !== undefined || b.fightsLeft !== undefined);
  // persistent statuses sit on a part (unlocated bleeds and blight on the torso, as sim/body ticks them)
  const shownStatuses = h.statuses.filter((s) => !selected || (s.part ?? 'torso') === selected).length;
  return (
    <div class="ds-body" data-testid="character-body">
      <section class="ds-body__figure">
        <BodyDiagram hero={h} maxHp={maxHp} selected={selected} onSelect={(p) => setSelected(selected === p ? null : p)} />
        {h.body.deathsDoor && (
          <div class="ds-body__deathsdoor" data-testid="body-deaths-door">
            Death's Door
            <span>Every blow to head or torso may be the last ({computed.stats.deathblowResist}% to endure).</span>
          </div>
        )}
      </section>
      <section class="ds-body__parts">
        <div class="ds-sheet-group__title">Flesh</div>
        {BODY_PARTS.map((p) => {
          const part = h.body.parts[p];
          const max = partMaxHp(maxHp, p);
          return (
            <div key={p} class={`ds-body-hp ${selected === p ? 'ds-body-hp--selected' : ''}`} data-testid={`body-hp-${p}`} data-hp={part.hp} data-condition={part.condition}>
              <span class="ds-body-hp__label">{titleCase(PART_LABEL[p])}</span>
              <Bar kind="hp" value={Math.min(part.hp, max)} max={max} label={part.condition === 'ok' ? true : part.condition} width={70} color={part.condition === 'severed' ? 'var(--ds-part-severed)' : undefined} />
              <span class="ds-body-hp__armor" title="Armour">
                ⛨{computed.armorByPart[p]}
              </span>
            </div>
          );
        })}
        <div class="ds-sheet-group__title ds-body__sub">Eyes</div>
        {EYES.map((e) => (
          <div key={e} class="ds-body-eye" data-testid={`body-eye-${e}`} data-state={h.body.eyes[e]}>
            <span>{EYE_LABEL[e]}</span>
            <span class={h.body.eyes[e] === 'intact' ? 'ds-dim' : 'ds-blood'}>
              {h.body.prosthetics[e] ? `${itemLabel(h.body.prosthetics[e] as string)}` : h.body.eyes[e]}
            </span>
          </div>
        ))}
        {(conditions.length > 0 || buffs.length > 0) && <div class="ds-sheet-group__title ds-body__sub">Conditions</div>}
        <div class="ds-conditions">
          {conditions.map((w) => {
            const def = getWoundDef(w.type);
            const left = w.roomsLeft;
            return (
              <Tooltip
                key={w.id}
                title={def.name}
                content={
                  <div class="ds-col" style={{ gap: '2px' }}>
                    <span class="ds-dim">{def.description}</span>
                    <BonusLines bonus={def.bonus} />
                    {left !== undefined && <span class="ds-gold">Passes in {left} room{left === 1 ? '' : 's'}.</span>}
                  </div>
                }
              >
                <span class="ds-condition ds-condition--bad" data-testid={`body-condition-${w.type}`} data-rooms-left={left}>
                  <Icon source={woundIcon(w.type)} />
                  {def.name}
                  {left !== undefined && <span class="ds-condition__left">{left} room{left === 1 ? '' : 's'}</span>}
                </span>
              </Tooltip>
            );
          })}
          {buffs.map((b) => (
            <Tooltip
              key={b.id}
              title={b.name}
              content={
                <div class="ds-col" style={{ gap: '2px' }}>
                  {b.description && <span class="ds-dim">{b.description}</span>}
                  <BonusLines bonus={b.bonus} />
                  {b.roomsLeft !== undefined && <span class="ds-gold">{b.roomsLeft} room{b.roomsLeft === 1 ? '' : 's'} left.</span>}
                  {b.fightsLeft !== undefined && <span class="ds-gold">{b.fightsLeft} fight{b.fightsLeft === 1 ? '' : 's'} left.</span>}
                </div>
              }
            >
              <span class={`ds-condition ${b.positive ? 'ds-condition--good' : 'ds-condition--bad'}`} data-testid={`body-buff-${b.id}`}>
                {b.name}
                <span class="ds-condition__left">{b.roomsLeft !== undefined ? `${b.roomsLeft} room${b.roomsLeft === 1 ? '' : 's'}` : `${b.fightsLeft} fight${b.fightsLeft === 1 ? '' : 's'}`}</span>
              </span>
            </Tooltip>
          ))}
        </div>
        {(['armL', 'armR', 'legL', 'legR'] as const).some((s) => h.body.prosthetics[s]) && <div class="ds-sheet-group__title ds-body__sub">Prosthetics</div>}
        {(['armL', 'armR', 'legL', 'legR'] as const).map((s) =>
          h.body.prosthetics[s] ? (
            <div key={s} class="ds-body-eye" data-testid={`body-prosthetic-${s}`}>
              <span>{titleCase(PART_LABEL[s])}</span>
              <span class="ds-gold">{itemLabel(h.body.prosthetics[s] as string)}</span>
            </div>
          ) : null,
        )}
      </section>
      <section class="ds-body__wounds" data-testid="body-wounds">
        <div class="ds-sheet-group__title">
          Wounds {selected ? `· ${PART_LABEL[selected]}` : ''}
          {selected && (
            <button class="ds-body__clear" data-testid="body-part-clear" onClick={() => setSelected(null)}>
              all
            </button>
          )}
        </div>
        {wounds.length === 0 && shownStatuses === 0 && <div class="ds-dim">{selected ? 'No wound here.' : 'Unscathed, for now.'}</div>}
        <div class="ds-body__list ds-scroll">
          {wounds.map((w) => {
            const def = getWoundDef(w.type);
            const sev = woundSeverity(w.type);
            const timer = woundTimer(w);
            const items = carried.filter((i) => def.treatedBy.includes(i.baseId));
            return (
              <div key={w.id} class={`ds-wound ds-wound--${sev}`} data-testid={`body-wound-${w.id}`} data-wound={w.type}>
                <Icon source={woundIcon(w.type)} class="ds-wound__icon" />
                <div class="ds-wound__main">
                  <Term id={woundTermId(w.type)} class="ds-term--quiet ds-wound__name">
                    {def.name}
                  </Term>
                  <span class="ds-wound__where">{locationOf(w)}</span>
                  <span class={`ds-wound__sev ds-wound__sev--${sev}`}>{sev}</span>
                  {timer && <span class="ds-wound__timer" data-testid={`body-wound-${w.id}-timer`}>{timer}</span>}
                  {w.treated && <span class="ds-wound__treated">treated</span>}
                </div>
                <div class="ds-wound__treat">
                  {def.treatedBy.length === 0 && <span class="ds-dim">{def.surgeonCost ? `Surgeon (${def.surgeonCost}g)` : 'Untreatable'}</span>}
                  {!w.treated &&
                    def.treatedBy.map((base) => {
                      const item = items.find((i) => i.baseId === base);
                      return item ? (
                        <Button key={base} testid={`body-treat-${w.id}`} size="small" onClick={() => apply(item, w.id)} title={`Use ${itemLabel(base)}`}>
                          {itemLabel(base)} ×{countOf(carried, base)}
                        </Button>
                      ) : (
                        <span key={base} class="ds-dim ds-wound__need" data-testid={`body-need-${w.id}`}>
                          needs {itemLabel(base)}
                        </span>
                      );
                    })}
                </div>
              </div>
            );
          })}
          {h.statuses
            .filter((s) => !selected || (s.part ?? 'torso') === selected)
            .map((s, i) => {
              const items = cleansers(carried, s);
              return (
                <div key={`s${i}`} class="ds-wound ds-wound--severe" data-testid={`body-status-${s.status}`}>
                  <Icon source={statusIcon(s.status)} class="ds-wound__icon" />
                  <div class="ds-wound__main">
                    <span class="ds-wound__name">
                      <Term id={statusTermId(s.status)} class="ds-term--quiet">
                        {STATUS_NAME[s.status] ?? titleCase(s.status)}
                      </Term>
                      {s.severity ? ` (${s.severity})` : ''}
                    </span>
                    <span class="ds-wound__where">{s.part ? titleCase(PART_LABEL[s.part as BodyPartId] ?? s.part) : 'Torso'}</span>
                    <span class="ds-wound__timer">
                      {s.potency * s.stacks} HP per room{s.duration > 0 ? ` · ${s.duration} rooms` : ''}
                    </span>
                  </div>
                  <div class="ds-wound__treat">
                    {items.slice(0, 1).map((item) => (
                      <Button key={item.id} testid={`body-cleanse-${s.status}`} size="small" onClick={() => apply(item)}>
                        {itemLabel(item.baseId)} ×{countOf(carried, item.baseId)}
                      </Button>
                    ))}
                    {items.length === 0 && <span class="ds-dim">needs {s.status === 'blight' ? 'Antidote' : s.severity === 'heavy' ? 'Tourniquet' : 'Bandage'}</span>}
                  </div>
                </div>
              );
            })}
        </div>
        {message && (
          <div class={`ds-body__message ${message.ok ? '' : 'ds-blood'}`} data-testid="body-message">
            {message.text}
          </div>
        )}
      </section>
      <MindPanel hero={h} />
    </div>
  );
}

function countOf(items: ItemInstance[], base: ItemBaseId): number {
  return items.filter((i) => i.baseId === base).reduce((n, i) => n + i.stack, 0);
}

function MindPanel({ hero: h }: { hero: Hero }) {
  const m = h.mind;
  const aff = m.affliction ? getAfflictionDef(m.affliction) : null;
  const vir = m.virtue ? getVirtueDef(m.virtue) : null;
  const negative = m.traumas.filter((t) => !isPositiveTrauma(t));
  const positive = m.traumas.filter((t) => isPositiveTrauma(t));
  const zone = m.stress >= STRESS_RESOLVE_THRESHOLD ? 'ds-blood' : m.stress >= 50 ? 'ds-gold' : 'ds-dim';
  return (
    <section class="ds-body__mind" data-testid="body-mind">
      <div class="ds-sheet-group__title">Mind</div>
      <div class="ds-row ds-between">
        <Term id="stress" label="Stress" class="ds-term--quiet" />
        <span class={zone} data-testid="body-stress-value">
          {m.stress} / {STRESS_MAX}
        </span>
      </div>
      <div class="ds-stress">
        <Bar testid="body-stress" kind="stress" value={m.stress} max={STRESS_MAX} marker={STRESS_RESOLVE_THRESHOLD} size="tall" />
        <div class="ds-stress__ticks">
          <span style={{ left: '0px' }}>0</span>
          <span style={{ left: '50%' }}>100 resolve</span>
          <span style={{ right: '0px' }}>200 heart</span>
        </div>
      </div>
      {aff && (
        <div class="ds-mind-state ds-mind-state--affliction" data-testid="body-affliction">
          <span class="ds-mind-state__head">
            <Icon source={mindIcon(aff.id)} />
            <Term id={afflictionTermId(aff.id)} class="ds-term--quiet ds-mind-state__name">
              {aff.name}
            </Term>
          </span>
          <span class="ds-dim">{aff.description}</span>
          <BonusLines bonus={aff.bonus} />
          <span class="ds-dim">Acts on its own {Math.round(aff.actOutChance * 100)}% of turns.</span>
        </div>
      )}
      {vir && (
        <div class="ds-mind-state ds-mind-state--virtue" data-testid="body-virtue">
          <span class="ds-mind-state__head">
            <Icon source={mindIcon(vir.id)} />
            <Term id={virtueTermId(vir.id)} class="ds-term--quiet ds-mind-state__name">
              {vir.name}
            </Term>
          </span>
          <span class="ds-dim">{vir.description}</span>
          <BonusLines bonus={vir.bonus} />
        </div>
      )}
      {!aff && !vir && <div class="ds-dim ds-mind-calm">{m.stress >= STRESS_RESOLVE_THRESHOLD ? 'Resolve holds.' : `Resolve is tested at ${STRESS_RESOLVE_THRESHOLD}.`}</div>}
      <div class="ds-sheet-group__title ds-body__sub">
        <Term id="traumas" label="Traumas" class="ds-term--quiet" />
      </div>
      {m.traumas.length === 0 && <div class="ds-dim">None yet.</div>}
      <div class="ds-traumas ds-scroll">
        {[...negative, ...positive].map((t) => {
          const def = getTraumaDef(t);
          return (
            <Tooltip key={t} title={def.name} content={<span class="ds-dim"><RichText text={glossaryEntry(traumaTermId(t))?.body ?? def.description} /></span>}>
              <div class={`ds-trauma ${def.positive ? 'ds-trauma--good' : 'ds-trauma--bad'}`} data-testid={`body-trauma-${t}`}>
                <span class="ds-trauma__head">
                  <Icon source={mindIcon(t)} />
                  <span class="ds-trauma__name">{def.name}</span>
                </span>
                <BonusLines bonus={def.bonus} />
              </div>
            </Tooltip>
          );
        })}
      </div>
    </section>
  );
}
