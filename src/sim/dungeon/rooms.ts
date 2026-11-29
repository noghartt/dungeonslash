/**
 * Room generation and prompts (GDD §9.3). Every room is a `RoomPrompt` of `RoomChoice`s the UI renders
 * generically; resolution lives in sim/run (`resolveRoom`).
 */
import { createRng, hashSeed } from '../../core/rng';
import { clamp } from '../../core/math';
import { NEGATIVE_TRAUMAS, type ItemBaseId } from '../../data/ids';
import { bossForDepth } from '../../data/dungeons';
import { countItems } from '../inventory';
import { stockShop } from '../village';
import type {
  ChoiceRequirement,
  ChoiceRisk,
  Effect,
  EventOutcomeDef,
  ComputedStats,
  EventChoiceDef,
  EventDef,
  GameState,
  RoomChoice,
  RoomDetail,
  RoomId,
  RoomPrompt,
  RoomState,
  RunState,
  StatCheck,
} from '../types';
import { getNode } from './level';
import { ambushChance, rollEncounter, surpriseChance } from './encounter';
import { lightBand } from './light';
import { checkChance, effectiveLight, heroStats } from './checks';
import { findAnyEvent, lookupEvent, pickEvent } from './events';
import { FLAG_NEEDS } from '../../data/events';
import { findItemBase } from '../../data/items';
import { getWoundDef } from '../../data/body';
import { bossOf, creatureName } from './enemy-data';
import { canChangeFormation, partyMembers } from '../party';

/** The built-in choice of a detected trap: back to the previous node (ruling R2). */
export const TRAP_BACK = 'back';

/** Choice ids starting with `_` are triggered by the run, never shown. */
export const isInternalChoice = (id: string): boolean => id.startsWith('_');

/** Trap detection check on entering a trap room: PER + trapSense against 11 + depth/2, harder in the dark. */
export function trapDetectCheck(run: RunState, light?: number): StatCheck {
  const dark = { radiant: 0, dim: 0, shadowy: 1, dark: 2, pitch_black: 4 }[lightBand(light ?? run.light)];
  return { attributes: ['PER'], stat: 'trapSense', difficulty: 11 + Math.floor(run.depth / 2) + dark };
}

/** Mimic chance of an unlocked chest at a depth (0..1). */
export const mimicChance = (depth: number): number => clamp(0.1 + 0.02 * (depth - 1), 0, 0.25);
/** Locked chance of a chest (0..1). */
export const lockedChance = (depth: number): number => clamp(0.25 + 0.03 * (depth - 1), 0, 0.45);

export function roomSeed(run: RunState, nodeId: RoomId): number {
  return hashSeed(run.seed, 'room', run.dungeon, run.depth, nodeId);
}

export function generateRoom(state: GameState, nodeId: RoomId): RoomState {
  const run = state.run;
  if (!run) throw new Error('generateRoom: no run');
  const node = getNode(run.map, nodeId);
  const seed = roomSeed(run, nodeId);
  const rng = createRng(seed);
  const variant = rng.int(0, 7);
  const pick = (kind: EventDef['kind']): EventDef => {
    const def = pickEvent(kind, run.dungeon, run.depth, rng, run.seenEvents, state.flags);
    if (!def) throw new Error(`no ${kind} event for ${run.dungeon}`);
    return def;
  };
  let detail: RoomDetail;
  let phase: RoomState['phase'] = 'prompt';
  switch (node.type) {
    case 'combat':
    case 'elite':
    case 'boss': {
      const encounter = rollEncounter(run.dungeon, run.depth, node.type, effectiveLight(state), rng.forkState('encounter'));
      let ambush: 'none' | 'heroSurprised' | 'enemySurprised' = 'none';
      if (node.type !== 'boss' && state.hero) {
        const roll = rng.int(0, 99);
        const a = ambushChance(state, node.type);
        if (roll < a) ambush = 'heroSurprised';
        else if (roll < a + surpriseChance(state, node.type)) ambush = 'enemySurprised';
      }
      detail = { type: node.type, encounter, ambush };
      phase = node.type === 'boss' ? 'prompt' : 'combat';
      break;
    }
    case 'treasure': {
      const def = pick('treasure');
      const locked = rng.chance(lockedChance(run.depth));
      const mimic = !locked && rng.chance(mimicChance(run.depth));
      detail = { type: 'treasure', eventId: def.id, locked, mimic, mimicRevealed: false, opened: false };
      break;
    }
    case 'curio': {
      const def = pick('curio');
      detail = { type: 'curio', eventId: def.id, curio: def.curio ?? 'coffin', searched: false };
      break;
    }
    case 'trap': {
      const def = pick('trap');
      let detected = false;
      if (state.hero) {
        const chance = checkChance(heroStats(state), trapDetectCheck(run, effectiveLight(state)));
        detected = rng.int(0, 99) < chance;
      }
      // contract-9 (#830): a trap the hero has detected stays detected — light may worsen the checks, never the knowledge
      if (node.trapDetected) detected = true;
      detail = { type: 'trap', eventId: def.id, detected, sprung: false };
      break;
    }
    case 'shrine':
      detail = { type: 'shrine', eventId: pick('shrine').id, used: null };
      break;
    case 'rest':
      detail = { type: 'rest', eventId: pick('rest').id, rested: false };
      break;
    case 'merchant':
      detail = { type: 'merchant', shop: stockShop('peddler', { rng: rng.forkState('peddler'), ids: state.ids }, { depth: run.depth, expedition: state.meta.expeditions }) };
      break;
    case 'event':
      detail = { type: 'event', eventId: pick('event').id };
      break;
    case 'exit':
      detail = { type: 'exit', eventId: pick('exit').id };
      break;
  }
  const room: RoomState = { nodeId, type: node.type, seed, variant, phase, detail, prompt: null, combat: null, loot: null, log: [], used: [] };
  room.prompt = roomPrompt(state, room);
  return room;
}

