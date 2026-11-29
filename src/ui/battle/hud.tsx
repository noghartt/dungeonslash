/**
 * The battle HUD (GDD §11) over the battle scene: turn order and light in the top strip, plates over the heads,
 * banners across the stage, the deck at the bottom. It shows the fight as PRESENTED by the battle session
 * (src/render/scenes/battle): numbers change when the blow lands, not when the sim resolved it.
 *
 * Test ids: battle-hud (data-busy / -paused / -speed / -turn / -outcome), battle-turn-<i>, battle-light,
 * battle-enemy-<combatantId>, battle-hero-hp / -essence / -stress, battle-hero-part-<part>, battle-belt-<i>,
 * battle-scroll-<i>, battle-rule, battle-log (+ -expand), battle-speed-<n>, battle-pause, battle-skip,
 * battle-flee, battle-tactics, battle-queue, battle-cancel, battle-banner, battle-escalation (data-state / -bonus),
 * battle-company, battle-ally-<combatantId> (the hirelings' plates, src/ui/battle/company.tsx).
 */
import { LIGHT_BANDS, LIGHT_BAND_MIN } from '../../data/ids';
import { battle, effectiveLight, heroOfView } from '../../render/scenes/battle';
import type { BattleView, Snapshot } from '../../render/scenes/battle';
import { Icon } from '../base';
import { Tip } from './tip';
import './battle.css';
import { Company } from './company';
import { Deck } from './deck';
import { Plates } from './plates';
import { LIGHT_BAND_LABEL, LIGHT_BAND_NOTE, bannerText, escalationTag, lightBandOf, ruleLine } from './text';

const cap = (s: string): string => (s ? s[0]?.toUpperCase() + s.slice(1) : s);

function TurnOrder({ view }: { view: BattleView }) {
  const faces = battle.faces.value;
  const busy = battle.busy.value;
  // the forecast made at rest; while its first action plays, the first chip is the one acting
  const order = view.outcome ? [] : battle.order.value.filter((id) => view.combatants.find((c) => c.id === id)?.alive).slice(0, 8);
  return (
    <div class="bt-order" data-testid="battle-order" data-count={order.length}>
      <span class="bt-top__label">Turn</span>
      {order.map((id, i) => {
        const c = view.combatants.find((x) => x.id === id);
        if (!c) return null;
        const now = i === 0 && busy && view.active === id;
        return (
          <Tip key={`${i}:${id}`} title={c.kind === 'hero' ? 'You' : cap(c.name)} content={<div class="bt-tip bt-tip__dim">{now ? 'Acting now.' : i === 0 ? 'Acts next.' : `Acts in ${i + 1} turns, as things stand.`}</div>}>
            <span class={`bt-order__chip bt-order__chip--${c.side} ${now ? 'bt-order__chip--now' : ''} ${i === 0 ? 'bt-order__chip--first' : ''}`} data-testid={`battle-turn-${i}`} data-combatant={id} data-now={now ? 'true' : 'false'}>
              {faces[id] && <Icon source={faces[id]!.face} />}
            </span>
          </Tip>
        );
      })}
    </div>
  );
}

/** Which tactic rule decided the hero's last action: "Rule 3: when my HP is below 35% → use Blood Vial from the belt". */
function RuleLine({ snap }: { snap: Snapshot }) {
  const fired = battle.rule.value;
  const rule = ruleLine(fired, snap.combat.tactics);
  return (
    <Tip
      title={rule ? rule.label : 'Tactics'}
      content={<div class="bt-tip">{rule ? rule.text || 'The rule that decided your last action.' : 'The rule that decides your action shows here once you have acted.'}</div>}
    >
      <div class="bt-rule" data-testid="battle-rule" data-index={fired?.index ?? ''}>
        {rule ? (
          <>
            <b>{rule.label}:</b> {rule.text}
          </>
        ) : (
          'Your tactics await your turn'
        )}
      </div>
    </Tip>
  );
}

/**
 * The light the fight is fought in: the torch plus what the hero carries. The band (and everything the dark does) goes
 * by that sum, so the bar shows both: the torch, and beyond it the reach of the hero's own light.
 */
