/**
 * RunEvent → one readable line for the room's event feed (and toasts on the map). Pure: the sim decided what
 * happened, this only words it. Gory where the event is gory, short everywhere.
 */
import { STAT_LABELS } from '../../sim/stats';
import type { RunEvent } from '../../sim/types';

const statLabel = (k: string): string => (STAT_LABELS as Record<string, string>)[k] ?? k;
import {
  BAND_NAMES,
  checkName,
  afflictionName,
  creatureName,
  itemName,
  partName,
  roomTypeName,
  statusName,
  traumaName,
  virtueName,
  woundName,
} from './labels';

/** Visual tone of a feed line (CSS class `run-feed__line--<tone>`). */
export type FeedTone = 'info' | 'hurt' | 'gore' | 'wound' | 'stress' | 'heal' | 'loot' | 'gold' | 'light' | 'death' | 'boss' | 'good' | 'check';

export interface FeedLine {
  text: string;
  tone: FeedTone;
}

const DAMAGE_VERBS: Record<string, string> = {
  slash: 'cuts',
  pierce: 'pierces',
  blunt: 'batters',
  fire: 'burns',
  frost: 'freezes',
  shock: 'jolts',
  blight: 'rots',
  holy: 'scorches',
  occult: 'withers',
  stress: 'gnaws at',
};

const STRESS_REASONS: Record<string, string> = {
  darkness: 'the dark presses in',
  hunger: 'hunger',
  trap: 'the trap',
  curio: 'what you found',
  horror: 'horror',
  gore: 'the gore',
  event: 'what you saw',
  item: 'a cursed thing you carry',
  relief: 'relief',
  virtue: 'resolve',
  attack: 'the blow',
  critTaken: 'a crushing blow',
  fleeFailed: 'no escape',
  affliction: 'madness',
  wound: 'the wound',
  kill: 'the kill',
  fled: 'running from it',
};

const LOG_TONES: Record<string, FeedTone> = {
  info: 'info',
  hit: 'hurt',
  crit: 'hurt',
  miss: 'info',
  gore: 'gore',
  wound: 'wound',
  status: 'hurt',
  stress: 'stress',
  heal: 'heal',
  death: 'death',
  loot: 'loot',
  boss: 'boss',
};

