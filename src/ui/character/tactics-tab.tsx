/**
 * Tactics tab (GDD §5, FF12 gambits): an ordered list of `when <conditions> do <action>` rules. Add, remove,
 * reorder (drag the handle or the arrows), pick conditions and actions from the contract's kinds and the hero's
 * loadout; validated by sim/combat `validateTactics`, saved through `setTactics`.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isNotImplemented } from '../../core/errors';
import { nextId, uiId } from '../../core/ids';
import { appEvents, game } from '../../app/game';
import { hero as heroSignal, state as stateSignal } from '../../app/store';
import { uiSound } from '../../app/ui-sound';
import { BASIC_SKILLS, WEAPON_TYPE_SKILLS } from '../../data/ids';
import type { ItemBaseId } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { defaultTactics } from '../../data/skills';
import { availableSkills, setTactics, validateTactics } from '../../sim/combat';
import { heroGrids } from '../../sim/inventory';
import { commandCombat } from '../../sim/run';
import { baseOf } from '../../sim/items';
import { computeStats } from '../../sim/stats';
import type { CombatEvent, GameState, Hero, Result, TacticAction, TacticCondition, TacticProblem, TacticRule } from '../../sim/types';
import { Button } from '../base';
import { fightInProgress } from '../tree';
import {
  ACTION_KINDS,
  COMPARISON_SYMBOL,
  CONDITION_KINDS,
  PART_LABEL,
  PREFERENCES,
  PREFERENCE_LABEL,
  conditionFields,
  conditionInfo,
  defaultAction,
  itemLabel,
  moveRule,
  newRule,
  creatureLabel,
  setConditionField,
  skillLabel,
  spellLabel,
  summarizeRule,
  titleCase,
  words,
} from './tactics-model';
import type { ActionChoices, ConditionField } from './tactics-model';

const DRAFT = 'draft-';
/** Shown while sim/combat (or sim/run for in-fight changes) is a stub; scenarios match it exactly. */
export const SAVE_UNAVAILABLE = 'Saving needs the combat rules (sim/combat), which are not in place yet.';


/** Skills, prepared spells and belt items the pickers offer. Skills come from sim/combat when it is in place. */
export function actionChoices(h: Hero): ActionChoices & { skillsVerified: boolean } {
  let skills: string[] = [];
  let skillsVerified = true;
  try {
    skills = availableSkills(h).map((s) => s.skillId);
  } catch (error) {
    if (!isNotImplemented(error)) throw error;
    // until sim/combat lands: the skills the equipped weapons are listed with (GDD §5.1), unverified
    skillsVerified = false;
    for (const slot of ['mainHand', 'offHand'] as const) {
      const item = h.inventory.equipment[slot];
      const type = item ? baseOf(item).weapon?.type : undefined;
      if (type) for (const s of WEAPON_TYPE_SKILLS[type]) if (!skills.includes(s)) skills.push(s);
    }
    for (const s of computeStats(h).bonusSkills) if (!skills.includes(s)) skills.push(s);
    for (const s of BASIC_SKILLS) if (s !== 'defend' && s !== 'flee' && !skills.includes(s)) skills.push(s);
  }
  const spells: string[] = [];
  for (const item of h.inventory.scrolls) {
    const id = item ? baseOf(item).spell?.spellId : undefined;
    if (id && !spells.includes(id)) spells.push(id);
  }
  const items: ItemBaseId[] = [];
  for (const p of heroGrids(h).belt?.items ?? []) {
    // only what can be used in a fight (no Lethe Water or Return Bell)
    if (baseOf(p.item).consumable?.usableIn.includes('combat') && !items.includes(p.item.baseId)) items.push(p.item.baseId);
  }
  return { skills, spells, items, skillsVerified };
}

