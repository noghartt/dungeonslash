/**
 * The bottom deck of the battle HUD (y 290–360, GDD §11): the hero's body diagram (it rises above the deck at the
 * left edge), portrait and bars, belt quick slots, prepared scrolls, the tactic rule that fired, the combat log and
 * the controls. Everything shown is the PRESENTED fight (`battle.view`); what the player may do is asked of the
 * sim on the fight at rest (`battle.snapshot`).
 */
import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { navigate } from '../../app/game';
import { updateSettings } from '../../app/settings';
import { uiSound } from '../../app/ui-sound';
import { BODY_PARTS, COMBAT_SPEEDS } from '../../data/ids';
import type { BodyPartId, CombatSpeed } from '../../data/ids';
import { findItemBase } from '../../data/items';
import { getSpell } from '../../data/spells';
import { bodyDiagram, itemIcon, spellIcon, uiIcon, woundIcon } from '../../render/icons';
import { battle } from '../../render/scenes/battle';
import type { BattleView, Snapshot, ViewCombatant } from '../../render/scenes/battle';
import { checkSpellRequirements } from '../../sim/combat';
import type { Body, ItemInstance, Wound } from '../../sim/types';
import { Button, Icon, Tooltip } from '../base';
import { Tip } from './tip';
import { woundSeverity } from '../character/wounds';
import { ItemTooltip } from '../inventory';
import { StatusIcons } from './plates';
import { PART_NAMES, STRESS_MAX, STRESS_RESOLVE, commandLine, itemName, mindLine, partLine, partState, ruleLine, spellBlock, spellName, stressNote, toneClass } from './text';

// ---- body diagram ---------------------------------------------------------------------------------------------------

/**
 * Part rectangles of `bodyDiagram`'s 48 × 96 picture (src/render/icons): front view, the hero's right side on the
 * left. TODO(art-ui): take them from the icon seam when it exports its layout.
 */
const PART_RECT: Record<BodyPartId, readonly [x: number, y: number, w: number, h: number]> = {
  head: [18, 4, 12, 14],
  torso: [14, 21, 20, 33],
  armR: [5, 22, 7, 32],
  armL: [36, 22, 7, 32],
  legR: [14, 57, 9, 35],
  legL: [25, 57, 9, 35],
};

const SEVERITY_ORDER = ['grave', 'severe', 'moderate', 'minor'];

function worstWound(wounds: readonly Wound[]): Wound | undefined {
  return [...wounds].sort((a, b) => SEVERITY_ORDER.indexOf(woundSeverity(a.type)) - SEVERITY_ORDER.indexOf(woundSeverity(b.type)))[0];
}

/** The hero's body as presented: parts from the view, the rest (wounds, prosthetics) from the hero at rest. */
function presentedBody(hero: ViewCombatant, snap: Snapshot): Body {
  const parts = { ...snap.hero.body.parts };
  for (const p of hero.parts) if ((BODY_PARTS as readonly string[]).includes(p.id)) parts[p.id as BodyPartId] = { hp: Math.max(0, Math.min(p.hp, p.maxHp)), condition: p.condition };
  return { parts, eyes: hero.eyes ?? snap.hero.body.eyes, wounds: snap.hero.body.wounds, prosthetics: snap.hero.body.prosthetics, deathsDoor: hero.deathsDoor };
}

function BodyFigure({ hero, snap }: { hero: ViewCombatant; snap: Snapshot }) {
  const body = presentedBody(hero, snap);
  return (
    <div class={`bt-box bt-body ${hero.deathsDoor ? 'bt-body--door' : ''}`} data-testid="battle-hero-body">
      <Icon source={bodyDiagram(body, { maxHp: hero.maxHp })} class="bt-body__figure" />
      {BODY_PARTS.map((part) => {
        const p = hero.parts.find((x) => x.id === part);
        if (!p) return null;
        const [x, y, w, h] = PART_RECT[part];
        const wounds = body.wounds.filter((wd) => wd.part === part || (part === 'head' && wd.eye));
        const bleeding = hero.statuses.some((s) => s.status === 'bleed');
        const state = partState(p);
        const worst = worstWound(wounds);
        return (
          <Fragment key={part}>
          <Tip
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
              style={{ left: `${x + 1}px`, top: `${y}px`, width: `${w + 2}px`, height: `${h + 2}px` }}
              data-testid={`battle-hero-part-${part}`}
              data-hp={p.hp}
              data-max={p.maxHp}
              data-state={state}
              aria-label={partLine(p, PART_NAMES[part])}
            />
          </Tip>
            {worst && <Icon source={woundIcon(worst.type)} class="bt-body__wound" style={{ left: `${Math.round(x + 2 + w / 2 - 6)}px`, top: `${Math.round(y + 1 + h / 2 - 6)}px` }} />}
          </Fragment>
        );
      })}
    </div>
  );
}

// ---- hero panel -----------------------------------------------------------------------------------------------------

