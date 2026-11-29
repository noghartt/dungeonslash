/**
 * The combat log (GDD §5 "Combat log with gory prose"). One `log` event per thing worth telling, picked from a
 * pool by a hash of the fight seed and position (`proseIndex`), never by the fight's rng: wording cannot change
 * an outcome.
 *
 * Voice: the hero is "you"; enemies are "the ghoul"; a hero-side summon is "your bone thrall".
 * Tokens: {actor} {actor's} {target} {target's} {part} {name}. Sentences are capitalised after filling.
 */
import type { AfflictionId, DamageType, EyeId, StatusId, VirtueId, WoundId } from '../../data/ids';
import type { Combatant, DeathCause, LogTone } from '../types';
import { emit, isHero, proseIndex } from './fight';
import type { Fight } from './fight';

export interface ProseVars {
  actor?: Combatant | undefined;
  target?: Combatant | undefined;
  part?: string | undefined;
  name?: string | undefined;
}

/** "you" · "the ghoul" · "the Bone Warden" · "Vicar Sanguis" · "your bone thrall". */
export function nameOf(c: Combatant): string {
  if (isHero(c)) return 'you';
  // a hireling has a name of their own (ADR 0030)
  if (c.kind === 'hireling') return c.name;
  if (c.side === 'hero') return `your ${c.name.toLowerCase()}`;
  if (c.name.startsWith('The ')) return `the ${c.name.slice(4)}`;
  if (c.tier === 'boss') return c.name;
  return `the ${c.name.toLowerCase()}`;
}

export function possessiveOf(c: Combatant): string {
  if (isHero(c)) return 'your';
  const n = nameOf(c);
  return n.endsWith('s') ? `${n}'` : `${n}'s`;
}

function capitalise(text: string): string {
  // First letter of the text and of every sentence after ". " / "! " / "? ".
  let out = '';
  let start = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (start && /[a-z]/.test(ch)) {
      out += ch.toUpperCase();
      start = false;
      continue;
    }
    if (start && /[A-Z0-9]/.test(ch)) start = false;
    if ((ch === '.' || ch === '!' || ch === '?') && text[i + 1] === ' ') start = true;
    out += ch;
  }
  return out;
}

