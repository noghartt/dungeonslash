/**
 * Words of the expedition screens: room types, light bands, hunger, death causes, item / wound / trauma names.
 * Pure (no DOM); every rule number comes from the sim or the data (LIGHT_BAND_MIN, LIGHT_DECAY_PER_ROOM, …).
 */
import { getAfflictionDef, getTraumaDef, getVirtueDef, getWoundDef } from '../../data/body';
import { getDungeon } from '../../data/dungeons';
import { getEnemy } from '../../data/enemies';
import { DEATH_FEE_BANK_SHARE_PCT, DEBT_CAP, DEBT_PRICE_PCT, DEBT_REPAY_SHARE_PCT, LIGHT_BAND_MIN, LIGHT_BANDS } from '../../data/ids';
import type { AfflictionId, CreatureId, DungeonId, ItemBaseId, LightBand, RoomType, StatusId, TraumaId, VirtueId, WoundId } from '../../data/ids';
import { getItemBase } from '../../data/items';
import { getStatusDef } from '../../data/skills';
import { PART_LABELS } from '../../sim/body';
import { ATTRIBUTE_LABELS, STAT_LABELS } from '../../sim/stats';
import type { DeathCause } from '../../sim/types';

/** Look a name up, falling back to the id made readable (content may lag behind ids). */
function named(get: () => { name: string }, id: string): string {
  try {
    return get().name;
  } catch {
    return readable(id);
  }
}

