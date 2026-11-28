import { game } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { state } from '../../app/store';
import { Skeleton } from './skeleton';

/** PLACEHOLDER (ui-flow, Phase 3): extraction summary — what came home (GDD §9.1). */
export function ExtractionScreen(_props: ScreenProps) {
  const summary = state.value.lastRun;
  return (
    <div class="ds-screen">
      <Skeleton
        screen="extraction"
        title="Extracted"
        note={summary ? `${summary.items.length} kinds of loot worth ${summary.itemsValue} gold, ${summary.gold} coins.` : 'The summary of the haul goes here.'}
        nav={false}
        actions={[{ id: 'return', label: 'Back to Gravenhold', primary: true, onClick: () => void game.returnToVillage() }]}
      />
    </div>
  );
}
