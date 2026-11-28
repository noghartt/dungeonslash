import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { MVP_DUNGEONS } from '../../data/ids';
import { Skeleton } from './skeleton';

/** PLACEHOLDER (ui-flow, Phase 3): the Gravedigger's Gate — choose a dungeon, loadout check, enter (GDD §10). */
export function DungeonSelectScreen(_props: ScreenProps) {
  return (
    <div class="ds-screen">
      <Skeleton
        screen="dungeon_select"
        title="Gravedigger's Gate"
        note="Choose where to descend."
        actions={[
          ...MVP_DUNGEONS.map((d) => ({ id: `enter-${d}`, label: `Enter ${d}`, primary: true, onClick: () => void game.enterDungeon(d) })),
          { id: 'back', label: 'Back to the village', onClick: () => void game.closeGate() },
        ]}
      />
    </div>
  );
}