/** `bone_warden` → "Bone warden". */
export function readable(id: string): string {
  const s = id.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const itemName = (id: ItemBaseId): string => named(() => getItemBase(id), id);
export const woundName = (id: WoundId): string => named(() => getWoundDef(id), id);
export const traumaName = (id: TraumaId): string => named(() => getTraumaDef(id), id);
export const afflictionName = (id: AfflictionId): string => named(() => getAfflictionDef(id), id);
export const virtueName = (id: VirtueId): string => named(() => getVirtueDef(id), id);
export const statusName = (id: StatusId): string => named(() => getStatusDef(id), id);
export const creatureName = (id: CreatureId | string): string => named(() => getEnemy(id as CreatureId), id);
export const dungeonName = (id: DungeonId): string => named(() => getDungeon(id), id);
export const partName = (id: string): string => (PART_LABELS as Record<string, string>)[id] ?? readable(id);

export interface RoomTypeInfo {
  name: string;
  /** One line for the map tooltip and legend. */
  blurb: string;
}

export const ROOM_TYPES: Record<RoomType, RoomTypeInfo> = {
  combat: { name: 'Fight', blurb: 'Something waits in the dark. Steel decides.' },
  elite: { name: 'Elite', blurb: 'A champion of the dead. A hard fight, richer spoils.' },
  treasure: { name: 'Treasure', blurb: 'A chest. Locked, trapped, or hungry.' },
  curio: { name: 'Curio', blurb: 'Something to search. Risk for reward.' },
  trap: { name: 'Trap', blurb: 'A trap. Sharp eyes may spot it first.' },
  shrine: { name: 'Shrine', blurb: 'Pray, bleed, or desecrate.' },
  rest: { name: 'Rest', blurb: 'A cold hearth. A ration buys rest.' },
  merchant: { name: 'Peddler', blurb: 'A wandering peddler. Carried coin only.' },
  event: { name: 'Event', blurb: 'Something strange. Choose carefully.' },
  exit: { name: 'Way out', blurb: 'A rope ladder to the surface: extraction.' },
  boss: { name: 'Boss', blurb: 'The master of this level. No way past but through.' },
};

export const roomTypeName = (t: RoomType): string => ROOM_TYPES[t].name;

export const BAND_NAMES: Record<LightBand, string> = {
  radiant: 'Radiant',
  dim: 'Dim',
  shadowy: 'Shadowy',
  dark: 'Dark',
  pitch_black: 'Pitch black',
};

/** The bands from bright to black with the meter value where each starts (for ticks on the meter). */
export const BAND_STEPS: { band: LightBand; min: number }[] = LIGHT_BANDS.map((band) => ({ band, min: LIGHT_BAND_MIN[band] }));

/** What a band does, from the sim's own table (stress per room, ambush odds, extra foes, enemy levels). */
export interface BandEffects {
  roomStress: number;
  ambush: number;
  extraEnemy: number;
  enemyLevels: number;
}

/** Lines describing a band for a tooltip. */
export function bandLines(band: LightBand, fx: BandEffects | null): string[] {
  const out: string[] = [];
  if (!fx) return out;
  out.push(fx.roomStress > 0 ? `+${fx.roomStress} stress each room` : 'No stress from the dark');
  out.push(`Ambush ${fx.ambush}% (before Perception)`);
  if (fx.extraEnemy > 0) out.push(`${Math.round(fx.extraEnemy * 100)}% chance of one more foe`);
  if (fx.enemyLevels > 0) out.push(`Foes +${fx.enemyLevels} level${fx.enemyLevels > 1 ? 's' : ''}`);
  if (band === 'dark' || band === 'pitch_black') out.push('Better loot in the dark');
  else if (band === 'shadowy') out.push('Loot a little better');
  return out;
}

export const DEATH_CAUSES: Record<DeathCause, string> = {
  damage: 'Cut down',
  deathblow: "Struck down at Death's Door",
  decapitated: 'Beheaded',
  bleed: 'Bled out',
  blight: 'Rotted by blight',
  burn: 'Burned alive',
  heartAttack: 'The heart gave out',
  executed: 'Executed',
  starvation: 'Starved in the dark',
  trap: 'Taken by a trap',
  event: 'Claimed by the dark',
  expired: 'Faded away',
};

/** "Cut down by the Bone Warden". */
export function deathLine(cause: DeathCause | undefined, killer: string | undefined): string {
  const head = cause ? DEATH_CAUSES[cause] : 'Dead';
  if (!killer) return head;
  // the summary carries a display name; an id (no capital, underscores) is looked up
  const name = /^[a-z_]+$/.test(killer) ? creatureName(killer) : killer;
  return `${head} by ${/^(the|a|an) /i.test(name) ? name : `the ${name}`}`;
}

export const EXTRACTION_METHODS: Record<'boss' | 'exit' | 'return_bell', string> = {
  boss: 'Returned over the corpse of the master',
  exit: 'Climbed the rope ladder to the surface',
  return_bell: 'Rang the return bell; the Gravedigger came',
};

/** "meal due in 3 rooms" / "a meal is due" / "starving". */
export function hungerText(roomsSinceMeal: number, nextMealAt: number, starving: boolean): string {
  if (starving) return 'Starving';
  const left = nextMealAt - roomsSinceMeal;
  if (left <= 1) return 'Meal next room';
  return `Meal in ${left} rooms`;
}

/** "3 rooms" / "1 room". */
export const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;

const ATTR_RE = /\b(STR|AGI|VIT|INT|WIL|PER|LCK)\b/g;

/**
 * The sim's hints and check lines use rule shorthand ("PER+LCK (+searchPower) check", "Needs STR 14"); say it in
 * words: "Perception + Luck + Search Power check", "Needs Strength 14".
 */
export function humanizeHint(hint: string): string {
  return hint
    .replace(/\s*\(\+([a-zA-Z]+)\)/g, (_m, key: string) => ` + ${(STAT_LABELS as Record<string, string>)[key] ?? readable(key)}`)
    .replace(/\b(STR|AGI|VIT|INT|WIL|PER|LCK)(\+|\/)(?=[A-Z])/g, (_m, a: string, op: string) => `${a} ${op === '/' ? 'or' : '+'} `)
    .replace(ATTR_RE, (a) => (ATTRIBUTE_LABELS as Record<string, string>)[a] ?? a);
}

/** "Perception + Luck" for a check's attributes. */
export function checkName(attributes: readonly string[], mode?: 'sum' | 'best'): string {
  return attributes.map((a) => (ATTRIBUTE_LABELS as Record<string, string>)[a] ?? a).join(mode === 'best' ? ' or ' : ' + ');
}

/** Wounds that are really timed conditions (they wear off by themselves): listed apart from wounds (ruling R3). */
export const CONDITION_WOUNDS: readonly string[] = ['deathsDoorRecovery'];

/** Split a summary's wound list into lasting wounds and passing conditions (plus the summary's own `conditions`). */
export function splitScars(wounds: readonly string[], conditions?: readonly string[]): { wounds: string[]; conditions: string[] } {
  const w = wounds.filter((x) => !CONDITION_WOUNDS.includes(x));
  const c = [...wounds.filter((x) => CONDITION_WOUNDS.includes(x)), ...(conditions ?? [])];
  return { wounds: w, conditions: [...new Set(c)] };
}

/** A condition's name (a timed wound id, or a status id). */
export function conditionName(id: string): string {
  try {
    return woundName(id as WoundId);
  } catch {
    return statusName(id as StatusId);
  }
}

/** A share in words: 50 → "half", 25 → "a quarter", else "40%". */
export function shareWords(pct: number): string {
  return pct === 50 ? 'half' : pct === 25 ? 'a quarter' : pct === 75 ? 'three quarters' : pct === 100 ? 'all' : `${pct}%`;
}

/** The Gravedigger's receipt on the death screen (R7), or null when he billed nothing and nothing is owed. */
export function deathFeeText(last: { deathFee?: number; feePaid?: number; debtAdded?: number; debt?: number }): { bill: string; owed: string | null } | null {
  const fee = last.deathFee ?? 0;
  const paid = last.feePaid ?? 0;
  const added = last.debtAdded ?? 0;
  const debt = last.debt ?? 0;
  if (fee <= 0 && debt <= 0) return null;
  let bill: string;
  if (fee > 0) {
    bill = `The Gravedigger bills ${fee} gold for the patching and takes at most ${shareWords(DEATH_FEE_BANK_SHARE_PCT)} of what the Vault holds: ${paid} paid`;
    bill += added > 0 ? `, ${added} owed.` : '.';
  } else {
    // the slate is full: the cap wrote this patching off, the debt stands
    bill = `The Gravedigger patches you up for nothing more: your debt is already at the most he lets you owe (${DEBT_CAP}).`;
  }
  const owed =
    debt > 0
      ? `Debt ${debt} (never more than ${DEBT_CAP}): ${shareWords(DEBT_REPAY_SHARE_PCT)} of every later income repays it, village prices +${DEBT_PRICE_PCT}% until it is paid.`
      : null;
  return { bill, owed };
}

/** What went to the debt from an extraction's income (R7): exact, never promising a share that was not taken. */
export function repaymentText(last: { debtRepaid?: number; debt?: number }): string | null {
  const repaid = last.debtRepaid ?? 0;
  if (repaid <= 0) return null;
  const debt = last.debt ?? 0;
  return debt > 0
    ? `${repaid} repaid (${shareWords(DEBT_REPAY_SHARE_PCT)} of what came home) · ${debt} still owed`
    : `${repaid} repaid · debt cleared`;
}
