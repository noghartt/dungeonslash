/**
 * The paper doll and the hero's small places: `<EquipmentDoll>` (14 slots + prosthetic sockets), `<ScrollSlots>`,
 * `<BeltSlots>`, `<Pockets>`. Slots are drop targets (`data-drop="equip" | "scroll"`); what may go where is the
 * sim's answer (`canPlace`), shown as a glow on the slots that would take the carried item.
 *
 * Test ids: `equip-slot-<slot>`, `scroll-slot-<i>`, `belt-slot-<i>`, `pocket-slot-<i>`, `prosthetic-<socket>`.
 */
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { hero as heroSignal, run as runSignal } from '../../app/store';
import { PROSTHETIC_SOCKETS } from '../../data/ids';
import type { EquipSlot, ProstheticSocket } from '../../data/ids';
import { usableHands } from '../../sim/body';
import { carriedItems } from '../../sim/inventory';
import { baseOf, itemName } from '../../sim/items';
import { computeStats, scrollSlotsFromInt, statBreakdown } from '../../sim/stats';
import type { Hero, ItemInstance } from '../../sim/types';
import { hideTooltip, showTooltip } from '../base';
import { drag } from './drag';
import { GridView } from './grid-view';
import { ItemArt, ItemTile, fitScale } from './item-tile';
import { CELL } from './icon-source';
import { SLOT_LABELS, SOCKET_LABELS } from './labels';
import { useInventoryLayer } from './layer';
import { silhouette } from './silhouettes';
import type { SilhouetteId } from './silhouettes';

/** Blit a cached canvas at 1:1 (or `scale`) into the DOM. */
export function Blit({ source, scale = 1, class: cls }: { source: HTMLCanvasElement; scale?: number; class?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = Math.round(source.width * scale);
  const h = Math.round(source.height * scale);
  useLayoutEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, w, h);
    g.drawImage(source, 0, 0, w, h);
  }, [source, w, h]);
  return <canvas ref={ref} class={`inv-art ${cls ?? ''}`} width={w} height={h} style={{ width: `${w}px`, height: `${h}px` }} />;
}

/** Slot boxes of the doll (view px): x, y, w, h. */
const DOLL: Record<EquipSlot, [number, number, number, number]> = {
  backpack: [0, 0, 38, 40],
  head: [42, 0, 42, 40],
  neck: [88, 0, 18, 18],
  medallion: [108, 0, 18, 18],
  ring1: [88, 22, 18, 18],
  ring2: [108, 22, 18, 18],
  mainHand: [0, 46, 38, 84],
  chest: [42, 46, 42, 56],
  offHand: [88, 46, 38, 84],
  belt: [42, 106, 42, 24],
  hands: [0, 136, 38, 40],
  legs: [42, 136, 42, 44],
  pouch: [88, 136, 38, 40],
  feet: [42, 186, 42, 34],
};
export const DOLL_W = 126;
export const DOLL_H = 248;

function hint(el: Element, title: string, text: string): void {
  showTooltip(el, <div class="inv-tip inv-tip--small">{text}</div>, title, el);
}

interface SlotProps {
  hero: Hero;
  slot: EquipSlot;
  box: [number, number, number, number];
}

function EquipSlotView({ hero, slot, box }: SlotProps) {
  const [x, y, w, h] = box;
  const eq = hero.inventory.equipment;
  const item = eq[slot];
  const d = drag.value;
  const hands = usableHands(hero.body);
  const main = eq.mainHand;
  const twoHander = !!main && baseOf(main).weapon?.hands === 2;
  const blocked = slot === 'offHand' && twoHander && !item;
  const unusable = (slot === 'mainHand' && (!hands.mainHand || (twoHander && !hands.twoHanded))) || (slot === 'offHand' && !hands.offHand);
  const over = d?.target?.kind === 'equip' && d.target.slot === slot ? d.check : null;
  const canTake = d ? d.slotsOk[slot] : undefined;
  const classes = [
    'inv-slot',
    `inv-slot--${slot}`,
    item ? 'inv-slot--full' : 'inv-slot--empty',
    blocked ? 'inv-slot--blocked' : '',
    unusable ? 'inv-slot--unusable' : '',
    canTake === true ? 'inv-slot--can' : '',
    canTake === false ? 'inv-slot--cannot' : '',
    over ? (over.ok ? 'inv-slot--over-ok' : 'inv-slot--over-bad') : '',
  ]
    .filter(Boolean)
    .join(' ');
  let body: ComponentChildren;
  if (item) {
    body = <ItemTile item={item} slot w={w - 4} h={h - 4} />;
  } else if (blocked && main) {
    const s = baseOf(main).size;
    body = (
      <div class="inv-slot__ghost">
        <ItemArt item={main} scale={fitScale(s.w * CELL, s.h * CELL, w - 4, h - 4)} />
        <Blit source={silhouette('lock', '#5c0c14', '#a11b1f')} class="inv-slot__lock" />
      </div>
    );
  } else {
    const sil: SilhouetteId = slot;
    body = <Blit source={silhouette(sil)} scale={w >= 30 && h >= 30 ? 2 : 1} class="inv-slot__sil" />;
  }
  const title = SLOT_LABELS[slot];
  const note = blocked
    ? 'Held by the two-handed weapon.'
    : unusable
      ? slot === 'mainHand'
        ? 'The right arm cannot hold this.'
        : 'The left arm is useless.'
      : slot === 'pouch'
        ? 'Survives death. Never leaves its slot.'
        : 'Empty.';
  return (
    <div
      class={classes}
      style={{ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }}
      data-drop="equip"
      data-slot={slot}
      data-testid={`equip-slot-${slot}`}
      data-item={item?.id}
      data-state={blocked ? 'blocked' : unusable ? 'unusable' : item ? 'full' : 'empty'}
      onPointerEnter={(e) => {
        if (!item && !d) hint(e.currentTarget, title, note);
      }}
      onPointerLeave={(e) => hideTooltip(e.currentTarget)}
    >
      {body}
      {unusable && <span class="inv-slot__cross" />}
      {!item && <span class="inv-slot__label">{slot === 'mainHand' ? 'Main' : slot === 'offHand' ? 'Off' : slot === 'medallion' ? 'Med' : title.split(' ')[0]}</span>}
    </div>
  );
}