function LightMeter({ view }: { view: BattleView }) {
  const torch = Math.round(Math.max(0, Math.min(100, view.light)));
  const light = Math.round(effectiveLight(view));
  const bonus = Math.round(view.lightBonus);
  const band = lightBandOf(light);
  return (
    <Tip
      title={`Light ${light} — ${LIGHT_BAND_LABEL[band]}`}
      content={
        <div class="bt-tip bt-tip__dim">
          {bonus !== 0 && (
            <p>
              Torch {torch}; your light source {bonus > 0 ? `adds ${bonus}` : `takes ${-bonus}`}: the dark counts {light}.
            </p>
          )}
          {LIGHT_BAND_NOTE[band]} The torch loses a point every three of your turns.
        </div>
      }
    >
      <div class="bt-light" data-testid="battle-light" data-value={light} data-torch={torch} data-bonus={bonus} data-band={band}>
        <span class={`bt-light__band bt-light__band--${band}`}>{LIGHT_BAND_LABEL[band]}</span>
        <div class="bt-light__bar">
          {light > torch && <div class="bt-light__fill bt-light__fill--own" style={{ width: `${light}%` }} />}
          <div class="bt-light__fill" style={{ width: `${Math.min(torch, light)}%` }} />
          {LIGHT_BANDS.filter((b) => LIGHT_BAND_MIN[b] > 1).map((b) => (
            <div key={b} class="bt-light__tick" style={{ left: `${LIGHT_BAND_MIN[b]}%` }} />
          ))}
        </div>
        <span class="bt-light__num">{light}</span>
      </div>
    </Tip>
  );
}

/** "The dark loses patience" (R5): a fuse of the hero's own turns before it starts, then what it does to every blow. */
function EscalationTag() {
  const e = battle.escalation.value;
  const tag = escalationTag(e);
  if (!tag || !e) return null;
  return (
    <Tip title={tag.title} content={<div class="bt-tip bt-tip__dim">{tag.note}</div>}>
      <span
        class={`bt-esc bt-esc--${tag.state}`}
        data-testid="battle-escalation"
        data-state={tag.state}
        data-bonus={Math.round(e.damageBonus * 100)}
        data-left={tag.left}
        data-hero-turn={e.heroTurn}
        aria-label={tag.state === 'soon' ? `The dark loses patience in ${tag.left} of your turns` : `${tag.label}: the dark has lost patience`}
      >
        <span class="bt-esc__label">{tag.label}</span>
        {tag.state === 'soon' && (
          <span class="bt-esc__fuse" aria-hidden="true">
            {Array.from({ length: tag.of }, (_, i) => (
              <i key={i} class={`bt-esc__pip ${i < tag.left ? 'bt-esc__pip--left' : ''}`} />
            ))}
          </span>
        )}
      </span>
    </Tip>
  );
}

function BannerLine() {
  const banner = battle.banner.value;
  if (!banner) return null;
  return (
    <div key={banner.id} class={`bt-banner bt-banner--${banner.tone}`} data-testid="battle-banner" data-tone={banner.tone}>
      <div class="bt-banner__text">{bannerText(banner.tone, banner.text)}</div>
      {banner.sub && <div class="bt-banner__sub">{banner.sub}</div>}
    </div>
  );
}

export function BattleHud() {
  const view = battle.view.value;
  const snap = battle.snapshot.value;
  if (!view || !snap) return null;
  const hero = heroOfView(view);
  const paused = battle.paused.value;
  return (
    <div
      class="bt-hud"
      data-testid="battle-hud"
      data-busy={battle.busy.value ? 'true' : 'false'}
      data-paused={paused ? 'true' : 'false'}
      data-speed={battle.speed.value}
      data-turn={view.turn}
      data-outcome={battle.outcome.value ?? ''}
    >
      <div class="bt-top" data-testid="battle-top">
        <TurnOrder view={view} />
        <RuleLine snap={snap} />
        {paused && (
          <span class="bt-paused" data-testid="battle-paused">
            Paused
          </span>
        )}
        <LightMeter view={view} />
        <span class="bt-turn" data-testid="battle-turn-count">
          Turn {view.turn}
        </span>
        <EscalationTag />
      </div>
      <Plates view={view} />
      <Company view={view} />
      <BannerLine />
      {hero && <Deck view={view} snap={snap} hero={hero} />}
    </div>
  );
}
