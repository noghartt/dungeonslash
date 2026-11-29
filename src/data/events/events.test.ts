import { describe, expect, it } from 'vitest';
import {
  ATTRIBUTES,
  BLEED_SEVERITIES,
  CREATURES,
  CREATURE_PARTS,
  DAMAGE_TYPES,
  DUNGEONS,
  EYES,
  ITEM_BASES,
  LIGHT_BANDS,
  OILS,
  ORIGINS,
  PART_ROLES,
  RARITIES,
  RULE_FLAGS,
  STAT_KEYS,
  STATUSES,
  TRAUMAS,
  WOUNDS,
} from '../ids';
import type { Bonus, Effect, EventOutcomeDef } from '../../sim/types';
import { ABBEY_EVENTS, CATHEDRAL_EVENTS, COMMON_EVENTS, EVENTS, OSSUARY_EVENTS, findEvent, getEvent } from './index';

const ATTRIBUTE_SET = new Set<string>(ATTRIBUTES);
const STAT_KEY_SET = new Set<string>(STAT_KEYS);
const ITEM_SET = new Set<string>(ITEM_BASES);
const WOUND_SET = new Set<string>(WOUNDS);
const TRAUMA_SET = new Set<string>(TRAUMAS);
const STATUS_SET = new Set<string>(STATUSES);
const BLEED_SEV_SET = new Set<string>(BLEED_SEVERITIES);
const DUNGEON_SET = new Set<string>(DUNGEONS);
const CREATURE_SET = new Set<string>(CREATURES);
const DAMAGE_TYPE_SET = new Set<string>(DAMAGE_TYPES);
const OIL_SET = new Set<string>(OILS);
const RARITY_SET = new Set<string>(RARITIES);
const RULE_FLAG_SET = new Set<string>(RULE_FLAGS);
const EYE_SET = new Set<string>(EYES);
const ORIGIN_SET = new Set<string>(ORIGINS);
const LIGHT_BAND_SET = new Set<string>(LIGHT_BANDS);
const PART_SELECTOR_SET = new Set<string>(['random', 'called', 'worst', 'all', ...CREATURE_PARTS, ...PART_ROLES]);
/** Statuses that persist outside combat (sim-world #51, rev-fable B4). */
const PERSISTENT_EVENT_STATUSES = new Set<string>(['bleed', 'blight']);
/**
 * Agreed loot table ids from sim-items (#49) / sim-world (#51).
 * TODO: validate against LOOT_TABLES once sim-items lands on main.
 */
const AGREED_LOOT_TABLES = new Set<string>([
  'ossuary_treasure',
  'ossuary_curio',
  'ossuary_event',
  'crimson_cathedral_treasure',
  'crimson_cathedral_curio',
  'crimson_cathedral_event',
  'drowned_abbey_treasure',
  'drowned_abbey_curio',
  'drowned_abbey_event',
  'minor_trinkets',
  'field_supplies',
  'scrolls_any',
  'valuables_any',
  'gear_any',
]);
/** Shared diorama prop keys (14 total) for the art team (rev-fable N3). */
const SHARED_ART_PROPS = new Set<string>([
  'statue',
  'altar',
  'font',
  'cart',
  'chest',
  'corpse',
  'mirror',
  'door',
  'pillar',
  'organ',
  'window',
  'pilgrims',
  'lectern',
  'hooks',
]);

function validateBonus(bonus: Bonus, ctx: string): void {
  for (const mod of bonus.modifiers ?? []) {
    expect(ATTRIBUTE_SET.has(mod.target) || STAT_KEY_SET.has(mod.target), `${ctx}: unknown mod target ${mod.target}`).toBe(true);
    expect(Number.isFinite(mod.value), `${ctx}: non-finite mod value`).toBe(true);
    if (mod.when?.damageTypes) {
      for (const dt of mod.when.damageTypes) {
        expect(DAMAGE_TYPE_SET.has(dt), `${ctx}: unknown mod damageType ${dt}`).toBe(true);
      }
    }
    if (mod.when?.selfStatus) {
      expect(STATUS_SET.has(mod.when.selfStatus), `${ctx}: unknown selfStatus ${mod.when.selfStatus}`).toBe(true);
    }
    if (mod.when?.versusStatus) {
      expect(STATUS_SET.has(mod.when.versusStatus), `${ctx}: unknown versusStatus ${mod.when.versusStatus}`).toBe(true);
    }
  }
  for (const rule of bonus.rules ?? []) {
    expect(RULE_FLAG_SET.has(rule), `${ctx}: unknown rule flag ${rule}`).toBe(true);
  }
}

