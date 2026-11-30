/**
 * The Equipment tab of the character screen: a gothic paper doll of what the hero wears and holds (icons from
 * the first-person HUD generator, rarity frames, a gilded blood frame for relics), the body as it bears on the
 * gear (the figure shows lost and mangled limbs; slots they serve are greyed and say why), the hands with their
 * weapons, oils and runes, the light source, boons and curses, the bonds of tags and sets, and a stat summary.
 * Read only: moving gear is the Gear tab's work. Keyboard: the doll is one tab stop; arrows move between slots,
 * the focused slot shows its tooltip, Enter opens the Gear tab on it.
 *
 * Test ids: `character-equipment`, `eq-doll`, `eq-slot-<slot>` (data-state, data-frame, data-item), `eq-figure`,
 * `eq-hand-<slot>`, `eq-body-<id>`, `eq-light`, `eq-boon-<id>`, `eq-summary-<stat>`, `eq-relics`.
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { navigate } from '../../app/game';
import { combat as combatSignal, hero as heroSignal, run as runSignal } from '../../app/store';
import type { EquipSlot } from '../../data/ids';
import { baseOf, isBroken, itemName } from '../../sim/items';
import type { Hero, ItemInstance } from '../../sim/types';
import { focusFromTouch, hideTooltip, inputKind, showTooltip, tipHandlers, touchTipOf, useIconsVersion } from '../base';
import { itemIcon, itemIconIsV2 } from '../../render/icons';
import { formatStatValue, signed } from '../character/stat-groups';
import { fitScale } from '../inventory/geometry';
import { ItemTooltip } from '../inventory/tooltip';
import { WearPip } from '../inventory/durability';
import { DollFigure } from './figure/doll-canvas';
import { equipmentIcon } from './icons';
import { DOLL_BOXES, DOLL_FIGURE, DOLL_PANEL_H, DOLL_PANEL_W, SLOT_NAMES, equipmentModel, neighbourSlot } from './model';
import type { Direction, EquipmentModel, SlotView } from './model';

const SLOT_ORDER = Object.keys(DOLL_BOXES) as EquipSlot[];
const KEY_DIR: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/** An item picture fitted into a box: up to ×2 when it fits, else the inventory's pixel-friendly downscales. */
function FittedArt({ item, w, h }: { item: ItemInstance; w: number; h: number }) {
  // assets v2 (ADR 0036): the slot shows the pack's picture when it has one; the doll keeps the forge's art, which
  // its hands are posed for. `art` renders this again when the set is switched or the atlas arrives.
  const art = useIconsVersion();
  const src = itemIconIsV2(item.baseId, item.relicId)
    ? itemIcon(item.baseId, { rarity: item.rarity, ...(item.relicId ? { relicId: item.relicId } : {}) })
    : equipmentIcon(item.baseId, item.rarity, item.relicId);
  const up = src.width * 2 <= w && src.height * 2 <= h ? 2 : 1;
  const scale = up > 1 ? up : fitScale(src.width, src.height, w, h);
  const ref = useRef<HTMLCanvasElement>(null);
  const cw = Math.max(1, Math.round(src.width * scale));
  const ch = Math.max(1, Math.round(src.height * scale));
  useLayoutEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, cw, ch);
    g.drawImage(src, 0, 0, cw, ch);
  }, [src, cw, ch, art]);
  return <canvas ref={ref} class="eq-art" width={cw} height={ch} style={{ width: `${cw}px`, height: `${ch}px` }} />;
}

