import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { Skeleton } from './skeleton';

/** PLACEHOLDER (ui-flow, Phase 3): boss aftermath — Descend or Return (GDD §9.1). */
export function AftermathScreen(_props: ScreenProps) {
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
