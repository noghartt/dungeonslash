/**
 * ui/inventory — the grid inventory UI (GDD §7, ADR 0005). Owner: ui-inventory.
 *
 * Embed these anywhere; the first one on screen mounts the inventory layer (drag ghost, context menu, container
 * windows, split picker, refusal notes, keyboard assist) by itself. Every rule comes from sim/inventory
 * (`canPlace` while dragging, `moveItem` & co. on drop through `game.act`); nothing is decided here.
 *
 *   <GridView gridId="stash" rows={11} />          any grid: stash, pockets, loot, a container's `item:<id>`
 *   <EquipmentDoll />                              14 slots + prosthetic sockets
 *   <ScrollSlots /> <BeltSlots /> <Pockets />
 *   <InventoryPanel />                             doll + pockets + belt + backpack + pouch + scrolls
 *   <LootPanel gridId="loot" />                    loot pile with "Take all"
 *   <ContainerModal itemId={id} />                 a container's grid in a floating window (or `openContainer(id)`)
 *   <ItemTooltip item={…} | itemId={…} />          the full item description (Shift compares)
 *   registerDropZone('sell', {...})                a custom drop target (`data-drop="zone" data-zone="sell"`)
 *
 * Test ids: `<prefix>-cell-<x>-<y>` / `<prefix>-slot-<i>` (prefixes stash, pocket, belt, backpack, pouch, loot,
 * container-<id>), `inv-item-<id>` (+ `data-base`, `data-stack`), `equip-slot-<slot>`, `scroll-slot-<i>`,
 * `prosthetic-<socket>`, `inv-menu-<action>`, `inv-split-*`, `inv-discard-*`, `container-<id>[-close]`.
 */
import './inventory.css';

export { GridView, gridPrefix } from './grid-view';
export type { GridViewProps } from './grid-view';
export { EquipmentDoll, ScrollSlots, BeltSlots, Pockets, ProstheticSockets, Blit } from './equipment';
export type { EquipmentDollProps } from './equipment';
export { InventoryPanel, LootPanel, Well, itemLabel } from './panel';
export type { InventoryPanelProps, LootPanelProps } from './panel';
export { ContainerModal } from './containers';
export type { ContainerModalProps } from './containers';
export { openContainer, closeContainer, openContainers } from './containers-state';
export { ItemTooltip } from './tooltip';
export type { ItemTooltipProps } from './tooltip';
export { ItemTile, ItemArt, fitScale } from './item-tile';
export type { ItemTileProps, ItemArtProps } from './item-tile';
export { drag, beginDrag, cancelDrag, registerDropZone } from './drag';
export type { DragSource, DropTarget, DropCheck, DropZone, DragState } from './drag';
export { InventoryLayer, useInventoryLayer } from './layer';
export { inv, perform, ask } from './actions';
export { flash } from './feedback';
export { reasonText, SLOT_LABELS, KIND_LABELS } from './labels';
export { CELL } from './icon-source';
