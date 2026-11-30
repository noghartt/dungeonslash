/**
 * `<ShopPanel shopId>`: a merchant's counter (village buildings and the dungeon peddler). Stock and buyback as
 * rows with prices (red when unaffordable): click Buy to stow it, or drag an offer onto a grid cell; drag an owned
 * item onto the counter to sell it (the ghost shows the price); services (chapel, surgeon, smithy, vault) as rows.
 * Prices, stock, refusals and services all come from sim/village; nothing is priced here.
 *
 * Test ids: `shop-panel`, `shop-gold`, `shop-tab-<stock|buyback|services>`, `shop-offer-<itemId>`,
 * `shop-item-<itemId>` (the draggable offer), `shop-buy-<itemId>`, `shop-buyback-<itemId>`, `shop-rebuy-<itemId>`,
 * `shop-sell` (the sell counter), `shop-service-<i>`, `shop-closed`; the market's `shop-tab-flea` (flea.tsx).
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { INTERIOR_H, INTERIOR_W, renderInterior } from '../../render/env';
import { putBuffer } from '../../render/pixel/canvas';
import { state } from '../../app/store';
import type { BuildingId, ShopId } from '../../data/ids';
import { getShop } from '../../data/shops';
import { countItems, findItem } from '../../sim/inventory';
import { baseOf, durabilityOf, itemName, itemValue, maxDurability, wearState } from '../../sim/items';
import { buy, buyPrice, getShopState, listServices, sell, sellPrice, treat } from '../../sim/village';
import type { GameState, ItemInstance, ServiceOffer, ShopOffer, ShopState } from '../../sim/types';
import { Button, LinkedText, Modal, Panel, Tabs, isTouch } from '../base';
import { ask, perform } from './actions';
import { drag, registerDropZone } from './drag';
import { activeShop, flash, pointedItem } from './feedback';
import { SLOT_LABELS } from './labels';
import { appEvents } from '../../app/game';
import type { DragSource } from './drag';
import { CELL } from './icon-source';
import { ItemTile } from './item-tile';
import { KIND_LABELS, reasonText } from './labels';
import { useInventoryLayer } from './layer';
import { FleaBoard, FleaZone } from './flea';


/** Money this shop takes: banked gold in the village, carried coins for the peddler. */
export function shopPurse(s: GameState, shopId: ShopId): number {
  if (shopId === 'peddler') return s.hero ? countItems(s.hero, 'gold_coins') : 0;
  return s.village.gold;
}

/** Peddler sales at or above this many gold ask for confirmation (playtest: it pays a fraction of the value). */
export const CONFIRM_ABOVE = 50;

/** A quote waiting for the player's yes: kept by the mounted counter only (gone with it, or on a load). */
interface SaleQuote {
  shopId: ShopId;
  itemId: string;
  baseId: string;
  /** Units the quote is for, and the stack size it was quoted against. */
  count: number;
  stack: number;
  gained: number;
  value: number;
}

/** Sell `quote` if the sim still gives exactly the quoted result for the same item; else say the offer changed. */
function confirmSale(q: SaleQuote): void {
  const s = state.peek();
  const found = findItem(s, q.itemId);
  const units = q.count < q.stack ? q.count : undefined;
  const fresh = found && found.item.baseId === q.baseId && found.item.stack === q.stack ? sell(structuredClone(s), q.shopId, q.itemId, units) : null;
  if (!fresh || !fresh.ok || fresh.value.gained !== q.gained) {
    flash('The offer changed: drag it to the counter again');
    return;
  }
  perform('sell', (st) => sell(st, q.shopId, q.itemId, units), 'sell', true);
}

function SaleConfirmModal({ quote, onClose }: { quote: SaleQuote; onClose: () => void }) {
  const found = findItem(state.value, quote.itemId);
  if (!found) return null;
  return (
    <Modal
      open
      testid="shop-confirm-sale"
      title="Sell it here?"
      width={210}
      onClose={onClose}
      footer={
        <>
          <Button testid="shop-confirm-sale-no" size="small" sound="close" onClick={onClose}>
            Keep it
          </Button>
          <Button
            testid="shop-confirm-sale-yes"
            size="small"
            variant="primary"
            onClick={() => {
              onClose();
              confirmSale(quote);
            }}
          >
            Sell for {quote.gained}g
          </Button>
        </>
      }
    >
      <p class="inv-confirm">
        <span class={`inv-rarity--${found.item.rarity}`}>{itemName(found.item)}</span>
        {quote.count > 1 ? ` ×${quote.count}` : ''} {quote.count > 1 ? 'are' : 'is'} worth {quote.value} gold; the peddler offers {quote.gained}.
      </p>
    </Modal>
  );
}