function slotTip(v: SlotView, hero: Hero) {
  const warn = [v.state === 'unusable' || v.state === 'lost' || v.state === 'makeshift' ? v.reason : undefined, v.unmet.length ? `No longer meets ${v.unmet.join(', ')}.` : undefined].filter(Boolean).join(' ');
  if (v.item) return <ItemTooltip itemId={v.item.id} compare={false} caption={`${SLOT_NAMES[v.slot]}${v.state === 'unusable' ? ' · unusable' : v.state === 'makeshift' ? ' · makeshift grip' : ''}`} {...(warn ? { warning: warn } : {})} />;
  const main = hero.inventory.equipment.mainHand;
  return (
    <div class="inv-tip inv-tip--small eq-tip" data-testid="eq-slot-tip">
      <div class="eq-tip__text">{v.reason ?? (v.slot === 'pouch' ? 'The secure pouch: it survives death.' : 'Nothing worn here.')}</div>
      {v.state === 'blocked' && main && <div class="ds-dim">{baseOf(main).name} fills both hands.</div>}
    </div>
  );
}

function DollSlot({ v, hero, focused, onFocusSlot }: { v: SlotView; hero: Hero; focused: boolean; onFocusSlot: (s: EquipSlot) => void }) {
  const [x, y, w, h] = DOLL_BOXES[v.slot];
  const main = hero.inventory.equipment.mainHand;
  const frame = v.frame === 'relic' ? 'unique' : v.frame;
  const label = v.item ? itemName(v.item) : 'empty';
  // the tooltip hangs beside the doll (anchored on its right edge) so the figure and the frames stay in view
  const show = (el: HTMLElement, touch?: { x: number; y: number }): void => {
    const anchor = el.closest('.eq-doll')?.querySelector('.eq-doll__tip-anchor') ?? el;
    showTooltip(anchor, slotTip(v, hero), v.item ? undefined : SLOT_NAMES[v.slot], el, { ...(v.item ? { rarity: v.item.rarity } : {}), ...(touch ? { touch } : {}) });
  };
  return (
    <button
      type="button"
      class={`eq-slot eq-slot--${v.state} eq-frame--${frame} ${focused ? 'eq-slot--focus' : ''} ${v.item && isBroken(v.item) ? 'eq-slot--broken' : ''}`}
      style={{ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }}
      tabIndex={focused ? 0 : -1}
      data-slot={v.slot}
      data-testid={`eq-slot-${v.slot}`}
      data-state={v.state}
      data-frame={frame}
      data-item={v.item?.id}
      aria-label={`${SLOT_NAMES[v.slot]}: ${label}${v.reason && v.state !== 'full' && v.state !== 'empty' ? `. ${v.reason}` : ''}`}
      onFocus={(e) => {
        onFocusSlot(v.slot);
        // a tap focuses the slot too: its tip is the tap's (below), not the focus's
        if (!focusFromTouch()) show(e.currentTarget);
      }}
      onBlur={(e) => !touchTipOf(e.currentTarget) && hideTooltip(e.currentTarget)}
      {...tipHandlers(show)}
      onClick={() => onFocusSlot(v.slot)}
    >
      {v.item ? (
        <FittedArt item={v.item} w={w - 6} h={h - 6} />
      ) : v.state === 'blocked' && main ? (
        <span class="eq-slot__ghost">
          <FittedArt item={main} w={w - 6} h={h - 6} />
        </span>
      ) : (
        <span class="eq-slot__name">{v.slot === 'mainHand' ? 'Main' : v.slot === 'offHand' ? 'Off' : v.slot === 'medallion' ? 'Med' : v.slot === 'ring1' || v.slot === 'ring2' ? 'Ring' : SLOT_NAMES[v.slot]}</span>
      )}
      {(v.state === 'unusable' || v.state === 'lost') && <span class="eq-slot__cross" aria-hidden="true" />}
      {v.state === 'blocked' && <span class="eq-slot__lock" aria-hidden="true" />}
      {v.unmet.length > 0 && <span class="eq-slot__unmet" aria-hidden="true">!</span>}
      {v.item?.coating && <span class="eq-slot__oil" aria-hidden="true" />}
      {v.item && <WearPip item={v.item} testid={`eq-wear-${v.slot}`} />}
    </button>
  );
}

