/**
 * Compact hero summary panel for the Gravenhold hub overlay:
 * origin portrait, name, origin, level, XP bar, HP bar, Stress bar, wounds/traumas counts, banked gold.
 */
import { navigate } from '../../app/game';
import { getAfflictionDef, isNegativeTrauma } from '../../data/body';
import { DEBT_PRICE_PCT, MAX_LEVEL, STRESS_MAX, STRESS_RESOLVE_THRESHOLD } from '../../data/ids';
import type { GoreLevel } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { uiIcon } from '../../render/icons';
import { heroLook, heroPortraitCanvas } from '../../render/sprites';
import { totalHp } from '../../sim/body';
import { computeStats, xpToNext } from '../../sim/stats';
import type { Hero, VillageState } from '../../sim/types';
import { Bar, Icon, LinkedText, Panel, Term, Tooltip, hintSuffix, useIconsVersion } from '../base';
import { heroConditions, isTimedCondition } from './conditions';
import { debtRepayText } from './notices';
// post-MVP hirelings (ADR 0030): the party at a glance, the way into the Company tab
import { CompanyStrip } from '../company/strip';

export interface HeroSummaryProps {
  hero: Hero;
  village: VillageState;
  gore?: GoreLevel;
  /** post-MVP permadeath (ADR 0028): a skull by the name says the dead stay dead. */
  permadeath?: boolean;
  /**
   * assets v2 (ADR 0036): the painted village's skyline (the gate turret, the chapel spire) rises into the top-left
   * corner the panel fills. Its compact self stays in the sky left of the spire and above the turret — portrait,
   * name, gold and the three bars — and the chips and the company line sit on the wet street above the dock.
   */
  skyline?: boolean;
}

