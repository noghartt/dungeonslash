/**
 * The battle screen (GDD §5, §11): the HUD over the battle scene. The fight itself — asking the sim for actions,
 * playing their events — belongs to the battle session (src/render/scenes/battle), which this import also
 * registers as the scene of the `battle` screen.
 */
import { game, simReady } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { battle } from '../../render/scenes/battle';
import { BattleHud } from '../battle';
import { Skeleton } from './skeleton';

export function BattleScreen(_props: ScreenProps) {
  const fighting = battle.view.value !== null;
  // without a fight in the state there is nothing to show; while the sim is stubbed the flow is walked by hand
  if (!fighting && !simReady.value) {
    return (
      <div class="ds-screen">
        <Skeleton
          screen="battle"
          title="Battle"
          note="No fight in this state. (Skeleton flow: the sim is stubbed.)"
          actions={[
            { id: 'win', label: 'Win', primary: true, skeletonOnly: true, onClick: () => game.skeletonStep('battleWon') },
            { id: 'boss', label: 'Slay the boss', skeletonOnly: true, onClick: () => game.skeletonStep('bossDefeated') },
            { id: 'flee', label: 'Flee', skeletonOnly: true, onClick: () => game.skeletonStep('battleFled') },
            { id: 'die', label: 'Die', skeletonOnly: true, onClick: () => game.skeletonStep('die') },
          ]}
        />
      </div>
    );
  }
  return (
    <div class="ds-screen" data-testid="battle-screen">
      <BattleHud />
    </div>
  );
}
