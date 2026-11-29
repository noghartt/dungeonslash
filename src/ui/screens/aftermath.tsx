/**
 * Boss aftermath (GDD §9.1): the master of the level is dead. Descend deeper (harder, better loot, everything is
 * kept, the light is not refilled) or Return to Gravenhold with what you carry. Shows the stake: what was found,
 * what a death below would cost, what the pouch keeps, and the state the hero is in.
 *
 * Test ids: `screen-aftermath`, `aftermath-panel`, `aftermath-descend`, `aftermath-return`, `aftermath-found`,
 * `aftermath-risk`, `aftermath-pouch`, `aftermath-tuned` (data-tuned, data-level, data-under no|yes|far).
 */
import { registerScene } from '../../app/scenes';
import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { state } from '../../app/store';
import { bossForDepth } from '../../data/dungeons';
import { RoomScene } from '../../render/scenes/room/scene';
import { tunedLevel } from '../../sim/combat';
import { canExtract } from '../../sim/run';
import { Button, Panel } from '../base';
import { RunHud } from '../run/hud';
import { BAND_NAMES, creatureName, dungeonName, plural } from '../run/labels';
import { hudModel, stakeOf } from '../run/model';
import { Haul, StatLine } from '../run/summary';
import '../run/run.css';
import { Skeleton } from './skeleton';

registerScene('aftermath', () => new RoomScene());

export function AftermathScreen(_props: ScreenProps) {
  const s = state.value;
  const run = s.run;
  const hero = s.hero;
  if (!run || !hero) {
    return (
      <div class="ds-screen">
        <Skeleton
          screen="aftermath"
          title="The boss is dead"
          note="Go deeper with everything you carry, or return with the loot."
          actions={[
            { id: 'descend', label: 'Descend', primary: true, onClick: () => void game.descend() },
            { id: 'return', label: 'Return', onClick: () => void game.extract('boss') },
          ]}
        />
      </div>
    );
  }
  const boss = creatureName(bossForDepth(run.dungeon, run.depth));
  // the next level's tuning (sim-combat's tunedLevel, #958): the player is told before the gamble
  const nextTuned = tunedLevel(run.dungeon, run.depth + 1);
  const under = hero.level < nextTuned;
  const farUnder = hero.level < nextTuned - 2;
  const stake = stakeOf(hero);
  const hud = hudModel(s);
  let method: ReturnType<typeof canExtract> = null;
  try {
    method = canExtract(s);
  } catch {
    method = null;
  }
  return (
    <div class="ds-screen run-screen after-screen">
      <RunHud />
      <Panel title={`${boss} is dead`} class="after-panel" testid="aftermath-panel">
        <p class="after-lead ds-prose">{`Level ${run.depth} of ${dungeonName(run.dungeon)} falls silent. Below, the stair winds deeper into the dark.`}</p>
        <div class="after-cols">
          <section class="after-col">
            <h3 class="ds-label">Found this expedition</h3>
            <Haul rows={stake.found} testid="aftermath-found" tone="found" empty="Nothing yet. The dark has more." />
            <StatLine label="Worth">{`${stake.foundValue} gold`}</StatLine>
            <StatLine label="Coins carried" tone={stake.coins ? 'gold' : undefined}>{stake.coins}</StatLine>
          </section>
          <section class="after-col after-col--risk" data-testid="aftermath-risk" data-value={stake.atRiskValue} data-coins={stake.coins}>
            <h3 class="ds-label">If you fall below</h3>
            <p class="after-risk">{`You lose all you wear and carry: ${plural(stake.atRiskCount, 'item')} worth ${stake.atRiskValue} gold, and ${stake.coins} coins.`}</p>
            <h3 class="ds-label">The pouch keeps</h3>
            <Haul rows={stake.pouch} testid="aftermath-pouch" tone="kept" empty="Nothing in the pouch." max={8} />
            {hud && (
              <>
                <StatLine label="Body" tone={hud.hp < hud.maxHp / 3 ? 'hurt' : undefined}>{`${Math.min(hud.hp, hud.maxHp)}/${hud.maxHp} HP · ${plural(hud.wounds.length, 'wound')}`}</StatLine>
                <StatLine label="Mind" tone={hud.stress >= 100 ? 'stress' : undefined}>{`${hud.stress} stress`}</StatLine>
                <StatLine label="Light" tone={hud.band === 'dark' || hud.band === 'pitch_black' ? 'hurt' : undefined}>{`${hud.light} · ${BAND_NAMES[hud.band]} — not refilled`}</StatLine>
                <StatLine label="Supplies">{`${plural(hud.rations, 'ration')} · ${plural(hud.torches, 'torch', 'torches')}`}</StatLine>
              </>
            )}
          </section>
        </div>
        <p
          class={`after-tuned ${farUnder ? 'after-tuned--danger' : under ? 'after-tuned--warn' : ''}`}
          data-testid="aftermath-tuned"
          data-tuned={nextTuned}
          data-level={hero.level}
          data-under={farUnder ? 'far' : under ? 'yes' : 'no'}
        >
          {`Level ${run.depth + 1} is tuned for a level-${nextTuned} hunter. You are level ${hero.level}.`}
          {farUnder ? ' Below you, its rooms can kill a healthy hunter: that is your gamble.' : under ? ' It will be hard.' : ''}
        </p>
        <div class="after-actions">
          <Button testid="aftermath-return" size="large" disabled={method !== 'boss'} onClick={() => game.extract('boss')} title="Climb back with everything you carry">
            Return to Gravenhold
          </Button>
          <Button testid="aftermath-descend" variant="primary" size="large" onClick={() => game.descend()} title="Harder foes, better loot; everything you carry comes with you">
            {`Descend to level ${run.depth + 1}`}
          </Button>
        </div>
      </Panel>
    </div>
  );
}