/** A problem as shown: severity 'info' for rules that only wait for a belt item the hero does not carry. */
export interface ShownProblem {
  index: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

function shownProblem(p: TacticProblem, rules: readonly TacticRule[], h: Hero): ShownProblem {
  const sev = p.severity as string;
  const rule = rules[p.index];
  if (sev === 'info') return { index: p.index, severity: 'info', message: p.message };
  if (p.severity === 'warning' && rule?.do.kind === 'item') {
    const base = rule.do.baseId;
    const onBelt = (heroGrids(h).belt?.items ?? []).some((pl) => pl.item.baseId === base);
    if (!onBelt) return { index: p.index, severity: 'info', message: `Waits until you carry ${itemLabel(base)} on the belt.` };
  }
  return { index: p.index, severity: p.severity, message: p.message };
}

function tryValidate(h: Hero, rules: TacticRule[]): TacticProblem[] | null {
  try {
    return validateTactics(h, rules);
  } catch (error) {
    if (isNotImplemented(error)) return null;
    throw error;
  }
}

const clone = (rules: readonly TacticRule[]): TacticRule[] => structuredClone(rules) as TacticRule[];

export function TacticsTab() {
  const h = heroSignal.value;
  const saved = h?.tactics ?? [];
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState<TacticRule[]>(() => clone(saved));
  const [baseKey, setBaseKey] = useState(savedKey);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const dirty = JSON.stringify(draft) !== baseKey;

  // the saved tactics changed underneath (save, load, combat command): follow them when nothing is pending
  useEffect(() => {
    if (savedKey !== baseKey && !dirty) {
      setDraft(clone(saved));
      setBaseKey(savedKey);
    }
  }, [savedKey]);

  const choices = useMemo(() => (h ? actionChoices(h) : { skills: [], spells: [], items: [], skillsVerified: false }), [h]);
  const raw = useMemo(() => (h ? tryValidate(h, draft) : null), [h, draft]);
  // a rule waiting for an item the hero does not carry is information, not a fault (play-opus #651)
  const problems = useMemo(() => (raw && h ? raw.map((p) => shownProblem(p, draft, h)) : raw), [raw, draft, h]);
  if (!h) return <div class="ds-char-empty">No hero.</div>;

  const update = (i: number, fn: (r: TacticRule) => TacticRule): void => setDraft((d) => d.map((r, k) => (k === i ? fn(r) : r)));
  const move = (from: number, to: number): void => {
    if (to < 0 || to >= draft.length || from === to) return;
    uiSound('drop');
    setDraft((d) => moveRule(d, from, to));
  };

  const save = (): void => {
    const done = (): void => {
      uiSound('equip');
      const now = heroSignal.peek()?.tactics ?? [];
      setDraft(clone(now));
      setBaseKey(JSON.stringify(now));
    };
    // draft rules get their save ids inside the same transaction as the change, so a refusal costs nothing
    const withIds = (s: GameState): TacticRule[] => draft.map((r) => (r.id.startsWith(DRAFT) ? { ...r, id: nextId(s.ids, 't') } : r));
    try {
      if (fightInProgress(stateSignal.peek())) {
        // in a fight the engine's copy must change too: the setTactics command replaces both (sim/combat)
        const res = game.act((s): Result<CombatEvent[]> & { events?: CombatEvent[] } => {
          const events = commandCombat(s, { kind: 'setTactics', tactics: withIds(s) });
          const rejected = events.find((e) => e.type === 'commandRejected');
          return rejected && rejected.type === 'commandRejected' ? { ok: false, reason: rejected.reason, events } : { ok: true, value: events };
        }, 'commandCombat');
        const events = res.ok ? res.value : (res.events ?? []);
        if (events.length) appEvents.emit('combat', events);
        if (res.ok) {
          done();
          setMessage({ text: 'Tactics sworn: they take hold from your next turn.', ok: true });
        } else setMessage({ text: `The fight refuses the change: ${res.reason.replace(/_/g, ' ')}.`, ok: false });
        return;
      }
      const res = game.act((s) => (s.hero ? setTactics(s.hero, withIds(s)) : { ok: false as const, reason: 'invalid' as const }), 'setTactics');
      if (res.ok) {
        done();
        setMessage({ text: 'Tactics sworn.', ok: true });
      } else setMessage({ text: res.message ?? 'These tactics cannot work: fix the errors first.', ok: false });
    } catch (error) {
      setMessage({ text: isNotImplemented(error) ? SAVE_UNAVAILABLE : 'Something went wrong.', ok: false });
    }
  };

  const reset = (): void => {
    setDraft(defaultTactics(h.origin).map((r) => ({ ...clone([r])[0] as TacticRule, id: uiId(DRAFT) })));
    setMessage({ text: `Restored the ${getOrigin(h.origin).name}'s tactics. Save to keep them.`, ok: true });
  };

  const errors = problems?.filter((p) => p.severity === 'error').length ?? 0;
  const warnings = problems?.filter((p) => p.severity === 'warning').length ?? 0;
  const onHandleDown = (i: number) => (event: PointerEvent): void => {
    event.preventDefault();
    setDrag({ from: i, over: i });
    let over = i;
    const moveFn = (e: PointerEvent): void => {
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-rule-index]');
      const idx = row ? Number(row.dataset['ruleIndex']) : over;
      if (idx !== over) {
        over = idx;
        setDrag({ from: i, over: idx });
      }
    };
    const up = (): void => {
      window.removeEventListener('pointermove', moveFn);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      move(i, over);
    };
    window.addEventListener('pointermove', moveFn);
    window.addEventListener('pointerup', up);
  };

