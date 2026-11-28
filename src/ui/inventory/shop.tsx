/**
 * `<ShopPanel shopId>`: a merchant's counter (village buildings and the dungeon peddler). Stock and buyback as
 * rows with prices (red when unaffordable): click Buy to stow it, or drag an offer onto a grid cell; drag an owned
 * item onto the counter to sell it (the ghost shows the price); services (chapel, surgeon, smithy, vault) as rows.
 * Prices, stock, refusals and services all come from sim/village; nothing is priced here.
 *
 * Test ids: `shop-panel`, `shop-gold`, `shop-tab-<stock|buyback|services>`, `shop-offer-<itemId>`,
 * `shop-item-<itemId>` (the draggable offer), `shop-buy-<itemId>`, `shop-buyback-<itemId>`, `shop-rebuy-<itemId>`,
 * `shop-sell` (the sell counter), `shop-service-<i>`, `shop-closed`.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { INTERIOR_H, INTERIOR_W, renderInterior } from '../../render/env';
import { putBuffer } from '../../render/pixel/canvas';
import { state } from '../../app/store';
import type { BuildingId, ShopId } from '../../data/ids';
import { getShop } from '../../data/shops';
import { countItems } from '../../sim/inventory';
import { baseOf, itemName } from '../../sim/items';
import { buy, buyPrice, getShopState, listServices, sell, sellPrice, treat } from '../../sim/village';
import type { GameState, ItemInstance, ServiceOffer, ShopOffer, ShopState } from '../../sim/types';
import { Button, Panel, Tabs } from '../base';
import { ask, perform } from './actions';
import { drag, registerDropZone } from './drag';
import type { DragSource } from './drag';
import { CELL } from './icon-source';
import { ItemTile } from './item-tile';
import { KIND_LABELS, reasonText } from './labels';
import { useInventoryLayer } from './layer';


/** Money this shop takes: banked gold in the village, carried coins for the peddler. */
export function shopPurse(s: GameState, shopId: ShopId): number {
  if (shopId === 'peddler') return s.hero ? countItems(s.hero, 'gold_coins') : 0;
  return s.village.gold;
}

function sellZone(shopId: ShopId) {
  return {
    check(source: DragSource, item: ItemInstance, count: number | undefined) {
      if (source.kind !== 'item') return { ok: false, reason: 'invalid', cells: [] };
      const s = state.peek();
      const price = sellPrice(s, shopId, item);
      if (price <= 0) return { ok: false, reason: 'unavailable', message: 'they do not buy that', cells: [] };
      const copy = structuredClone(s);
      const res = sell(copy, shopId, source.itemId, count);
      if (!res.ok) return { ok: false, reason: res.reason, cells: [], ...(res.message ? { message: res.message } : {}) };
      return { ok: true, cells: [], label: `Sell for ${res.value.gained} gold` };
    },
    drop(source: DragSource, _item: ItemInstance, count: number | undefined) {
      if (source.kind !== 'item') return;
      perform('sell', (s) => sell(s, shopId, source.itemId, count), 'sell', true);
    },
  };
}

