/**
 * "YOU DIED" (GDD §9.1, ADR 0007). Slow and heavy: the title bleeds in, then how it happened (cause and killer
 * from `lastRun`), what stays below (everything carried and worn, the coins), what the secure pouch saved, the
 * trauma the ordeal left, what is kept (level, tree, stash). Then the Gravedigger drags you home.
 *
 * Test ids: `screen-death`, `death-title`, `death-cause` (data-cause), `death-lost` (haul), `death-gold`
 * (data-gold), `death-pouch` (haul), `death-trauma-<id>`, `death-fee` (data-fee, data-paid, data-debt), `death-wounds`, `death-conditions`,
 * `death-affliction` (data-affliction), `death-return`.
 */
import { registerScene } from '../../app/scenes';
import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { state } from '../../app/store';
import { getTraumaDef } from '../../data/body';
import { mindIcon } from '../../render/icons';
import { DeathScene } from '../../render/scenes/room/death';
import { Button, Icon } from '../base';
import { DEBT_CAP } from '../../data/ids';
import { StatLine } from '../run/summary';
import { deathFeeText, afflictionName, conditionName, deathLine, dungeonName, plural, splitScars, traumaName, woundName } from '../run/labels';
import { stakeOf, summaryRows } from '../run/model';
import { Haul } from '../run/summary';
import { CompanyFates } from '../company/strip';
import { isFallen } from '../../sim/run/permadeath';
import '../run/run.css';

registerScene('death', () => new DeathScene());

function traumaText(id: Parameters<typeof getTraumaDef>[0]): string {
  try {
    return getTraumaDef(id).description;
  } catch {
    return '';
  }
}

/**
 * Permadeath (ADR 0028): the hunt is over. No pouch, no scars, no bill: what was lost, the line for the Graveyard,
 * and the way out to the title. Test ids: `death-permadeath`, `death-epitaph`, `death-bury`.
 */
function FallenScreen() {
  const s = state.value;
  const last = s.lastRun;
  const hero = s.hero;
  return (
    <div class="ds-screen death-screen death-screen--fallen" data-testid="death-permadeath">
      <h1 class="ds-display ds-blood death-title" data-testid="death-title">
        You Died
      </h1>
      {last && (
        <p class="death-cause ds-prose" data-testid="death-cause" data-cause={last.cause ?? ''}>
          {`${deathLine(last.cause, last.killer)}. ${dungeonName(last.dungeon)}, level ${last.depth}.`}
        </p>
      )}
      <p class="death-fallen ds-prose" data-testid="death-epitaph">
        {`No one comes down for ${hero?.name ?? 'you'}. The dead stay dead.`}
      </p>
      {last && (
        <div class="death-body death-body--fallen">
          <section class="death-col">
            <h3 class="death-h">Left below, forever</h3>
            <Haul rows={summaryRows(last.items)} testid="death-lost" tone="lost" empty="You carried nothing worth taking." max={12} />
            <p class="death-line" data-testid="death-gold" data-gold={last.gold}>
              {`${last.itemsValue} gold in goods${last.gold ? ` and ${last.gold} coins` : ''}, lost to the dark.`}
            </p>
          </section>
        </div>
      )}
      <CompanyFates fates={last?.company} testid="death-company" />
      <p class="death-kept ds-dim">
        {`${hero ? `${hero.name}, level ${hero.level}, ` : ''}is laid in the Graveyard. The hunt is over and the save is gone. ${last ? `${plural(last.counters.roomsCleared, 'room')} walked, ${plural(last.counters.kills, 'kill')}.` : ''}`}
      </p>
      <Button testid="death-bury" variant="danger" size="large" class="death-return" onClick={() => game.buryHero()}>
        Rest in the dark
      </Button>
    </div>
  );
}