const SOCKET_SIL: Record<ProstheticSocket, SilhouetteId> = { armL: 'arm', armR: 'arm', legL: 'leg', legR: 'leg', eyeL: 'eye', eyeR: 'eye' };

function socketState(hero: Hero, socket: ProstheticSocket): { state: 'ok' | 'hurt' | 'lost' | 'fitted'; text: string } {
  const fitted = hero.body.prosthetics[socket];
  if (fitted) return { state: 'fitted', text: `Fitted: ${fitted.replace(/_/g, ' ')}.` };
  if (socket === 'eyeL' || socket === 'eyeR') {
    const e = hero.body.eyes[socket];
    if (e === 'lost') return { state: 'lost', text: 'Lost. The Surgeon can set a glass or eldritch eye.' };
    if (e === 'injured') return { state: 'hurt', text: 'Injured.' };
    return { state: 'ok', text: 'Intact. No prosthetic needed.' };
  }
  const c = hero.body.parts[socket].condition;
  if (c === 'severed') return { state: 'lost', text: 'Severed. The Surgeon can fit a prosthetic.' };
  if (c === 'mangled') return { state: 'hurt', text: 'Mangled: unusable until treated.' };
  return { state: 'ok', text: 'Whole. No prosthetic needed.' };
}

/** Master palette: stone[4]/[5], rust[5]/gold[4], blood[3]/[5], stone[7]/[9]. */
const SOCKET_FILL = { ok: ['#272432', '#353141'], hurt: ['#875531', '#cf7a1c'], lost: ['#5c0c14', '#a11b1f'], fitted: ['#5a5462', '#8f8892'] } as const;

export function ProstheticSockets({ hero }: { hero: Hero }) {
  const carried = carriedItems(hero);
  return (
    <div class="inv-sockets" data-testid="prosthetic-sockets">
      {PROSTHETIC_SOCKETS.map((socket) => {
        const st = socketState(hero, socket);
        const [fill, light] = SOCKET_FILL[st.state];
        // an open socket and a prosthetic for it in the bags: the Surgeon can fit it now
        const fits = st.state === 'lost' ? carried.find((i) => baseOf(i).prosthetic?.sockets.includes(socket)) : undefined;
        const text = fits ? `${st.text} You carry a ${itemName(fits)} that fits.` : st.text;
        return (
          <div
            key={socket}
            class={`inv-socket inv-socket--${st.state} ${fits ? 'inv-socket--ready' : ''}`}
            data-testid={`prosthetic-${socket}`}
            data-state={st.state}
            data-ready={fits ? 'true' : undefined}
            onPointerEnter={(e) => hint(e.currentTarget, SOCKET_LABELS[socket], text)}
            onPointerLeave={(e) => hideTooltip(e.currentTarget)}
          >
            <Blit source={silhouette(SOCKET_SIL[socket], fill, light)} />
          </div>
        );
      })}
    </div>
  );
}

export interface EquipmentDollProps {
  /** Hide the prosthetic sockets row. */
  noSockets?: boolean;
  class?: string;
}

/** All 14 equipment slots as a paper doll, plus the prosthetic sockets. */
export function EquipmentDoll({ noSockets = false, class: cls }: EquipmentDollProps) {
  const layer = useInventoryLayer();
  const h = heroSignal.value;
  if (!h) return layer;
  return (
    <div class={`inv-doll ${cls ?? ''}`} style={{ width: `${DOLL_W}px`, height: `${noSockets ? 222 : DOLL_H}px` }} data-testid="equipment-doll">
      <div class="inv-doll__figure" />
      {(Object.keys(DOLL) as EquipSlot[]).map((slot) => (
        <EquipSlotView key={slot} hero={h} slot={slot} box={DOLL[slot]} />
      ))}
      {!noSockets && <ProstheticSockets hero={h} />}
      {layer}
    </div>
  );
}