function OfferRow({ shopId, offer, buyback, purse }: { shopId: ShopId; offer: ShopOffer; buyback: boolean; purse: number }) {
  const item = offer.item;
  const s = state.value;
  const price = buyback ? offer.price : ask(() => buyPrice(s, shopId, item), offer.price);
  const poor = price > purse;
  const base = baseOf(item);
  const id = item.id;
  const doBuy = (): void => {
    perform('buy', (st) => buy(st, shopId, id, 1), 'purchase', true);
  };
  return (
    <div class={`shop-offer ${poor ? 'shop-offer--poor' : ''}`} data-testid={buyback ? `shop-buyback-${id}` : `shop-offer-${id}`} data-base={item.baseId} data-price={price}>
      <div class="shop-offer__icon">
        <ItemTile
          item={item}
          slot
          w={CELL}
          h={CELL}
          source={{ kind: 'offer', shopId, itemId: id, buyback }}
          testid={`shop-item-${id}`}
          tip={{ price: { label: buyback ? 'Buy back' : 'Buy', amount: price, affordable: !poor } }}
          onActivate={doBuy}
          onMenu={() => doBuy()}
        />
      </div>
      <div class="shop-offer__text">
        <div class={`shop-offer__name inv-rarity--${item.rarity}`}>{itemName(item)}</div>
        <div class="shop-offer__sub">
          {KIND_LABELS[base.kind]} · {base.size.w}×{base.size.h}
          {offer.stock < 0 ? ' · in stock' : offer.stock > 1 ? ` · ${offer.stock} left` : ' · last one'}
        </div>
      </div>
      <span class={`shop-offer__price ${poor ? 'inv-unmet' : 'inv-gold'}`}>{price}g</span>
      <Button testid={buyback ? `shop-rebuy-${id}` : `shop-buy-${id}`} size="small" disabled={poor} sound={null} onClick={doBuy} title={poor ? 'Not enough gold' : 'Buy (or drag it into a bag)'}>
        Buy
      </Button>
    </div>
  );
}

function ServiceRow({ offer, index, purse }: { offer: ServiceOffer; index: number; purse: number }) {
  const poor = offer.price > purse;
  return (
    <div class={`shop-service ${offer.enabled ? '' : 'shop-service--off'}`} data-testid={`shop-service-row-${index}`} data-service={offer.service}>
      <div class="shop-offer__text">
        <div class="shop-offer__name">{offer.label}</div>
        <div class="shop-offer__sub">{offer.enabled ? offer.description : reasonText(offer.disabledReason ?? 'unavailable')}</div>
      </div>
      <span class={`shop-offer__price ${poor ? 'inv-unmet' : 'inv-gold'}`}>{offer.price}g</span>
      <Button testid={`shop-service-${index}`} size="small" disabled={!offer.enabled || poor} sound={null} onClick={() => perform('treat', (s) => treat(s, offer.service, offer.target), 'purchase', true)}>
        {offer.price ? 'Pay' : 'Do'}
      </Button>
    </div>
  );
}

const VIGNETTE_W = 252;
const VIGNETTE_H = 78;

/**
 * A window into the building (art-env's interior, 1:1 pixels, cropped around the counter), with the candles
 * flickering a few times a second. The keeper's bark sits on it.
 */
function ShopVignette({ building, bark }: { building: BuildingId; bark: ComponentChildren }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const full = document.createElement('canvas');
    full.width = INTERIOR_W;
    full.height = INTERIOR_H;
    const fctx = full.getContext('2d');
    let t = 0;
    const draw = (): void => {
      const g = ref.current?.getContext('2d');
      if (!g || !fctx) return;
      putBuffer(fctx, renderInterior(building, t));
      g.imageSmoothingEnabled = false;
      const sx = Math.round((INTERIOR_W - VIGNETTE_W) / 2);
      const sy = Math.round(INTERIOR_H - VIGNETTE_H - 34);
      g.drawImage(full, sx, sy, VIGNETTE_W, VIGNETTE_H, 0, 0, VIGNETTE_W, VIGNETTE_H);
      t += 150;
    };
    draw();
    const timer = setInterval(draw, 150);
    return () => clearInterval(timer);
  }, [building]);
  return (
    <div class="shop-vignette" data-testid="shop-vignette">
      <canvas ref={ref} width={VIGNETTE_W} height={VIGNETTE_H} class="inv-art" />
      {bark && <div class="shop-vignette__bark">{bark}</div>}
    </div>
  );
}

export interface ShopPanelProps {
  shopId: ShopId;
  /** The building for services (village shops; default = the shop id). */
  building?: BuildingId;
  actions?: ComponentChildren;
  class?: string;
}

type ShopTab = 'stock' | 'buyback' | 'services';