export function DeathScreen(_props: ScreenProps) {
  const s = state.value;
  if (s.lastRun?.permadeath || isFallen(s)) return <FallenScreen />;
  const last = s.lastRun;
  const hero = s.hero;
  const pouch = hero ? stakeOf(hero) : null;
  const scars = splitScars(last?.wounds ?? [], (last as { conditions?: string[] } | null)?.conditions);
  const affliction = hero?.mind.affliction ?? null;
  const receipt = last ? deathFeeText(last) : null;
  return (
    <div class="ds-screen death-screen">
      <h1 class="ds-display ds-blood death-title" data-testid="death-title">
        You Died
      </h1>
      {last && (
        <p class="death-cause ds-prose" data-testid="death-cause" data-cause={last.cause ?? ''}>
          {`${deathLine(last.cause, last.killer)}. ${dungeonName(last.dungeon)}, level ${last.depth}.`}
        </p>
      )}
      {last && (
        <div class="death-body">
          <section class="death-col">
            <h3 class="death-h">Left below</h3>
            <Haul rows={summaryRows(last.items)} testid="death-lost" tone="lost" empty="You carried nothing worth taking." max={12} />
            <p class="death-line" data-testid="death-gold" data-gold={last.gold}>
              {`${last.itemsValue} gold in goods${last.gold ? ` and ${last.gold} coins` : ''}, lost to the dark.`}
            </p>
          </section>
          <section class="death-col">
            <h3 class="death-h">The pouch kept</h3>
            <Haul rows={pouch?.pouch ?? []} testid="death-pouch" tone="kept" empty="Nothing. The pouch was empty." max={9} />
            {pouch && pouch.pouchCoins > 0 && <p class="death-line run-tone--gold">{`${pouch.pouchCoins} coins, safe.`}</p>}
            <h3 class="death-h">Scars</h3>
            {last.traumasGained.map((t) => (
              <div key={t} class="death-trauma" data-testid={`death-trauma-${t}`}>
                <Icon source={mindIcon(t)} />
                <span>
                  <b>{traumaName(t)}</b>
                  <span class="ds-dim">{` ${traumaText(t)}`}</span>
                </span>
              </div>
            ))}
            {scars.wounds.length > 0 && <p class="death-line run-tone--wound" data-testid="death-wounds">{`Wounds carried home: ${scars.wounds.map((w) => woundName(w as never)).join(', ')}.`}</p>}
            {scars.conditions.length > 0 && <p class="death-line ds-dim" data-testid="death-conditions">{`Weakened for a while: ${scars.conditions.map(conditionName).join(', ')}.`}</p>}
            {affliction && (
              <p class="death-line run-tone--stress" data-testid="death-affliction" data-affliction={affliction}>
                {`Still ${afflictionName(affliction)} — the Gravedigger mends bodies, not minds. The Chapel can lift it.`}
              </p>
            )}
            {!last.traumasGained.length && !scars.wounds.length && !affliction && <p class="death-line ds-dim">No new scars. This time.</p>}
          </section>
        </div>
      )}
      {last && receipt && (
        <div class="death-fee" data-testid="death-fee" data-fee={last.deathFee ?? 0} data-paid={last.feePaid ?? 0} data-debt={last.debt ?? 0}>
          <div class="death-fee__rows">
            <StatLine label="Gravedigger's bill">{(last.deathFee ?? 0) > 0 ? `${last.deathFee}` : 'written off'}</StatLine>
            <StatLine label="Paid from the Vault">{`${last.feePaid ?? 0}`}</StatLine>
            <StatLine label="Owed" tone={(last.debtAdded ?? 0) > 0 ? 'hurt' : undefined}>{`${last.debtAdded ?? 0}`}</StatLine>
            <StatLine label="Debt" tone={(last.debt ?? 0) > 0 ? 'hurt' : undefined}>{`${last.debt ?? 0} / ${DEBT_CAP}`}</StatLine>
          </div>
          <p class="death-fee__terms">{receipt.terms}</p>
        </div>
      )}
      <CompanyFates fates={last?.company} testid="death-company" />
      <p class="death-kept ds-dim">{`You keep your level, your tree and the stash. ${last ? `${plural(last.counters.roomsCleared, 'room')} walked, ${plural(last.counters.kills, 'kill')}.` : ''}`}</p>
      <Button testid="death-return" variant="primary" size="large" class="death-return" onClick={() => void game.returnToVillage()}>
        Wake in Gravenhold
      </Button>
    </div>
  );
}
