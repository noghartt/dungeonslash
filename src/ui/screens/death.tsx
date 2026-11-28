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
import { DEATH_FEE_BANK_SHARE_PCT, DEBT_CAP, DEBT_PRICE_PCT, DEBT_REPAY_SHARE_PCT } from '../../data/ids';
import { mindIcon } from '../../render/icons';
import { DeathScene } from '../../render/scenes/room/death';
import { Button, Icon } from '../base';
import { shareWords, afflictionName, conditionName, deathLine, dungeonName, plural, splitScars, traumaName, woundName } from '../run/labels';
import { stakeOf, summaryRows } from '../run/model';
import { Haul } from '../run/summary';
import '../run/run.css';

registerScene('death', () => new DeathScene());

function traumaText(id: Parameters<typeof getTraumaDef>[0]): string {
  try {
    return getTraumaDef(id).description;
  } catch {
    return '';
  }
}

export function DeathScreen(_props: ScreenProps) {
  const s = state.value;
  const last = s.lastRun;
  const hero = s.hero;
  const pouch = hero ? stakeOf(hero) : null;
  const scars = splitScars(last?.wounds ?? [], (last as { conditions?: string[] } | null)?.conditions);
  const affliction = hero?.mind.affliction ?? null;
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
      {last && (last.deathFee ?? 0) > 0 && (
        <p class="death-fee" data-testid="death-fee" data-fee={last.deathFee} data-paid={last.feePaid ?? 0} data-debt={last.debt ?? 0}>
          {`The Gravedigger bills ${last.deathFee} gold for the patching and takes at most ${shareWords(DEATH_FEE_BANK_SHARE_PCT)} of what the Vault holds: ${last.feePaid ?? 0} paid`}
          {(last.debtAdded ?? 0) > 0 ? (
            <span class="ds-blood">{`, ${last.debtAdded} owed. Debt ${last.debt ?? last.debtAdded} (never more than ${DEBT_CAP}): ${shareWords(DEBT_REPAY_SHARE_PCT)} of every later income repays it, village prices +${DEBT_PRICE_PCT}% until then.`}</span>
          ) : (
            '.'
          )}
        </p>
      )}
      <p class="death-kept ds-dim">{`You keep your level, your tree and the stash. ${last ? `${plural(last.counters.roomsCleared, 'room')} walked, ${plural(last.counters.kills, 'kill')}.` : ''}`}</p>
      <Button testid="death-return" variant="primary" size="large" class="death-return" onClick={() => void game.returnToVillage()}>
        Wake in Gravenhold
      </Button>
    </div>
  );
}