export function fill(template: string, vars: ProseVars): string {
  const text = template
    .replace(/\{actor's\}/g, vars.actor ? possessiveOf(vars.actor) : 'its')
    .replace(/\{target's\}/g, vars.target ? possessiveOf(vars.target) : 'its')
    .replace(/\{actor\}/g, vars.actor ? nameOf(vars.actor) : 'something')
    .replace(/\{target\}/g, vars.target ? nameOf(vars.target) : 'it')
    .replace(/\{part\}/g, vars.part ?? 'body')
    .replace(/\{name\}/g, vars.name ?? '');
  return capitalise(text);
}

/** Emit one log line from a pool. */
export function say(f: Fight, tone: LogTone, pool: readonly string[], vars: ProseVars = {}, salt = 0): void {
  if (pool.length === 0) return;
  const template = pool[proseIndex(f, pool.length, salt)] as string;
  emit(f, { type: 'log', text: fill(template, vars), tone });
}

export function sayRaw(f: Fight, tone: LogTone, text: string): void {
  emit(f, { type: 'log', text, tone });
}

// --- post-MVP hirelings (ADR 0030): the company's voice ----------------------------------------------------------
const companyPools = new WeakMap<readonly string[], readonly string[]>();

/**
 * A `foe` pool made fit for a line about (or by) a hireling: lines that say "you did it" are dropped (a hireling's
 * blow is not the hero's) and a creature's "its" becomes "their". Hirelings are named, so `{actor}` / `{target}`
 * read "Aldric". Cached per pool; a pool with nothing left is returned as it is.
 */
export function forCompany(pool: readonly string[]): readonly string[] {
  let out = companyPools.get(pool);
  if (!out) {
    const kept = pool.filter((line) => !/\b(you|your)\b/i.test(line)).map((line) => line.replace(/\bits\b/g, 'their').replace(/\bitself\b/g, 'themselves'));
    out = kept.length > 0 ? kept : pool;
    companyPools.set(pool, out);
  }
  return out;
}

/** The pool a line about `c` is taken from: the hero's, a hireling's (see `forCompany`), or a creature's. */
export function voiceOf(c: Combatant | undefined, pools: { hero: readonly string[]; foe: readonly string[] }): readonly string[] {
  if (!c) return pools.foe;
  if (isHero(c)) return pools.hero;
  return c.kind === 'hireling' ? forCompany(pools.foe) : pools.foe;
}

export const COMPANY = {
  death: ['{target} folds around the wound and is still.', '{target} dies with a look of mild surprise.', '{target} goes down and does not get up. The company is one fewer.', '{target} is dead before the body knows it.'],
  deathSlow: ['{target} sits down in the blood and does not get up.', '{target} sags against the wall and is gone.'],
  decapitated: ['{target\'s} head leaves the shoulders and rolls into the dark.', '{target\'s} head comes off; the body stands a moment longer, undecided.'],
  crit: ['A killing stroke.', 'It goes in deep.', 'Bone shows.'],
  critTaken: ['The blow lands true and terrible.', '{target} takes that one badly.', 'It finds the gap in {target\'s} guard.'],
  broken: ['{target\'s} nerve breaks. The eyes go to the way out.', '{target} has seen enough; the hands will not stop shaking.', 'Something in {target} gives. They will not stay past this fight.'],
  door: ['{target} should be dead. {target} is still standing.', '{target} takes the blow that should have ended it and does not go down. Not yet.', '{target} sways on Death\'s Door.'],
  fallBack: ['{target} staggers to the back of the line.', '{target} gives ground, bleeding, and someone else has the front.'],
  dread: ['{target} blanches.', '{target} mutters a prayer and misses a step.', 'The fear gets into {target}.'],
  noRoom: ['There is no room in the line for what you call.'],
  surprised: ['{actor} is caught flat-footed.'],
  missRanged: ['{actor\'s} shot goes wide of {target}.', '{actor} misses {target} by a hand\'s breadth.', '{actor} lets fly and hits only stone.'],
  victory: ['It is over. The company counts itself.', 'Silence. Somebody laughs, too loudly.', 'The last of them is still. All of you remember to breathe.'],
};

export const EYE_NAMES: Record<EyeId, string> = { eyeL: 'left eye', eyeR: 'right eye' };

// --- pools ------------------------------------------------------------------------------------------------------
// Two voices where grammar needs it: `hero` = the hero is the subject ("You …"), `foe` = an enemy is.

export const START = {
  open: ['You face {name}.', 'Out of the dark: {name}.', 'In your way: {name}.'],
  heroSurprised: ['They were waiting for you. You never saw the first blow coming.', 'The dark moves before you do. Ambush.'],
  enemySurprised: ['You are on them before they turn.', 'They have not heard you. You make that count.'],
  horror: ['The sight of {actor} loosens something behind your eyes.', 'You look at {actor} a moment too long.', '{actor} is worse up close.'],
};

export const MISS = {
  hero: ['You swing at {target} and cut only air.', 'Your blow goes wide of {target}.', 'You misjudge the distance; {target} is untouched.'],
  foe: ['{actor} lunges and misses {target}.', '{actor\'s} blow whistles past {target}.', '{actor} strikes where {target} just stood.'],
  /** ADR 0024: a blow without a weapon (improvised attacks, bare hands) cuts nothing. */
  heroBare: ['You lunge at {target} and find nothing.', 'You lurch at {target}; {target} is not there.', 'You throw yourself at {target} and only stagger.'],
};

export const DODGE = {
  hero: ['{target} twists away from your strike.', '{target} is not there when the blow arrives.', '{target} slips your attack.'],
  foe: ['{target} slip aside from {actor\'s} attack.', '{target} give ground and {actor} overreaches.', '{target} see it coming and are gone.'],
  foeOther: ['{target} lurches clear of {actor\'s} attack.'],
};

export const HIT_BY_TYPE: Record<DamageType, { hero: string[]; foe: string[] }> = {
  slash: { hero: ['You cut {target} across the {part}.', 'Your edge opens {target\'s} {part}.'], foe: ['{actor} slashes {target\'s} {part}.', '{actor} lays {target\'s} {part} open.'] },
  pierce: { hero: ['You run the point into {target\'s} {part}.', 'You punch a hole in {target\'s} {part}.'], foe: ['{actor} stabs into {target\'s} {part}.', '{actor} drives a point through {target\'s} {part}.'] },
  blunt: { hero: ['You hammer {target\'s} {part}.', 'Your blow thuds into {target\'s} {part}.'], foe: ['{actor} batters {target\'s} {part}.', '{actor\'s} blow lands heavy on {target\'s} {part}.'] },
  fire: { hero: ['Flame washes over {target\'s} {part}.', '{target\'s} {part} blisters and blackens.'], foe: ['Fire licks up {target\'s} {part}.', '{target\'s} {part} sears and smokes.'] },
  frost: { hero: ['Cold bites deep into {target\'s} {part}.', 'Frost cracks across {target\'s} {part}.'], foe: ['A killing cold sinks into {target\'s} {part}.', '{target\'s} {part} goes white and numb.'] },
  shock: { hero: ['Lightning jerks {target\'s} {part}.', 'The arc grounds itself in {target\'s} {part}.'], foe: ['A jolt runs through {target\'s} {part}.', '{target\'s} {part} spasms as the current takes it.'] },
  blight: { hero: ['Rot blooms across {target\'s} {part}.', '{target\'s} {part} weeps and softens.'], foe: ['Something foul eats into {target\'s} {part}.', '{target\'s} {part} blackens with rot.'] },
  holy: { hero: ['White fire scours {target\'s} {part}.', '{target\'s} {part} smokes under the light.'], foe: ['A terrible radiance scalds {target\'s} {part}.', 'Light that is not kind burns {target\'s} {part}.'] },
  occult: { hero: ['Something unseen gnaws {target\'s} {part}.', '{target\'s} {part} withers from the inside.'], foe: ['A cold from elsewhere passes through {target\'s} {part}.', '{target\'s} {part} goes grey and strange.'] },
  stress: { hero: ['{target} falters.'], foe: ['{target} feel it in the teeth.'] },
};

export const CRIT = {
  hero: ['A killing stroke.', 'It goes in deep, exactly where you meant it.', 'Bone shows.'],
  foe: ['The blow lands true and terrible.', 'You feel that one all the way down.', 'It finds the gap.'],
};

export const BLOCK = {
  hero: ['Your guard takes the worst of it.', 'You catch most of it on your guard.'],
  foe: ['{target} turns most of the blow on its guard.', '{target\'s} guard soaks the hit.'],
};

export const RIPOSTE = {
  hero: ['You answer in the same heartbeat.', 'They open themselves, and you are waiting.'],
  foe: ['{actor} turns the attack back at once.', '{actor} was waiting for exactly that.'],
};

export const FALTER = ['{target} recoils, its rhythm broken.', '{target} staggers and loses its moment.', '{target} hesitates, shaken.'];

export const MANGLED = {
  hero: ['Your {part} hangs useless, a ruin of meat and splintered bone.', 'Your {part} folds the wrong way and stays there.', 'Something tears in your {part}. It no longer answers you.'],
  foe: ['{target\'s} {part} is a ruin; it hangs by rags.', '{target\'s} {part} crumples, pulped.', '{target\'s} {part} comes apart at the joint and dangles.'],
};

export const SEVERED = {
  hero: ['Your {part} comes away. You watch it fall.', 'There is a moment of lightness where your {part} was. Then the blood.', 'Your {part} hits the floor before the pain arrives.'],
  foe: ['{target\'s} {part} spins away in a rope of blood.', 'You take {target\'s} {part} off whole; it lands twitching.', '{target\'s} {part} parts from the body and slaps wetly on the stones.'],
  foeDry: ['{target\'s} {part} shears off and clatters across the flags.', '{target\'s} {part} breaks away in a spray of bone-dust.'],
};

export const DECAPITATED = {
  foe: ['{target\'s} head leaves its shoulders and rolls into the dark.', 'One stroke. {target\'s} head turns over twice in the air.', '{target\'s} head comes off; the body stands a moment longer, undecided.'],
  foeDry: ['{target\'s} skull flies from its spine and shatters on the wall.', '{target\'s} skull bounces away, jaw still working.'],
};

export const GIBBED = ['{target} bursts like a dropped wineskin.', '{target} comes apart; what is left would not fill a bucket.', 'Where {target} stood there is a red mist and a smell.'];
export const HEAD_PULPED = ['{target\'s} {part} caves in like a rotten gourd.', 'You stave in {target\'s} {part}; what was inside is outside.'];

export const WOUND: Partial<Record<WoundId, { hero: string[]; foe: string[] }>> = {
  fracture: {
    hero: ['Something in your {part} breaks with a sound you feel in your teeth.', 'Your {part} cracks; the bone grinds when you move.'],
    foe: ['{target\'s} {part} snaps like green wood.', 'A crack; {target\'s} {part} bends where it should not.'],
  },
  concussion: {
    hero: ['The world rings like a struck bell and will not stop.', 'The room doubles and swims. Your skull hums.'],
    foe: ['{target} sways, eyes unfocused.'],
  },
  eyeInjured: {
    hero: ['{actor\'s} blow opens your {part}. Blood sheets down that side of the world.', 'Your {part} fills with red. You can still see a little, through it.'],
    foe: ['{target} claws at a ruined eye.', 'You leave {target} with one eye weeping jelly.'],
  },
  eyeLost: {
    hero: ['Your {part} is gone. The world goes flat and narrow.', 'Something wet runs down your cheek. It is your {part}.'],
    foe: ['{target\'s} eye bursts under the point.', 'You put out {target\'s} eye. It screams from somewhere new.'],
  },
};

export const DEATHS_DOOR = {
  enter: ['You are on Death\'s Door. It stands ajar.', 'Your body is finished; only refusal keeps you standing. Death\'s Door.', 'You should be dead. You are not, yet.'],
  leave: ['You drag yourself back from Death\'s Door.', 'The door closes, for now. You are shaking.'],
  resisted: ['Death reaches for you, and you are somehow not there.', 'It should have killed you. You refuse.', 'You hold the door shut with your whole weight.'],
  heartAttack: ['Your heart seizes in your chest like a fist.', 'Too much. Something behind your breastbone tears.'],
};

export const HERO_DEATH: Partial<Record<DeathCause, string[]>> & { default: string[] } = {
  default: ['You fall. The dark comes down like earth on a coffin lid.', 'Your legs go first. Then the light.', 'You die here, and the dungeon is not even surprised.'],
  bleed: ['You sit down in your own blood, just for a moment. You do not get up.', 'It all runs out of you at last.'],
  blight: ['The rot reaches your heart and stops it.'],
  burn: ['You burn, and then you are done burning.'],
  heartAttack: ['Your heart bursts. You die of fear, as people do down here.'],
};

export const FOE_DEATH = {
  undead: ['{target} collapses into a heap of bones.', '{target} falls apart, whatever held it together gone.', '{target} drops and is only remains again.'],
  beast: ['{target} goes down, legs still running.', '{target} gives one wet cough and lies still.', '{target} kicks twice and is meat.'],
  human: ['{target} folds around the wound and is still.', '{target} dies with a look of mild surprise.', '{target} sinks to the floor, hands full of its own blood.'],
  swarm: ['The swarm breaks and scatters into the cracks.', 'What is left of the swarm flees, squealing.'],
  eldritch: ['{target} deflates, and the smell arrives.', '{target} unravels into things that do not move.'],
  default: ['{target} dies.', '{target} goes down and stays down.'],
  executed: ['You harvest {target}.', 'You finish {target} the way a butcher finishes.'],
  bleed: ['{target} bleeds out and sags to the floor.', '{target} runs dry.'],
  burn: ['{target} burns down to a black shape.', '{target} drops, still alight.'],
  blight: ['{target} rots where it stands and slumps.'],
  expired: ['{target} comes apart; the spell that held it is spent.', 'The will leaves {target} and it falls in a heap.'],
};

export const STATUS_ON: Record<StatusId, { hero: string[]; foe: string[] }> = {
  bleed: { hero: ['You are bleeding.', 'Blood runs warm down your side.'], foe: ['{target} is bleeding.', '{target} leaves red prints on the stones.'] },
  blight: { hero: ['Rot gets into the wound. You can smell it already.', 'Your veins darken around the bite.'], foe: ['{target} sickens; its flesh goes soft and dark.', 'Blight takes hold in {target}.'] },
  burn: { hero: ['You are on fire.', 'Your clothes catch.'], foe: ['{target} is burning.', '{target} catches alight.'] },
  frostbite: { hero: ['Cold locks your joints.', 'Your fingers will not close properly.'], foe: ['{target} slows, rimed with frost.', 'Frost stiffens {target}.'] },
  shocked: { hero: ['Your muscles jump on their own.', 'Your teeth will not stop chattering.'], foe: ['{target} twitches helplessly.', 'Sparks crawl over {target}.'] },
  stun: { hero: ['You reel, stunned.', 'The floor tilts. You cannot find your feet.'], foe: ['{target} reels, stunned.', '{target} is knocked senseless.'] },
  blind: { hero: ['You cannot see.', 'Everything is a red-black smear.'], foe: ['{target} is blinded.', '{target} gropes at the air, sightless.'] },
  marked: { hero: ['You are marked. They all look at you now.', 'Something has singled you out.'], foe: ['{target} is marked.', 'You know exactly where {target} is weakest.'] },
  guard: { hero: ['You set your guard.'], foe: ['{target} sets its guard.'] },
  riposte: { hero: ['You wait for them to come.'], foe: ['{target} waits, weapon low.'] },
  regen: { hero: ['Your flesh begins to knit.'], foe: ['{target\'s} wounds begin to close.'] },
  hallowed: { hero: ['The ground under you is holy, for a while.'], foe: ['{target} is wreathed in a pale light.'] },
  frenzy: { hero: ['Red comes down over your eyes.'], foe: ['{target} works itself into a frenzy.', '{target} froths and comes on harder.'] },
  drowning: { hero: ['Black water closes over your face.', 'You are held under. Your lungs begin to burn.'], foe: ['{target} goes under, thrashing.', '{target} chokes on black water.'] },
};

export const HEAVY_BLEED = {
  hero: ['Blood pumps from you in gouts. This will not stop on its own.', 'You are bleeding badly. Tie it off or die.'],
  foe: ['Blood jets from {target} with every heartbeat.', '{target} is bleeding out.'],
};

export const STATUS_RESISTED = { hero: ['You shrug it off.', 'It does not take.'], foe: ['{target} shrugs it off.', '{target} is unmoved.'] };

export const STATUS_TICK: Partial<Record<StatusId, { hero: string[]; foe: string[] }>> = {
  bleed: { hero: ['You bleed.', 'Your blood keeps leaving.'], foe: ['{target} bleeds.', '{target} drips steadily.'] },
  blight: { hero: ['The rot works deeper.', 'Your blood feels thick and wrong.'], foe: ['{target} rots a little more.', 'Blight eats at {target}.'] },
  burn: { hero: ['You burn.', 'The fire is still on you.'], foe: ['{target} burns.', 'Flames eat at {target}.'] },
  regen: { hero: ['Torn flesh knits.'], foe: ['{target} mends before your eyes.'] },
  shocked: { hero: ['Your limbs lock; the moment passes without you.'], foe: ['{target} convulses and loses its moment.'] },
  drowning: { hero: ['You swallow salt water and get no air.', 'Your chest heaves against the water and finds none of what it wants.'], foe: ['{target} retches brine.', '{target} fights for a breath it does not get.'] },
};

export const SKIPPED = {
  stun: { hero: ['You stand there, stunned, and the fight goes on without you.', 'You cannot make your body move.'], foe: ['{actor} sways, stunned.', '{actor} is too dazed to act.'] },
  surprised: { hero: ['You are caught flat-footed.'], foe: ['{actor} is caught flat-footed.'] },
  noAction: { hero: ['You find nothing you can do.'], foe: ['{actor} hesitates.', '{actor} circles, looking for an opening.'] },
  fleeFailed: { hero: ['You turn to run and find no opening.', 'They close around you. There is no way out yet.'], foe: [] as string[] },
};

export const FLEE = { success: ['You run, and the dark lets you.', 'You break away and do not look back.'] };

export const STRESS_LINES = {
  darkness: ['The dark presses in.', 'You are sure something just moved at the edge of the light.', 'Your torch shows less than it did.'],
  deathsDoor: ['You have seen how you die. It is not far off.'],
  wound: ['You look at what has been done to you. You should not have looked.'],
  critTaken: ['The pain is very clear and very large.'],
};

export const RESOLVE = {
  test: ['Your resolve is tested…', 'Something in you is about to give, one way or the other.'],
  affliction: ['Something in you gives way. You are {name}.', 'Your mind finds a way out, and takes it. {name}.'],
  virtue: ['Something in you holds. You are {name}.', 'At the bottom of the fear there is a floor. {name}.'],
};

export const AFFLICTION_NAMES: Record<AfflictionId, string> = {
  paranoid: 'Paranoid',
  hopeless: 'Hopeless',
  masochistic: 'Masochistic',
  frenzied: 'Frenzied',
  fearful: 'Fearful',
  irrational: 'Irrational',
};

export const VIRTUE_NAMES: Record<VirtueId, string> = {
  stalwart: 'Stalwart',
  courageous: 'Courageous',
  focused: 'Focused',
  vigorous: 'Vigorous',
  powerful: 'Powerful',
};

export const ACT_OUT = {
  skipTurn: ['You do nothing. It seems the wisest course.', 'You stand and stare while the moment goes by.'],
  attackSelf: ['You turn the weapon on yourself. It helps, a little.', 'You need to feel something you chose. You cut.'],
  refuseHeal: ['You will not be healed. Not by that. Not now.', 'You push the remedy away.'],
  refuseItem: ['You will not touch it. It is not safe. Nothing is.', 'Your hand stops halfway to your belt and will not go on.'],
  randomSkill: ['You lash out at whatever is nearest.', 'You stop thinking and start hitting.'],
  flee: ['You have to get out. You have to get out.', 'Your nerve breaks; you bolt.'],
};

export const ITEM_USE = {
  generic: ['You use the {name}.', 'You reach for the {name}.'],
  heal: ['You use the {name}. The wounds close a little.', 'The {name} does its work; flesh crawls shut.'],
  throwAt: ['You throw the {name}.', 'The {name} leaves your hand.'],
  coat: ['You work the {name} along the edge of your weapon.'],
  light: ['Fresh flame. The dark steps back.', 'You light a new torch from the stub of the old.'],
  treat: ['You set and bind it as best you can.', 'It is ugly work, quickly done.'],
};

export const SPELL = {
  crumble: ['The scroll crumbles to ash in your hand.', 'The last word spoken, the parchment falls to cinders.'],
  failed: ['The words will not come ({name}).', 'The spell slips away from you ({name}).'],
  blood: ['You pay in blood.', 'The price is taken from your veins.'],
};

export const SUMMON = {
  hero: ['{target} rises to fight for you.', '{target} stands, and waits for your word.'],
  foe: ['{target} joins the fight.', 'More of them: {target}.'],
};

export const CORPSE_USED = ['The corpse is used up.', 'What was a body is now only fuel.'];
export const HEAL_LINES = { foe: ['{target\'s} wounds close.', '{target} is whole again, or nearly.'] };
export const LIFESTEAL = { hero: ['Their blood mends you.'], foe: ['{actor} grows stronger on what it took.'] };
export const LIGHT_LINES = { dimmer: ['The torch gutters; the dark comes a step closer.', 'Your light is failing.'], brighter: ['The light swells.'] };
/** ADR 0024: the price of an improvised blow. */
export const RECOIL = {
  stump: ['The stump tears open again.', 'Something in the ruined arm gives; it bleeds.'],
  head: ['Your skull rings with it.', 'Lights burst behind your eyes.'],
};
export const CORPSE_EATEN = ['You feed. It is easier each time.', 'You take what the dead no longer need.'];

/** R5: the fight has gone on too long. */
export const ESCALATION = {
  begin: [
    'The dark loses patience. Every blow lands harder now, yours and theirs; nothing of theirs heals any more, and Death\'s Door grows heavier.',
    'Something in the dark is tired of waiting. Every blow bites deeper, on both sides; their wounds stop closing, and yours will not be refused for long.',
  ],
};

export const END = {
  victory: ['It is over. Nothing here is moving but you.', 'Silence. You are the only thing left standing.', 'The last of them is still. You remember to breathe.'],
  defeat: ['The dungeon keeps you.', 'This is where they will find you, if anyone looks.'],
  fled: ['You live. That will have to be enough.', 'Behind you, they do not follow. Not yet.'],
};

