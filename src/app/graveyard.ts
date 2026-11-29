/**
 * The Graveyard (permadeath, ADR 0028): the record of the Fallen, kept in its own storage key (`ds.graveyard`) so it
 * outlives every save. A permadeath hunt whose hero died is BURIED the moment the death is committed: its entry is
 * written here and the saved game is erased, before any autosave, page-hide save or reload could keep it
 * (`buryIfFallen`, called by bootstrap.ts on every commit and before every save).
 */
import { signal } from '@preact/signals';
import { defaultStorage } from '../core/save';
import type { KeyValueStorage } from '../core/save';
import { isDungeonId, isOriginId } from '../data/ids';
import { fallenRecord } from '../sim/run/permadeath';
import type { FallenHero, GameState } from '../sim/types';

export const GRAVEYARD_KEY = 'ds.graveyard';
/** Entries kept, newest first; older ones are forgotten (the record stays small). */
export const GRAVEYARD_MAX = 50;
const GRAVEYARD_VERSION = 1;

/** The Fallen, newest first (bootstrap loads it; `buryIfFallen` adds to it). */
export const graveyard = signal<FallenHero[]>([]);

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** A well-formed entry (anything else in the stored list is dropped, never trusted). */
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
    (e['cause'] === undefined || typeof e['cause'] === 'string') &&
    (e['killer'] === undefined || typeof e['killer'] === 'string') &&
    (e['date'] === undefined || typeof e['date'] === 'string')
  );
}

export interface Graveyard {
  /** The stored Fallen, newest first; empty when nothing (readable) is stored. */
  load(): FallenHero[];
  /** Add an entry (an entry with the same id is replaced, not duplicated); returns the new list. */
  record(entry: FallenHero): FallenHero[];
}

export function createGraveyard(storage: KeyValueStorage = defaultStorage()): Graveyard {
  const load = (): FallenHero[] => {
    try {
      const text = storage.getItem(GRAVEYARD_KEY);
      if (!text) return [];
      const data = JSON.parse(text) as { fallen?: unknown };
      return Array.isArray(data?.fallen) ? data.fallen.filter(isFallenHero).slice(0, GRAVEYARD_MAX) : [];
    } catch {
      return [];
    }
  };
  return {
    load,
    record(entry) {
      const list = [entry, ...load().filter((e) => e.id !== entry.id)].slice(0, GRAVEYARD_MAX);
      try {
        storage.setItem(GRAVEYARD_KEY, JSON.stringify({ version: GRAVEYARD_VERSION, fallen: list }));
      } catch {
        // storage refused (quota, private mode): the session still shows it
      }
      return list;
    },
  };
}

export interface BuryDeps {
  graves: Graveyard;
  /** Erase the saved game. */
  clearSave: () => void;
  /** YYYY-MM-DD of the burial. */
  today: () => string;
}

/**
 * If `state` is a fallen permadeath hunt: write its Graveyard entry (once per death: same id, same entry, the first
 * date kept), erase the save and update `graveyard`. Returns true when the state is fallen (the caller must then
 * not save it).
 */
export function buryIfFallen(state: GameState, deps: BuryDeps): boolean {
  const rec = fallenRecord(state);
  if (!rec) return false;
  deps.clearSave();
  const known = deps.graves.load().find((e) => e.id === rec.id);
  graveyard.value = known ? deps.graves.load() : deps.graves.record({ ...rec, date: deps.today() });
  return true;
}

/** Today in the player's calendar, YYYY-MM-DD. */
export function localDate(now = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
