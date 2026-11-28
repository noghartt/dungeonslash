import type { ScreenProps } from '../../app/router';
import { BackButton, Skeleton } from './skeleton';

/** PLACEHOLDER (ui-inventory, Phase 3): buy / sell / services of a building; `params.building` (GDD §10). */
export function ShopScreen({ params }: ScreenProps) {
  const building = params['building'] ?? 'market';
  return (
    <div class="ds-screen" data-building={building}>
      <Skeleton screen="shop" title={`Shop: ${building}`} note="Stock, buyback and services go here." nav={false}>
        <BackButton />
      </Skeleton>
    </div>
  );
}
