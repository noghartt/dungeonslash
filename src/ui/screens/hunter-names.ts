/**
 * Names for a new hunter from the die on the New Hunt window (ADR 0033: a pad cannot type). Cosmetic UI only — the
 * roll is not part of the seeded game, so it may use any random source; tests pass their own.
 */
export const HUNTER_NAMES = [
  'Aldric', 'Bertrand', 'Cyneburg', 'Dunstan', 'Edda', 'Falk', 'Godric', 'Hilde', 'Isolde', 'Jory', 'Kester', 'Leofric',
  'Maud', 'Nell', 'Osric', 'Perrin', 'Quill', 'Rowena', 'Sigrun', 'Tobias', 'Ulric', 'Vesna', 'Wystan', 'Ysolde',
] as const;

/** A name other than `previous` (a die that lands on the same face still changes something). */
export function randomName(previous: string, roll: () => number = Math.random): string {
  const pool = HUNTER_NAMES.filter((n) => n !== previous.trim());
  return pool[Math.min(pool.length - 1, Math.floor(roll() * pool.length))] as string;
}
