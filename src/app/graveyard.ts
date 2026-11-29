/**
 * The Graveyard (permadeath, ADR 0028): the record of the Fallen and the tombstones of buried hunts, kept in their own
 * storage key (`ds.graveyard`) so they outlive every save.
 *
 * A permadeath hunt whose hero died is BURIED the moment the death is committed (`createPermadeathGuard().bury`,
 * called by bootstrap.ts on every commit and before every save): its entry and its tombstone (the hunt's `huntId`)
 * are written FIRST, then `ds.save` is erased — but only if the stored save is that same hunt (another tab may have
 * started a new one meanwhile). Every later write of a permadeath state checks the tombstones (`maySave`), so a second
 * tab still holding the living hunt can never write it back; the `storage` event tells that tab to leave it.
 */
import { signal } from '@preact/signals';
import { defaultStorage } from '../core/save';
import type { KeyValueStorage } from '../core/save';
import { isDungeonId, isOriginId } from '../data/ids';
import { fallenRecord, isFallen, isPermadeath } from '../sim/run/permadeath';
import type { DeathCause, FallenHero, GameState } from '../sim/types';
import { GAME_SAVE_KEY } from './store';

export const GRAVEYARD_KEY = 'ds.graveyard';
/** Entries kept, newest first; older ones are forgotten (the record stays small). */
export const GRAVEYARD_MAX = 50;
/** Tombstones kept (hunt ids only: a few bytes each). */
export const TOMBSTONES_MAX = 500;
const GRAVEYARD_VERSION = 1;

/** The Fallen, newest first (bootstrap loads it; burials add to it). */
export const graveyard = signal<FallenHero[]>([]);

const DEATH_CAUSES = {
  damage: true,
  deathblow: true,
  decapitated: true,
  bleed: true,
  blight: true,
  burn: true,
  heartAttack: true,
  executed: true,
  starvation: true,
  trap: true,
  event: true,
  expired: true,
} as const satisfies Record<DeathCause, true>;
const isDeathCause = (v: unknown): v is DeathCause => typeof v === 'string' && Object.hasOwn(DEATH_CAUSES, v);

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** A well-formed entry (anything else in the stored list is dropped, never trusted; an unknown `cause` is). */
export function isFallenHero(v: unknown): v is FallenHero {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e['id'] === 'string' &&
    typeof e['name'] === 'string' &&
    typeof e['origin'] === 'string' &&
    isOriginId(e['origin']) &&
    typeof e['dungeon'] === 'string' &&
    isDungeonId(e['dungeon']) &&
    isCount(e['level']) &&
    isCount(e['depth']) &&
    isCount(e['expeditions']) &&
    isCount(e['kills']) &&
    (e['killer'] === undefined || typeof e['killer'] === 'string') &&
    (e['date'] === undefined || typeof e['date'] === 'string')
  );
}

/** A stored entry as shown: an unknown cause is dropped (the epitaph then says "Dead"), never shown raw. */
function cleanEntry(e: FallenHero): FallenHero {
  if (e.cause === undefined || isDeathCause(e.cause)) return e;
  const { cause: _drop, ...rest } = e;
  return rest;
}

export interface Graveyard {
  /** The Fallen, newest first: what is stored plus what could not be written yet. */
  load(): FallenHero[];
  /** Add an entry and its tombstone (same id: replaced, not duplicated); returns the new list. */
  record(entry: FallenHero): FallenHero[];
  /** Is the hunt with this id buried (here or in another tab)? */
  isBuried(huntId: string): boolean;
  /** Retry writing what a refused write left in memory; true when nothing is pending any more. */
  flush(): boolean;
}

interface Stored {
  fallen: FallenHero[];
  buried: string[];
}

export function createGraveyard(storage: KeyValueStorage = defaultStorage()): Graveyard {
  // what a refused write (quota, private mode) could not keep yet: merged into every read, retried on every write
  let pendingFallen: FallenHero[] = [];
  let pendingBuried: string[] = [];

  const read = (): Stored => {
    try {
      const text = storage.getItem(GRAVEYARD_KEY);
      if (!text) return { fallen: [], buried: [] };
      const data = JSON.parse(text) as { fallen?: unknown; buried?: unknown };
      const fallen = Array.isArray(data?.fallen) ? data.fallen.filter(isFallenHero).map(cleanEntry) : [];
      const buried = Array.isArray(data?.buried) ? data.buried.filter((x): x is string => typeof x === 'string') : [];
      return { fallen, buried };
    } catch {
      return { fallen: [], buried: [] };
    }
  };
  const merged = (): Stored => {
    const stored = read();
    const ids = new Set(pendingFallen.map((e) => e.id));
    const fallen = [...pendingFallen, ...stored.fallen.filter((e) => !ids.has(e.id))].slice(0, GRAVEYARD_MAX);
    // every entry's id is a tombstone too (a list written before tombstones existed, or one cut by the cap)
    const buried = [...new Set([...pendingBuried, ...stored.buried, ...fallen.map((e) => e.id)])].slice(0, TOMBSTONES_MAX);
    return { fallen, buried };
  };

  const write = (): Stored => {
    const next = merged();
    try {
      storage.setItem(GRAVEYARD_KEY, JSON.stringify({ version: GRAVEYARD_VERSION, fallen: next.fallen, buried: next.buried }));
      pendingFallen = [];
      pendingBuried = [];
    } catch {
      // kept in memory: this session still shows it and refuses to save the hunt; the next write retries
    }
    return next;
  };

  return {
    load: () => merged().fallen,
    record(entry) {
      pendingFallen = [entry, ...pendingFallen.filter((e) => e.id !== entry.id)];
      pendingBuried = [entry.id, ...pendingBuried.filter((x) => x !== entry.id)];
      return write().fallen;
    },
    isBuried: (huntId) => merged().buried.includes(huntId),
    flush() {
      if (pendingFallen.length || pendingBuried.length) write();
      return !pendingFallen.length && !pendingBuried.length;
    },
  };
}