// --- prompts ----------------------------------------------------------------------------------------------------

const itemLabel = (id: ItemBaseId): string => findItemBase(id)?.name ?? id.replace(/_/g, ' ');
const article = (name: string): string => (/^[aeiou]/i.test(name) ? `an ${name}` : `a ${name}`);

/**
 * The missing requirement in the player's words (contract-10 `disabledText`): "Needs a Crypt Key", "Needs 30 coin
 * on you", "Needs WIL 13", "Needs the dying hunter's wax-sealed tin" — never "Not here".
 */
export function requirementText(state: GameState, stats: ComputedStats | null, req: ChoiceRequirement | undefined): string | null {
  if (!req) return null;
  const hero = state.hero;
  if (!hero) return 'No hero';
  if (req.item && countItems(hero, req.item) < 1) return `Needs ${article(itemLabel(req.item))}`;
  if (req.gold && countItems(hero, 'gold_coins') < req.gold) return `Needs ${req.gold} coin on you (you carry ${countItems(hero, 'gold_coins')})`;
  if (req.hp) {
    let total = 0;
    for (const p of Object.values(hero.body.parts)) total += p.hp;
    if (total <= req.hp) return `Costs ${req.hp} HP: you have only ${total}`;
  }
  if (req.attributes && stats) {
    const short = Object.entries(req.attributes).filter(([a, min]) => (stats.attributes[a as keyof typeof stats.attributes] ?? 0) < (min ?? 0));
    if (short.length > 0) return `Needs ${short.map(([a, min]) => `${a} ${min} (you have ${stats.attributes[a as keyof typeof stats.attributes] ?? 0})`).join(', ')}`;
  }
  if (req.flag && !state.flags[req.flag]) return FLAG_NEEDS[req.flag] ?? 'Needs something you have not found yet';
  if (req.notFlag && state.flags[req.notFlag]) return 'You have already done this';
  if (req.trauma && !hero.mind.traumas.includes(req.trauma)) return `Only for one marked by ${req.trauma.replace(/([A-Z])/g, ' $1').toLowerCase()}`;
  if (req.origin && hero.origin !== req.origin) return `Only a ${req.origin} knows how`;
  if (req.lightBands && !req.lightBands.includes(lightBand(effectiveLight(state, stats)))) return `Needs more light (${req.lightBands.join(' / ').replace(/_/g, ' ')})`;
  if (req.stressMin !== undefined && hero.mind.stress < req.stressMin) return `Only with stress ${req.stressMin} or more`;
  if (req.stressMax !== undefined && hero.mind.stress > req.stressMax) return `Only with stress ${req.stressMax} or less`;
  return null;
}

/**
 * post-MVP hirelings (ADR 0030): what a rest means for a company, said before the choice — a meal is a ration each,
 * and here the line can be re-ordered. Nothing when the hero marches alone.
 */
