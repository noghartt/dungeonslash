/**
 * The Pale Market's flea board (ADR 0032): the "Flea" tab of the market counter. List a Vault item at an asking
 * price (the fair value suggested, −20 % / fair / +20 % / +50 % presets, ± steps, the fee and the buyers' chance
 * shown before you confirm), see your listings (withdraw, relist the unsold), and read what sold while you were away.
 * Every number comes from sim/village (`quoteListing`, `priceTrend`); nothing is priced here.
 *
 * Test ids: `shop-flea` (the board's head row), `shop-flea-count`, `shop-flea-report`, `shop-flea-report-dismiss`,
 * `shop-flea-listing-<id>`, `shop-flea-withdraw-<id>`, `shop-flea-relist-<id>`, `shop-flea-list` (opens the picker),
 * `shop-flea-pick` (modal), `shop-flea-pick-<itemId>`, `shop-flea-modal`, `shop-flea-preset-<pct>`,
 * `shop-flea-ask-down`, `shop-flea-ask-up`, `shop-flea-ask`, `shop-flea-fee`, `shop-flea-chance`, `shop-flea-fair`,
 * `shop-flea-trend`, `shop-flea-confirm`, `shop-flea-cancel`, `shop-flea-zone` (drop a Vault item to list it).
 */
import { useEffect, useState } from 'preact/hooks';
import { state } from '../../app/store';
import type { ItemBaseId } from '../../data/ids';
import { findItem } from '../../sim/inventory';
import { itemName } from '../../sim/items';
import {
  ASK_PRESETS,
  MAX_LISTINGS,
  dismissMarketReport,
  listItem,
  listingProblem,
  listings,
  maxAsk,
  presetAsk,
  priceTrend,
  quoteListing,
  relistListing,
  withdrawListing,
} from '../../sim/village';
import { gridItems } from '../../sim/village';
import type { FleaListing, GameState, InstanceId, ItemInstance } from '../../sim/types';
import { Button, Modal, Term, Tooltip } from '../base';
import { ask, perform } from './actions';
import { drag, registerDropZone } from './drag';
import type { DragSource } from './drag';
import { CELL } from './icon-source';
import { ItemArt } from './item-tile';
import { fitScale } from './geometry';
import { baseOf } from '../../sim/items';
import { ItemTooltip } from './tooltip';
import { reasonText } from './labels';

const PRESET_LABEL: Record<number, string> = { 80: '−20%', 100: 'Fair', 120: '+20%', 150: '+50%' };

/** A tiny trend of the base's price pressure over the last expeditions (oldest left), 1 px per point step. */
export function Sparkline({ baseId, testid }: { baseId: ItemBaseId; testid?: string }) {
  const s = state.value;
  const t = priceTrend(s, baseId);
  if (!t.history.length && t.pressure === 0) {
    return (
      <span class="flea-trend flea-trend--flat" data-testid={testid} data-pressure={0}>
        <span class="flea-trend__pct">steady</span>
      </span>
    );
  }
  const pts = t.history.length ? t.history : [t.pressure];
  const w = 3 * Math.max(2, pts.length);
  const h = 9;
  // −50 … +20 mapped onto the 9 px: 0 sits at row 5
  const y = (p: number): number => Math.round(5 - (p / 50) * 4);
  const arrow = t.dir > 0 ? '▲' : t.dir < 0 ? '▼' : '–';
  return (
    <span class={`flea-trend flea-trend--${t.dir > 0 ? 'up' : t.dir < 0 ? 'down' : 'flat'}`} data-testid={testid} data-pressure={t.pressure}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} shape-rendering="crispEdges" aria-hidden="true">
        <rect x={0} y={5} width={w} height={1} class="flea-trend__zero" />
        {pts.map((p, i) => (
          <rect key={i} x={i * 3} y={Math.min(y(p), 5)} width={2} height={Math.max(1, Math.abs(y(p) - 5))} class="flea-trend__bar" />
        ))}
      </svg>
      <span class="flea-trend__arrow">{arrow}</span>
      <span class="flea-trend__pct">{t.pressure > 0 ? `+${t.pressure}` : t.pressure}%</span>
    </span>
  );
}

