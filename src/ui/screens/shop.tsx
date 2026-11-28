import { back } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { hero } from '../../app/store';
import { SHOPS, isBuildingId } from '../../data/ids';
import type { BuildingId, ShopId } from '../../data/ids';
import { Button } from '../base';
import { InventoryPanel } from '../inventory';
import { ShopPanel } from '../inventory/shop';

/** A village building's counter (GDD §10): wares, buyback, services, and the hero's inventory to trade from. */
export function ShopScreen({ params }: ScreenProps) {
  const raw = params['building'] ?? 'market';
  const building: BuildingId = isBuildingId(raw) ? raw : 'market';
  const shopId: ShopId = (SHOPS as readonly string[]).includes(building) ? (building as ShopId) : 'market';
  const h = hero.value;
  return (
    <div class="ds-screen shop-screen" data-building={building}>
      <ShopPanel key={shopId} shopId={shopId} building={building} class="shop-screen__counter" />
      <InventoryPanel
        class="stash-inv"
        title={h ? h.name : 'Hero'}
        actions={
          <Button testid="shop-back" size="small" variant="ghost" sound="close" onClick={() => back()} title="Back to Gravenhold (Esc)">
            Leave
          </Button>
        }
      />
    </div>
  );
}