export function companyRestNotes(state: GameState): string[] {
  const hero = state.hero;
  const n = partyMembers(state).length;
  if (!hero || n === 0) return [];
  const rations = countItems(hero, 'ration');
  const need = n + 1;
  const food = rations >= need ? `A meal here is a ration each: ${need} of your ${rations}.` : `A meal here is a ration each: ${need} mouths, ${rations} ration${rations === 1 ? '' : 's'} — you eat first, then the line from the front; the rest sleep hungry.`;
  return canChangeFormation(state) ? [food, 'At a rest the line can be re-ordered (Company).'] : [food];
}

const PART_WORDS: Readonly<Record<string, string>> = { head: 'Head', torso: 'Torso', armL: 'Left arm', armR: 'Right arm', legL: 'Left leg', legR: 'Right leg' };
const EYE_WORDS: Readonly<Record<string, string>> = { eyeL: 'Left eye', eyeR: 'Right eye' };

/**
 * #1059: what a rest cannot mend, one line per wound, with what would: "Right leg mangled: a Field Surgery Kit could
 * set it — you carry none." Rest heals HP and nerves, never wounds; mangled limbs stay at 0 until treated.
 */
export function woundNotes(state: GameState): string[] {
  const hero = state.hero;
  if (!hero) return [];
  const out: string[] = [];
  for (const w of hero.body.wounds) {
    if (w.roomsLeft !== undefined) continue; // a passing condition: it fades by itself
    const def = getWoundDef(w.type);
    const socket = w.type === 'eyeLost' ? w.eye : w.part;
    const where = w.type === 'eyeLost' ? `${EYE_WORDS[w.eye ?? ''] ?? 'An eye'} lost` : w.part ? `${PART_WORDS[w.part] ?? w.part} ${def.name.toLowerCase()}` : def.name;
    const kits = def.treatedBy.map((id) => ({ id, name: findItemBase(id)?.name ?? id.replace(/_/g, ' '), have: countItems(hero, id) }));
    const carried = kits.find((k) => k.have > 0);
    // permanent losses: the field only stabilises the stump / socket, a prosthetic fitted by the Surgeon restores it
    if (w.type === 'severed' || w.type === 'eyeLost') {
      if (socket && (hero.body.prosthetics as Partial<Record<string, unknown>>)[socket]) continue; // fitted: resolved
      const fit = w.type === 'eyeLost' ? 'glass_eye' : w.part?.startsWith('leg') ? 'peg_leg' : 'hook_hand';
      const restore = `only ${article(findItemBase(fit)?.name ?? fit)} or better, fitted by the Surgeon, restores it`;
      const what = w.type === 'eyeLost' ? 'the socket' : 'the stump';
      if (w.treated || kits.length === 0) out.push(`${where}: ${what} is dressed; ${restore}.`);
      else out.push(carried ? `${where}: your ${carried.name} could dress ${what} — ${restore}.` : `${where}: ${article(kits[0]!.name)} could dress ${what} (you carry none) — ${restore}.`);
      continue;
    }
    if (w.treated) {
      out.push(`${where}: treated in the field — only the Surgeon removes it.`);
      continue;
    }
    if (kits.length === 0) {
      out.push(`${where}: no rest mends it — only the Surgeon can.`);
      continue;
    }
    out.push(carried ? `${where}: your ${carried.name} could treat it — use it before you move on.` : `${where}: ${article(kits[0]!.name)} could treat it — you carry none.`);
  }
  return out;
}

const HARMFUL_STATUSES: readonly string[] = ['bleed', 'blight', 'burn', 'frostbite', 'shocked', 'stun', 'blind', 'marked'];
const RISK_ORDER: readonly ChoiceRisk[] = ['fight', 'wound', 'stress', 'loss', 'curse'];

/** What one effect can cost the hero (contract-10 risk kinds). */
function effectRisk(e: Effect): ChoiceRisk | null {
  switch (e.kind) {
    case 'combat':
      return 'fight';
    case 'damage':
    case 'wound':
      return 'wound';
    case 'status':
      return HARMFUL_STATUSES.includes(e.status) ? 'wound' : null;
    case 'stress':
      return e.amount > 0 ? 'stress' : null;
    case 'removeItem':
      return 'loss';
    case 'light':
      return e.amount < 0 ? 'loss' : null;
    case 'trauma':
      return !e.remove && (e.trauma === 'randomNegative' || (NEGATIVE_TRAUMAS as readonly string[]).includes(e.trauma)) ? 'curse' : null;
    case 'buff':
      return e.positive === false ? 'curse' : null;
    default:
      return null;
  }
}