function validateEffect(effect: Effect, ctx: string): void {
  if (effect.chance !== undefined) {
    expect(effect.chance, `${ctx}: chance out of range`).toBeGreaterThan(0);
    expect(effect.chance, `${ctx}: chance out of range`).toBeLessThanOrEqual(1);
  }

  switch (effect.kind) {
    case 'item':
    case 'removeItem':
      expect(ITEM_SET.has(effect.baseId), `${ctx}: unknown item baseId ${effect.baseId}`).toBe(true);
      if (effect.count !== undefined) expect(effect.count, `${ctx}: count <= 0`).toBeGreaterThan(0);
      if (effect.kind === 'item' && effect.rarity !== undefined) {
        expect(RARITY_SET.has(effect.rarity), `${ctx}: unknown rarity ${effect.rarity}`).toBe(true);
      }
      break;
    case 'wound':
      expect(WOUND_SET.has(effect.wound), `${ctx}: unknown wound ${effect.wound}`).toBe(true);
      if (effect.part !== undefined) {
        expect(PART_SELECTOR_SET.has(effect.part), `${ctx}: unknown wound part ${effect.part}`).toBe(true);
      }
      if (effect.eye !== undefined) {
        expect(EYE_SET.has(effect.eye), `${ctx}: unknown wound eye ${effect.eye}`).toBe(true);
      }
      break;
    case 'treatWound':
      expect(WOUND_SET.has(effect.wound), `${ctx}: unknown treatWound ${effect.wound}`).toBe(true);
      break;
    case 'trauma':
      expect(
        effect.trauma === 'randomNegative' || effect.trauma === 'randomPositive' || TRAUMA_SET.has(effect.trauma),
        `${ctx}: unknown trauma ${effect.trauma}`,
      ).toBe(true);
      break;
    case 'status':
      expect(STATUS_SET.has(effect.status), `${ctx}: unknown status ${effect.status}`).toBe(true);
      expect(PERSISTENT_EVENT_STATUSES.has(effect.status), `${ctx}: non-persistent out-of-combat status ${effect.status}`).toBe(true);
      if (effect.severity !== undefined) {
        expect(BLEED_SEV_SET.has(effect.severity), `${ctx}: unknown bleed severity ${effect.severity}`).toBe(true);
      }
      break;
    case 'cleanse':
      if (Array.isArray(effect.statuses)) {
        for (const s of effect.statuses) {
          expect(STATUS_SET.has(s), `${ctx}: unknown cleanse status ${s}`).toBe(true);
        }
      }
      break;
    case 'damage':
      expect(effect.damageType !== 'weapon' && DAMAGE_TYPE_SET.has(effect.damageType), `${ctx}: invalid event damageType ${effect.damageType}`).toBe(true);
      expect(effect.amount.min, `${ctx}: damage min > max`).toBeLessThanOrEqual(effect.amount.max);
      break;
    case 'heal':
      expect(effect.amount.min, `${ctx}: heal min > max`).toBeLessThanOrEqual(effect.amount.max);
      if (effect.part !== undefined) {
        expect(PART_SELECTOR_SET.has(effect.part), `${ctx}: unknown heal part ${effect.part}`).toBe(true);
      }
      break;
    case 'gold':
      expect(effect.amount[0], `${ctx}: negative gold gain (use requires.gold to spend)`).toBeGreaterThanOrEqual(0);
      expect(effect.amount[0], `${ctx}: gold min > max`).toBeLessThanOrEqual(effect.amount[1]);
      break;
    case 'coatWeapon':
      expect(OIL_SET.has(effect.oil), `${ctx}: unknown oil ${effect.oil}`).toBe(true);
      expect(DAMAGE_TYPE_SET.has(effect.element), `${ctx}: unknown oil element ${effect.element}`).toBe(true);
      expect(effect.fights, `${ctx}: oil fights <= 0`).toBeGreaterThan(0);
      break;
    case 'buff':
      expect(effect.name.trim().length, `${ctx}: empty buff name`).toBeGreaterThan(0);
      validateBonus(effect.bonus, `${ctx} buff(${effect.name})`);
      break;
    case 'combat':
      expect(CREATURE_SET.has(effect.encounterId), `${ctx}: unknown enemy/creature id ${effect.encounterId}`).toBe(true);
      break;
    case 'summon':
      expect(CREATURE_SET.has(effect.creature), `${ctx}: unknown summon creature ${effect.creature}`).toBe(true);
      break;
    case 'loot':
      expect(AGREED_LOOT_TABLES.has(effect.table), `${ctx}: loot table '${effect.table}' not in agreed sim-items table list`).toBe(true);
      break;
    case 'reveal':
      expect(effect.what, `${ctx}: out-of-combat reveal should be 'map'`).toBe('map');
      break;
    case 'essence':
      expect.fail(`${ctx}: avoid out-of-combat essence effect (not applied by sim-world)`);
      break;
    case 'flag':
      expect(effect.key, `${ctx}: flag key must be snake_case`).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
      break;
    default:
      break;
  }
}

