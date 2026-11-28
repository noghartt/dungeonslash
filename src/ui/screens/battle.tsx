import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { Skeleton } from './skeleton';

/** PLACEHOLDER (ui-battle, Phase 3): the battle scene and HUD playing CombatEvents (GDD §5, §11). */
export function BattleScreen(_props: ScreenProps) {
  return (
    <div class="ds-screen">
      <Skeleton
        screen="battle"
        title="Battle"
        note="Hero panel, enemy plates, turn order, log, speed, pause and flee go here."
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
