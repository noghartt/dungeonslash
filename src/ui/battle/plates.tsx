/**
 * Plates over the heads of everyone but the hero (GDD §11): name, HP, part pips, statuses, the announced intent.
 * They follow a combatant's slot (its rank), not its lunges, and sit on an opaque backing above the band where
 * damage numbers rise. A boss gets one wide plate under the top strip instead.
 */
import { findEnemy } from '../../data/enemies';
import { uiIcon, statusIcon } from '../../render/icons';
import type { UiIconName } from '../../render/icons';
import { STAGE, battle, isStaged, platePosition, slotX, standing } from '../../render/scenes/battle';
import type { BattleView, ViewCombatant, ViewStatus } from '../../render/scenes/battle';
import { phasesAt } from '../../sim/combat';
import type { Intent } from '../../sim/types';
import { artSetInUse } from '../../app/settings';
import { Icon, RichText, Term } from '../base';
import { glossaryEntry, statusTermId } from '../../data/glossary';
import { Tip } from './tip';
import { INTENT_WORD, intentLine, partLine, partState, statusBadge, statusDescription, statusLine } from './text';

/** as wide as the 80 px rank pitch allows; a long name takes a second line instead of being cut */
const PLATE_W = 76;

const INTENT_ICON: Record<Intent['kind'], UiIconName> = {
  attack: 'sword',
  heavy: 'warn',
  debuff: 'skull',
  stress: 'stress',
  buff: 'arrow_up',
  heal: 'heart',
  summon: 'bell',
  guard: 'shield',
  unknown: 'info',
};

const cap = (s: string): string => (s ? s[0]?.toUpperCase() + s.slice(1) : s);

export function StatusIcons({ statuses, class: cls }: { statuses: readonly ViewStatus[]; class?: string }) {
  if (statuses.length === 0) return null;
  return (
    <div class={`bt-statuses ${cls ?? ''}`}>
      {statuses.map((s) => (
        <Tip key={`${s.status}:${s.severity ?? ''}`} title={statusLine(s)} content={<div class="bt-tip"><RichText text={glossaryEntry(statusTermId(s.status))?.body ?? statusDescription(s.status)} /></div>}>
          <span class="bt-status" data-status={s.status}>
            <Icon source={statusIcon(s.status)} />
            {statusBadge(s) && <span class="bt-status__n">{statusBadge(s)}</span>}
          </span>
        </Tip>
      ))}
    </div>
  );
}

function PlateTip({ c, view }: { c: ViewCombatant; view: BattleView }) {
  const def = c.defId ? findEnemy(c.defId) : undefined;
  const nameOf = (id: string): string | undefined => view.combatants.find((x) => x.id === id)?.name;
  return (
    <div class="bt-tip">
      <div class="bt-tip__row">
        <span class="bt-tip__dim">
          {cap(c.tier)}
          {c.level > 1 ? ` · level ${c.level}` : ''}
          {c.tags.length ? ` · ${c.tags.join(', ')}` : ''}
        </span>
        <span>
          {Math.max(0, c.hp)}/{c.maxHp} HP
        </span>
      </div>
      {c.parts.map((p) => (
        <div key={p.id} class={`bt-tip__row ${partState(p) === 'healthy' ? '' : 'bt-tip__bad'}`}>
          <span>{partLine(p)}</span>
          <span class="bt-tip__dim">{p.vital ? 'vital' : ''}</span>
        </div>
      ))}
      {c.statuses.map((s) => (
        <div key={`${s.status}:${s.severity ?? ''}`} class="bt-tip__row bt-tip__dim">
          <Term id={statusTermId(s.status)} class="ds-term--quiet">
            {statusLine(s)}
          </Term>
        </div>
      ))}
      {c.buffs.map((b) => (
        <div key={b.name} class={`bt-tip__row ${b.positive ? 'bt-tip__good' : 'bt-tip__bad'}`}>
          {b.name} — {b.turnsLeft < 0 ? 'this fight' : `${b.turnsLeft} turns`}
        </div>
      ))}
      {c.turnsLeft !== undefined && <div class="bt-tip__row bt-tip__dim">Crumbles in {c.turnsLeft} turns</div>}
      {c.intent && (
        <div class="bt-tip__row bt-tip__gold">
          Next: {INTENT_WORD[c.intent.kind]} — {intentLine(c.intent, c, nameOf)}
        </div>
      )}
      {def?.description && <p class="bt-tip__dim">{def.description}</p>}
    </div>
  );
}

function IntentMark({ c }: { c: ViewCombatant }) {
  const intent = c.intent;
  if (!intent) return null;
  const hits = intent.targets.length;
  const onHero = intent.targets.includes('hero');
  return (
    <span class={`bt-intent bt-intent--${intent.kind}`} data-intent={intent.kind} data-target={intent.targets.join(',')}>
      <Icon source={uiIcon(INTENT_ICON[intent.kind])} />
      {hits > 1 ? `×${hits}` : !onHero && intent.targets[0] && intent.targets[0] !== c.id ? '›' : ''}
    </span>
  );
}

