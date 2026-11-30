/**
 * The bottom deck of the battle HUD (y 290–360, GDD §11): the hero's body diagram (it rises above the deck at the
 * left edge), portrait and bars, belt quick slots, prepared scrolls, the tactic rule that fired, the combat log and
 * the controls. Everything shown is the PRESENTED fight (`battle.view`); what the player may do is asked of the
 * sim on the fight at rest (`battle.snapshot`).
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { navigate } from '../../app/game';
import { settings, updateSettings } from '../../app/settings';
import { beltSlotOf, fromPad, isAction } from '../../app/input/bindings';
import { uiSound } from '../../app/ui-sound';
import * as ids from '../../data/ids';
import { BODY_PARTS, COMBAT_SPEEDS } from '../../data/ids';
import type { BodyPartId, CombatSpeed } from '../../data/ids';
import { findItemBase } from '../../data/items';
import { itemIcon, spellIcon, uiIcon } from '../../render/icons';
import { battle } from '../../render/scenes/battle';
import { heroLook, heroPortraitCanvas } from '../../render/sprites';
import type { HeroLook } from '../../render/sprites';
import type { BattleView, Snapshot, ViewCombatant } from '../../render/scenes/battle';
import { formatModifier } from '../../sim/stats';
import type { Body, ItemInstance } from '../../sim/types';
import { Button, Icon, KeyHint, LinkedText, RichText, Tooltip, hintSuffix, hintText, inputKind } from '../base';
import type { ActionId } from '../../app/input/actions';
import { dollThumb, dollThumbRect } from '../equipment/figure/doll-canvas';
import { figureLook } from '../equipment/figure/look';
import { openEquipment, useEquipmentHotkey } from '../equipment/hotkey';
import { Tip } from './tip';
import { ItemTooltip } from '../inventory';
import { StatusIcons } from './plates';
import { scrollSlots } from './scrolls';
import { PART_NAMES, STRESS_MAX, STRESS_RESOLVE, VITAL_LOW, commandLine, itemName, mindLine, partLine, partState, spellName, stressNote, toneClass, vitalLow } from './text';

// ---- body diagram ---------------------------------------------------------------------------------------------------

/** The hero's body as presented: parts from the view, the rest (wounds, prosthetics) from the hero at rest. */
function presentedBody(hero: ViewCombatant, snap: Snapshot): Body {
  const parts = { ...snap.hero.body.parts };
  for (const p of hero.parts) if ((BODY_PARTS as readonly string[]).includes(p.id)) parts[p.id as BodyPartId] = { hp: Math.max(0, Math.min(p.hp, p.maxHp)), condition: p.condition };
  return { parts, eyes: hero.eyes ?? snap.hero.body.eyes, wounds: snap.hero.body.wounds, prosthetics: snap.hero.body.prosthetics, deathsDoor: hero.deathsDoor };
}

