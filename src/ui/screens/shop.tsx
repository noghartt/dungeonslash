import { useState } from 'preact/hooks';
import { back } from '../../app/game';
import type { ScreenProps } from '../../app/router';
import { sceneForScreen, registerScene } from '../../app/scenes';
import { gameStore, hero, run } from '../../app/store';
import { SHOPS, isBuildingId } from '../../data/ids';
import type { BuildingId, ShopId } from '../../data/ids';
import { Button, Panel, hintSuffix } from '../base';
import { GridView, InventoryPanel } from '../inventory';
import { ShopPanel } from '../inventory/shop';
import { ShopScene } from '../inventory/shop-scene';

// the building's interior (art-env) behind a village counter; in a dungeon the merchant room stays behind the peddler
registerScene('shop', () => (gameStore.get().run ? sceneForScreen('room') : new ShopScene()));

/**
 * Where a shop screen trades: in the village the building's own shop (`?building=`); during a run ONLY the
 * dungeon peddler exists (whatever the URL says), with no village services and no Vault.
 */
export function shopTarget(params: Record<string, string>, inRun: boolean): { shopId: ShopId; building: BuildingId | null } {
  if (inRun) return { shopId: 'peddler', building: null };
  const raw = params['building'] ?? 'market';
  const building: BuildingId = isBuildingId(raw) ? raw : 'market';
  const shopId: ShopId = (SHOPS as readonly string[]).includes(building) && building !== 'gate' ? (building as ShopId) : 'market';
  return { shopId, building };
}

/** A shop counter (GDD §10, §9.3): wares, buyback, services, and the hero's inventory to trade from. */
export function ShopScreen({ params }: ScreenProps) {
  const inRun = run.value !== null;
  const { shopId, building } = shopTarget(params, inRun);
  const h = hero.value;
  const [side, setSide] = useState<'hero' | 'vault'>('hero');
  const vault = !inRun && side === 'vault';
  const actions = (
    <>
      {!inRun && (
        <>
          <Button testid="shop-side-hero" size="small" variant="ghost" selected={!vault} onClick={() => setSide('hero')} title="What you carry">
            Hero
          </Button>
          <Button testid="shop-side-vault" size="small" variant="ghost" selected={vault} onClick={() => setSide('vault')} title="Sell straight from the Vault">
            Vault
          </Button>
        </>
      )}
      <Button testid="shop-back" size="small" variant="ghost" sound="close" onClick={() => back()} title={`${inRun ? 'Back to the room' : 'Back to Gravenhold'}${hintSuffix('back')}`}>
        Leave
      </Button>
    </>
  );
  return (
    <div class="ds-screen shop-screen" data-building={building ?? 'peddler'} data-shop={shopId}>
      <ShopPanel key={shopId} shopId={shopId} {...(building ? { building } : {})} class="shop-screen__counter" />
      {!vault ? (
        <InventoryPanel class="stash-inv" title={h ? h.name : 'Hero'} actions={actions} />
      ) : (
        <Panel title="The Vault" actions={actions} class="stash-inv shop-vault" testid="shop-vault">
          <GridView gridId="stash" testid="stash" rows={12} />
        </Panel>
      )}
    </div>
  );
}
