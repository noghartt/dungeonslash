/**
 * One-shot contextual hints (ADR 0035): small, dismissable, no spotlight, shown once each the first time their
 * situation comes up (never in a fight, never during a tour). `anchors`: test ids to sit beside, the first one on
 * screen wins; with none on screen the hint sits at the top of the view.
 */
import type { HintId } from '../../app/tutorial';
import { isBroken, isWorn } from '../../sim/items/durability';
import { isDungeonUnlocked } from '../../sim/run';
import type { TourCtx } from './tours';

export interface HintDef {
  id: HintId;
  title: string;
  text: string;
  anchors: string[];
  when: (ctx: TourCtx) => boolean;
}

/** Hints wait for a calm screen: no fight, no death or loading screen. */
const CALM: ReadonlySet<string> = new Set(['village', 'dungeon_select', 'level_map', 'room', 'character', 'shop', 'stash', 'tree']);

export const HINTS: HintDef[] = [
  {
    id: 'level_up',
    title: 'A level gained',
    text: 'One point for the passive {t:tree|tree}. Spend it on a node next to one you hold.',
    anchors: ['nav-tree', 'hud-tree', 'character-open-tree'],
    when: ({ state }) => !!state.hero && state.hero.level > 1 && state.hero.skillPoints > 0,
  },
  {
    id: 'wound',
    title: 'A wound to tend',
    text: 'Treat it between rooms with a splint or antiseptic from your bag, or pay the Surgeon in Gravenhold. Left alone, a wound festers into infection.',
    anchors: ['village-hero-wounds', 'hud-hero', 'character-tab-body'],
    when: ({ state }) => !!state.hero?.body.wounds.some((w) => !w.treated && w.type !== 'deathsDoorRecovery'),
  },
  {
    id: 'affliction',
    title: 'The mind gave way',
    text: 'An affliction: your hunter may refuse orders or act on his own. Bring {t:stress|stress} down at a rest or the Chapel of Ash.',
    anchors: ['village-hero-affliction', 'hud-hero', 'character-tab-body'],
    when: ({ state }) => !!state.hero?.mind.affliction,
  },
  {
    id: 'worn_gear',
    title: 'Worn gear',
    text: 'Below a quarter of its {t:durability|durability} a piece fights at −10 %; broken, it gives nothing. Iron & Ichor repairs it; a repair kit patches it in the field.',
    anchors: ['nav-character', 'hud-equipment', 'character-tab-equipment'],
    when: ({ state }) => Object.values(state.hero?.inventory.equipment ?? {}).some((item) => isWorn(item) || isBroken(item)),
  },
  {
    id: 'hireling',
    title: 'Hands for hire',
    text: 'Fighters wait at the Gate. A {t:company|company} hits harder together, but each takes a fee, a wage every march and a ration at every meal.',
    anchors: ['dungeon_select-open-company'],
    when: ({ screen, state }) => screen === 'dungeon_select' && state.meta.expeditions >= 1,
  },
  {
    id: 'flea_market',
    title: 'The flea market',
    text: 'On the {t:flea_market|flea board} you list what lies in your Vault at your own price; the crowd buys while you are away. Ask too much and the fee bites.',
    anchors: ['shop-tab-flea'],
    when: ({ screen, params }) => screen === 'shop' && params['building'] === 'market',
  },
  {
    id: 'abbey',
    title: 'The Drowned Abbey',
    text: 'A third dungeon has opened beneath the tide. It is the hardest: its creatures drown you, and its rooms flood.',
    anchors: ['dungeon_select-card-drowned_abbey', 'village-building-gate'],
    when: ({ screen, state }) => (screen === 'village' || screen === 'dungeon_select') && isDungeonUnlocked(state, 'drowned_abbey'),
  },
  {
    id: 'room_choice',
    title: 'A choice',
    text: 'Each option says what it risks; your attributes decide how it goes. Read before you reach in.',
    anchors: ['room-prompt'],
    when: ({ screen, state }) => screen === 'room' && (state.run?.room?.prompt?.choices.length ?? 0) > 1,
  },
];

/** The first hint whose moment has come and that was not shown yet. */
export function dueHint(ctx: TourCtx, seen: (id: HintId) => boolean): HintDef | null {
  if (!CALM.has(ctx.screen)) return null;
  for (const h of HINTS) if (!seen(h.id) && h.when(ctx)) return h;
  return null;
}
