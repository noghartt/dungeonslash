/**
 * The guided tours as data (ADR 0035). A step is anchored to `data-testid`s (the spotlight is their union; a
 * trailing `*` takes every element whose test id starts with the rest) or to the whole screen (no anchor). An info
 * step names the screen it is shown on (`route`): the tour goes there when the step begins. A task step waits for
 * the player to DO the thing (`task.done`, read from the route and the state), with a "Show me" that does it for
 * them. Words: gothic, but plain first; one to four sentences; glossary terms marked `{t:id|label}` (text.tsx).
 */
import { game, navigate } from '../../app/game';
import type { RouteParams } from '../../app/router';
import type { TourId } from '../../app/tutorial';
import { gameStore } from '../../app/store';
import type { ScreenId } from '../../data/ids';
import { availableMoves } from '../../sim/dungeon';
import { canPlace, moveItem } from '../../sim/inventory';
import type { GameState, InstanceId, ItemTarget } from '../../sim/types';

/** What a task looks at. */
export interface TourCtx {
  screen: ScreenId;
  params: RouteParams;
  state: GameState;
}

export interface TourStep {
  id: string;
  title: string;
  text: string;
  anchor?: string[];
  route?: { screen: ScreenId; params?: RouteParams };
  task?: {
    done: (ctx: TourCtx) => boolean;
    /** Do it for the player (they see the result and the tour goes on). */
    showMe: () => void;
  };
}

export interface TourDef {
  id: TourId;
  /** Name in Settings → Tutorial and on the offer. */
  name: string;
  /** Where the tour begins by itself (when not seen yet). */
  startsOn: (ctx: TourCtx) => boolean;
  steps: TourStep[];
}

const pouchOf = (s: GameState) => s.hero?.inventory.equipment.pouch ?? null;

/** Show me: the first carried item that fits goes into the secure pouch. */
function moveSomethingToPouch(): void {
  const state = gameStore.get();
  const pouch = pouchOf(state);
  const eq = state.hero?.inventory.equipment;
  if (!pouch?.contents || !eq) return;
  const candidates: InstanceId[] = [
    ...(eq.backpack?.contents?.items.map((p) => p.item.id) ?? []),
    ...state.hero!.inventory.pockets.items.map((p) => p.item.id),
    ...(eq.belt?.contents?.items.map((p) => p.item.id) ?? []),
  ];
  const gridId = `item:${pouch.id}` as const;
  for (const id of candidates) {
    for (let y = 0; y < pouch.contents.h; y++) {
      for (let x = 0; x < pouch.contents.w; x++) {
        const target: ItemTarget = { kind: 'grid', gridId, x, y };
        if (!canPlace(structuredClone(state), id, target).ok) continue;
        game.act((s) => moveItem(s, id, target), 'tutorialShowMe');
        return;
      }
    }
  }
}