/** The market line of an item tooltip at the Pale Market: fair value on the flea board and its trend. */
export function FleaTooltipLine({ item }: { item: ItemInstance }) {
  const s = state.value;
  const q = ask(() => quoteListing(s, item, 1), null);
  if (!q || item.charity || baseOf(item).kind === 'currency') return null;
  return (
    <div class="inv-tip__price flea-tip" data-testid="item-tooltip-flea">
      <Term id="flea_market" class="ds-term--quiet" label="Flea" /> <Term id="fair_value" class="ds-term--quiet" label="fair" /> {q.fair} gold <Sparkline baseId={item.baseId} />
    </div>
  );
}

function SmallArt({ item }: { item: ItemInstance }) {
  const base = baseOf(item);
  return <ItemArt item={item} scale={fitScale(base.size.w * CELL, base.size.h * CELL, 24, 24)} />;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** The listing flow for one item (a Vault item, or an unsold listing to relist). */
function ListingModal({ item, relist, onClose }: { item: ItemInstance; relist?: FleaListing; onClose: () => void }) {
  const s = state.value;
  const fair = ask(() => quoteListing(s, item, 1).fair, 1);
  const [price, setPrice] = useState(() => presetAsk(fair, 100));
  const top = maxAsk(fair);
  const q = ask(() => quoteListing(s, item, price), null);
  const step = Math.max(1, Math.round(fair / 20));
  const poor = !!q && q.fee > s.village.gold;
  const confirm = (): void => {
    const res = relist ? perform('relist', (st) => relistListing(st, relist.id, price), 'sell', true) : perform('list', (st) => listItem(st, item.id, price), 'sell', true);
    if (res?.ok) onClose();
  };
  return (
    <Modal
      open
      testid="shop-flea-modal"
      title={relist ? 'Relist on the flea board' : 'List on the flea board'}
      width={232}
      onClose={onClose}
      footer={
        <>
          <Button testid="shop-flea-cancel" size="small" sound="close" onClick={onClose}>
            Keep it
          </Button>
          <Button testid="shop-flea-confirm" size="small" variant="primary" disabled={!q || poor} sound={null} onClick={confirm} title={poor ? 'Not enough gold for the fee' : 'The fee is paid now and never refunded'}>
            List {price}g · fee {q?.fee ?? '?'}g
          </Button>
        </>
      }
    >
      <div class="flea-modal">
        <div class="flea-modal__item">
          <span class="shop-offer__icon">
            <SmallArt item={item} />
          </span>
          <div class="shop-offer__text">
            <div class={`shop-offer__name inv-rarity--${item.rarity}`}>
              {itemName(item)}
              {item.stack > 1 ? ` ×${item.stack}` : ''}
            </div>
            <div class="shop-offer__sub">
              Fair <span class="inv-gold" data-testid="shop-flea-fair">{fair}g</span> <Sparkline baseId={item.baseId} testid="shop-flea-trend" />
            </div>
          </div>
        </div>
        <div class="flea-modal__presets">
          {ASK_PRESETS.map((p) => {
            const v = presetAsk(fair, p);
            return (
              <Button key={p} testid={`shop-flea-preset-${p}`} size="small" selected={price === v} onClick={() => setPrice(v)} title={`${v} gold`}>
                {PRESET_LABEL[p] ?? `${p}%`}
              </Button>
            );
          })}
        </div>
        <div class="flea-modal__ask">
          <Button testid="shop-flea-ask-down" size="small" disabled={price <= 1} onClick={() => setPrice(Math.max(1, price - step))} title={`−${step} gold`}>
            −
          </Button>
          <span class="flea-modal__price inv-gold" data-testid="shop-flea-ask">
            {price}g
          </span>
          <Button testid="shop-flea-ask-up" size="small" disabled={price >= top} onClick={() => setPrice(Math.min(top, price + step))} title={`+${step} gold`}>
            +
          </Button>
        </div>
        {q && (
          <div class="flea-modal__facts">
            <span>
              Fee <span class={poor ? 'inv-unmet' : 'inv-gold'} data-testid="shop-flea-fee">{q.fee}g</span>
            </span>
            <span>
              Buyer per night <span data-testid="shop-flea-chance">{pct(q.chance)}</span>
            </span>
          </div>
        )}
        <div class="flea-modal__hint">Buyers come while you are away. The fee is not refunded; asking more costs more.</div>
      </div>
    </Modal>
  );
}

/** Vault items that may go on the board. */
function listable(s: GameState): ItemInstance[] {
  return gridItems(s.village.stash).filter((i) => !listingProblem(s, i.id));
}

function PickModal({ onPick, onClose }: { onPick: (id: InstanceId) => void; onClose: () => void }) {
  const s = state.value;
  const items = ask(() => listable(s), []);
  return (
    <Modal open testid="shop-flea-pick" title="List from the Vault" width={232} onClose={onClose}>
      <div class="flea-pick ds-scroll">
        {items.length === 0 && <div class="inv-none">Nothing in the Vault the market would take.</div>}
        {items.map((it) => {
          const q = ask(() => quoteListing(s, it, 1), null);
          return (
            <button key={it.id} type="button" class="shop-offer flea-pick__row" data-testid={`shop-flea-pick-${it.id}`} onClick={() => onPick(it.id)}>
              <span class="shop-offer__icon">
                <SmallArt item={it} />
              </span>
              <span class="shop-offer__text">
                <span class={`shop-offer__name inv-rarity--${it.rarity}`}>
                  {itemName(it)}
                  {it.stack > 1 ? ` ×${it.stack}` : ''}
                </span>
              </span>
              <span class="shop-offer__price inv-gold">{q ? `${q.fair}g` : ''}</span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

function ListingRow({ l, onRelist }: { l: FleaListing; onRelist: (l: FleaListing) => void }) {
  const s = state.value;
  const q = ask(() => quoteListing(s, l.item, l.ask), null);
  return (
    <div class={`shop-offer flea-listing flea-listing--${l.status}`} data-testid={`shop-flea-listing-${l.id}`} data-status={l.status} data-ask={l.ask}>
      <Tooltip content={<ItemTooltip item={l.item} compare={false} />} rarity={l.item.rarity}>
        <span class="shop-offer__icon">
          <SmallArt item={l.item} />
        </span>
      </Tooltip>
      <div class="shop-offer__text">
        <div class={`shop-offer__name inv-rarity--${l.item.rarity}`}>
          {itemName(l.item)}
          {l.item.stack > 1 ? ` ×${l.item.stack}` : ''}
        </div>
        <div class="shop-offer__sub">{l.status === 'unsold' ? 'No buyer came · relist or take back' : q ? `Listed · fair ${q.fair}g · ${pct(q.chance)} a night` : 'Listed'}</div>
      </div>
      <span class="shop-offer__price inv-gold">{l.ask}g</span>
      {l.status === 'unsold' && (
        <Button testid={`shop-flea-relist-${l.id}`} size="small" onClick={() => onRelist(l)} title="A new price and a new fee">
          Relist
        </Button>
      )}
      <Button testid={`shop-flea-withdraw-${l.id}`} size="small" sound={null} onClick={() => perform('withdraw', (st) => withdrawListing(st, l.id), 'pickup', true)} title="Back into the Vault (the fee is not refunded)">
        Take
      </Button>
    </div>
  );
}

/** The "sold while you were away" notice of the last restock. */
function Report() {
  const s = state.value;
  const r = s.village.market?.report;
  if (!r || r.seen) return null;
  const total = r.sold.reduce((n, x) => n + x.price, 0);
  const repaid = r.sold.reduce((n, x) => n + x.repaid, 0);
  return (
    <div class="flea-report" data-testid="shop-flea-report">
      <div class="flea-report__head">
        <span class="ds-heading">While you were away</span>
        <Button testid="shop-flea-report-dismiss" size="small" variant="ghost" sound="close" onClick={() => perform('dismiss', (st) => dismissMarketReport(st), null)}>
          Done
        </Button>
      </div>
      {r.sold.map((x, i) => (
        <div key={i} class="flea-report__line" data-testid={`shop-flea-sold-${i}`}>
          <span class={`inv-rarity--${x.rarity}`}>{x.name}{x.stack > 1 ? ` ×${x.stack}` : ''}</span> sold for <span class="inv-gold">{x.price}g</span>
          {x.repaid > 0 ? ` (${x.repaid}g to the debt)` : ''}
        </div>
      ))}
      {r.sold.length === 0 && <div class="flea-report__line">Nobody bought.</div>}
      {r.sold.length > 1 && (
        <div class="flea-report__line">
          In all <span class="inv-gold">{total}g</span>
          {repaid > 0 ? `, ${repaid}g of it to the Gravedigger` : ''}
        </div>
      )}
      {r.unsold > 0 && <div class="flea-report__line">{r.unsold} unsold, still on the board.</div>}
    </div>
  );
}

/** Rows of the board (inside the counter's scroll list). */
export function FleaBoard() {
  const s = state.value;
  const mine = listings(s);
  const [relist, setRelist] = useState<FleaListing | null>(null);
  return (
    <>
      <Report />
      <div class="flea-board__head" data-testid="shop-flea">
        <span class="ds-label" data-testid="shop-flea-count">
          Listings {mine.length}/{MAX_LISTINGS}
        </span>
      </div>
      {mine.length === 0 && <div class="inv-none">Nothing on the board. List what lies in your Vault: buyers come while you are away.</div>}
      {mine.map((l) => (
        <ListingRow key={l.id} l={l} onRelist={setRelist} />
      ))}
      {relist && <ListingModal item={relist.item} relist={relist} onClose={() => setRelist(null)} />}
    </>
  );
}

/**
 * The foot of the counter in the Flea tab: drop a Vault item here (or press it) to list it. It replaces the sell
 * counter while the tab is open, so a drop never sells by mistake.
 */
export function FleaZone() {
  const [picking, setPicking] = useState(false);
  const [itemId, setItemId] = useState<InstanceId | null>(null);
  const zoneId = 'flea:list';
  useEffect(
    () =>
      registerDropZone(zoneId, {
        check(source: DragSource) {
          if (source.kind !== 'item') return { ok: false, reason: 'invalid', cells: [] };
          const problem = listingProblem(state.peek(), source.itemId);
          if (problem && !problem.ok) return { ok: false, reason: problem.reason, cells: [], ...(problem.message ? { message: problem.message } : {}) };
          return { ok: true, cells: [], label: 'List it on the board' };
        },
        drop(source: DragSource) {
          if (source.kind === 'item') setItemId(source.itemId);
        },
      }),
    [],
  );
  const d = drag.value;
  const armed = d?.source.kind === 'item';
  const over = d?.target?.kind === 'zone' && d.target.zone === zoneId ? d.check : null;
  const s = state.value;
  const item = itemId ? findItem(s, itemId)?.item : undefined;
  const full = listings(s).length >= MAX_LISTINGS;
  return (
    <>
      <div class="flea-foot">
        <div
          class={`shop-sell flea-zone ${armed ? 'shop-sell--armed' : ''} ${over ? (over.ok ? 'shop-sell--ok' : 'shop-sell--bad') : ''}`}
          data-drop="zone"
          data-zone={zoneId}
          data-testid="shop-flea-zone"
        >
          {over ? (over.ok ? over.label : reasonText(over.reason, over.message)) : armed ? 'Drop a Vault item to list it' : 'Drag from the Vault to list'}
        </div>
        <Button testid="shop-flea-list" size="small" variant="primary" disabled={full} onClick={() => setPicking(true)} title={full ? `At most ${MAX_LISTINGS} listings` : 'Pick a Vault item to list'}>
          List…
        </Button>
      </div>
      {picking && (
        <PickModal
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicking(false);
            setItemId(id);
          }}
        />
      )}
      {item && <ListingModal key={item.id} item={item} onClose={() => setItemId(null)} />}
    </>
  );
}