/** Body part ids in service texts, in words. */
const partWords = (text: string): string =>
  text.replace(/\b(armL|armR|legL|legR|eyeL|eyeR)\b/g, (m) => ({ armL: 'left arm', armR: 'right arm', legL: 'left leg', legR: 'right leg', eyeL: 'left eye', eyeR: 'right eye' })[m] ?? m);

function sellZone(shopId: ShopId, ask: (q: SaleQuote) => void) {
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
    drop(source: DragSource, item: ItemInstance, count: number | undefined) {
      if (source.kind !== 'item') return;
      // the peddler pays little: a sale of CONFIRM_ABOVE gold or more asks first
      if (shopId === 'peddler') {
        const copy = structuredClone(state.peek());
        const res = sell(copy, shopId, source.itemId, count);
        if (res.ok && res.value.gained >= CONFIRM_ABOVE) {
          const units = count ?? item.stack;
          // the value of exactly the units on offer, not of the whole stack they come from
          ask({ shopId, itemId: source.itemId, baseId: item.baseId, count: units, stack: item.stack, gained: res.value.gained, value: itemValue({ ...item, stack: units }) });
          return;
        }
      }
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

/** "Serrated Cleaver (main hand)", "Longsword (stash)": the item a service works on and where it is. */
export function serviceTargetText(s: GameState, offer: ServiceOffer): { itemId: string; text: string } | null {
  const t = offer.target;
  if (t.kind !== 'item' && t.kind !== 'prosthetic') return null;
  const found = findItem(s, t.itemId);
  if (!found) return null;
  const loc = found.location;
  let where = '';
  if (loc.kind === 'equip') where = SLOT_LABELS[loc.slot].toLowerCase();
  else if (loc.kind === 'scroll') where = 'scroll slot';
  else if (loc.gridId === 'stash') where = 'stash';
  else if (loc.gridId === 'pockets') where = 'pocket';
  else if (loc.gridId === 'loot') where = 'loot';
  else {
    const eq = s.hero?.inventory.equipment;
    const owner = loc.gridId.slice(5);
    where = eq?.belt?.id === owner ? 'belt' : eq?.backpack?.id === owner ? 'backpack' : eq?.pouch?.id === owner ? 'pouch' : 'a container';
  }
  return { itemId: t.itemId, text: `${itemName(found.item)} (${where})` };
}

function ServiceRow({ offer, index, purse }: { offer: ServiceOffer; index: number; purse: number }) {
  const poor = offer.price > purse;
  const target = serviceTargetText(state.value, offer);
  // post-MVP item durability (ADR 0031): a repair row shows how worn its item is
  const repairing = offer.service === 'repair_item' && target ? (findItem(state.value, target.itemId)?.item ?? null) : null;
  return (
    <div
      class={`shop-service ${offer.enabled ? '' : 'shop-service--off'}`}
      data-testid={`shop-service-row-${index}`}
      data-service={offer.service}
      data-target={target?.itemId}
      onPointerEnter={(e) => {
        if (target && !isTouch(e)) pointedItem.value = target.itemId;
      }}
      onPointerLeave={(e) => {
        if (target && !isTouch(e) && pointedItem.peek() === target.itemId) pointedItem.value = null;
      }}
      // a finger has no hover: a press on the row points at its item until another row (or none) is pressed
      onPointerDown={(e) => {
        if (isTouch(e)) pointedItem.value = target?.itemId ?? null;
      }}
    >
      <div class="shop-offer__text">
        <div class="shop-offer__name">
          <LinkedText text={partWords(offer.label)} />
        </div>
        {target && !offer.label.includes(target.text.replace(/ \(.*\)$/, '')) && (
          <div class="shop-offer__target" data-testid={`shop-service-target-${index}`}>
            {target.text}
          </div>
        )}
        <div class="shop-offer__sub">{offer.enabled ? <LinkedText text={partWords(offer.description)} /> : offer.disabledReason === 'unavailable' || !offer.disabledReason ? 'Nothing to mend' : reasonText(offer.disabledReason)}</div>
        {repairing && <RepairBar item={repairing} />}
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

/** The shop's list: an always-visible scrollbar and a "N more below" cue while rows are hidden under the fold. */
function ScrollList({ children }: { children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(0);
  const last = useRef(0);
  const measure = (): void => {
    const el = ref.current;
    if (!el) return;
    const bottom = el.scrollTop + el.clientHeight;
    let n = 0;
    for (const child of Array.from(el.children) as HTMLElement[]) if (child.offsetTop + child.offsetHeight / 2 > bottom) n += 1;
    if (n !== last.current) {
      last.current = n;
      setBelow(n);
    }
  };
  useEffect(measure);
  return (
    <div class="shop-list-wrap">
      <div ref={ref} class="shop-list ds-scroll" data-testid="shop-list" onScroll={measure}>
        {children}
      </div>
      {below > 0 && (
        <button
          type="button"
          class="shop-more"
          data-testid="shop-more"
          onClick={() => ref.current?.scrollBy({ top: ref.current.clientHeight - 30 })}
          title="Scroll for more"
        >
          {below} more below
        </button>
      )}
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

type ShopTab = 'stock' | 'buyback' | 'services' | 'flea';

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
  // the tab row is always there and always the same tabs, so selling (buyback appears) never moves the layout
  const tabs: { id: ShopTab; label: string; disabled?: boolean }[] = [];
  if (shop) {
    tabs.push({ id: 'stock', label: 'Wares' });
    tabs.push({ id: 'buyback', label: `Buy back ${shop.buyback.length}`, disabled: shop.buyback.length === 0 });
  }
  if (services.length) tabs.push({ id: 'services', label: 'Services' });
  // post-MVP flea market (ADR 0032): the Pale Market's board, village only
  const flea = shopId === 'market' && !!shop && !s.run;
  if (flea) tabs.push({ id: 'flea', label: 'Flea' });
  const serviceFirst = services.length > 0 && (building === 'chapel' || building === 'surgeon' || !shop?.offers.length);
  const report = s.village.market?.report;
  const fleaFirst = flea && !!report && !report.seen;
  const [tab, setTab] = useState<ShopTab>(fleaFirst ? 'flea' : serviceFirst ? 'services' : 'stock');
  const active = tabs.find((x) => x.id === tab && !x.disabled)?.id ?? tabs[0]?.id ?? 'stock';
  const zoneId = `sell:${shopId}`;
  const [quote, setQuote] = useState<SaleQuote | null>(null);
  useEffect(() => registerDropZone(zoneId, sellZone(shopId, setQuote)), [zoneId]);
  // a quote never survives a different game state (load, new game): ask again
  useEffect(() => appEvents.on('loaded', () => setQuote(null)), []);
  useEffect(() => {
    activeShop.value = shopId;
    return () => {
      if (activeShop.peek() === shopId) activeShop.value = null;
    };
  }, [shopId]);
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
          {tabs.length > 0 && <Tabs testid="shop-tab" tabs={tabs} active={active} onChange={(id) => setTab(id)} />}
          <ScrollList key={active}>
            {active === 'stock' && shop && shop.offers.map((o) => <OfferRow key={o.item.id} shopId={shopId} offer={o} buyback={false} purse={purse} />)}
            {active === 'stock' && shop && !shop.offers.length && <div class="inv-none">Sold out until the next expedition.</div>}
            {active === 'buyback' && shop && shop.buyback.map((o) => <OfferRow key={o.item.id} shopId={shopId} offer={o} buyback purse={purse} />)}
            {active === 'services' && services.map((o, i) => <ServiceRow key={`${o.service}-${i}`} offer={o} index={i} purse={purse} />)}
            {active === 'flea' && flea && <FleaBoard />}
            {!hasStock && !services.length && <div class="inv-none">Nothing for sale.</div>}
          </ScrollList>
          {active === 'flea' && flea && <FleaZone />}
          {shop !== undefined && shop !== null && active !== 'flea' && (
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
      {quote && quote.shopId === shopId && <SaleConfirmModal quote={quote} onClose={() => setQuote(null)} />}
      {layer}
    </Panel>
  );
}

/** post-MVP item durability (ADR 0031): the durability left on a repair row's item. */
function RepairBar({ item }: { item: ItemInstance }) {
  const max = maxDurability(item);
  if (max <= 0) return null;
  const current = durabilityOf(item);
  return (
    <div class={`shop-repair inv-dur--${wearState(item) ?? 'whole'}`} data-testid={`shop-repair-bar-${item.id}`} data-durability={current} data-max={max}>
      <div class="inv-dur__bar">
        <div class="inv-dur__fill" style={{ width: `${Math.round((100 * current) / max)}%` }} />
      </div>
    </div>
  );
}