function BodyFigure({ hero, snap }: { hero: ViewCombatant; snap: Snapshot }) {
  const body = presentedBody(hero, snap);
  // the hunter as equipped and as wounded right now (the painted doll of the Equipment tab, at half size): in
  // first person this bay is the one place the hero's own body is seen
  const figure = dollThumb(figureLook({ ...snap.hero, body }, hero.maxHp));
  return (
    <div class={`bt-box bt-body ${hero.deathsDoor ? 'bt-body--door' : ''}`} data-testid="battle-hero-body">
      <Icon source={figure} class="bt-body__figure" style={{ left: '-1px', top: '-1px' }} />
      {BODY_PARTS.map((part) => {
        const p = hero.parts.find((x) => x.id === part);
        if (!p) return null;
        const { x, y, w, h } = dollThumbRect(part);
        const wounds = body.wounds.filter((wd) => wd.part === part || (part === 'head' && wd.eye));
        const bleeding = hero.statuses.some((s) => s.status === 'bleed');
        const state = partState(p);
        return (
          <Tip
            key={part}
            title={partLine(p, PART_NAMES[part])}
            content={
              <div class="bt-tip">
                {wounds.length === 0 && state === 'healthy' && <span class="bt-tip__dim">Sound.</span>}
                {state === 'deathsdoor' && <div class="bt-tip__bad">At 0: Death's Door. The next blow here may kill.</div>}
                {state === 'mangled' && <div class="bt-tip__bad">Useless until treated; half of every further blow goes to the torso.</div>}
                {state === 'severed' && <div class="bt-tip__bad">Gone. Only the Surgeon can fit a replacement.</div>}
                {wounds.map((wd) => (
                  <div key={wd.id} class="bt-tip__bad">
                    {wd.type.replace(/([A-Z])/g, ' $1').toLowerCase()}
                    {wd.eye ? ` (${wd.eye === 'eyeL' ? 'left' : 'right'} eye)` : ''}
                  </div>
                ))}
                {part === 'head' && hero.eyes && (hero.eyes.eyeL !== 'intact' || hero.eyes.eyeR !== 'intact') && (
                  <div class="bt-tip__dim">
                    Eyes: left {hero.eyes.eyeL}, right {hero.eyes.eyeR}
                  </div>
                )}
                {bleeding && part === 'torso' && <div class="bt-tip__dim">Bleeding.</div>}
              </div>
            }
          >
            <button
              type="button"
              class={`bt-body__part bt-body__part--${state}`}
              data-tip-tap=''
              style={{ left: `${x - 1}px`, top: `${y - 1}px`, width: `${w}px`, height: `${h}px` }}
              data-testid={`battle-hero-part-${part}`}
              data-hp={p.hp}
              data-max={p.maxHp}
              data-state={state}
              aria-label={partLine(p, PART_NAMES[part])}
            />
          </Tip>
        );
      })}
    </div>
  );
}

// ---- hero panel -----------------------------------------------------------------------------------------------------

interface MeterProps {
  kind: 'hp' | 'essence' | 'stress';
  value: number;
  max: number;
  label: string;
  marks?: readonly number[];
  thin?: boolean;
  /** warn: the bar pulses (a vital part close to giving out) */
  low?: boolean;
  /** show only the value, not `value/max` (half-width bars) */
  short?: boolean;
  testid: string;
  title: string;
  note: ComponentChildren;
}

function Meter({ kind, value, max, label, marks, thin, low, short, testid, title, note }: MeterProps) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <Tip title={title} content={<div class="bt-tip bt-tip__dim">{typeof note === 'string' ? <LinkedText text={note} /> : note}</div>}>
      <div
        class={`bt-meter bt-meter--${kind} ${thin ? 'bt-meter--thin' : ''} ${low ? 'bt-meter--low' : ''} ${kind === 'stress' && value >= STRESS_RESOLVE ? 'bt-meter--over' : ''}`}
        role="meter"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label}
        data-testid={testid}
        data-value={value}
        data-max={max}
        data-low={low ? 'true' : 'false'}
      >
        <div class="bt-meter__fill" style={{ width: `${pct}%` }} />
        {marks?.map((m) => <div key={m} class="bt-meter__mark" style={{ left: `calc(${(m / max) * 100}% - 1px)` }} />)}
        <div class="bt-meter__label">
          <span>{label}</span>
          <span>{short ? value : `${value}/${max}`}</span>
        </div>
      </div>
    </Tip>
  );
}

/** The two bars a hero dies by. Total health says little: a hero at 60% falls when the head alone is spent. */
const VITALS: readonly { part: 'head' | 'torso'; label: string }[] = [
  { part: 'head', label: 'HEAD' },
  { part: 'torso', label: 'TORSO' },
];

/** The hero's look for the portrait: the build from the hero at rest, the state of body and mind as presented. */
function portraitLook(snap: Snapshot, hero: ViewCombatant, view: BattleView): HeroLook {
  const look = heroLook(snap.hero, { bloodied: hero.maxHp > 0 ? Math.max(0, Math.min(1, 1 - hero.hp / hero.maxHp)) : 0 });
  const eyes = hero.eyes;
  return {
    ...look,
    eyes: eyes ? { eyeL: look.eyes.eyeL === 'intact' || look.eyes.eyeL === 'injured' ? eyes.eyeL : look.eyes.eyeL, eyeR: look.eyes.eyeR === 'intact' || look.eyes.eyeR === 'injured' ? eyes.eyeR : look.eyes.eyeR } : look.eyes,
    condition: { ...look.condition, deathsDoor: hero.deathsDoor, mind: view.affliction ? 'afflicted' : view.virtue ? 'virtuous' : 'steady', gore: settings.value.gore },
  };
}

