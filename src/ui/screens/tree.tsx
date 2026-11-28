import type { ScreenProps } from '../../app/router';
import { hero } from '../../app/store';
import { BackButton, Skeleton } from './skeleton';

/** PLACEHOLDER (ui-character, Phase 3): the passive tree with pan / zoom / search / path preview (GDD §8). */
export function TreeScreen(_props: ScreenProps) {
  const h = hero.value;
  return (
    <div class="ds-screen">
      <Skeleton screen="tree" title="Passive tree" note={`${h?.tree.allocated.length ?? 0} nodes allocated, ${h?.skillPoints ?? 0} points to spend.`} nav={false}>
        <BackButton />
      </Skeleton>
    </div>
  );
}