export function ShopPanel({ shopId, building, actions, class: cls }: ShopPanelProps) {
  const layer = useInventoryLayer();
  const s = state.value;
  const def = getShop(shopId);
  // one bark per visit, chosen by the save's expedition count (stable while you shop)
  const bark = def.barks.length ? def.barks[(s.meta.expeditions + shopId.length) % def.barks.length] : null;
  const shop: ShopState | null | undefined = ask<ShopState | null | undefined>(() => getShopState(s, shopId), undefined);
  const services = building ? ask<ServiceOffer[]>(() => listServices(s, building), []) : [];
  const purse = shopPurse(s, shopId);
  const hasStock = !!shop && (shop.offers.length > 0 || shop.buyback.length > 0);
  const tabs: { id: ShopTab; label: string }[] = [];
  if (shop && (shop.offers.length || !services.length)) tabs.push({ id: 'stock', label: 'Wares' });
  if (shop && shop.buyback.length) tabs.push({ id: 'buyback', label: `Buy back ${shop.buyback.length}` });
  if (services.length) tabs.push({ id: 'services', label: 'Services' });
  const serviceFirst = services.length > 0 && (building === 'chapel' || building === 'surgeon' || !shop?.offers.length);
  const [tab, setTab] = useState<ShopTab>(serviceFirst ? 'services' : 'stock');
  const active = tabs.find((x) => x.id === tab)?.id ?? tabs[0]?.id ?? 'stock';
  const zoneId = `sell:${shopId}`;
  useEffect(() => registerDropZone(zoneId, sellZone(shopId)), [zoneId]);
  const d = drag.value;
  const selling = d?.source.kind === 'item';
  const over = d?.target?.kind === 'zone' && d.target.zone === zoneId ? d.check : null;

  return (
    <Panel
      title={def.name}
      class={`shop-panel ${cls ?? ''}`}
      testid="shop-panel"
      actions={
        <>
          <span class="stash-gold" data-testid="shop-gold" title={shopId === 'peddler' ? 'Gold coins you carry' : 'Banked gold'}>
            {purse} g
          </span>
          {actions}
        </>
      }
    >
      {shop === undefined && !services.length ? (
        <div class="inv-none shop-closed" data-testid="shop-closed">
          The shutters are down. Come back when the town wakes.
        </div>
      ) : (
        <>
          {building && building !== 'gate' ? (
            <ShopVignette
              building={building}
              bark={
                bark ? (
                  <span data-testid="shop-keeper">
                    <span class="shop-keeper__name">{def.keeper}:</span> “{bark}”
                  </span>
                ) : null
              }
            />
          ) : (
            bark && (
              <div class="shop-keeper" data-testid="shop-keeper">
                <span class="shop-keeper__name">{def.keeper}:</span> “{bark}”
              </div>
            )
          )}
          {tabs.length > 1 && <Tabs testid="shop-tab" tabs={tabs} active={active} onChange={(id) => setTab(id)} />}
          <div class="shop-list ds-scroll" data-testid="shop-list">
            {active === 'stock' && shop && shop.offers.map((o) => <OfferRow key={o.item.id} shopId={shopId} offer={o} buyback={false} purse={purse} />)}
            {active === 'stock' && shop && !shop.offers.length && <div class="inv-none">Sold out until the next expedition.</div>}
            {active === 'buyback' && shop && shop.buyback.map((o) => <OfferRow key={o.item.id} shopId={shopId} offer={o} buyback purse={purse} />)}
            {active === 'services' && services.map((o, i) => <ServiceRow key={`${o.service}-${i}`} offer={o} index={i} purse={purse} />)}
            {!hasStock && !services.length && <div class="inv-none">Nothing for sale.</div>}
          </div>
          {shop !== undefined && shop !== null && (
            <div
              class={`shop-sell ${selling ? 'shop-sell--armed' : ''} ${over ? (over.ok ? 'shop-sell--ok' : 'shop-sell--bad') : ''}`}
              data-drop="zone"
              data-zone={zoneId}
              data-testid="shop-sell"
            >
              {over ? (over.ok ? over.label : reasonText(over.reason, over.message)) : selling ? 'Drop here to sell' : 'Drag your goods here to sell'}
            </div>
          )}
        </>
      )}
      {layer}
    </Panel>
  );
}