  return (
    <div class="ds-tactics" data-testid="character-tactics" data-validation={problems === null ? 'unavailable' : 'available'}>
      <div class="ds-tactics__head">
        <span class="ds-dim">Read top to bottom; the first rule whose conditions hold and whose action is possible is taken. Otherwise the best weapon skill.</span>
        <span class="ds-grow" />
        <span class={`ds-tactics__state ${dirty ? 'ds-gold' : 'ds-dim'}`} data-testid="tactics-dirty" data-dirty={dirty ? 'true' : 'false'}>
          {dirty ? 'Unsaved' : 'Saved'}
        </span>
      </div>
      <div class="ds-tactics__list ds-scroll" data-testid="tactics-list">
        {draft.length === 0 && <div class="ds-dim ds-tactics__empty">No rules: the hero fights with the best weapon skill.</div>}
        {draft.map((rule, i) => {
          const own = problems?.filter((p) => p.index === i) ?? [];
          return (
            <div
              key={rule.id}
              class={`ds-rule ${rule.enabled ? '' : 'ds-rule--off'} ${drag?.over === i && drag.from !== i ? 'ds-rule--drop' : ''} ${drag?.from === i ? 'ds-rule--dragging' : ''}`}
              data-testid={`tactics-rule-${i}`}
              data-rule-index={i}
              data-rule-id={rule.id}
            >
              <div class="ds-rule__line">
                <span class="ds-rule__handle" data-testid={`tactics-rule-${i}-handle`} title="Drag to reorder" onPointerDown={onHandleDown(i)}>
                  ⋮
                </span>
                <span class="ds-rule__n">{i + 1}</span>
                <input
                  type="checkbox"
                  class="ds-check"
                  checked={rule.enabled}
                  data-testid={`tactics-rule-${i}-enabled`}
                  title="Enabled"
                  onChange={(e) => update(i, (r) => ({ ...r, enabled: (e.currentTarget as HTMLInputElement).checked }))}
                />
                <span class="ds-rule__kw">When</span>
                {rule.when.map((c, j) => (
                  <ConditionEditor
                    key={j}
                    prefix={`tactics-rule-${i}-cond-${j}`}
                    cond={c}
                    canRemove={rule.when.length > 1}
                    onChange={(next) => update(i, (r) => ({ ...r, when: r.when.map((x, k) => (k === j ? next : x)) }))}
                    onRemove={() => update(i, (r) => ({ ...r, when: r.when.filter((_, k) => k !== j) }))}
                  />
                ))}
                <button
                  type="button"
                  class="ds-mini"
                  data-testid={`tactics-rule-${i}-add-cond`}
                  title="Add a condition (all must hold)"
                  onClick={() => update(i, (r) => ({ ...r, when: [...r.when.filter((c) => c.kind !== 'always'), { kind: 'selfHpPct', op: 'lt', value: 50 }] }))}
                >
                  + and
                </button>
                <span class="ds-rule__kw">Do</span>
                <ActionEditor prefix={`tactics-rule-${i}-action`} action={rule.do} choices={choices} onChange={(a) => update(i, (r) => ({ ...r, do: a }))} />
                <span class="ds-grow" />
                <button type="button" class="ds-mini" data-testid={`tactics-rule-${i}-up`} disabled={i === 0} title="Move up" onClick={() => move(i, i - 1)}>
                  ▲
                </button>
                <button type="button" class="ds-mini" data-testid={`tactics-rule-${i}-down`} disabled={i === draft.length - 1} title="Move down" onClick={() => move(i, i + 1)}>
                  ▼
                </button>
                <button
                  type="button"
                  class="ds-mini ds-mini--bad"
                  data-testid={`tactics-rule-${i}-remove`}
                  title="Remove the rule"
                  onClick={() => setDraft((d) => d.filter((_, k) => k !== i))}
                >
                  ✕
                </button>
              </div>
              <div class="ds-rule__summary" data-testid={`tactics-rule-${i}-summary`}>
                {summarizeRule(rule)}
              </div>
              {own.map((p, k) => (
                <div key={k} class={`ds-rule__problem ds-rule__problem--${p.severity}`} data-testid={`tactics-rule-${i}-problem`} data-severity={p.severity}>
                  {p.severity === 'error' ? '✖ ' : p.severity === 'warning' ? '! ' : ''}
                  {p.message}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div class="ds-tactics__foot">
        <Button
          testid="tactics-add"
          size="small"
          onClick={() => setDraft((d) => [...d, newRule(uiId(DRAFT), choices)])}
          title="Add a rule at the bottom"
        >
          + Rule
        </Button>
        <Button testid="tactics-reset" size="small" onClick={reset} title="Replace with the origin's default tactics">
          Origin default
        </Button>
        <Button
          testid="tactics-revert"
          size="small"
          disabled={!dirty}
          sound="close"
          onClick={() => {
            setDraft(clone(saved));
            setBaseKey(savedKey);
            setMessage(null);
          }}
        >
          Revert
        </Button>
        <span class="ds-grow ds-tactics__status" data-testid="tactics-status">
          {message ? (
            <span class={message.ok ? 'ds-gold' : 'ds-blood'}>{message.text}</span>
          ) : problems === null ? (
            <span class="ds-dim">Rules are checked once the combat rules are in place.{choices.skillsVerified ? '' : ' Skills listed from the weapons.'}</span>
          ) : errors > 0 ? (
            <span class="ds-blood">{errors} rule{errors === 1 ? '' : 's'} cannot work.</span>
          ) : (
            <span class="ds-dim">{warnings ? `${warnings} warning${warnings === 1 ? '' : 's'}.` : 'All rules can work.'}</span>
          )}
        </span>
        <Button testid="tactics-save" variant="primary" size="small" disabled={!dirty || errors > 0} onClick={save}>
          Save tactics
        </Button>
      </div>
    </div>
  );
}

function fieldLabel(field: ConditionField, value: string): string {
  switch (field.key) {
    case 'op':
      return COMPARISON_SYMBOL[value as keyof typeof COMPARISON_SYMBOL] ?? value;
    case 'present':
      return value === 'true' ? 'yes' : 'no';
    case 'part':
      return PART_LABEL[value as keyof typeof PART_LABEL] ?? value;
    case 'rank':
      return `rank ${value}`;
    case 'id':
      return creatureLabel(value);
    default:
      return words(value);
  }
}

function ConditionEditor({
  prefix,
  cond,
  canRemove,
  onChange,
  onRemove,
}: {
  prefix: string;
  cond: TacticCondition;
  canRemove: boolean;
  onChange: (c: TacticCondition) => void;
  onRemove: () => void;
}) {
  const fields = conditionFields(cond);
  const rec = cond as unknown as Record<string, unknown>;
  return (
    <span class="ds-cond" data-testid={prefix}>
      <select
        class="ds-select"
        data-testid={`${prefix}-kind`}
        value={cond.kind}
        onChange={(e) => onChange(conditionInfo((e.currentTarget as HTMLSelectElement).value as TacticCondition['kind']).make())}
      >
        {(['self', 'enemy', 'world'] as const).map((g) => (
          <optgroup key={g} label={g === 'self' ? 'Me' : g === 'enemy' ? 'Foes' : 'World'}>
            {CONDITION_KINDS.filter((c) => c.group === g).map((c) => (
              <option key={c.kind} value={c.kind}>
                {c.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {fields.map((f) =>
        f.key === 'value' ? (
          <NumField
            key={f.key}
            testid={`${prefix}-value`}
            min={f.min}
            max={f.max}
            value={Number(rec['value'] ?? 0)}
            onCommit={(raw) => onChange(setConditionField(cond, 'value', raw))}
          />
        ) : (
          <select key={f.key} class="ds-select" data-testid={`${prefix}-${f.key}`} value={String(rec[f.key])} onChange={(e) => onChange(setConditionField(cond, f.key, (e.currentTarget as HTMLSelectElement).value))}>
            {(f.options as readonly (string | number | boolean)[]).map((o) => (
              <option key={String(o)} value={String(o)}>
                {fieldLabel(f, String(o))}
              </option>
            ))}
          </select>
        ),
      )}
      {fields.some((f) => f.key === 'value') && (cond.kind.endsWith('Pct') ? <span class="ds-dim">%</span> : null)}
      {canRemove && (
        <button type="button" class="ds-mini ds-mini--bad" data-testid={`${prefix}-remove`} title="Remove the condition" onClick={onRemove}>
          ✕
        </button>
      )}
    </span>
  );
}

/**
 * A number typed freely and clamped only when committed (blur, Enter, or the change event): clamping on every
 * keystroke turned "45" typed over "35" into 100 (play-opus #651).
 */
function NumField({ testid, min, max, value, onCommit }: { testid: string; min: number; max: number; value: number; onCommit: (raw: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = (raw: string): void => {
    setText(null);
    if (raw.trim() !== '' && Number(raw) !== value) onCommit(raw);
  };
  const latest = useRef(commit);
  latest.current = commit;
  return (
    <input
      type="number"
      class="ds-num"
      data-testid={testid}
      min={min}
      max={max}
      value={text ?? String(value)}
      onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
      onBlur={(e) => commit((e.currentTarget as HTMLInputElement).value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit((e.currentTarget as HTMLInputElement).value);
        else if (e.key === 'Escape') {
          // revert this field only: the app's Escape would close the whole screen and drop the draft
          e.stopPropagation();
          e.preventDefault();
          setText(null);
        }
      }}
      // a 'change' (native commit; also what scripts dispatch) commits too
      ref={(el) => {
        if (el && !(el as HTMLInputElement & { dsCommit?: boolean }).dsCommit) {
          (el as HTMLInputElement & { dsCommit?: boolean }).dsCommit = true;
          el.addEventListener('change', () => latest.current(el.value));
        }
      }}
    />
  );
}

function ActionEditor({ prefix, action, choices, onChange }: { prefix: string; action: TacticAction; choices: ActionChoices; onChange: (a: TacticAction) => void }) {
  const values: { id: string; label: string }[] =
    action.kind === 'skill'
      ? withCurrent(choices.skills, action.skillId).map((id) => ({ id, label: skillLabel(id) }))
      : action.kind === 'spell'
        ? withCurrent(choices.spells, action.spellId).map((id) => ({ id, label: spellLabel(id) }))
        : action.kind === 'item'
          ? withCurrent(choices.items, action.baseId).map((id) => ({ id, label: itemLabel(id) }))
          : [];
  const current = action.kind === 'skill' ? action.skillId : action.kind === 'spell' ? action.spellId : action.kind === 'item' ? action.baseId : '';
  return (
    <span class="ds-cond ds-cond--action" data-testid={prefix}>
      <select class="ds-select" data-testid={`${prefix}-kind`} value={action.kind} onChange={(e) => onChange(defaultAction((e.currentTarget as HTMLSelectElement).value as TacticAction['kind'], choices))}>
        {ACTION_KINDS.map((a) => (
          <option key={a.kind} value={a.kind}>
            {a.label}
          </option>
        ))}
      </select>
      {values.length > 0 && (
        <select
          class="ds-select"
          data-testid={`${prefix}-value`}
          value={current}
          onChange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            if (action.kind === 'skill') onChange({ ...action, skillId: v as never });
            else if (action.kind === 'spell') onChange({ ...action, spellId: v as never });
            else if (action.kind === 'item') onChange({ ...action, baseId: v as ItemBaseId });
          }}
        >
          {values.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      )}
      {(action.kind === 'skill' || action.kind === 'spell' || action.kind === 'item') && (
        <select
          class="ds-select"
          data-testid={`${prefix}-prefer`}
          value={action.prefer ?? ''}
          title="Target preference"
          onChange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            const next = { ...action } as TacticAction & { prefer?: string };
            if (v) next.prefer = v;
            else delete next.prefer;
            onChange(next as TacticAction);
          }}
        >
          <option value="">any target</option>
          {PREFERENCES.map((p) => (
            <option key={p} value={p}>
              {PREFERENCE_LABEL[p]}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}

function withCurrent<T extends string>(list: readonly T[], current: T): T[] {
  return list.includes(current) ? list.slice() : [current, ...list];
}