/** Everything the outcomes can lead to, following `next` chains (any choice of a chained event: contract-10 "can reach"). */
function outcomeRisks(outcomes: readonly EventOutcomeDef[] | undefined, path: ReadonlySet<string>): Set<ChoiceRisk> {
  const out = new Set<ChoiceRisk>();
  for (const o of outcomes ?? []) {
    for (const e of o.effects) {
      const r = effectRisk(e);
      if (r) out.add(r);
    }
    const next = o.next ? findAnyEvent(o.next) : undefined;
    if (next && !path.has(next.id)) {
      const deeper = new Set(path).add(next.id); // path-local: a chain shared by success and failure counts for both
      for (const c of next.choices) if (!isInternalChoice(c.id)) for (const r of choiceRisks(c, deeper).all) out.add(r);
    }
  }
  return out;
}

/** The risks of a choice: from any reachable outcome, and whether they come only from failing its check. */
export function choiceRisks(c: EventChoiceDef, path: ReadonlySet<string> = new Set()): { all: Set<ChoiceRisk>; failureOnly: boolean } {
  const onSuccess = outcomeRisks(c.success, path);
  const onFailure = outcomeRisks(c.failure, path);
  const all = new Set([...onSuccess, ...onFailure]);
  return { all, failureOnly: onSuccess.size === 0 && onFailure.size > 0 };
}

/** Can the hero pick a choice with these requirements right now? */
export function requirementProblem(state: GameState, stats: ComputedStats | null, req: ChoiceRequirement | undefined): RoomChoice['disabledReason'] | null {
  if (!req) return null;
  const hero = state.hero;
  if (!hero) return 'invalid';
  if (req.item && countItems(hero, req.item) < 1) return req.item === 'ration' ? 'no_ration' : req.item === 'crypt_key' ? 'locked' : 'unavailable';
  if (req.gold && countItems(hero, 'gold_coins') < req.gold) return 'not_enough_gold';
  if (req.hp) {
    let total = 0;
    for (const p of Object.values(hero.body.parts)) total += p.hp;
    if (total <= req.hp) return 'unavailable';
  }
  if (req.attributes && stats) {
    for (const [attr, min] of Object.entries(req.attributes)) if ((stats.attributes[attr as keyof typeof stats.attributes] ?? 0) < (min ?? 0)) return 'requirements';
  }
  if (req.flag && !state.flags[req.flag]) return 'unavailable';
  if (req.notFlag && state.flags[req.notFlag]) return 'unavailable';
  if (req.trauma && !hero.mind.traumas.includes(req.trauma)) return 'unavailable';
  if (req.origin && hero.origin !== req.origin) return 'unavailable';
  if (req.lightBands && !req.lightBands.includes(lightBand(effectiveLight(state, stats)))) return 'unavailable';
  if (req.stressMin !== undefined && hero.mind.stress < req.stressMin) return 'unavailable';
  if (req.stressMax !== undefined && hero.mind.stress > req.stressMax) return 'unavailable';
  return null;
}