/**
 * Why prepared scroll slots are sealed right now: slots at an index ≥ the hero's `scrollSlots` stat keep their
 * scroll but cannot cast it (coordinator rule #476). Names what lowers the stat (wounds, curses, an expired boon).
 */
export function sealInfo(hero: Hero, ctx: Parameters<typeof computeStats>[1]): { slots: number; reason: string } {
  const computed = computeStats(hero, ctx);
  const slots = Math.max(0, Math.floor(computed.stats.scrollSlots));
  // what lowers the stat: negative scrollSlots parts, and whatever lowers Intellect when getting that Intellect
  // back would cross a slot threshold (sim/stats `scrollSlotsFromInt`), whatever the sign of the INT-derived part
  const lowering: string[] = [];
  for (const m of statBreakdown(computed, 'scrollSlots')) {
    if (m.value < 0 && !(m.source.kind === 'attribute' && m.source.id === 'INT')) lowering.push(m.source.label ?? m.source.id);
  }
  const intDown = statBreakdown(computed, 'INT').filter((x) => x.kind === 'flat' && x.value < 0);
  const lostInt = -intDown.reduce((sum, x) => sum + x.value, 0);
  const int = computed.attributes.INT;
  if (lostInt > 0 && scrollSlotsFromInt(int + lostInt) > scrollSlotsFromInt(int)) {
    for (const x of intDown) lowering.push(`${x.source.label ?? x.source.id} ${x.value} INT`);
  }
  const unique = [...new Set(lowering)];
  const why = unique.length ? unique.join(', ') : `Intellect ${computed.attributes.INT}`;
  return { slots, reason: `Sealed: only ${slots} scroll slot${slots === 1 ? '' : 's'} now (${why}). The scroll stays but cannot be cast; unprepare it, or it unseals when the stat recovers.` };
}

/** The prepared scroll slots (GDD §6): only scrolls and tomes; village or Rest room only (the sim says so). */
export function ScrollSlots({ class: cls }: { class?: string }) {
  const layer = useInventoryLayer();
  const h = heroSignal.value;
  const r = runSignal.value;
  if (!h) return layer;
  const d = drag.value;
  const scrolls = h.inventory.scrolls;
  const isSpell = d ? ['scroll', 'tome'].includes(baseOf(d.item).kind) : false;
  if (!scrolls.length) return <div class="inv-none">No scroll slots (Intellect){layer}</div>;
  const seal = sealInfo(h, r ? { light: r.light, buffs: r.buffs } : {});
  return (
    <div class={`inv-scrolls ${cls ?? ''}`} data-testid="scroll-slots" data-stat={seal.slots}>
      {scrolls.map((it: ItemInstance | null, i) => {
        const sealed = i >= seal.slots;
        const over = d?.target?.kind === 'scroll' && d.target.index === i ? d.check : null;
        const classes = [
          'inv-slot',
          'inv-slot--scroll',
          it ? 'inv-slot--full' : 'inv-slot--empty',
          sealed ? 'inv-slot--sealed' : '',
          isSpell && !sealed ? 'inv-slot--can' : '',
          over ? (over.ok ? 'inv-slot--over-ok' : 'inv-slot--over-bad') : '',
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <div
            key={i}
            class={classes}
            data-drop="scroll"
            data-index={i}
            data-testid={`scroll-slot-${i}`}
            data-item={it?.id}
            data-state={sealed ? 'sealed' : it ? 'full' : 'empty'}
            onPointerEnter={(e) => {
              if (d) return;
              if (!it) hint(e.currentTarget, `Scroll slot ${i + 1}`, sealed ? seal.reason : 'Drop a scroll or tome here to prepare it (village or a Rest room).');
            }}
            onPointerLeave={(e) => hideTooltip(e.currentTarget)}
          >
            {it ? <ItemTile item={it} slot w={26} h={26} {...(sealed ? { tip: { warning: seal.reason } } : {})} /> : <Blit source={silhouette('scroll')} class="inv-slot__sil" />}
            {sealed && <Blit source={silhouette('lock', '#5c0c14', '#a11b1f')} class="inv-slot__seal" />}
          </div>
        );
      })}
      {layer}
    </div>
  );
}

/** The belt's quick slots (the only things usable in a fight). */
export function BeltSlots({ class: cls }: { class?: string }) {
  const h = heroSignal.value;
  const belt = h?.inventory.equipment.belt;
  if (!belt?.contents) return <div class={`inv-none ${cls ?? ''}`}>No belt: nothing at hand in a fight</div>;
  return <GridView gridId={belt.contents.id} testid="belt" {...(cls ? { class: cls } : {})} />;
}

/** The four pockets (1×1 only). */
export function Pockets({ class: cls }: { class?: string }) {
  return <GridView gridId="pockets" testid="pocket" {...(cls ? { class: cls } : {})} />;
}

/** Display name of what is in a slot (for labels). */
export function slotItemName(hero: Hero, slot: EquipSlot): string | null {
  const it = hero.inventory.equipment[slot];
  return it ? itemName(it) : null;
}
