import { useState } from 'preact/hooks';
import { back } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { hero } from '../../app/store';
import { SHOPS, isBuildingId } from '../../data/ids';
import type { BuildingId, ShopId } from '../../data/ids';
import { Button, Panel } from '../base';
import { GridView, InventoryPanel } from '../inventory';
import { ShopPanel } from '../inventory/shop';
import { ShopScene } from '../inventory/shop-scene';
import { registerScene } from '../../app/scenes';

// the building's interior (art-env) behind the counter and the inventory
registerScene('shop', () => new ShopScene());

/** A village building's counter (GDD §10): wares, buyback, services, and the hero's inventory to trade from. */
export function ShopScreen({ params }: ScreenProps) {
  const raw = params['building'] ?? 'market';
  const building: BuildingId = isBuildingId(raw) ? raw : 'market';
  const shopId: ShopId = (SHOPS as readonly string[]).includes(building) ? (building as ShopId) : 'market';
  const h = hero.value;
  const [side, setSide] = useState<'hero' | 'vault'>('hero');
  const actions = (
    <>
      <Button testid="shop-side-hero" size="small" variant="ghost" selected={side === 'hero'} onClick={() => setSide('hero')} title="What you carry">
        Hero
      </Button>
      <Button testid="shop-side-vault" size="small" variant="ghost" selected={side === 'vault'} onClick={() => setSide('vault')} title="Sell straight from the Vault">
        Vault
      </Button>
      <Button testid="shop-back" size="small" variant="ghost" sound="close" onClick={() => back()} title="Back to Gravenhold (Esc)">
        Leave
      </Button>
    </>
  );
  return (
    <div class="ds-screen shop-screen" data-building={building}>
      <ShopPanel key={shopId} shopId={shopId} building={building} class="shop-screen__counter" />
      {side === 'hero' ? (
        <InventoryPanel class="stash-inv" title={h ? h.name : 'Hero'} actions={actions} />
      ) : (
        <Panel title="The Vault" actions={actions} class="stash-inv shop-vault" testid="shop-vault">
          <GridView gridId="stash" testid="stash" rows={12} />
        </Panel>
      )}
    </div>
  );
}