export function HeroSummary({ hero, village, gore = 'full', permadeath = false, skyline = false }: HeroSummaryProps) {
  const origin = getOrigin(hero.origin);
  const computed = computeStats(hero);
  const maxHp = Math.max(1, computed.stats.maxHp);
  const hp = totalHp(hero.body);
  const toNext = hero.level >= MAX_LEVEL ? 0 : xpToNext(hero.level);
  const lastingWounds = hero.body.wounds.filter((w) => !isTimedCondition(w));
  const woundsCount = lastingWounds.length;
  const untreatedCount = lastingWounds.filter((w) => !w.treated).length;
  const conditions = heroConditions(hero);
  const negTraumas = hero.mind.traumas.filter((t) => isNegativeTrauma(t)).length;
  const totalTraumas = hero.mind.traumas.length;
  const affliction = hero.mind.affliction ? getAfflictionDef(hero.mind.affliction) : null;
  const debt = village.debt ?? 0;
  const bloodied = Math.max(0, Math.min(1, 1 - hp / maxHp));
  const look = heroLook(hero, { bloodied });
  look.condition.gore = gore;
  useIconsVersion(); // the portrait's frame is the art set's (assets v2): asked for again when the art changes
  const portrait = heroPortraitCanvas(look, { size: 48, frame: true });

  const top = (
      <div class="ds-village-hero__top">
        <button
          type="button"
          class="ds-village-hero__portrait-btn"
          data-testid="village-hero-portrait"
          title={`Open Character Sheet${hintSuffix('character')}`}
          onClick={() => navigate('character')}
        >
          <Icon source={portrait} class="ds-portrait" />
        </button>
        <div class="ds-village-hero__info">
          <div class="ds-row ds-between ds-village-hero__head">
            <span class="ds-heading ds-village-hero__name" data-testid="village-hero-name">
              {permadeath && (
                <Tooltip title="Permadeath" content="The dead stay dead: one death ends this hunt and erases the save.">
                  <span class="ds-village-hero__mode" data-testid="village-hero-permadeath" data-tip-tap="">
                    <Icon source={uiIcon('skull')} />
                  </span>
                </Tooltip>
              )}
              {hero.name}
            </span>
            <span class="ds-village-hero__gold" data-testid="village-gold" title="Banked gold in Gravenhold (never lost on death)">
              <Icon source={uiIcon('gold')} />
              <span>{village.gold}</span>
            </span>
          </div>
          <div class="ds-row ds-between ds-village-hero__sub">
            <span class="ds-label" data-testid="village-hero-origin">
              Lv {hero.level} {origin.name}
            </span>
            {affliction && (
              <span
                class="ds-village-hero__afflict"
                data-testid="village-hero-affliction"
                title={`${affliction.name}: ${affliction.description} The Chapel of Ash can lift it.`}
              >
                {affliction.name}
              </span>
            )}
          </div>
          <div class="ds-village-hero__bars">
            <Bar testid="village-hero-hp" kind="hp" value={hp} max={maxHp} label={`HP ${hp}/${maxHp}`} size="tall" />
            <Bar
              testid="village-hero-stress"
              kind="stress"
              value={hero.mind.stress}
              max={STRESS_MAX}
              marker={STRESS_RESOLVE_THRESHOLD}
              label={`STRESS ${hero.mind.stress}/${STRESS_MAX}`}
              size="tall"
            />
            <Bar
              testid="village-hero-xp"
              kind="xp"
              value={toNext ? hero.xp : 1}
              max={toNext || 1}
              label={toNext ? `XP ${hero.xp}/${toNext}` : 'MAX LEVEL'}
              size="tall"
            />
          </div>
        </div>
      </div>
  );
  const foot = (
      <div class="ds-village-hero__foot">
        <span
          class={`ds-village-chip ${untreatedCount > 0 || hero.body.deathsDoor ? 'ds-village-chip--danger' : woundsCount > 0 ? 'ds-village-chip--warn' : ''}`}
          data-testid="village-hero-wounds"
          title="Persistent wounds on the hero"
        >
          Wounds: {woundsCount}
          {untreatedCount > 0 ? ` (${untreatedCount} open)` : ''}
        </span>
        <span
          class={`ds-village-chip ${negTraumas > 0 ? 'ds-village-chip--stress' : ''}`}
          data-testid="village-hero-traumas"
        >
          <Term id="traumas" class="ds-term--quiet" label="Traumas" />: {totalTraumas}
        </span>
        {debt > 0 && (
          <span
            class="ds-village-chip ds-village-chip--danger"
            data-testid="village-debt"
            aria-label={`Gravedigger's debt: ${debtRepayText()} Village shop prices +${DEBT_PRICE_PCT}%.`}
          >
            <Term id="death_debt" class="ds-term--quiet" label="Debt" />: {debt}g
          </span>
        )}
        {conditions.map((c) => (
          <Tooltip
            key={c.key}
            title={c.name}
            content={
              <div class="ds-village-cond-tip">
                <div>{c.description}</div>
                {c.effects.length > 0 && (
                  <ul class="ds-village-cond-tip__effects">
                    {c.effects.map((line) => (
                      <li key={line}>
                        <LinkedText text={line} />
                      </li>
                    ))}
                  </ul>
                )}
                {c.duration && <div class="ds-village-cond-tip__dur">{c.duration}</div>}
              </div>
            }
          >
            <span
              class={`ds-village-chip ds-village-chip--cond ${c.positive ? 'ds-village-chip--info' : 'ds-village-chip--warn'}`}
              data-testid={`village-condition-${c.id}`}
              tabIndex={0}
            >
              {c.name}
              {c.shortDuration ? ` · ${c.shortDuration}` : ''}
            </span>
          </Tooltip>
        ))}
      </div>
  );
  if (skyline) {
    return (
      <>
        <Panel variant="dark" class="ds-village-hero ds-village-hero--skyline" testid="village-hero-panel">
          {top}
        </Panel>
        <div class="ds-village-hero-street" data-testid="village-hero-street">
          {foot}
          <CompanyStrip />
        </div>
      </>
    );
  }
  return (
    <Panel variant="dark" class="ds-village-hero" testid="village-hero-panel">
      {top}
      {foot}
      <CompanyStrip />
    </Panel>
  );
}
