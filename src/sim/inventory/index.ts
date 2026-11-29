/**
 * sim/inventory — grid placement, rotation, stacking, nested containers, equipment rules, stash (ADR 0005).
 * Owner: sim-items. Rules: docs/systems/items.md.
 *
 * Three levels:
 *  - GRID level (grid.ts): functions on one `Grid` (queries are pure, actions mutate the grid). They know placement
 *    rules (bounds, overlap, filter, container nesting, stash-only) but nothing about where the grid is.
 *  - HERO level (hero.ts): helpers over everything a hero carries. Used by other sim areas (combat consumes belt
 *    items, the run eats rations); they do not check access.
 *  - STATE level (state.ts): functions on `GameState` that find PLAYER-OWNED items (hero, stash, room loot,
 *    containers) and move them between places. They enforce access (`canAccess`: no stash in a run, nothing during
 *    a fight) and never see shop stock — trade is `buy` / `sell` in sim/village. The drag-and-drop UI uses
 *    `canPlace` for feedback and `moveItem` to commit.
 */
export {
  createGrid,
  acceptsItem,
  occupancy,
  canPlaceInGrid,
  placeInGrid,
  removeFromGrid,
  findSpace,
  autoPlace,
  rotateInGrid,
  placementCells,
  stackRoom,
} from './grid';
export {
  heroGrids,
  carriedItems,
  countItems,
  consumeItems,
  canEquip,
  stow,
  stowTargets,
  syncScrollSlots,
  scrollSlotsFor,
  isScrollSlotSealed,
  loseCarried,
  itemsInGrid,
  nestedGrids,
  stackRoomFor,
} from './hero';
export {
  findGrid,
  findItem,
  canAccess,
  canPlace,
  moveItem,
  equip,
  unequip,
  rotate,
  splitStack,
  quickMove,
  discard,
  prepareScroll,
  unprepareScroll,
  sortGrid,
  placeInStash,
} from './state';
export type { SortKey } from './state';