const FIRST_STEPS: TourDef = {
  id: 'first_steps',
  name: 'First steps',
  startsOn: ({ screen, state }) => screen === 'village' && !!state.hero && !state.run,
  steps: [
    {
      id: 'welcome',
      title: 'Gravenhold',
      text: 'The last lit village above the dungeons. Here you prepare; through the Gate you descend; with luck, you come back up with what you found.',
      route: { screen: 'village' },
    },
    {
      id: 'buildings',
      title: 'The buildings',
      text: 'Every door serves you. The Pale Market buys and sells, Iron & Ichor forges and repairs, the Apothecary sells medicine, the Chapel eases {t:stress|stress}, the Surgeon mends the body and the Vault keeps your stash.',
      anchor: ['village-dock'],
      route: { screen: 'village' },
    },
    {
      id: 'hero',
      title: 'Your hunter',
      text: 'Health, {t:stress|stress} and {t:xp|experience} at a glance, with the wounds and traumas you carry home. Your {t:company|company} of hirelings shows here too.',
      anchor: ['village-hero-panel'],
      route: { screen: 'village' },
    },
    {
      id: 'gate',
      title: "The Gravedigger's Gate",
      text: 'Expeditions begin here: choose a dungeon, check your loadout, hire a {t:company|company}. Do not go yet.',
      anchor: ['village-building-gate', 'village-hotspot-gate'],
      route: { screen: 'village' },
    },
    {
      id: 'open-sheet',
      title: 'Open your sheet',
      text: 'Press Hero to open your hunter: equipment, gear, body and mind, tactics.',
      anchor: ['nav-character'],
      task: {
        done: ({ screen }) => screen === 'character',
        showMe: () => navigate('character', { tab: 'equipment' }),
      },
    },
    {
      id: 'equipment',
      title: 'Equipment',
      text: 'One item per slot. A two-handed weapon fills both hands. Armour guards only the {t:body_parts|body parts} it covers, and gear wears down ({t:durability|durability}).',
      anchor: ['eq-doll'],
      route: { screen: 'character', params: { tab: 'equipment' } },
    },
    {
      id: 'grid',
      title: 'The grid',
      text: 'Everything you carry takes cells. Drag to move or equip; R turns an item while you hold it (on a phone: long-press for its menu). Greed fills the bag fast.',
      anchor: ['inventory-panel'],
      route: { screen: 'character', params: { tab: 'gear' } },
    },
    {
      id: 'belt',
      title: 'The belt',
      text: 'The {t:belt|belt} is the only place you can reach in a fight. A bandage in the bag is no use while you bleed.',
      anchor: ['belt-grid'],
      route: { screen: 'character', params: { tab: 'gear' } },
    },
    {
      id: 'pouch',
      title: 'The secure pouch',
      text: 'Pockets hold four small things. The pouch is different: what lies in it survives your death. Everything else you carry is lost.',
      anchor: ['pouch-well', 'pocket-grid'],
      route: { screen: 'character', params: { tab: 'gear' } },
    },
    {
      id: 'drag-pouch',
      title: 'Try it',
      text: 'Drag something from your satchel into the secure pouch.',
      anchor: ['backpack-well', 'pouch-well'],
      route: { screen: 'character', params: { tab: 'gear' } },
      task: {
        done: ({ state }) => (pouchOf(state)?.contents?.items.length ?? 0) > 0,
        showMe: moveSomethingToPouch,
      },
    },
    {
      id: 'attributes',
      title: 'Attributes',
      text: 'Seven attributes: {t:attr_str|STR}, {t:attr_agi|AGI}, {t:attr_vit|VIT}, {t:attr_int|INT}, {t:attr_wil|WIL}, {t:attr_per|PER}, {t:attr_lck|LCK}. They grow from the tree and your gear, never by hand. Hover any line to see what it drives.',
      anchor: ['sheet-stat-STR', 'sheet-stat-LCK'],
      route: { screen: 'character', params: { tab: 'sheet' } },
    },
    {
      id: 'stats',
      title: 'Stats',
      text: 'What the attributes and gear add up to: damage, {t:stat_dodge|dodge}, armour, resistances, how well you search. You will learn them by losing.',
      anchor: ['sheet-group-offence', 'sheet-group-exploration'],
      route: { screen: 'character', params: { tab: 'sheet' } },
    },
    {
      id: 'open-tree',
      title: 'The passive tree',
      text: 'Press Tree to see where your hunter can grow.',
      anchor: ['character-open-tree'],
      route: { screen: 'character', params: { tab: 'sheet' } },
      task: {
        done: ({ screen }) => screen === 'tree',
        showMe: () => navigate('tree'),
      },
    },
    {
      id: 'tree',
      title: 'One point a level',
      text: 'Each level gives one point for the {t:tree|tree}. A node can be taken only next to one you hold. {t:keystone|Keystones} change the rules themselves.',
      anchor: ['tree-points'],
      route: { screen: 'tree' },
    },
    {
      id: 'tactics',
      title: 'Tactics',
      text: 'You never click attack. Your hunter fights by these {t:tactics|rules}, top to bottom: the first that fits is done. Edit and reorder them here.',
      anchor: ['tactics-rule-0', 'tactics-rule-1'],
      route: { screen: 'character', params: { tab: 'tactics' } },
    },
    {
      id: 'done',
      title: 'Go down when ready',
      text: 'That is enough to begin. Buy what you lack, then take the Gate. Settings → Tutorial replays this tour.',
      route: { screen: 'village' },
    },
  ],
};