describe('event registry (src/data/events)', () => {
  it('meets minimum counts total and per dungeon bucket', () => {
    const ossuaryPool = OSSUARY_EVENTS.filter((e) => e.weight > 0 && e.dungeons?.includes('ossuary'));
    const cathedralPool = CATHEDRAL_EVENTS.filter((e) => e.weight > 0 && e.dungeons?.includes('crimson_cathedral'));
    const commonPool = COMMON_EVENTS.filter((e) => e.weight > 0 && e.dungeons === undefined);

    expect(ossuaryPool.length).toBeGreaterThanOrEqual(12);
    expect(cathedralPool.length).toBeGreaterThanOrEqual(12);
    expect(commonPool.length).toBeGreaterThanOrEqual(12);
    expect(EVENTS.length).toBeGreaterThanOrEqual(36);
    // the Drowned Abbey (post-MVP, ADR 0029): at least eight of its own
    const abbeyPool = ABBEY_EVENTS.filter((e) => e.weight > 0 && e.dungeons?.length === 1 && e.dungeons[0] === 'drowned_abbey');
    expect(abbeyPool.length).toBeGreaterThanOrEqual(8);
    expect(abbeyPool.length).toBe(ABBEY_EVENTS.length);
    expect(EVENTS.length).toBe(OSSUARY_EVENTS.length + CATHEDRAL_EVENTS.length + COMMON_EVENTS.length + ABBEY_EVENTS.length);
  });

  it('has unique snake_case event ids and working getEvent / findEvent helpers', () => {
    const seen = new Set<string>();
    for (const event of EVENTS) {
      expect(event.id, `invalid id ${event.id}`).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
      expect(seen.has(event.id), `duplicate event id ${event.id}`).toBe(false);
      seen.add(event.id);
      expect(findEvent(event.id)).toBe(event);
      expect(getEvent(event.id)).toBe(event);
    }
    expect(findEvent('does_not_exist')).toBeUndefined();
    expect(() => getEvent('does_not_exist')).toThrow(/does_not_exist/);
  });

  it('validates structure, choices, text lengths, and sane weights on every event', () => {
    for (const event of EVENTS) {
      expect(event.kind, event.id).toBe('event');
      expect(event.title.trim().length, `${event.id}: title`).toBeGreaterThan(2);
      expect(event.title.length, `${event.id}: title too long`).toBeLessThanOrEqual(70);
      expect(event.text.trim().length, `${event.id}: text too short`).toBeGreaterThanOrEqual(80);
      expect(event.text.length, `${event.id}: text too long`).toBeLessThanOrEqual(520);
      expect(event.weight, `${event.id}: negative weight`).toBeGreaterThanOrEqual(0);
      expect(event.once, `${event.id}: must be once: true to prevent repeat exploits`).toBe(true);
      expect(event.art && SHARED_ART_PROPS.has(event.art), `${event.id}: art '${event.art}' not in shared prop list`).toBe(true);
      if (event.minDepth !== undefined) {
        expect(event.minDepth, `${event.id}: minDepth < 1`).toBeGreaterThanOrEqual(1);
      }

      expect(event.choices.length, `${event.id}: must have 2-3 choices`).toBeGreaterThanOrEqual(2);
      expect(event.choices.length, `${event.id}: must have 2-3 choices`).toBeLessThanOrEqual(3);
      expect(
        event.choices.some((c) => c.requires === undefined),
        `${event.id}: must have at least one unconditional choice`,
      ).toBe(true);

      const choiceIds = new Set<string>();
      for (const choice of event.choices) {
        const cctx = `${event.id}.${choice.id}`;
        expect(choice.id, `${cctx}: choice id snake_case`).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
        expect(choiceIds.has(choice.id), `${cctx}: duplicate choice id`).toBe(false);
        choiceIds.add(choice.id);

        expect(choice.label.trim().length, `${cctx}: empty label`).toBeGreaterThan(4);
        expect(choice.label.length, `${cctx}: label too long`).toBeLessThanOrEqual(110);

        expect(choice.success.length, `${cctx}: missing success outcome`).toBeGreaterThanOrEqual(1);
        if (choice.check) {
          expect(choice.failure && choice.failure.length, `${cctx}: checked choice missing failure outcome`).toBeGreaterThanOrEqual(1);
        }

        const outcomes: EventOutcomeDef[] = [...choice.success, ...(choice.failure ?? [])];
        for (const [idx, outcome] of outcomes.entries()) {
          const octx = `${cctx}[${idx}]`;
          expect(outcome.text.trim().length, `${octx}: empty outcome text`).toBeGreaterThan(20);
          expect(outcome.text.length, `${octx}: outcome text too long`).toBeLessThanOrEqual(360);
          expect(outcome.effects.length, `${octx}: empty effects`).toBeGreaterThanOrEqual(1);
          if (outcome.next !== undefined) {
            expect(findEvent(outcome.next), `${octx}: broken next event ${outcome.next}`).toBeDefined();
          }
        }
      }
    }
  });

  it('only references canonical ids from src/data/ids.ts', () => {
    const testedAttributes = new Set<string>();

    for (const event of EVENTS) {
      if (event.dungeons) {
        expect(event.dungeons.length, `${event.id}: empty dungeons array`).toBeGreaterThan(0);
        for (const d of event.dungeons) {
          expect(DUNGEON_SET.has(d), `${event.id}: unknown dungeon ${d}`).toBe(true);
        }
      }

      for (const choice of event.choices) {
        const cctx = `${event.id}.${choice.id}`;

        if (choice.requires) {
          if (choice.requires.item !== undefined) {
            expect(ITEM_SET.has(choice.requires.item), `${cctx}: unknown required item ${choice.requires.item}`).toBe(true);
          }
          if (choice.requires.attributes) {
            for (const [attr, minVal] of Object.entries(choice.requires.attributes)) {
              expect(ATTRIBUTE_SET.has(attr), `${cctx}: unknown required attribute ${attr}`).toBe(true);
              expect(minVal, `${cctx}: invalid required attribute min`).toBeGreaterThan(0);
            }
          }
          if (choice.requires.gold !== undefined) {
            expect(choice.requires.gold, `${cctx}: required gold <= 0`).toBeGreaterThan(0);
            expect(choice.requires.consumesGold, `${cctx}: gold-gated choice must set consumesGold: true`).toBe(true);
          }
          if (choice.requires.hp !== undefined) {
            expect(choice.requires.hp, `${cctx}: required hp <= 0`).toBeGreaterThan(0);
          }
          if (choice.requires.trauma !== undefined) {
            expect(TRAUMA_SET.has(choice.requires.trauma), `${cctx}: unknown required trauma ${choice.requires.trauma}`).toBe(true);
          }
          if (choice.requires.origin !== undefined) {
            expect(ORIGIN_SET.has(choice.requires.origin), `${cctx}: unknown required origin ${choice.requires.origin}`).toBe(true);
          }
          if (choice.requires.lightBands !== undefined) {
            expect(choice.requires.lightBands.length, `${cctx}: empty lightBands`).toBeGreaterThan(0);
            for (const b of choice.requires.lightBands) {
              expect(LIGHT_BAND_SET.has(b), `${cctx}: unknown lightBand ${b}`).toBe(true);
            }
          }
        }

        if (choice.check) {
          expect(choice.check.attributes.length, `${cctx}: empty check attributes`).toBeGreaterThan(0);
          for (const attr of choice.check.attributes) {
            expect(ATTRIBUTE_SET.has(attr), `${cctx}: unknown check attribute ${attr}`).toBe(true);
            testedAttributes.add(attr);
          }
          if (choice.check.stat !== undefined) {
            expect(STAT_KEY_SET.has(choice.check.stat), `${cctx}: unknown check stat ${choice.check.stat}`).toBe(true);
          }
          expect(choice.check.difficulty, `${cctx}: difficulty <= 0`).toBeGreaterThan(0);
        }

        const outcomes = [...choice.success, ...(choice.failure ?? [])];
        for (const [oi, outcome] of outcomes.entries()) {
          for (const [ei, effect] of outcome.effects.entries()) {
            validateEffect(effect, `${cctx}[${oi}].effects[${ei}]`);
            if (choice.requires?.hp !== undefined) {
              expect(effect.kind, `${cctx}[${oi}]: requires.hp already deducts HP; avoid duplicate damage`).not.toBe('damage');
            }
          }
        }
      }
    }

    for (const attr of ATTRIBUTES) {
      expect(testedAttributes.has(attr), `attribute ${attr} never used in any event StatCheck`).toBe(true);
    }
  });

  it('connects and clears all flag chains and next chains cleanly, and is plain JSON', () => {
    const flagsSetTrue = new Set<string>();
    const flagsCleared = new Set<string>();
    const flagsRequired = new Set<string>();
    const nextTargets = new Set<string>();

    for (const event of EVENTS) {
      if (event.requiresFlag) flagsRequired.add(event.requiresFlag);
      for (const choice of event.choices) {
        if (choice.requires?.flag) flagsRequired.add(choice.requires.flag);
        for (const outcome of [...choice.success, ...(choice.failure ?? [])]) {
          if (outcome.next) nextTargets.add(outcome.next);
          for (const effect of outcome.effects) {
            if (effect.kind === 'flag') {
              if (effect.value === true) flagsSetTrue.add(effect.key);
              if (effect.value === false) flagsCleared.add(effect.key);
            }
          }
        }
      }
    }

    expect(flagsSetTrue.size).toBeGreaterThanOrEqual(3);
    expect(flagsRequired.size).toBeGreaterThanOrEqual(3);
    for (const flag of flagsRequired) {
      expect(flagsSetTrue.has(flag), `required flag '${flag}' is never set true by any event`).toBe(true);
    }
    for (const flag of flagsSetTrue) {
      expect(flagsCleared.has(flag), `story flag '${flag}' is set true but never cleared (value: false)`).toBe(true);
    }

    expect(nextTargets.size).toBeGreaterThanOrEqual(1);
    for (const event of EVENTS) {
      if (event.weight === 0) {
        expect(nextTargets.has(event.id), `zero-weight event '${event.id}' is unreachable via next`).toBe(true);
      }
    }

    expect(JSON.parse(JSON.stringify(EVENTS))).toEqual(EVENTS);
  });
});