function HeroPanel({ hero, view, snap }: { hero: ViewCombatant; view: BattleView; snap: Snapshot }) {
  const mind = mindLine(view.affliction, view.virtue);
  const hp = Math.max(0, hero.hp);
  const worst = hero.parts.filter((p) => partState(p) !== 'healthy').map((p) => partLine(p, PART_NAMES[p.id as BodyPartId] ?? p.name));
  return (
    <div class={`bt-box bt-hero ${hero.deathsDoor ? 'bt-hero--door' : ''}`} data-testid="battle-hero" data-deathsdoor={hero.deathsDoor ? 'true' : 'false'}>
      {/* the E key's Equipment tab, for a finger (or a click): the hero's own face */}
      <div class="bt-hero__portrait" data-testid="battle-hero-portrait" role="button" title={`Equipment${hintSuffix('equipment')}`} onClick={() => openEquipment()}>
        <Icon source={heroPortraitCanvas(portraitLook(snap, hero, view), { size: 48 })} />
      </div>
      <div class="bt-hero__name">
        <Tip title={snap.hero.name} content={<div class="bt-tip bt-tip__dim">Level {snap.hero.level}</div>}>
          <span class="bt-hero__who">{snap.hero.name}</span>
        </Tip>
        <Tip title={`Health ${hp}/${hero.maxHp}`} content={<div class="bt-tip bt-tip__dim">{worst.length ? worst.join(' · ') : 'Every part is sound.'} <RichText text="The whole body, limbs included: it is the {t:body_parts|head and the torso} that kill." /></div>}>
          <span class="bt-hero__hp" role="meter" aria-label="Health" aria-valuenow={hp} aria-valuemin={0} aria-valuemax={hero.maxHp} data-testid="battle-hero-hp" data-value={hp} data-max={hero.maxHp}>
            HP {hp}/{hero.maxHp}
          </span>
        </Tip>
      </div>
      <div class="bt-hero__bars">
        {VITALS.map(({ part, label }) => {
          const p = hero.parts.find((x) => x.id === part);
          if (!p) return null;
          const value = Math.max(0, Math.min(p.hp, p.maxHp));
          const low = vitalLow(p);
          return (
            <Meter
              key={part}
              kind="hp"
              value={value}
              max={p.maxHp}
              label={label}
              low={low}
              testid={`battle-hero-${part}`}
              title={partLine(p, PART_NAMES[part])}
              note={
                value <= 0
                  ? 'Spent: Death’s Door. The next blow here may kill.'
                  : low
                    ? `Under ${Math.round(VITAL_LOW * 100)}%. At 0 you stand at Death’s Door, whatever the rest of the body holds.`
                    : 'A life bar: at 0 you stand at Death’s Door, whatever the rest of the body holds.'
              }
            />
          );
        })}
        <div class="bt-hero__pair">
          <Meter kind="essence" value={Math.max(0, Math.round(hero.essence))} max={Math.round(hero.maxEssence)} label="ESS" thin short testid="battle-hero-essence" title={`Essence ${Math.max(0, Math.round(hero.essence))}/${Math.round(hero.maxEssence)}`} note="Spent by tomes and rune skills; trickles back each turn." />
          <Meter
            kind="stress"
            value={Math.round(hero.stress)}
            max={STRESS_MAX}
            label="STRESS"
            marks={[STRESS_RESOLVE, STRESS_MAX]}
            thin
            short
            testid="battle-hero-stress"
            title={`Stress ${Math.round(hero.stress)}/${STRESS_MAX}`}
            note={stressNote(hero.stress, view.affliction, view.virtue)}
          />
        </div>
      </div>
      <div class="bt-hero__foot">
        {hero.deathsDoor && (
          <Tip title="Death's Door" content={<div class="bt-tip bt-tip__bad"><RichText text="Head or torso at 0. Any further blow there rolls your {t:stat_deathblow_resist}: fail and you die. See {t:deaths_door}." /></div>}>
            <span class="bt-door" data-testid="battle-hero-door">
              <Icon source={uiIcon('skull')} />
            </span>
          </Tip>
        )}
        {mind && (
          <Tip title={mind.name} content={<div class="bt-tip"><LinkedText text={mind.text} /></div>}>
            <span class={`bt-mind bt-mind--${mind.kind}`} data-testid="battle-hero-mind" data-mind={view.affliction ?? view.virtue ?? ''}>
              {mind.name}
            </span>
          </Tip>
        )}
        <StatusIcons statuses={hero.statuses} />
        {hero.buffs.map((b) => (
          <Tip key={b.name} title={b.name} content={<div class="bt-tip bt-tip__dim">{b.turnsLeft < 0 ? 'Lasts the fight.' : `${b.turnsLeft} turns left.`}</div>}>
            <span class="bt-status">
              <Icon source={uiIcon(b.positive ? 'arrow_up' : 'arrow_down')} />
            </span>
          </Tip>
        ))}
        {/* what the hero walked in under and cannot shake off in this fight: a curse of the run, the water of a flooded room (ADR 0029) */}
        {(snap.combat.context.buffs ?? [])
          .filter((b) => !b.positive)
          .map((b) => (
            <Tip
              key={b.id}
              title={b.name}
              content={
                <div class="bt-tip">
                  {b.description && <p class="bt-tip__dim">{b.description}</p>}
                  {(b.bonus.modifiers ?? []).map((m, i) => (
                    <div key={i} class="bt-tip__row bt-tip__bad">
                      <LinkedText text={formatModifier(m)} />
                    </div>
                  ))}
                </div>
              }
            >
              <span class="bt-status" data-testid={`battle-hero-curse-${b.id}`} data-curse={b.name}>
                <Icon source={uiIcon('arrow_down')} />
              </span>
            </Tip>
          ))}
      </div>
    </div>
  );
}