const INTO_DARK: TourDef = {
  id: 'into_dark',
  name: 'Into the dark',
  startsOn: ({ screen, state }) => screen === 'level_map' && state.run?.status === 'map',
  steps: [
    {
      id: 'map',
      title: 'The level',
      text: 'Rooms in rows, left to right. You walk one room a row, only along the paths. The boss waits at the far end; fog hides what you have not seen.',
      anchor: ['map-chart'],
      route: { screen: 'level_map' },
    },
    {
      id: 'legend',
      title: 'What waits',
      text: 'Fights and elites, curios, treasure, traps, shrines, rests, peddlers, events, a rare way out. Curios, shrines and events ask you to choose; an attribute check decides.',
      anchor: ['map-legend'],
      route: { screen: 'level_map' },
    },
    {
      id: 'light',
      title: 'Light',
      text: 'Your {t:light|light} burns down with every room. Darker means more {t:stress|stress}, more ambushes, stronger foes and richer loot. A torch bundle on your belt refuels it.',
      anchor: ['hud-light', 'hud-torches'],
      route: { screen: 'level_map' },
    },
    {
      id: 'hunger',
      title: 'Hunger',
      text: '{t:hunger|Hunger}: every few rooms you eat a ration. With none, health and nerve suffer. A rest room needs a ration too.',
      anchor: ['hud-rations', 'hud-hunger'],
      route: { screen: 'level_map' },
    },
    {
      id: 'extraction',
      title: 'Getting out',
      text: '{t:extraction|Extraction}: kill the boss, find a way-out room, or ring a Return Bell. Only then is your loot yours.',
      anchor: ['map-return-bell-wrap'],
      route: { screen: 'level_map' },
    },
    {
      id: 'death',
      title: 'If you fall',
      text: 'Everything you carry is lost but the secure pouch. The Gravedigger drags you home and bills you: a {t:death_debt|death debt}. In a {t:permadeath|permadeath} hunt the dead stay dead.',
      route: { screen: 'level_map' },
    },
    {
      id: 'go',
      title: 'Choose a room',
      text: 'Pick your first room: on the map, or from the ways listed here.',
      anchor: ['map-path'],
      task: {
        done: ({ state }) => !!state.run?.room,
        showMe: () => {
          const r = gameStore.get().run;
          const first = r ? availableMoves(r.map, r.position)[0] : undefined;
          if (first) game.moveTo(first);
        },
      },
    },
  ],
};

const FIRST_BLOOD: TourDef = {
  id: 'first_blood',
  name: 'First blood',
  startsOn: ({ screen, state }) => screen === 'battle' && !!state.run?.room?.combat,
  steps: [
    {
      id: 'auto',
      title: 'You do not swing',
      text: 'The fight plays itself: your hunter acts by your {t:tactics|tactics}. You watch, and step in with the few commands below. The fight waits while this tour talks.',
      route: { screen: 'battle' },
    },
    {
      id: 'order',
      title: 'Turn order',
      text: 'Everyone fills a gauge by speed ({t:atb|ATB}); the fullest acts next. This strip shows who comes.',
      anchor: ['battle-order'],
      route: { screen: 'battle' },
    },
    {
      id: 'enemies',
      title: 'Your foes',
      text: 'Each plate shows health, wounded parts and statuses; the small icon is their intent, what they mean to do next. They stand in {t:ranks|ranks}, front to back.',
      anchor: ['battle-enemy-*'],
      route: { screen: 'battle' },
    },
    {
      id: 'body',
      title: 'Your body',
      text: 'Every blow lands on one of your {t:body_parts|body parts}. A ruined arm drops what it holds; head or torso at zero is {t:deaths_door|Death’s Door}.',
      anchor: ['battle-hero-body', 'battle-hero'],
      route: { screen: 'battle' },
    },
    {
      id: 'belt',
      title: 'Belt and scrolls',
      text: 'Tap a {t:belt|belt} item (or press its number) to use it on your next turn. Prepared scrolls sit below.',
      anchor: ['battle-kit'],
      route: { screen: 'battle' },
    },
    {
      id: 'controls',
      title: 'Speed, pause, flee',
      text: 'Slow the fight, speed it up, pause it. Flee is an {t:attr_agi|Agility} roll to slip past the room; a failed try costs a turn and nerve.',
      anchor: ['battle-controls'],
      route: { screen: 'battle' },
    },
    {
      id: 'stress',
      title: 'Stress',
      text: '{t:stress|Stress} climbs with crits, horrors and the dark. At 100 the mind is tested: a virtue, or an affliction.',
      anchor: ['battle-hero-stress'],
      route: { screen: 'battle' },
    },
    {
      id: 'log',
      title: 'The log',
      text: 'What happened, blow by blow. Done: the fight goes on.',
      anchor: ['battle-log'],
      route: { screen: 'battle' },
    },
  ],
};

export const TOURS: Record<TourId, TourDef> = { first_steps: FIRST_STEPS, into_dark: INTO_DARK, first_blood: FIRST_BLOOD };
