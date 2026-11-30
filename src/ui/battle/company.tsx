/**
 * The company's plates (post-MVP hirelings, ADR 0030): one per hireling down the left edge of the stage, front rank
 * on top. In first person your own people stand beside and behind you, so they are read like the party of a
 * dungeon crawler — a face, a name, HP, the nerves, what ails them, what they mean to do — and the plate itself
 * moves: it lunges when its hireling acts, shakes when a blow lands on it, glows when it is mended.
 *
 * Test ids: battle-company (data-count / -alive / -line), battle-ally-<combatantId> (data-hp / -max / -stress / -rank /
 * -alive / -class / -now / -broken / -door / -threats), battle-ally-hero (the hero's own place in the line; data-rank),
 * battle-company-answer (data-pct: how much harder the enemies are to bring down while the company stands).
 */
import { HIRELING_STRESS_MAX } from '../../data/ids';
import { findHirelingClass } from '../../data/hirelings';
import { uiIcon } from '../../render/icons';
import type { UiIconName } from '../../render/icons';
import { COMPANY_PLATE, battle, companyRowsOf, findCombatant } from '../../render/scenes/battle';
import type { BattleView, CompanyRow, ViewCombatant } from '../../render/scenes/battle';
import { HIRELING_BROKEN, companyHardening } from '../../sim/combat';
import type { CombatState, Intent } from '../../sim/types';
import { Icon, Term } from '../base';
import { statusTermId } from '../../data/glossary';
import { StatusIcons } from './plates';
import { Tip } from './tip';
import { INTENT_WORD, intentLine, partLine, partState, statusLine } from './text';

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

const isBroken = (c: ViewCombatant): boolean => c.stress >= HIRELING_STRESS_MAX || c.buffs.some((b) => b.name === HIRELING_BROKEN.name);

/** Enemies whose announced action names this hireling. */
function threatsOn(view: BattleView, id: string): number {
  let n = 0;
  for (const c of view.combatants) if (c.alive && c.side === 'enemy' && c.intent?.targets.includes(id)) n += 1;
  return n;
}