function requirementHint(req: ChoiceRequirement | undefined): string | undefined {
  if (!req) return undefined;
  const parts: string[] = [];
  if (req.item) parts.push(`${req.consumesItem ? 'Uses' : 'Needs'} ${itemLabel(req.item)}`);
  if (req.gold) parts.push(req.consumesGold === false ? `Needs ${req.gold} gold` : `Costs ${req.gold} gold`);
  if (req.hp) parts.push(`Costs ${req.hp} HP`);
  if (req.attributes) parts.push(`Needs ${Object.entries(req.attributes).map(([a, v]) => `${a} ${v}`).join(', ')}`);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function checkHint(check: StatCheck | undefined): string | undefined {
  if (!check) return undefined;
  const attrs = check.attributes.join(check.mode === 'best' ? '/' : '+');
  return `${attrs}${check.stat ? ` (+${check.stat})` : ''} check`;
}

/** A RoomChoice from an EventChoiceDef. */
export function choiceFromDef(state: GameState, stats: ComputedStats | null, c: EventChoiceDef, used: readonly string[] = []): RoomChoice {
  const problem = used.includes(c.id) ? 'unavailable' : requirementProblem(state, stats, c.requires);
  const hint = [requirementHint(c.requires), checkHint(c.check)].filter(Boolean).join(' · ');
  const out: RoomChoice = { id: c.id, label: c.label, enabled: problem === null };
  if (hint) out.hint = hint;
  if (c.check && stats) out.chance = checkChance(stats, c.check);
  if (problem) {
    out.disabledReason = problem;
    out.disabledText = used.includes(c.id) ? 'Already done here' : (requirementText(state, stats, c.requires) ?? 'Not possible right now');
  }
  // R8 (#907): risk is telegraphed before the click
  const risks = choiceRisks(c);
  if (risks.all.size > 0) {
    out.risks = RISK_ORDER.filter((r) => risks.all.has(r));
    if (risks.failureOnly) out.risksOnFailureOnly = true;
  }
  return out;
}

const simple = (id: string, label: string, hint?: string): RoomChoice => (hint ? { id, label, hint, enabled: true } : { id, label, enabled: true });

function eventPrompt(state: GameState, stats: ComputedStats | null, def: EventDef, room: RoomState, filter?: (c: EventChoiceDef) => boolean): RoomPrompt {
  const choices = def.choices.filter((c) => !isInternalChoice(c.id) && (!filter || filter(c))).map((c) => choiceFromDef(state, stats, c, room.used ?? []));
  const prompt: RoomPrompt = { title: def.title, text: def.text, choices };
  if (def.art) prompt.art = def.art;
  return prompt;
}

export function roomPrompt(state: GameState, room: RoomState): RoomPrompt | null {
  if (room.phase !== 'prompt') return null;
  const stats = state.hero ? heroStats(state) : null;
  const d = room.detail;
  switch (d.type) {
    case 'combat':
    case 'elite':
      return null;
    case 'boss': {
      const run = state.run;
      const boss = bossOf(d.encounter) ?? (run ? bossForDepth(run.dungeon, run.depth) : 'bone_warden');
      return {
        title: creatureName(boss),
        text: 'The air thickens. Whatever rules this level knows you are here, and it is not afraid. Bind your wounds, trim your torch: there is no way past but through.',
        art: `boss_${boss}`,
        choices: [simple('fight', 'Face it')],
      };
    }
    case 'treasure': {
      if (d.opened) return null;
      const def = lookupEvent(d.eventId);
      const used = room.used ?? [];
      if (d.mimicRevealed) {
        return {
          title: def.title,
          text: `${def.text} The wood breathes. There are teeth in the seam of the lid.`,
          art: 'mimic',
          choices: [simple('fight', 'Strike first', 'Fight the mimic with the advantage'), simple('leave', 'Back away')],
        };
      }
      const allowedIds = d.locked ? ['inspect', 'unlock', 'force', 'leave'] : ['inspect', 'open', 'leave'];
      const p = eventPrompt(state, stats, def, room, (c) => allowedIds.includes(c.id));
      if (d.locked) p.text = `${def.text} It is locked.`;
      p.choices = p.choices.map((c) => (c.id === 'inspect' && used.includes('inspect') ? { ...c, enabled: false, disabledReason: 'unavailable', disabledText: 'Already inspected' } : c));
      return p;
    }
    case 'curio':
      return d.searched ? null : eventPrompt(state, stats, lookupEvent(d.eventId), room);
    case 'trap': {
      if (d.sprung || !d.detected) return null;
      // ruling R2 (#661): a detected trap is never free — disarm, edge past, or turn back
      const p = eventPrompt(state, stats, lookupEvent(d.eventId), room);
      p.choices.push(simple(TRAP_BACK, 'Turn back', 'Return to the room you came from; the trap stays armed'));
      return p;
    }
    case 'shrine':
      return d.used ? null : eventPrompt(state, stats, lookupEvent(d.eventId), room);
    case 'rest': {
      const def = lookupEvent(d.eventId);
      const notes = [...woundNotes(state), ...companyRestNotes(state)];
      const withNotes = (p: RoomPrompt): RoomPrompt => (notes.length > 0 ? { ...p, notes } : p);
      if (d.rested) return withNotes({ title: def.title, text: 'The fire is low. You may prepare your scrolls before moving on.', art: def.art ?? 'rest', choices: [simple('leave', 'Move on')] });
      return withNotes(eventPrompt(state, stats, def, room));
    }
    case 'merchant': {
      const text = 'A hunched peddler squats by a shuttered lantern, wares spread on a stained cloth. "Coin, hunter. Only coin. The dark takes credit badly."';
      return { title: 'A Wandering Peddler', text, art: 'peddler', choices: [simple('leave', 'Move on')] };
    }
    case 'event':
    case 'exit':
      return eventPrompt(state, stats, lookupEvent(d.eventId), room);
  }
}