export interface PermadeathGuard {
  /**
   * If `state` is a fallen hunt: its save slot is REPLACED by a tombstone (only if the slot holds that hunt, nothing,
   * or an older tombstone), then the Graveyard entry + tombstone are written (a refused write is retried on every
   * later call). True when the state is fallen (the caller must not save it).
   */
  bury(state: GameState): boolean;
  /** May `state` be written to the save? Not a fallen hunt, not a hunt buried here, in the slot or by another tab. */
  maySave(state: GameState): boolean;
  /** `state` is a living permadeath hunt that another tab has buried: this tab must leave it. */
  buriedElsewhere(state: GameState): boolean;
}

export interface GuardDeps {
  graves: Graveyard;
  /** The storage holding the save slot (`GAME_SAVE_KEY`): the same one the save manager writes. */
  storage: KeyValueStorage;
  /** YYYY-MM-DD of the burial. */
  today: () => string;
}

/** The game's save slot (store.ts `GAME_SAVE_KEY`). */
export const SAVE_SLOT_KEY = GAME_SAVE_KEY;

/** What the save slot holds, read raw (a tombstone is not a save envelope: the save manager would quarantine it). */
export type SaveSlot = { kind: 'empty' } | { kind: 'tombstone'; huntId: string } | { kind: 'save'; huntId?: string; seed?: number } | { kind: 'unreadable' };

export function readSaveSlot(storage: KeyValueStorage): SaveSlot {
  let text: string | null;
  try {
    text = storage.getItem(SAVE_SLOT_KEY);
  } catch {
    return { kind: 'unreadable' };
  }
  if (text === null) return { kind: 'empty' };
  try {
    const raw = JSON.parse(text) as { buried?: unknown; data?: { huntId?: unknown; seed?: unknown } };
    if (typeof raw?.buried === 'string') return { kind: 'tombstone', huntId: raw.buried };
    const data = raw?.data;
    if (typeof data !== 'object' || data === null) return { kind: 'unreadable' };
    return { kind: 'save', ...(typeof data.huntId === 'string' ? { huntId: data.huntId } : {}), ...(typeof data.seed === 'number' ? { seed: data.seed } : {}) };
  } catch {
    return { kind: 'unreadable' };
  }
}

/** The save-slot tombstone of a buried hunt: `{ buried: huntId }`, smaller than any save it replaces. */
export const slotTombstone = (huntId: string): string => JSON.stringify({ buried: huntId });

/** Does the slot hold a save of the same hunt as `state`? (By `huntId`; a hunt made without one by its seed.) */
function sameHunt(slot: SaveSlot, state: GameState): boolean {
  if (slot.kind !== 'save') return false;
  if (state.huntId) return slot.huntId === state.huntId;
  return slot.huntId === undefined && slot.seed === state.seed;
}

export function createPermadeathGuard({ graves, storage, today }: GuardDeps): PermadeathGuard {
  const slotBuries = (id: string): boolean => {
    const slot = readSaveSlot(storage);
    return slot.kind === 'tombstone' && slot.huntId === id;
  };
  const buriedHunt = (state: GameState): boolean => isPermadeath(state) && !!state.huntId && (slotBuries(state.huntId) || graves.isBuried(state.huntId));
  return {
    bury(state) {
      const rec = fallenRecord(state);
      if (!rec) return false;
      // 1. the save slot becomes the tombstone FIRST: it replaces a larger value, so it fits even when storage is full,
      //    and from now on no tab may write this hunt (maySave reads the slot). Another hunt's real save is left alone.
      const slot = readSaveSlot(storage);
      const mine = slot.kind === 'empty' || (slot.kind === 'tombstone' && slot.huntId !== rec.id) || sameHunt(slot, state);
      if (mine) {
        try {
          storage.setItem(SAVE_SLOT_KEY, slotTombstone(rec.id));
        } catch {
          try {
            storage.removeItem(SAVE_SLOT_KEY);
          } catch {
            // nothing more can be done; the Graveyard tombstone below still guards the hunt
          }
        }
      }
      // 2. the Graveyard entry and its tombstone (once; a write refused earlier is retried now that the slot is small)
      if (!graves.load().some((e) => e.id === rec.id)) graves.record({ ...rec, date: today() });
      else graves.flush();
      graveyard.value = graves.load();
      return true;
    },
    maySave: (state) => !isFallen(state) && !buriedHunt(state),
    buriedElsewhere: (state) => !isFallen(state) && buriedHunt(state),
  };
}

/** Today in the player's calendar, YYYY-MM-DD. */
export function localDate(now = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** A new hunt id: random, unique across tabs and seeds. */
export function newHuntId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  return `h-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}