/** One line per event worth reading; null for bookkeeping the HUD already shows. */
export function describeRunEvent(e: RunEvent): FeedLine | null {
  switch (e.type) {
    case 'runStarted':
      return { text: `You descend. Level ${e.depth}.`, tone: 'info' };
    case 'roomEntered':
      return { text: `You enter: ${roomTypeName(e.roomType)}.`, tone: 'info' };
    case 'light':
      if (e.delta >= 0) return { text: `The flame rises: light ${e.light} (${BAND_NAMES[e.band]}).`, tone: 'light' };
      return e.light <= 0
        ? { text: 'The torch gutters out. Pitch black.', tone: 'death' }
        : { text: `The torch burns down: light ${e.light} (${BAND_NAMES[e.band]}).`, tone: 'light' };
    case 'hunger':
      if (e.ate) return { text: `You eat a ration in the dark. ${e.rationsLeft} left.`, tone: 'info' };
      return e.starving ? { text: 'No food. Your stomach eats itself.', tone: 'hurt' } : null;
    case 'stress':
      if (e.delta === 0) return null;
      return e.delta > 0
        ? { text: `+${e.delta} stress: ${STRESS_REASONS[e.reason] ?? e.reason}.`, tone: 'stress' }
        : { text: `${e.delta} stress. Your breath slows.`, tone: 'heal' };
    case 'resolveTest':
      return { text: `Your resolve is tested (${e.virtueChance}% virtue).`, tone: 'stress' };
    case 'affliction':
      return { text: `Your mind cracks: ${afflictionName(e.affliction).toUpperCase()}.`, tone: 'death' };
    case 'virtue':
      return { text: `Steel in the soul: ${virtueName(e.virtue).toUpperCase()}.`, tone: 'good' };
    case 'damage': {
      if (e.damageType === 'stress') return { text: `Dread: ${e.amount} to the mind.`, tone: 'stress' };
      const verb = DAMAGE_VERBS[e.damageType] ?? 'hurts';
      return { text: `It ${verb} your ${partName(e.part)}: −${e.amount} HP.`, tone: e.hp <= 0 ? 'gore' : 'hurt' };
    }
    case 'heal':
      return { text: `+${e.amount} HP${e.part ? ` (${partName(e.part)})` : ''}.`, tone: 'heal' };
    case 'wound': {
      const where = e.eye ? partName(e.eye) : e.part ? partName(e.part) : null;
      const tone: FeedTone = e.wound === 'severed' || e.wound === 'eyeLost' || e.wound === 'mangled' ? 'gore' : 'wound';
      return { text: `WOUND: ${woundName(e.wound)}${where ? ` — ${where}` : ''}.`, tone };
    }
    case 'woundTreated':
      return { text: `${woundName(e.wound)} ${e.removed ? 'treated' : 'dressed'}.`, tone: 'heal' };
    case 'statusApplied':
      return { text: `${statusName(e.status)}${e.severity === 'heavy' ? ' (heavy)' : ''}.`, tone: e.status === 'bleed' ? 'gore' : 'hurt' };
    case 'statusExpired':
      return { text: `${statusName(e.status)} fades.`, tone: 'heal' };
    case 'deathsDoor':
      return e.entered ? { text: "DEATH'S DOOR. One more blow and you are done.", tone: 'death' } : { text: "You step back from Death's Door.", tone: 'heal' };
    case 'check':
      return {
        text: `${checkName(e.check.attributes, e.check.mode)}${e.check.stat ? ` + ${statLabel(e.check.stat)}` : ''} check, ${e.chance}%: ${e.success ? 'SUCCESS' : 'FAILED'}.`,
        tone: e.success ? 'good' : 'hurt',
      };
    case 'ambush':
      if (e.kind === 'heroSurprised') return { text: 'AMBUSH! They were waiting.', tone: 'death' };
      if (e.kind === 'enemySurprised') return { text: 'You catch them unawares.', tone: 'good' };
      return null;
    case 'combatStarted':
      return { text: `Steel out: ${e.encounter.enemies.map((x) => creatureName(x.id)).join(', ')}.`, tone: 'hurt' };
    case 'combatEnded':
      return e.outcome === 'victory'
        ? { text: 'The last of them falls.', tone: 'good' }
        : e.outcome === 'fled'
          ? { text: 'You slip past them into the dark. No spoils.', tone: 'stress' }
          : { text: 'You fall.', tone: 'death' };
    case 'trapSprung':
      if (e.avoided) return { text: e.detected ? 'You work the mechanism loose.' : 'Click. You throw yourself clear.', tone: 'good' };
      return { text: e.detected ? 'The trap bites anyway.' : 'CLICK. The trap springs.', tone: 'gore' };
    case 'mimicRevealed':
      return { text: 'The chest has teeth.', tone: 'boss' };
    case 'loot':
      return e.items.length ? { text: `Spoils: ${e.items.length} thing${e.items.length === 1 ? '' : 's'} on the floor.`, tone: 'loot' } : null;
    case 'itemGained':
      return { text: `Gained ${itemName(e.baseId)}${e.count > 1 ? ` ×${e.count}` : ''}.`, tone: 'loot' };
    case 'itemLost': {
      const what = `${itemName(e.baseId)}${e.count > 1 ? ` ×${e.count}` : ''}`;
      const why = { used: 'used', cost: 'paid', stolen: 'stolen', noSpace: 'left behind, no room', death: 'lost' }[e.reason];
      return { text: `${what} ${why}.`, tone: e.reason === 'used' || e.reason === 'cost' ? 'info' : 'hurt' };
    }
    case 'gold': {
      if (e.delta === 0) return null;
      const owed = e.debt ? ` You owe ${e.debt}.` : '';
      switch (e.reason) {
        case 'found':
          return { text: `+${e.delta} gold.`, tone: 'gold' };
        case 'deposited':
          return { text: `${e.delta} gold banked.`, tone: 'gold' };
        case 'deathFee':
          return { text: `The Gravedigger takes ${Math.abs(e.delta)} gold for dragging you home.${owed}`, tone: 'hurt' };
        case 'debtAdded':
          return { text: `${e.delta} gold you cannot pay goes on the Gravedigger's slate.${owed}`, tone: 'death' };
        case 'debtRepaid':
          return { text: `${e.delta} gold to the Gravedigger's debt.${owed}`, tone: 'gold' };
        case 'spent':
          return { text: `${Math.abs(e.delta)} gold paid.`, tone: 'info' };
        case 'lost':
          return { text: `${Math.abs(e.delta)} gold lost to the dark.`, tone: 'hurt' };
      }
      return null;
    }
    case 'xp':
      return e.amount > 0 ? { text: `+${e.amount} XP.`, tone: 'info' } : null;
    case 'levelUp':
      return { text: `LEVEL ${e.level}. A passive point waits.`, tone: 'good' };
    case 'trauma':
      return e.gained ? { text: `TRAUMA: ${traumaName(e.trauma)}.`, tone: 'death' } : { text: `${traumaName(e.trauma)} lifts.`, tone: 'heal' };
    case 'buff':
      if (!e.gained) return { text: `${e.buff.name} fades.`, tone: 'info' };
      return { text: `${e.buff.positive ? 'Boon' : 'Curse'}: ${e.buff.name}${e.buff.description ? ` — ${e.buff.description}` : ''}.`, tone: e.buff.positive ? 'good' : 'stress' };
    case 'reveal':
      return {
        text: { map: 'The way ahead is revealed.', mimic: 'You see the teeth in the lid.', intents: 'You read their intent.', hiddenLoot: 'Something hidden glints.' }[e.what],
        tone: 'good',
      };
    case 'roomCleared':
      return null;
    case 'bossDefeated':
      return { text: `${creatureName(e.boss).toUpperCase()} IS SLAIN.`, tone: 'boss' };
    case 'descended':
      return { text: `Deeper. Level ${e.depth}.`, tone: 'info' };
    case 'extracted':
      return { text: 'You climb out of the dark.', tone: 'good' };
    case 'died':
      return { text: 'YOU DIED.', tone: 'death' };
    case 'log':
      return { text: e.text, tone: LOG_TONES[e.tone] ?? 'info' };
  }
}

/** Lines of a batch of events, empty ones dropped; consecutive `log` lines that repeat room.log stay. */
export function describeRunEvents(events: readonly RunEvent[]): FeedLine[] {
  const out: FeedLine[] = [];
  for (const e of events) {
    const line = describeRunEvent(e);
    if (line) out.push(line);
  }
  return out;
}