function AllyTip({ c, view }: { c: ViewCombatant; view: BattleView }) {
  const def = c.classId ? findHirelingClass(c.classId) : undefined;
  const nameOf = (id: string): string | undefined => (id === 'hero' ? 'you' : view.combatants.find((x) => x.id === id)?.name);
  const threats = threatsOn(view, c.id);
  return (
    <div class="bt-tip">
      <div class="bt-tip__row">
        <span class="bt-tip__dim">
          {def?.name ?? 'Hireling'} · level {c.level} · rank {c.rank}
        </span>
        <span>
          {Math.max(0, c.hp)}/{c.maxHp} HP
        </span>
      </div>
      <div class={`bt-tip__row ${isBroken(c) ? 'bt-tip__bad' : 'bt-tip__dim'}`}>
        <span>{isBroken(c) ? 'Nerve broken: weaker now, gone when this is over' : <Term id="stress" label="Stress" class="ds-term--quiet" />}</span>
        <span>
          {Math.round(c.stress)}/{HIRELING_STRESS_MAX}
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
      {c.alive && c.intent && (
        <div class="bt-tip__row bt-tip__gold">
          Next: {INTENT_WORD[c.intent.kind]} — {intentLine(c.intent, c, nameOf).replace('→ itself', '(on themself)')}
        </div>
      )}
      {c.alive && c.deathsDoor && <div class="bt-tip__row bt-tip__bad">At Death's Door: the next blow to head or chest kills.</div>}
      {c.alive && threats > 0 && <div class="bt-tip__row bt-tip__bad">{threats === 1 ? 'An enemy means to strike here.' : `${threats} enemies mean to strike here.`}</div>}
      {!c.alive && <div class="bt-tip__row bt-tip__bad">Dead. What they carried stays with the body.</div>}
      {def?.role && <p class="bt-tip__dim">{def.role}</p>}
    </div>
  );
}

function AllyPlate({ c, view, row }: { c: ViewCombatant; view: BattleView; row: CompanyRow }) {
  const pos = { left: COMPANY_PLATE.left, top: row.top };
  const fx = battle.companyFx.value[c.id];
  const face = battle.faces.value[c.id];
  const now = view.active === c.id;
  const broken = isBroken(c);
  const threats = c.alive ? threatsOn(view, c.id) : 0;
  const hpPct = c.maxHp > 0 ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : 0;
  const stressPct = Math.max(0, Math.min(100, (c.stress / HIRELING_STRESS_MAX) * 100));
  return (
    <Tip title={c.name} content={<AllyTip c={c} view={view} />}>
      <div
        class={`bt-ally ${now ? 'bt-ally--now' : ''} ${c.alive ? '' : 'bt-ally--dead'} ${broken ? 'bt-ally--broken' : ''} ${c.alive && c.deathsDoor ? 'bt-ally--door' : ''}`}
        style={{ left: `${pos.left}px`, top: `${pos.top}px`, width: `${COMPANY_PLATE.w}px`, height: `${COMPANY_PLATE.h}px` }}
        data-testid={`battle-ally-${c.id}`}
        data-hp={Math.max(0, c.hp)}
        data-max={c.maxHp}
        data-stress={Math.round(c.stress)}
        data-rank={c.rank}
        data-alive={c.alive ? 'true' : 'false'}
        data-class={c.classId ?? ''}
        data-now={now ? 'true' : 'false'}
        data-broken={broken ? 'true' : 'false'}
        data-door={c.alive && c.deathsDoor ? 'true' : 'false'}
        data-threats={threats}
      >
        {/* the plate's own motion: remounted (so replayed) whenever its counter moves */}
        {fx && fx.act > 0 && <i key={`a${fx.act}`} class="bt-ally__fx bt-ally__fx--act" />}
        {fx && fx.hurt > 0 && <i key={`h${fx.hurt}`} class="bt-ally__fx bt-ally__fx--hurt" />}
        {fx && fx.mend > 0 && <i key={`m${fx.mend}`} class="bt-ally__fx bt-ally__fx--mend" />}
        <span class="bt-ally__face">{face && <Icon source={face.face} />}</span>
        <span class="bt-ally__rank" aria-label={`rank ${c.rank}`}>
          {c.alive ? c.rank : '✝'}
        </span>
        <div class="bt-ally__body">
          <div class="bt-ally__head">
            <span class="bt-ally__name">{c.name}</span>
            {threats > 0 && (
              <span class="bt-ally__threat" aria-hidden="true">
                {threats > 1 ? `!${threats}` : '!'}
              </span>
            )}
            {c.alive && c.intent && (
              <span class={`bt-intent bt-intent--ally bt-intent--${c.intent.kind}`} data-intent={c.intent.kind} data-target={c.intent.targets.join(',')}>
                <Icon source={uiIcon(INTENT_ICON[c.intent.kind])} />
              </span>
            )}
          </div>
          <div class="bt-ally__row">
            <div class="bt-hpbar bt-ally__hp">
              <div class="bt-hpbar__fill" style={{ width: `${hpPct}%` }} />
            </div>
            <span class="bt-plate__hpnum">{Math.max(0, c.hp)}</span>
          </div>
          <div class="bt-ally__row">
            <div class="bt-ally__stress" aria-label={`stress ${Math.round(c.stress)} of ${HIRELING_STRESS_MAX}`}>
              <div class="bt-ally__stress-fill" style={{ width: `${stressPct}%` }} />
            </div>
            <div class="bt-pips bt-ally__pips">
              {c.parts.map((p) => (
                <span key={p.id} class={`bt-pip bt-pip--${partState(p)} ${p.vital ? 'bt-pip--vital' : ''}`} data-part={p.id} data-state={partState(p)} />
              ))}
            </div>
          </div>
        </div>
        <StatusIcons statuses={c.statuses} class="bt-ally__statuses" />
      </div>
    </Tip>
  );
}

/** Where the hero stands in the line: a slim row among the plates, so the column reads as the formation. */
function HeroRow({ c, view, row }: { c: ViewCombatant; view: BattleView; row: CompanyRow }) {
  const now = view.active === c.id;
  return (
    <Tip title="You" content={<div class="bt-tip bt-tip__dim">You stand in rank {c.rank} of your line. Enemy blows reach by rank: what stands in front of you takes the ones meant for the front.</div>}>
      <div
        class={`bt-ally-you ${now ? 'bt-ally-you--now' : ''}`}
        style={{ left: `${COMPANY_PLATE.left}px`, top: `${row.top}px`, width: `${COMPANY_PLATE.w}px`, height: `${row.h}px` }}
        data-testid="battle-ally-hero"
        data-rank={c.rank}
        data-now={now ? 'true' : 'false'}
      >
        <span class="bt-ally-you__rank">{c.rank}</span>
        <span class="bt-ally-you__name">You</span>
      </div>
    </Tip>
  );
}

/** The column of company plates. Nothing at all when the hero fights alone. */
export function Company({ view }: { view: BattleView }) {
  const rows = companyRowsOf(view);
  if (rows.length === 0) return null;
  const alive = rows.filter((r) => !r.hero && findCombatant(view, r.id)?.alive).length;
  // the dungeon's answer right now, as presented: by the hirelings standing, against the highest tier still on its feet
  const context = battle.snapshot.value?.combat.context;
  const foes = view.combatants.filter((c) => c.alive && c.side === 'enemy');
  const order = ['boss', 'elite', 'normal', 'minion'];
  const worst = [...foes].sort((a, b) => order.indexOf(a.tier) - order.indexOf(b.tier))[0];
  const answer = context && worst ? Math.round((companyHardening({ combatants: view.combatants, context } as unknown as CombatState, worst) - 1) * 100) : 0;
  const last = rows[rows.length - 1];
  return (
    <div class="bt-company" data-testid="battle-company" data-count={rows.filter((r) => !r.hero).length} data-alive={alive} data-line={rows.filter((r) => r.hero || findCombatant(view, r.id)?.alive).map((r) => r.id).join(',')}>
      {rows.map((row) => {
        const c = findCombatant(view, row.id);
        if (!c) return null;
        return row.hero ? <HeroRow key={row.id} c={c} view={view} row={row} /> : <AllyPlate key={row.id} c={c} view={view} row={row} />;
      })}
      {last && !view.outcome && (
        <Tip
          title="The dungeon answers numbers"
          content={
            <div class="bt-tip bt-tip__dim">
              {answer > 0
                ? `While your company stands, it takes ${answer}% more to bring ${worst?.tier === 'boss' ? 'this boss' : 'an enemy'} down. Every hireling standing adds to it (the first most); one who falls takes their share away.`
                : 'Nobody of your company stands: the enemies are what they would be for a hero alone.'}
            </div>
          }
        >
          <div
            class={`bt-company__answer ${answer > 0 ? '' : 'bt-company__answer--none'}`}
            style={{ left: `${COMPANY_PLATE.left}px`, top: `${last.top + last.h + COMPANY_PLATE.gap}px`, width: `${COMPANY_PLATE.w}px` }}
            data-testid="battle-company-answer"
            data-pct={answer}
          >
            {answer > 0 ? `Foes +${answer}% tough` : 'Foes: no answer'}
          </div>
        </Tip>
      )}
    </div>
  );
}
