import type { ScreenProps } from '../../app/router';
import { village } from '../../app/store';
import { BackButton, Skeleton } from './skeleton';

/** PLACEHOLDER (ui-inventory, Phase 3): the Vault — stash grid side by side with the inventory (GDD §7.1, §11). */
export function StashScreen(_props: ScreenProps) {
  const stash = village.value.stash;
  return (
    <div class="ds-screen">
      <Skeleton screen="stash" title="The Vault" note={`Stash ${stash.w}×${stash.h}, ${stash.items.length} items.`} nav={false}>
        <BackButton />
      </Skeleton>
    </div>
  );
}