// ---- belt, scrolls, rule ----------------------------------------------------------------------------------------------

function beltSlots(snap: Snapshot): { slots: (ItemInstance | null)[]; has: boolean } {
  const grid = snap.hero.inventory.equipment.belt?.contents;
  if (!grid) return { slots: [], has: false };
  const slots: (ItemInstance | null)[] = Array.from({ length: Math.max(1, grid.w * grid.h) }, () => null);
  for (const p of grid.items) if (p.x >= 0 && p.x < slots.length) slots[p.x] = p.item;
  return { slots, has: true };
}

function Kit({ hero, snap, over }: { hero: ViewCombatant; snap: Snapshot; over: boolean }) {
  const queue = battle.queue.value;
  const spent = battle.spent.value;
  const belt = beltSlots(snap);
  const act = (ok: boolean): void => {
    if (!ok) uiSound('error');
  };
  return (
    <div class="bt-box bt-kit" data-testid="battle-kit">
      <div class="bt-slots" data-testid="battle-belt">
        <span class="bt-slots__tag" title="Belt quick slots">
          <Icon source={uiIcon('bag')} />
        </span>
        {!belt.has && <span class="bt-tip__dim">No belt: nothing at hand.</span>}
        {belt.slots.map((item, i) => {
          const stack = item ? (spent[item.id] ?? item.stack) : 0;
          if (!item || stack <= 0) return <button key={i} type="button" class="bt-slot bt-slot--empty" disabled data-testid={`battle-belt-${i}`} data-empty="true" aria-label={`Belt slot ${i + 1}: empty`} />;
          const base = findItemBase(item.baseId);
          const usable = !!base?.consumable?.usableIn.includes('combat');
          const queued = queue.some((q) => q.kind === 'useBeltItem' && q.slot === i);
          return (
            <Tip key={item.id} content={<ItemTooltip item={item} compare={false} caption={usable ? `${inputKind.value === 'touch' ? 'Tap' : 'Click'}: use it on your next turn.` : 'Not something to use in a fight.'} />}>
              <button
                type="button"
                class={`bt-slot ${usable ? '' : 'bt-slot--off'} ${queued ? 'bt-slot--queued' : ''}`}
                // not natively disabled: a finger must still reach its tooltip (iOS delivers nothing to a
                // disabled control); the click guards itself
                aria-disabled={!usable || over ? 'true' : undefined}
                // out of the Tab order while it cannot act, as the native disabled was
                tabIndex={!usable || over ? -1 : undefined}
                data-testid={`battle-belt-${i}`}
                data-base={item.baseId}
                data-stack={stack}
                data-queued={queued ? 'true' : 'false'}
                aria-label={`Belt slot ${i + 1}: ${itemName(item.baseId)}`}
                onClick={() => {
                  if (!usable || over) return;
                  uiSound('click');
                  act(battle.command({ kind: 'useBeltItem', slot: i }));
                }}
              >
                <Icon source={itemIcon(item.baseId, { rarity: item.rarity, ...(item.relicId ? { relicId: item.relicId } : {}) })} />
                <KeyHint action={`belt${i + 1}` as ActionId} class="bt-slot__key" />
                {stack > 1 && <span class="bt-slot__n">{stack}</span>}
              </button>
            </Tip>
          );
        })}
      </div>
      <div class="bt-slots" data-testid="battle-scrolls">
        <span class="bt-slots__tag" title="Prepared scrolls">
          <Icon source={uiIcon('scroll')} />
        </span>
        {scrollSlots(snap, hero, spent).map((slot) => {
          const i = slot.index;
          const { item, spell, sealed, block, charges, cooldown } = slot;
          if (!item || !spell) return <button key={i} type="button" class="bt-slot bt-slot--empty" disabled data-testid={`battle-scroll-${i}`} data-empty="true" data-state={sealed ? 'sealed' : 'empty'} aria-label={`Scroll slot ${i + 1}: empty`} />;
          const tome = slot.form === 'tome';
          const queued = queue.some((q) => q.kind === 'castScroll' && q.slot === i);
          return (
            <Tip
              key={item.id}
              title={`${spell.name}${tome ? ' (tome)' : ''}`}
              content={
                <div class="bt-tip">
                  <p>
                    <LinkedText text={spell.description} />
                  </p>
                  <div class="bt-tip__row bt-tip__dim">
                    <span>{tome ? `Cooldown ${spell.tomeCost.cooldown ?? 0} turns` : `${charges} charge${charges === 1 ? '' : 's'} left`}</span>
                    <span>
                      {slot.essence > 0 ? `${slot.essence} essence` : ''}
                      {slot.blood > 0 ? ` ${slot.blood} HP` : ''}
                    </span>
                  </div>
                  {block ? <p class="bt-tip__bad">{block}</p> : <p class="bt-tip__gold">{inputKind.value === 'touch' ? 'Tap' : 'Click'}: cast it on your next turn.</p>}
                </div>
              }
            >
              <button
                type="button"
                class={`bt-slot ${block ? 'bt-slot--off' : ''} ${sealed ? 'bt-slot--sealed' : ''} ${queued ? 'bt-slot--queued' : ''}`}
                disabled={over}
                data-testid={`battle-scroll-${i}`}
                data-spell={spell.id}
                data-state={sealed ? 'sealed' : block ? 'blocked' : 'ready'}
                data-usable={block ? 'false' : 'true'}
                data-reason={block}
                data-queued={queued ? 'true' : 'false'}
                aria-label={`Scroll slot ${i + 1}: ${spell.name}${sealed ? ' (sealed)' : ''}`}
                onClick={() => {
                  // a sealed or blocked scroll is not even asked of the sim
                  if (block) {
                    uiSound('error');
                    return;
                  }
                  uiSound('click');
                  act(battle.command({ kind: 'castScroll', slot: i }));
                }}
              >
                <Icon source={spellIcon(spell.id)} />
                {sealed ? (
                  <span class="bt-slot__seal">
                    <Icon source={uiIcon('lock')} />
                  </span>
                ) : cooldown > 0 ? (
                  <span class="bt-slot__n bt-slot__n--cd">{cooldown}</span>
                ) : (
                  charges !== null && <span class="bt-slot__n">{charges}</span>
                )}
              </button>
            </Tip>
          );
        })}
      </div>
    </div>
  );
}