function Meter({ kind, value, max, label, marks, thin, testid, title, note }: { kind: 'hp' | 'essence' | 'stress'; value: number; max: number; label: string; marks?: readonly number[]; thin?: boolean; testid: string; title: string; note: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <Tip title={title} content={<div class="bt-tip bt-tip__dim">{note}</div>}>
      <div
        class={`bt-meter bt-meter--${kind} ${thin ? 'bt-meter--thin' : ''} ${kind === 'stress' && value >= STRESS_RESOLVE ? 'bt-meter--over' : ''}`}
        role="meter"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        data-testid={testid}
        data-value={value}
        data-max={max}
      >
        <div class="bt-meter__fill" style={{ width: `${pct}%` }} />
        {marks?.map((m) => <div key={m} class="bt-meter__mark" style={{ left: `calc(${(m / max) * 100}% - 1px)` }} />)}
        <div class="bt-meter__label">
          <span>{label}</span>
          <span>{kind === 'stress' ? value : `${value}/${max}`}</span>
        </div>
      </div>
    </Tip>
  );
}

function HeroPanel({ hero, view, snap }: { hero: ViewCombatant; view: BattleView; snap: Snapshot }) {
  const faces = battle.faces.value;
  const mind = mindLine(view.affliction, view.virtue);
  const hp = Math.max(0, hero.hp);
  const worst = hero.parts.filter((p) => partState(p) !== 'healthy').map((p) => partLine(p, PART_NAMES[p.id as BodyPartId] ?? p.name));
  return (
    <div class={`bt-box bt-hero ${hero.deathsDoor ? 'bt-hero--door' : ''}`} data-testid="battle-hero" data-deathsdoor={hero.deathsDoor ? 'true' : 'false'}>
      <div class="bt-hero__portrait">{faces[hero.id] && <Icon source={faces[hero.id]!.bust} scale={2} />}</div>
      <div class="bt-hero__name">
        <span>{snap.hero.name}</span>
        <span class="bt-hero__lvl">Lv {snap.hero.level}</span>
      </div>
      <div class="bt-hero__bars">
        <Meter
          kind="hp"
          value={hp}
          max={hero.maxHp}
          label="HP"
          testid="battle-hero-hp"
          title={`Health ${hp}/${hero.maxHp}`}
          note={worst.length ? worst.join(' · ') : 'Every part is sound. Head or torso at 0 means Death’s Door.'}
        />
        <Meter kind="essence" value={Math.max(0, Math.round(hero.essence))} max={Math.round(hero.maxEssence)} label="ESS" thin testid="battle-hero-essence" title="Essence" note="Spent by tomes and rune skills; trickles back each turn." />
        <Meter
          kind="stress"
          value={Math.round(hero.stress)}
          max={STRESS_MAX}
          label="STRESS"
          marks={[STRESS_RESOLVE, STRESS_MAX]}
          thin
          testid="battle-hero-stress"
          title={`Stress ${Math.round(hero.stress)}/${STRESS_MAX}`}
          note={stressNote(hero.stress, view.affliction, view.virtue)}
        />
      </div>
      <div class="bt-hero__foot">
        {hero.deathsDoor && (
          <Tip title="Death's Door" content={<div class="bt-tip bt-tip__bad">Head or torso at 0. Any further blow there is a deathblow roll.</div>}>
            <span class="bt-door" data-testid="battle-hero-door">
              <Icon source={uiIcon('skull')} />
            </span>
          </Tip>
        )}
        {mind && (
          <Tip title={mind.name} content={<div class="bt-tip">{mind.text}</div>}>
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
  const rule = ruleLine(battle.rule.value, snap.combat.tactics);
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
            <Tip key={item.id} content={<ItemTooltip item={item} compare={false} caption={usable ? 'Click: use it on your next turn.' : 'Not something to use in a fight.'} />}>
              <button
                type="button"
                class={`bt-slot ${usable ? '' : 'bt-slot--off'} ${queued ? 'bt-slot--queued' : ''}`}
                disabled={!usable || over}
                data-testid={`battle-belt-${i}`}
                data-base={item.baseId}
                data-stack={stack}
                data-queued={queued ? 'true' : 'false'}
                aria-label={`Belt slot ${i + 1}: ${itemName(item.baseId)}`}
                onClick={() => {
                  uiSound('click');
                  act(battle.command({ kind: 'useBeltItem', slot: i }));
                }}
              >
                <Icon source={itemIcon(item.baseId, { rarity: item.rarity })} />
                <span class="bt-slot__key">{i + 1}</span>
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
        {snap.hero.inventory.scrolls.map((item, i) => {
          const spellItem = item ? findItemBase(item.baseId)?.spell : undefined;
          if (!item || !spellItem) return <button key={i} type="button" class="bt-slot bt-slot--empty" disabled data-testid={`battle-scroll-${i}`} data-empty="true" aria-label={`Scroll slot ${i + 1}: empty`} />;
          const spell = getSpell(spellItem.spellId);
          const tome = spellItem.form === 'tome';
          const check = checkSpellRequirements(snap.hero, spell.id, spellItem.form, snap.combat);
          const cooldown = hero.cooldowns[spell.id] ?? 0;
          const cost = (tome ? spell.tomeCost.essence : spell.scrollCost?.essence) ?? 0;
          const blood = (tome ? spell.tomeCost.hp : spell.scrollCost?.hp) ?? 0;
          const charges = tome ? null : (spent[item.id] ?? item.charges ?? spell.scrollCharges);
          const block = spellBlock({ failed: check.failed, charges, cooldown, essence: Math.round(hero.essence), cost });
          const queued = queue.some((q) => q.kind === 'castScroll' && q.slot === i);
          return (
            <Tip
              key={item.id}
              title={`${spell.name}${tome ? ' (tome)' : ''}`}
              content={
                <div class="bt-tip">
                  <p>{spell.description}</p>
                  <div class="bt-tip__row bt-tip__dim">
                    <span>{tome ? `Cooldown ${spell.tomeCost.cooldown ?? 0} turns` : `${charges} charge${charges === 1 ? '' : 's'} left`}</span>
                    <span>
                      {cost > 0 ? `${cost} essence` : ''}
                      {blood > 0 ? ` ${blood} HP` : ''}
                    </span>
                  </div>
                  {block ? <p class="bt-tip__bad">{block}</p> : <p class="bt-tip__gold">Click: cast it on your next turn.</p>}
                </div>
              }
            >
              <button
                type="button"
                class={`bt-slot ${block ? 'bt-slot--off' : ''} ${queued ? 'bt-slot--queued' : ''}`}
                disabled={over}
                data-testid={`battle-scroll-${i}`}
                data-spell={spell.id}
                data-usable={block ? 'false' : 'true'}
                data-reason={block}
                data-queued={queued ? 'true' : 'false'}
                aria-label={`Scroll slot ${i + 1}: ${spell.name}`}
                onClick={() => {
                  if (block) {
                    uiSound('error');
                    return;
                  }
                  uiSound('click');
                  act(battle.command({ kind: 'castScroll', slot: i }));
                }}
              >
                <Icon source={spellIcon(spell.id)} />
                {cooldown > 0 ? <span class="bt-slot__n bt-slot__n--cd">{cooldown}</span> : charges !== null && <span class="bt-slot__n">{charges}</span>}
              </button>
            </Tip>
          );
        })}
      </div>
      <Tip
        title={rule ? rule.label : 'Tactics'}
        content={<div class="bt-tip">{rule ? rule.text || 'The rule that decided your last action.' : 'The rule that decides your action shows here once you have acted.'}</div>}
      >
        <div class="bt-rule" data-testid="battle-rule" data-index={battle.rule.value?.index ?? ''}>
          {rule ? (
            <>
              <b>{rule.label}:</b> {rule.text}
            </>
          ) : (
            'Awaiting your turn…'
          )}
        </div>
      </Tip>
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
          <p key={l.id} class={`bt-log__line ${toneClass(l.tone)} ${l.turn < turn - 1 ? 'bt-log__line--old' : ''}`} data-tone={l.tone}>
            {l.text}
          </p>
        ))}
      </div>
    </div>
  );
}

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
        <Button testid="battle-pause" size="small" selected={paused} disabled={over} title={paused ? 'Resume (Space)' : 'Pause (Space)'} onClick={() => battle.togglePause()}>
          <Icon source={uiIcon(paused ? 'play' : 'pause')} />
        </Button>
        <Button testid="battle-skip" size="small" disabled={!busy} title="Skip to the end of this action (Enter)" onClick={() => battle.skip()}>
          <Icon source={uiIcon('speed')} />
        </Button>
      </div>
      <div class="bt-ctl__row">
        <Tooltip
          class="bt-ctl__wide"
          title={`Flee — ${chance}%`}
          content={
            <div class="bt-tip bt-tip__dim">
              {canFlee ? 'Your next turn is spent running. Fail and you lose the turn and your nerve (+8 stress); each failure makes the next try easier.' : snap.combat.context.canFlee ? 'You cannot run: a ruined leg, or a heart that will not turn.' : 'There is no way out of this fight.'}
            </div>
          }
        >
          <Button
            testid="battle-flee"
            size="small"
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
        <Tooltip title="Tactics" content={<div class="bt-tip bt-tip__dim">Open the rules that fight for you. The fight waits.</div>}>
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
  // keyboard: Space pauses, Enter skips, 1–6 use the belt
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      // a focused control answers Space / Enter itself
      if (target && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)) return;
      if (event.key === ' ') {
        event.preventDefault();
        battle.togglePause();
      } else if (event.key === 'Enter') battle.skip();
      else if (/^[1-6]$/.test(event.key)) battle.command({ kind: 'useBeltItem', slot: Number(event.key) - 1 });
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