function Doll({ m, hero }: { m: EquipmentModel; hero: Hero }) {
  const [focus, setFocus] = useState<EquipSlot>('mainHand');
  const root = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent): void => {
    const dir = KEY_DIR[e.key];
    if (dir) {
      e.preventDefault();
      const next = neighbourSlot(focus, dir);
      setFocus(next);
      root.current?.querySelector<HTMLButtonElement>(`[data-slot="${next}"]`)?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next = (e.key === 'Home' ? SLOT_ORDER[0] : SLOT_ORDER[SLOT_ORDER.length - 1]) as EquipSlot;
      setFocus(next);
      root.current?.querySelector<HTMLButtonElement>(`[data-slot="${next}"]`)?.focus();
    } else if (e.key === 'Enter' && e.target instanceof HTMLElement && e.target.dataset['slot']) {
      e.preventDefault();
      hideTooltip();
      void navigate('character', { tab: 'gear' });
    }
  };
  useLayoutEffect(() => () => hideTooltip(), []);
  const dd = hero.body.deathsDoor;
  return (
    <div ref={root} class="eq-doll" style={{ width: `${DOLL_PANEL_W}px`, height: `${DOLL_PANEL_H}px` }} data-testid="eq-doll" role="group" aria-label="Equipment doll. Arrow keys move between slots." onKeyDown={onKeyDown}>
      <DollFigure hero={hero} maxHp={m.computed.stats.maxHp} x={DOLL_FIGURE.x} y={DOLL_FIGURE.y} />
      <div class="eq-doll__plaque" style={{ left: `${DOLL_FIGURE.x + 14}px`, top: `${DOLL_FIGURE.y + DOLL_FIGURE.plaqueY}px`, width: `${DOLL_FIGURE.w - 28}px` }}>
        {dd ? "Death's Door" : m.relics.length ? `${m.relics.length} relic${m.relics.length === 1 ? '' : 's'} borne` : `Armour ${Math.round(m.computed.stats.armor)}`}
      </div>
      {m.slots.map((v) => (
        <DollSlot key={v.slot} v={v} hero={hero} focused={focus === v.slot} onFocusSlot={setFocus} />
      ))}
      <span class="eq-doll__tip-anchor" aria-hidden="true" />
      <div class="eq-doll__help">{inputKind.value === 'touch' ? 'Tap a slot: what it holds' : 'Arrows: slots · Enter: Gear'}</div>
    </div>
  );
}

function Section({ title, extra, testid, children }: { title: string; extra?: string; testid?: string; children: ComponentChildren }) {
  return (
    <section class="eq-sect" data-testid={testid}>
      <div class="eq-sect__title">
        <span>{title}</span>
        {extra && <span class="eq-sect__extra">{extra}</span>}
      </div>
      {children}
    </section>
  );
}

function Hands({ m }: { m: EquipmentModel }) {
  return (
    <Section title="In hand" testid="eq-hands">
      {m.hands.length === 0 && <div class="eq-line ds-dim">Bare hands.</div>}
      {m.hands.map((h) => (
        <div key={h.slot} class={`eq-hand ${h.usable ? '' : 'eq-hand--unusable'}`} data-testid={`eq-hand-${h.slot}`} data-usable={String(h.usable)}>
          <div class="eq-hand__name">
            <span class="eq-hand__slot">{h.slot === 'mainHand' ? 'R' : 'L'}</span>
            {h.name}
          </div>
          <div class="eq-line ds-dim">{h.line}</div>
          {h.reason && <div class="eq-line eq-bad">{h.reason}</div>}
          {h.makeshift && <div class="eq-line ds-dim">{h.makeshift}</div>}
          {h.enchants.map((e) => (
            <div key={e} class={`eq-line ${e.startsWith('Empty') ? 'ds-dim' : 'eq-enchant'}`}>
              {e}
            </div>
          ))}
        </div>
      ))}
    </Section>
  );
}