// ---- log ------------------------------------------------------------------------------------------------------------

function CombatLog() {
  const lines = battle.log.value;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** the reader scrolled back: do not yank the text away from them */
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [lines.length, open]);
  const turn = lines[lines.length - 1]?.turn ?? 0;
  return (
    <div class={`bt-box bt-log ${open ? 'bt-log--open' : ''}`} data-testid="battle-log" data-lines={lines.length} data-open={open ? 'true' : 'false'}>
      <Button testid="battle-log-expand" size="small" variant="ghost" class="bt-log__toggle" title={open ? 'Fold the log' : 'Unfold the log to read back'} onClick={() => setOpen(!open)}>
        <Icon source={uiIcon(open ? 'arrow_down' : 'arrow_up')} />
      </Button>
      <div
        ref={box}
        class="bt-log__lines ds-scroll"
        onScroll={(event) => {
          const el = event.currentTarget;
          pinned.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
        }}
      >
        {lines.map((l) => (
          <p key={l.id} class={`bt-log__line ${toneClass(l.tone)} ${l.tally ? 'bt-log__line--tally' : ''} ${l.turn < turn - 1 ? 'bt-log__line--old' : ''}`} data-tone={l.tone} data-tally={l.tally ? 'true' : undefined}>
            {l.text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** What flight is (coordinator's ruling R1): a way past the fight, paid for, with nothing to show for the room. */
const FLEE_STRESS = (ids as { FLEE_STRESS?: number }).FLEE_STRESS ?? 10; // contract-6's constant, once main has it
const FLEE_NOTE =
  `Slip past: your next turn is spent running. Succeed and the room is behind you — no spoils, no experience, and it costs your nerve (+${FLEE_STRESS} stress). Fail and you lose the turn and take a fright (+8 stress); each failure makes the next try easier.`;

// ---- controls -------------------------------------------------------------------------------------------------------

function Controls({ snap, over }: { snap: Snapshot; over: boolean }) {
  const speed = battle.speed.value;
  const paused = battle.paused.value;
  const busy = battle.busy.value;
  const chance = Math.round(battle.fleeChance.value);
  const queue = battle.queue.value;
  const fleeing = queue.some((q) => q.kind === 'flee');
  const canFlee = snap.combat.context.canFlee && chance > 0;
  const setSpeed = (s: CombatSpeed): void => {
    battle.setSpeed(s);
    updateSettings({ combatSpeed: s });
  };
  const beltName = (slot: number): string | undefined => {
    const item = snap.hero.inventory.equipment.belt?.contents?.items.find((p) => p.x === slot)?.item;
    return item ? itemName(item.baseId) : undefined;
  };
  const scrollName = (slot: number): string | undefined => {
    const spell = findItemBase(snap.hero.inventory.scrolls[slot]?.baseId ?? '')?.spell;
    return spell ? spellName(spell.spellId) : undefined;
  };
  return (
    <div class="bt-box bt-ctl" data-testid="battle-controls">
      <div class="bt-ctl__row">
        {COMBAT_SPEEDS.map((s) => (
          <Button key={s} testid={`battle-speed-${s}`} size="small" selected={speed === s} title={`Speed ${s}×`} onClick={() => setSpeed(s)}>
            {s}×
          </Button>
        ))}
        <Button testid="battle-pause" size="small" selected={paused} title={`${paused ? 'Resume' : 'Pause'}${hintSuffix('pause')}`} onClick={() => battle.togglePause()}>
          <Icon source={uiIcon(paused ? 'play' : 'pause')} />
        </Button>
        <Button testid="battle-skip" size="small" disabled={!busy} title={`Skip to the end of this action${hintSuffix('skip')}`} onClick={() => battle.skip()}>
          <Icon source={uiIcon('speed')} />
        </Button>
      </div>
      <div class="bt-ctl__row">
        <Tooltip
          class="bt-ctl__wide"
          title={`Flee — ${chance}%`}
          content={
            <div class="bt-tip bt-tip__dim">
              {canFlee ? FLEE_NOTE : snap.combat.context.canFlee ? 'You cannot run: a ruined leg, or a heart that will not turn.' : 'There is no way out of this fight.'}
            </div>
          }
        >
          <Button
            testid="battle-flee"
            size="small"
            variant="danger"
            block
            selected={fleeing}
            disabled={!canFlee || over}
            onClick={() => {
              if (!battle.command({ kind: 'flee' })) uiSound('error');
            }}
          >
            <Icon source={uiIcon('flee')} />
            Flee {chance}%
          </Button>
        </Tooltip>
        <Tooltip title="Tactics" content={<div class="bt-tip bt-tip__dim">Open the rules that fight for you. The fight waits.{hintText('equipment') ? ` (${hintText('equipment')} opens your equipment.)` : ''}</div>}>
          <Button testid="battle-tactics" size="small" disabled={over} onClick={() => navigate('character', { tab: 'tactics' })}>
            <Icon source={uiIcon('sort')} />
          </Button>
        </Tooltip>
      </div>
      <div class="bt-ctl__queue" data-testid="battle-queue" data-count={queue.length}>
        {queue.length > 0 && (
          <>
            <span title="Your next action">Next: {queue.map((q) => commandLine(q, beltName, scrollName)).join(', ')}</span>
            <Button testid="battle-cancel" size="small" variant="ghost" title="Withdraw the order" sound="close" onClick={() => battle.command({ kind: 'cancel' })}>
              <Icon source={uiIcon('close')} />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

// ---- the deck -------------------------------------------------------------------------------------------------------

export function Deck({ view, snap, hero }: { view: BattleView; snap: Snapshot; hero: ViewCombatant }) {
  const over = view.outcome !== null || battle.outcome.value !== null;
  useEquipmentHotkey();
  // actions (ADR 0033; keys by default): Space pauses, Enter skips, 1–6 use the belt, E opens the Equipment tab;
  // the pad also has speed (triggers) and flee
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      // a focused control answers Space / Enter itself (a pad button is never the control's own key)
      if (!fromPad(event) && target && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)) return;
      // an item action took the press first (item actions win over screen actions, ADR 0033)
      if (event.defaultPrevented) return;
      const belt = beltSlotOf(event);
      if (isAction(event, 'pause')) {
        event.preventDefault();
        battle.togglePause();
      } else if (isAction(event, 'skip')) battle.skip();
      else if (belt !== null) battle.command({ kind: 'useBeltItem', slot: belt });
      else if (isAction(event, 'speedUp') || isAction(event, 'speedDown')) {
        event.preventDefault();
        const at = COMBAT_SPEEDS.indexOf(battle.speed.peek());
        const next = COMBAT_SPEEDS[Math.max(0, Math.min(COMBAT_SPEEDS.length - 1, at + (isAction(event, 'speedUp') ? 1 : -1)))] as CombatSpeed;
        if (next === battle.speed.peek()) return;
        uiSound('click');
        battle.setSpeed(next);
        updateSettings({ combatSpeed: next });
      } else if (isAction(event, 'flee')) {
        event.preventDefault();
        const flee = document.querySelector<HTMLButtonElement>('[data-testid="battle-flee"]:not(:disabled)');
        if (flee) flee.click();
        else uiSound('error');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div class="bt-deck" data-testid="battle-deck">
      <BodyFigure hero={hero} snap={snap} />
      <HeroPanel hero={hero} view={view} snap={snap} />
      <Kit hero={hero} snap={snap} over={over} />
      <CombatLog />
      <Controls snap={snap} over={over} />
    </div>
  );
}