function Pips({ c }: { c: ViewCombatant }) {
  return (
    <div class="bt-pips">
      {c.parts.map((p) => (
        <span key={p.id} class={`bt-pip bt-pip--${partState(p)} ${p.vital ? 'bt-pip--vital' : ''}`} data-part={p.id} data-state={partState(p)} />
      ))}
    </div>
  );
}

function HpBar({ c, marks }: { c: ViewCombatant; marks?: readonly number[] }) {
  const pct = c.maxHp > 0 ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : 0;
  return (
    <div class="bt-hpbar">
      <div class="bt-hpbar__fill" style={{ width: `${pct}%` }} />
      {marks?.map((m) => <div key={m} class="bt-hpbar__mark" style={{ left: `${m}%` }} />)}
    </div>
  );
}

function Plate({ c, view, x, height }: { c: ViewCombatant; view: BattleView; x: number; height: number }) {
  const pos = platePosition(x, height, PLATE_W, 26, c.side === 'enemy' ? c.rank : 1);
  const now = view.active === c.id;
  const kind = c.side === 'hero' ? 'ally' : c.tier;
  return (
    <Tip title={cap(c.name)} content={<PlateTip c={c} view={view} />}>
      <div
        class={`bt-plate bt-plate--${kind} ${now ? 'bt-plate--now' : ''}`}
        style={{ left: `${pos.left}px`, bottom: `${STAGE.h - pos.bottom}px` }}
        data-testid={`battle-enemy-${c.id}`}
        data-hp={Math.max(0, c.hp)}
        data-max={c.maxHp}
        data-rank={c.rank}
        data-def={c.defId}
      >
        <div class="bt-plate__name">{cap(c.name)}</div>
        <HpBar c={c} />
        <div class="bt-plate__row">
          <Pips c={c} />
          <span class="bt-plate__hpnum">{Math.max(0, c.hp)}</span>
          <IntentMark c={c} />
        </div>
        <StatusIcons statuses={c.statuses} class="bt-plate__statuses" />
      </div>
    </Tip>
  );
}

/**
 * The lowest screen row the boss plate reaches under the top strip (its head, bar and pips; y 19..~57). A boss
 * whose head stands higher than this has its face under the plate.
 */
const BOSS_PLATE_BOTTOM = 62;

/**
 * assets v2 (ADR 0036): the painted bosses stand at their native height (the Tidebound Abbess's eyes are at
 * y 18..62), so under the v2 set a boss whose head reaches into the plate's band gets the plate at the foot of the
 * view, standing on the deck, instead of over its face. The legacy set keeps the plate where it always was.
 */
export function bossPlateLow(artSet: 'legacy' | 'v2', height: number | undefined): boolean {
  return artSet === 'v2' && height !== undefined && STAGE.floorY - height < BOSS_PLATE_BOTTOM;
}

function BossPlate({ c, view, height }: { c: ViewCombatant; view: BattleView; height: number | undefined }) {
  const low = bossPlateLow(artSetInUse.value, height);
  const def = c.defId ? findEnemy(c.defId) : undefined;
  // where the next forms wait: the phases a boss of THIS level has (a boss that returns deeper brings more, ADR 0029)
  const phases = phasesAt(def, c.level);
  const marks = phases.filter((_, i) => i > (c.phase ?? -1)).map((p) => p.atHpPct);
  const phase = c.phase !== undefined && c.phase >= 0 ? phases[c.phase] : undefined;
  return (
    <Tip title={phase?.name ?? cap(c.name)} content={<PlateTip c={c} view={view} />}>
      <div class={low ? 'bt-boss bt-boss--low' : 'bt-boss'} data-testid={`battle-enemy-${c.id}`} data-hp={Math.max(0, c.hp)} data-max={c.maxHp} data-rank={c.rank} data-def={c.defId} data-phase={c.phase ?? -1} data-marks={marks.join(',')}>
        <div class="bt-plate__head">
          <span class="bt-boss__name">{phase?.name ?? cap(c.name)}</span>
          <span class="bt-plate__hpnum">
            {Math.max(0, c.hp)}/{c.maxHp}
          </span>
          <IntentMark c={c} />
        </div>
        <HpBar c={c} marks={marks} />
        <div class="bt-plate__row">
          <Pips c={c} />
        </div>
        <StatusIcons statuses={c.statuses} class="bt-plate__statuses" />
      </div>
    </Tip>
  );
}

export function Plates({ view }: { view: BattleView }) {
  const heights = battle.heights.value;
  const heroSide = standing(view, 'hero').length;
  // once the fight is decided the stage belongs to its last picture
  // (the company has plates of its own down the left edge: company.tsx)
  const others = view.outcome ? [] : view.combatants.filter((c) => c.alive && isStaged(c));
  return (
    <>
      {others.map((c) =>
        c.tier === 'boss' ? (
          <BossPlate key={c.id} c={c} view={view} height={heights[c.id]} />
        ) : (
          <Plate key={c.id} c={c} view={view} x={slotX(c, heroSide)} height={Math.min(heights[c.id] ?? 90, STAGE.floorY - 80)} />
        ),
      )}
    </>
  );
}