function BodyState({ m }: { m: EquipmentModel }) {
  return (
    <Section title="The flesh" testid="eq-body">
      {m.body.length === 0 && <div class="eq-line ds-dim">Whole in body. Nothing hinders the gear.</div>}
      {m.body.map((b) => (
        <div key={b.id} class={`eq-line eq-body--${b.tone}`} data-testid={`eq-body-${b.id}`}>
          {b.text}
        </div>
      ))}
    </Section>
  );
}

function Light({ m }: { m: EquipmentModel }) {
  const l = m.light;
  return (
    <Section title="Light" extra={l.bonus ? `+${l.bonus}` : undefined} testid="eq-light">
      <div class="eq-line" data-where={l.where}>
        {l.item ? `${itemName(l.item)}, ${l.where === 'held' ? 'held in hand' : 'hung on the belt'}.` : <span class="eq-bad">No light carried: only the torch of the expedition.</span>}
      </div>
    </Section>
  );
}

function Boons({ m }: { m: EquipmentModel }) {
  return (
    <Section title="Boons & curses" testid="eq-boons">
      {m.boons.length === 0 && <div class="eq-line ds-dim">No blessing, no curse.</div>}
      {m.boons.map((b) => (
        <div key={b.id} class={`eq-boon eq-boon--${b.positive ? 'good' : 'bad'}`} data-testid={`eq-boon-${b.id}`}>
          <div class="eq-boon__name">{b.name}</div>
          {b.lines.map((l) => (
            <div key={l} class="eq-line">
              {l}
            </div>
          ))}
          {b.left && <div class="eq-line ds-dim">{b.left}</div>}
        </div>
      ))}
    </Section>
  );
}

function Bonds({ m }: { m: EquipmentModel }) {
  const { tags, active, sets } = m.bonds;
  return (
    <Section title="Bonds" testid="eq-bonds">
      {tags.length > 0 && <div class="eq-line eq-tags">{tags.join(' · ')}</div>}
      {sets.map((s) => (
        <div key={s.name} class="eq-line eq-set">{`${s.name} ${s.count}/${s.of}`}</div>
      ))}
      {active.map((a) => (
        <div key={a} class="eq-line eq-enchant">
          {a}
        </div>
      ))}
      {!tags.length && !sets.length && <div class="eq-line ds-dim">No tag or set binds the gear yet.</div>}
    </Section>
  );
}

function Summary({ m }: { m: EquipmentModel }) {
  return (
    <Section title="Sum of it" testid="eq-summary">
      <div class="eq-stats">
        {m.summary.map((s) => (
          <div key={s.key} class="eq-stat" data-testid={`eq-summary-${s.key}`} data-value={s.value}>
            <span class="eq-stat__label">{s.label}</span>
            <span class="eq-stat__value">{formatStatValue(s.key, s.value)}</span>
            <span class={`eq-stat__gear ${s.fromGear < 0 ? 'eq-bad' : ''}`}>{s.fromGear ? signed(s.key, s.fromGear) : ''}</span>
          </div>
        ))}
      </div>
      <div class="eq-line ds-dim eq-stats__note">Right column: flat part from gear.</div>
    </Section>
  );
}

export function EquipmentTab() {
  const h = heroSignal.value;
  const r = runSignal.value;
  const c = combatSignal.value;
  if (!h) return <div class="ds-char-empty">No hero.</div>;
  const m = equipmentModel(h, r, c);
  return (
    <div class="eq-tab" data-testid="character-equipment">
      <Doll m={m} hero={h} />
      <div class="eq-col ds-scroll">
        <Hands m={m} />
        <BodyState m={m} />
        <Light m={m} />
        <Boons m={m} />
      </div>
      <div class="eq-col ds-scroll">
        <Summary m={m} />
        <Bonds m={m} />
      </div>
    </div>
  );
}
