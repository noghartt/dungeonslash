/**
 * Enemy skills (`enemy_*`). Owner: sim-combat.
 *
 * From an enemy's point of view `side: 'enemy'` is the hero's side, which has ranks too (contract-2): alone the
 * hero stands in rank 1; a summon stands in front (rank 1) and the hero steps back to rank 2. So a melee skill
 * (ranks [1]) hits the thrall while it stands, reach skills ([1, 2]) and ranged ones (any rank) can pick the hero.
 * `userRanks` limits where the USER may stand (archers and casters fight differently once they are dragged to
 * the front).
 *
 * Damage numbers are for a level-1 creature; `EnemyDef.scaling` raises them per level.
 * Log templates: `{actor}` "the ghoul", `{actor's}` "the ghoul's", `{target}` "you", `{target's}` "your",
 * `{part}` "left arm". Sentences are capitalised by the engine.
 */
import type { DamageType, EnemySkillId, Rank, SfxId } from '../ids';
import type { Effect, SkillAnim, SkillDef, TargetSpec } from '../../sim/types';

const ANY: Rank[] = [1, 2, 3, 4];
/** Melee: the front rank of the hero's side (the hero, or the summon standing in front of the hero). */
const MELEE: TargetSpec = { side: 'enemy', ranks: [1], scope: 'single' };
/** Pole arms, chains, tongues: the first two ranks. */
const REACH: TargetSpec = { side: 'enemy', ranks: [1, 2], scope: 'single' };
/** Arrows, bolts, curses, voices: anyone. */
const FOE: TargetSpec = { side: 'enemy', ranks: ANY, scope: 'single' };
const FOES: TargetSpec = { side: 'enemy', ranks: ANY, scope: 'all' };
/** `count` separate hits, each on a random target in the given ranks (melee flurries: the front rank). */
const foeHits = (count: number, ranks: Rank[] = [1]): TargetSpec => ({ side: 'enemy', ranks, scope: 'random', count });
const SELF: TargetSpec = { side: 'self', ranks: [], scope: 'single' };
const ALLY: TargetSpec = { side: 'ally', ranks: ANY, scope: 'single' };
const ALLIES: TargetSpec = { side: 'ally', ranks: ANY, scope: 'all' };

interface Opts {
  desc?: string;
  acc?: number;
  crit?: number;
  called?: SkillDef['calledShot'];
  cd?: number;
  userRanks?: Rank[];
  target?: TargetSpec;
  pierce?: number;
  sever?: number;
  /** Effects after the damage. */
  then?: Effect[];
  anim?: SkillAnim;
  sfx?: SfxId;
  log: string[];
}

function finish(def: SkillDef, o: Opts): SkillDef {
  if (o.crit !== undefined) def.critBonus = o.crit;
  if (o.called) def.calledShot = o.called;
  if (o.cd) def.cost = { cooldown: o.cd };
  if (o.userRanks) def.userRanks = o.userRanks;
  if (o.sfx) def.sfx = o.sfx;
  return def;
}

/** A damaging attack. */
function atk(id: EnemySkillId, name: string, type: DamageType, min: number, max: number, o: Opts): SkillDef {
  const dmg: Extract<Effect, { kind: 'damage' }> = { kind: 'damage', damageType: type, amount: { min, max } };
  if (o.pierce !== undefined) dmg.armorPierce = o.pierce;
  if (o.sever !== undefined) dmg.severChance = o.sever;
  return finish(
    {
      id,
      name,
      description: o.desc ?? name,
      source: 'enemy',
      target: o.target ?? MELEE,
      accuracy: o.acc ?? 85,
      effects: [dmg, ...(o.then ?? [])],
      anim: o.anim ?? 'swing_light',
      log: o.log,
    },
    o,
  );
}

/** A mental attack: stress, never HP. Cannot be dodged (it is heard, seen, understood). */
function dread(id: EnemySkillId, name: string, min: number, max: number, o: Opts): SkillDef {
  return finish(
    {
      id,
      name,
      description: o.desc ?? name,
      source: 'enemy',
      target: o.target ?? FOE,
      effects: [{ kind: 'damage', damageType: 'stress', amount: { min, max, scale: 'none' }, canCrit: false }, ...(o.then ?? [])],
      anim: o.anim ?? 'shriek',
      log: o.log,
    },
    o,
  );
}

/** No attack roll: buffs, heals, summons. */
function util(id: EnemySkillId, name: string, target: TargetSpec, effects: Effect[], o: Opts): SkillDef {
  return finish(
    { id, name, description: o.desc ?? name, source: 'enemy', target, effects, anim: o.anim ?? 'buff', log: o.log },
    o,
  );
}

const bleed = (chance: number, heavy = false): Effect =>
  heavy ? { kind: 'status', status: 'bleed', severity: 'heavy', duration: -1, chance } : { kind: 'status', status: 'bleed', severity: 'light', duration: 3, chance };
const blight = (chance: number, stacks = 1): Effect => ({ kind: 'status', status: 'blight', duration: 3, stacks, chance });
const stun = (chance: number): Effect => ({ kind: 'status', status: 'stun', duration: 1, chance });
const stress = (amount: number): Effect => ({ kind: 'stress', amount });
/** ADR 0029: held under water for two own turns (suffocation `potency` and panic every turn). */
const drown = (chance: number, potency?: number): Effect => (potency === undefined ? { kind: 'status', status: 'drowning', duration: 2, chance } : { kind: 'status', status: 'drowning', duration: 2, potency, chance });
const frostbite = (chance: number): Effect => ({ kind: 'status', status: 'frostbite', duration: 2, chance });
/** post-MVP item durability (ADR 0031): rust, acid and crushing blows wear the hero's gear beyond the blow itself. */
const wears = (amount: number, what: 'armor' | 'weapon' | 'all' = 'armor'): Effect => ({ kind: 'wearGear', amount, what });
const selfHeal = (min: number, max: number): Effect => ({ kind: 'heal', to: 'self', amount: { min, max, scale: 'none' } });

export const ENEMY_SKILL_DEFS: readonly SkillDef[] = [
  // === Ossuary ===================================================================================================
  atk('enemy_rusty_slash', 'Rusty Slash', 'slash', 4, 7, {
    then: [bleed(0.2), wears(1)],
    sfx: 'swing_light',
    log: ['{actor} drags a rusted edge across {target\'s} {part}.', '{actor\'s} notched blade chews into {target\'s} {part}.', 'Rust and bone-dust grind into {target\'s} {part} as {actor} cuts.'],
  }),
  atk('enemy_shield_shove', 'Shield Shove', 'blunt', 2, 4, {
    then: [stun(0.2)],
    cd: 3,
    anim: 'slam',
    sfx: 'block_shield',
    log: ['{actor} rams a rotten shield into {target\'s} {part}.', '{actor} shoulders into {target}, shield first.'],
  }),
  atk('enemy_bone_arrow', 'Bone Arrow', 'pierce', 4, 7, {
    target: FOE,
    acc: 82,
    userRanks: [2, 3, 4],
    anim: 'shoot',
    sfx: 'swing_light',
    log: ['{actor\'s} arrow, fletched with hair, sticks in {target\'s} {part}.', 'A bone-tipped shaft thuds into {target\'s} {part}.'],
  }),
  atk('enemy_aimed_shot', 'Aimed Shot', 'pierce', 6, 10, {
    target: FOE,
    acc: 80,
    crit: 10,
    called: { parts: ['head'], weight: 4 },
    cd: 3,
    userRanks: [2, 3, 4],
    anim: 'shoot',
    sfx: 'swing_light',
    log: ['{actor} takes its time; the arrow goes for {target\'s} {part}.', 'An empty socket sights along the shaft. It finds {target\'s} {part}.'],
  }),
  atk('enemy_bow_bash', 'Bow Bash', 'blunt', 2, 4, {
    userRanks: [1],
    anim: 'slam',
    sfx: 'hit_bone',
    log: ['{actor} clubs {target\'s} {part} with the stave of its bow.'],
  }),
  atk('enemy_ghoul_claw', 'Rake', 'slash', 5, 8, {
    called: { parts: ['head'], weight: 2 },
    then: [bleed(0.35)],
    anim: 'claw',
    sfx: 'hit_flesh',
    log: ['{actor\'s} claws open {target\'s} {part}.', '{actor} rakes filthy nails through {target\'s} {part}.', 'Grave-dirt nails plough furrows in {target\'s} {part}.'],
  }),
  atk('enemy_ghoul_bite', 'Carrion Bite', 'pierce', 6, 9, {
    acc: 80,
    then: [blight(0.35), selfHeal(2, 4)],
    cd: 2,
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['{actor} sinks its teeth into {target\'s} {part} and worries at it.', '{actor} tears a mouthful out of {target\'s} {part} and swallows.'],
  }),
  dread('enemy_ghoul_howl', 'Hungry Howl', 7, 10, {
    cd: 4,
    sfx: 'monster_screech',
    log: ['{actor} howls with its mouth still full.', '{actor} throws back its head; the sound is almost a word.'],
  }),
  atk('enemy_swarm_gnaw', 'Gnaw', 'pierce', 2, 3, {
    target: foeHits(2),
    acc: 86,
    then: [blight(0.1)],
    anim: 'bite',
    sfx: 'rat_squeal',
    log: ['Dozens of yellow teeth find {target\'s} {part}.', 'The swarm boils up {target\'s} {part}, biting.', 'Bone rats strip a patch of {target\'s} {part} to the red.'],
  }),
  atk('enemy_swarm_overrun', 'Overrun', 'pierce', 1, 2, {
    target: foeHits(3),
    acc: 85,
    then: [stress(2)],
    cd: 3,
    anim: 'bite',
    sfx: 'rat_squeal',
    log: ['The swarm goes over {target} like a wave; something bites {target\'s} {part}.', 'Rats under the armour, at {target\'s} {part}.'],
  }),
  atk('enemy_dark_bolt', 'Dark Bolt', 'occult', 5, 8, {
    target: FOE,
    acc: 88,
    anim: 'cast',
    sfx: 'spell_occult',
    log: ['{actor} points; something cold passes through {target\'s} {part}.', 'A bolt of grave-dark from {actor} numbs {target\'s} {part}.'],
  }),
  dread('enemy_grave_whisper', 'Grave Whisper', 8, 11, {
    cd: 2,
    anim: 'cast',
    sfx: 'debuff',
    log: ['{actor} whispers the name on the grave that is waiting for {target}.', '{actor} recites the dates of a life. It is {target\'s}.'],
  }),
  util('enemy_bone_mend', 'Bone Mend', ALLY, [{ kind: 'heal', amount: { min: 8, max: 12, scale: 'none' } }], {
    cd: 3,
    anim: 'cast',
    sfx: 'skeleton_rattle',
    log: ['{actor} mutters; cracked bone knits on {target}.', 'At {actor\'s} word splinters crawl back into place on {target}.'],
  }),
  util(
    'enemy_raise_dead',
    'Raise Dead',
    SELF,
    [{ kind: 'consumeCorpse' }, { kind: 'summon', creature: 'skeleton_soldier', side: 'enemy' }],
    {
      cd: 5,
      anim: 'cast',
      sfx: 'skeleton_rattle',
      log: ['{actor} calls, and a corpse stands up out of its meat.', 'At {actor\'s} gesture the dead thing gets up again, lighter.'],
    },
  ),
  atk('enemy_grave_cleave', 'Grave Cleave', 'slash', 9, 13, {
    then: [bleed(0.3)],
    anim: 'swing_heavy',
    sfx: 'swing_heavy',
    log: ['{actor\'s} barrow-blade hews into {target\'s} {part}.', '{actor} swings like a man splitting wood; {target\'s} {part} is the wood.'],
  }),
  atk('enemy_crushing_blow', 'Crushing Blow', 'blunt', 12, 17, {
    acc: 80,
    pierce: 0.3,
    then: [stun(0.3), { kind: 'wound', wound: 'fracture', chance: 0.25 }, wears(3)],
    cd: 3,
    anim: 'swing_heavy',
    sfx: 'bone_crunch',
    log: ['{actor} brings the pommel down on {target\'s} {part}. Something inside gives.', '{actor\'s} blow lands on {target\'s} {part} with the sound of a wet branch.'],
  }),
  util(
    'enemy_shield_wall',
    'Shield Wall',
    SELF,
    [
      { kind: 'status', status: 'guard', duration: 1, potency: 50 },
      { kind: 'status', status: 'riposte', duration: 1, potency: 70 },
    ],
    { cd: 3, anim: 'guard', sfx: 'block_shield', log: ['{actor} sets its tower shield and waits behind it.', '{actor} raises the shield; one cold light watches over the rim.'] },
  ),
  dread('enemy_deathly_presence', 'Deathly Presence', 9, 12, {
    cd: 4,
    sfx: 'stress_heartbeat',
    log: ['{actor} simply looks at {target}. It has killed better.', 'The cold that comes off {actor} gets in under the ribs.'],
  }),

  // === Crimson Cathedral =========================================================================================
  atk('enemy_sacrificial_knife', 'Sacrificial Knife', 'slash', 5, 8, {
    crit: 5,
    then: [bleed(0.4)],
    anim: 'stab',
    sfx: 'swing_light',
    log: ['{actor} opens {target\'s} {part} the way offerings are opened.', '{actor\'s} curved knife draws a red line across {target\'s} {part}.'],
  }),
  util('enemy_blood_frenzy', 'Blood Frenzy', SELF, [{ kind: 'status', status: 'frenzy', duration: 3 }], {
    cd: 5,
    sfx: 'monster_growl',
    log: ['{actor} smears its own blood over its eyes and laughs.', '{actor} bites through its lip and comes on, grinning red.'],
  }),
  dread('enemy_dark_chant', 'Dark Chant', 5, 8, {
    cd: 3,
    sfx: 'debuff',
    log: ['{actor} chants the verse about what is done to the unbled.', '{actor\'s} chant has {target\'s} name in it.'],
  }),
  atk('enemy_scourge', 'Scourge', 'slash', 3, 5, {
    target: foeHits(2),
    then: [bleed(0.3)],
    sfx: 'swing_light',
    log: ['{actor\'s} barbed scourge wraps {target\'s} {part} and tears free.', 'Hooks on leather strip skin from {target\'s} {part}.'],
  }),
  util(
    'enemy_self_flagellate',
    'Mortify',
    SELF,
    [
      { kind: 'damage', damageType: 'slash', amount: { min: 3, max: 5, scale: 'none' }, canCrit: false },
      { kind: 'status', status: 'frenzy', duration: 3 },
    ],
    { cd: 4, sfx: 'hit_flesh', log: ['{actor} lays the scourge across its own back and shudders with joy.', '{actor} flogs itself bloody, eyes rolled white.'] },
  ),
  dread('enemy_ecstatic_wail', 'Ecstatic Wail', 8, 11, {
    cd: 3,
    sfx: 'monster_screech',
    log: ['{actor} wails in rapture. It wants {target} to feel this too.', '{actor\'s} scream of joy goes on far too long.'],
  }),
  atk('enemy_hound_bite', 'Hamstring Bite', 'pierce', 6, 9, {
    called: { parts: ['leg'], weight: 2 },
    then: [bleed(0.3)],
    anim: 'bite',
    sfx: 'monster_growl',
    log: ['{actor} clamps its jaws on {target\'s} {part} and shakes.', '{actor} goes in low; teeth meet in {target\'s} {part}.'],
  }),
  atk('enemy_hound_maul', 'Maul', 'slash', 8, 12, {
    acc: 82,
    then: [bleed(0.15, true), bleed(0.4)],
    cd: 3,
    anim: 'claw',
    sfx: 'gore_squelch',
    log: ['{actor} bears {target} down and tears at the {part}.', '{actor} mauls {target\'s} {part}; cloth, skin and meat come away together.'],
  }),
  dread('enemy_hound_howl', 'Baying', 5, 8, {
    then: [{ kind: 'status', status: 'marked', duration: 2, chance: 0.5 }],
    cd: 4,
    sfx: 'monster_growl',
    log: ['{actor} bays, and things further in answer.', '{actor} gives tongue: the hunt knows where {target} is.'],
  }),
  atk('enemy_blood_bolt', 'Blood Bolt', 'occult', 6, 9, {
    target: FOE,
    acc: 88,
    then: [selfHeal(2, 4)],
    anim: 'cast',
    sfx: 'spell_blood',
    log: ['{actor} flicks a clot of boiling blood into {target\'s} {part}.', 'A red dart from {actor\'s} palm burrows into {target\'s} {part}.'],
  }),
  util('enemy_transfusion', 'Transfusion', ALLY, [{ kind: 'heal', amount: { min: 10, max: 14, scale: 'none' } }], {
    cd: 3,
    anim: 'cast',
    sfx: 'spell_blood',
    log: ['{actor} opens a vein; the blood crosses the air into {target}.', 'A red thread runs from {actor} to {target} and its wounds close.'],
  }),
  util(
    'enemy_hemorrhage_curse',
    'Hemorrhage',
    FOE,
    [
      { kind: 'status', status: 'bleed', severity: 'heavy', duration: -1, chance: 0.6 },
      { kind: 'status', status: 'marked', duration: 3 },
    ],
    { cd: 4, anim: 'cast', sfx: 'spell_blood', log: ['{actor} makes a fist, and {target\'s} old wounds remember.', '{actor} speaks one word. {target\'s} nose begins to run red.'] },
  ),
  dread('enemy_sermon_of_blood', 'Sermon of Blood', 9, 12, {
    cd: 3,
    anim: 'cast',
    sfx: 'debuff',
    log: ['{actor} preaches. The worst of it is how reasonable it sounds.', '{actor\'s} sermon describes, tenderly, the emptying of {target}.'],
  }),
  atk('enemy_draining_bite', 'Draining Bite', 'pierce', 6, 9, {
    acc: 82,
    called: { parts: ['head', 'torso'], weight: 2 },
    then: [selfHeal(5, 8), bleed(0.4)],
    cd: 2,
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['{actor} fastens on {target\'s} {part} and drinks.', '{actor\'s} mouth closes over {target\'s} {part}. It swallows twice.'],
  }),
  atk('enemy_claw_flurry', 'Claw Flurry', 'slash', 3, 5, {
    target: foeHits(2),
    acc: 86,
    then: [bleed(0.2)],
    anim: 'claw',
    sfx: 'hit_flesh',
    log: ['{actor\'s} nails score {target\'s} {part}.', '{actor} slashes at {target\'s} {part}, too fast to follow.'],
  }),
  dread('enemy_mesmerize', 'Mesmerize', 6, 9, {
    then: [stun(0.3)],
    cd: 4,
    anim: 'cast',
    sfx: 'debuff',
    log: ['{actor} catches {target\'s} eye and holds it.', '{actor} smiles, and for a moment {target} wants to go to it.'],
  }),
  atk('enemy_executioner_chop', 'Chop', 'slash', 11, 16, {
    acc: 82,
    // He takes legs: a hero on one leg is slow, a hero without a sword arm is no fight at all.
    called: { parts: ['leg'], weight: 2.5 },
    sever: 0.3,
    then: [bleed(0.2, true), bleed(0.3)],
    anim: 'swing_heavy',
    sfx: 'swing_heavy',
    log: ['{actor} chops at {target\'s} {part} as at a block.', '{actor\'s} great axe comes down on {target\'s} {part}.'],
  }),
  atk('enemy_headsman_swing', 'Headsman\'s Swing', 'slash', 14, 20, {
    acc: 75,
    crit: 10,
    called: { parts: ['head'], weight: 5 },
    cd: 4,
    anim: 'swing_heavy',
    sfx: 'swing_heavy',
    log: ['{actor} measures the distance to {target\'s} neck, then swings for the {part}.', '{actor} swings from the heels at {target\'s} {part}.'],
  }),
  atk('enemy_chain_drag', 'Chain Drag', 'blunt', 5, 8, {
    target: REACH,
    then: [stun(0.3)],
    cd: 3,
    anim: 'throw',
    sfx: 'hit_armor',
    log: ['{actor\'s} chain whips around {target\'s} {part} and hauls.', '{actor} throws a loop of chain over {target} and drags it tight on the {part}.'],
  }),
  dread('enemy_condemn', 'Condemn', 8, 11, {
    then: [{ kind: 'status', status: 'marked', duration: 3 }],
    cd: 4,
    anim: 'buff',
    sfx: 'death_bell',
    log: ['{actor} points the axe at {target} and reads the sentence.', '{actor} chalks a cross on the block and looks at {target}.'],
  }),

  // === Bosses: Ossuary ===========================================================================================
  atk('enemy_warden_glaive', 'Ossuary Glaive', 'slash', 9, 13, {
    target: REACH,
    then: [bleed(0.35)],
    anim: 'swing_heavy',
    sfx: 'swing_heavy',
    log: ['{actor\'s} glaive of fused femurs shears into {target\'s} {part}.', '{actor} brings the bone glaive round in a flat arc through {target\'s} {part}.'],
  }),
  atk('enemy_warden_sweep', 'Charnel Sweep', 'blunt', 6, 9, {
    target: FOES,
    acc: 82,
    then: [stun(0.15)],
    cd: 3,
    anim: 'slam',
    sfx: 'bone_crunch',
    log: ['{actor} sweeps the floor clear; the haft catches {target\'s} {part}.', 'A wall of bone hits {target} in the {part}.'],
  }),
  util('enemy_bone_cage', 'Rib Cage', SELF, [{ kind: 'status', status: 'guard', duration: 2, potency: 35 }], {
    cd: 6,
    anim: 'guard',
    sfx: 'skeleton_rattle',
    log: ['{actor\'s} ribs swing shut around its heart-lantern.', 'Bone slides over bone; {actor} closes like a gate.'],
  }),
  dread('enemy_rattling_roar', 'Rattling Roar', 10, 14, {
    target: FOES,
    cd: 4,
    sfx: 'boss_roar',
    log: ['Every skull in {actor} opens its jaw at once.', '{actor} roars with a thousand borrowed mouths.'],
  }),
  util('enemy_call_the_interred', 'Call the Interred', SELF, [{ kind: 'summon', creature: 'skeleton_soldier', side: 'enemy' }], {
    cd: 6,
    anim: 'cast',
    sfx: 'skeleton_rattle',
    log: ['{actor} knocks on a wall niche. What is inside knocks back, and climbs out.', '{actor} gives up a few of its own bones; they assemble and salute.'],
  }),
  atk('enemy_marrow_storm', 'Marrow Storm', 'pierce', 3, 5, {
    target: foeHits(4, ANY),
    acc: 84,
    then: [bleed(0.25)],
    cd: 3,
    anim: 'breath',
    sfx: 'bone_crunch',
    log: ['A storm of bone splinters; one buries itself in {target\'s} {part}.', 'Shards of the Warden itself flense {target\'s} {part}.'],
  }),
  atk('enemy_mother_gnaw', 'Gnaw', 'pierce', 8, 11, {
    then: [blight(0.4)],
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['{actor\'s} incisors, long as daggers, go through {target\'s} {part}.', '{actor} gnaws at {target\'s} {part} with a sound like a saw.'],
  }),
  atk('enemy_tail_lash', 'Tail Lash', 'blunt', 6, 9, {
    target: FOES,
    then: [stun(0.25)],
    cd: 3,
    anim: 'slam',
    sfx: 'hit_flesh',
    log: ['{actor\'s} naked tail, thick as a thigh, whips across {target\'s} {part}.', 'The tail comes round out of the dark and takes {target} in the {part}.'],
  }),
  util('enemy_birth_brood', 'Birth Brood', SELF, [{ kind: 'summon', creature: 'bone_rat_swarm', side: 'enemy' }], {
    cd: 6,
    anim: 'buff',
    sfx: 'rat_squeal',
    log: ['{actor\'s} belly splits along a seam and pours out young.', 'A litter spills wet and squealing from {actor} and comes on at once.'],
  }),
  atk('enemy_plague_breath', 'Plague Breath', 'blight', 4, 6, {
    target: FOES,
    acc: 92,
    then: [blight(0.7)],
    cd: 4,
    anim: 'breath',
    sfx: 'monster_growl',
    log: ['{actor} exhales the inside of a mass grave over {target}.', 'A yellow breath rolls over {target\'s} {part} and the skin puckers.'],
  }),
  dread('enemy_mother_squeal', 'Brood Squeal', 7, 10, {
    target: FOES,
    cd: 4,
    sfx: 'rat_squeal',
    log: ['{actor} squeals, and the walls squeal back.', 'The sound {actor} makes is answered from every hole in the room.'],
  }),
  dread('enemy_choir_dirge', 'Dirge', 8, 11, {
    target: FOES,
    cd: 4,
    sfx: 'monster_screech',
    log: ['The Choir sings. It is a hymn {target} knew as a child, with the words changed.', 'A hundred mouths find the same note and hold it against {target\'s} skull.'],
  }),
  atk('enemy_gnashing', 'Gnashing', 'pierce', 4, 6, {
    target: foeHits(3),
    then: [bleed(0.3)],
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['One of {actor\'s} mouths closes on {target\'s} {part}.', 'Teeth, and behind them more teeth, meet in {target\'s} {part}.'],
  }),
  atk('enemy_swallow', 'Swallow', 'blunt', 11, 15, {
    acc: 78,
    then: [stun(0.3), stress(4), wears(2)],
    cd: 4,
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['The great maw takes {target} to the {part} and begins to chew.', '{actor} gets its largest mouth around {target\'s} {part} and bites down.'],
  }),
  util(
    'enemy_discord',
    'Discord',
    FOE,
    [
      { kind: 'status', status: 'shocked', duration: 2, chance: 0.7 },
      { kind: 'status', status: 'blind', duration: 2, chance: 0.5 },
      { kind: 'stress', amount: 5 },
    ],
    { cd: 4, anim: 'shriek', sfx: 'monster_screech', log: ['Half the Choir goes sharp. {target\'s} teeth ache; the room doubles.', 'The harmony breaks on purpose, inside {target\'s} head.'] },
  ),
  atk('enemy_tentacle_lash', 'Tongue Lash', 'slash', 7, 10, {
    target: REACH,
    then: [bleed(0.3)],
    anim: 'claw',
    sfx: 'hit_flesh',
    log: ['A tongue studded with milk teeth rasps the skin off {target\'s} {part}.', '{actor\'s} long tongue wraps {target\'s} {part} and pulls a layer away.'],
  }),
  atk('enemy_crescendo', 'Crescendo', 'occult', 8, 11, {
    target: FOES,
    acc: 95,
    then: [stress(5)],
    cd: 4,
    anim: 'shriek',
    sfx: 'boss_roar',
    log: ['The hymn peaks. Blood runs from {target\'s} ears onto the {part}.', 'The Crescendo lands on {target} like a dropped bell.'],
  }),

  // === Bosses: Crimson Cathedral =================================================================================
  atk('enemy_censer_swing', 'Censer Swing', 'blunt', 8, 12, {
    then: [{ kind: 'status', status: 'burn', duration: 2, chance: 0.4 }],
    anim: 'swing_heavy',
    sfx: 'hit_armor',
    log: ['{actor\'s} smoking censer cracks against {target\'s} {part}, scattering coals.', '{actor} swings the censer on its chain into {target\'s} {part}.'],
  }),
  dread('enemy_blood_sermon', 'Blood Sermon', 7, 10, {
    target: FOES,
    cd: 3,
    anim: 'cast',
    sfx: 'debuff',
    log: ['{actor} preaches of the good blood, and looks at {target\'s} throat while he does.', '"Kneel," says {actor}, kindly. {target\'s} knees consider it.'],
  }),
  util('enemy_sanguine_blessing', 'Sanguine Blessing', SELF, [{ kind: 'status', status: 'regen', duration: 3, potency: 5 }], {
    cd: 5,
    anim: 'buff',
    sfx: 'spell_blood',
    log: ['{actor} drinks from the chalice. His wounds drink too.', '{actor} anoints himself; the red runs upward into the cuts.'],
  }),
  atk('enemy_crimson_bolt', 'Crimson Bolt', 'occult', 8, 11, {
    target: FOE,
    acc: 90,
    then: [bleed(0.4)],
    anim: 'cast',
    sfx: 'spell_blood',
    log: ['{actor} casts a lance of clotted blood through {target\'s} {part}.', 'A crimson bolt from {actor\'s} ringed hand opens {target\'s} {part}.'],
  }),
  atk('enemy_vicar_rend', 'Rend', 'slash', 5, 8, {
    target: foeHits(2),
    acc: 86,
    then: [bleed(0.4)],
    anim: 'claw',
    sfx: 'gore_squelch',
    log: ['The beast that was the Vicar rakes {target\'s} {part} to the bone.', 'Claws still wearing rings tear through {target\'s} {part}.'],
  }),
  atk('enemy_vicar_pounce', 'Pounce', 'blunt', 10, 14, {
    acc: 80,
    then: [stun(0.35), bleed(0.3, true)],
    cd: 3,
    anim: 'slam',
    sfx: 'monster_growl',
    log: ['{actor} leaps the length of the nave and lands on {target\'s} {part}.', '{actor} bears {target} to the flagstones, all its weight on the {part}.'],
  }),
  dread('enemy_blood_howl', 'Blood Howl', 8, 11, {
    target: FOES,
    then: [{ kind: 'status', status: 'frenzy', duration: 3, to: 'self' }],
    cd: 4,
    sfx: 'boss_roar',
    log: ['{actor} howls through a mouth that has too far to open.', 'The howl still has the Vicar\'s voice somewhere in it.'],
  }),
  atk('enemy_vicar_gorge', 'Gorge', 'pierce', 9, 13, {
    acc: 82,
    then: [selfHeal(10, 14), bleed(0.5)],
    cd: 3,
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['{actor} buries its muzzle in {target\'s} {part} and gorges.', '{actor} feeds from {target\'s} {part} in great gulps.'],
  }),
  util(
    'enemy_stigmata',
    'Stigmata',
    FOE,
    [
      { kind: 'damage', damageType: 'occult', amount: { min: 4, max: 7 }, canCrit: false },
      { kind: 'status', status: 'bleed', severity: 'heavy', duration: -1, chance: 0.35 },
    ],
    { anim: 'cast', sfx: 'spell_blood', log: ['{actor} shows its palms. Holes open in {target\'s} own.', 'The Saint\'s wounds appear on {target}, one by one.'] },
  ),
  dread('enemy_saint_tears', 'Tears of the Saint', 7, 10, {
    target: FOES,
    cd: 3,
    anim: 'cast',
    sfx: 'debuff',
    log: ['{actor} weeps red. {target} finds they are weeping too.', 'The Saint cries for {target}, already, as for the dead.'],
  }),
  atk('enemy_martyr_embrace', 'Martyr\'s Embrace', 'pierce', 9, 13, {
    acc: 82,
    then: [bleed(0.5), selfHeal(6, 9)],
    cd: 3,
    anim: 'slam',
    sfx: 'gore_squelch',
    log: ['{actor} takes {target} in its arms; the nails in them go through {target\'s} {part}.', '{actor} embraces {target}. The thorns do the rest to the {part}.'],
  }),
  util('enemy_false_miracle', 'False Miracle', ALLIES, [{ kind: 'heal', amount: { min: 8, max: 11, scale: 'none' } }, { kind: 'status', status: 'frenzy', duration: 2 }], {
    cd: 5,
    anim: 'cast',
    sfx: 'spell_holy',
    log: ['A red light falls on {target} and it rises, healed and howling.', 'The Saint\'s miracle closes {target\'s} wounds and empties its eyes.'],
  }),
  util('enemy_call_pilgrims', 'Call the Pilgrims', SELF, [{ kind: 'summon', creature: 'blood_cultist', side: 'enemy', turns: 4 }], {
    cd: 5,
    anim: 'cast',
    sfx: 'death_bell',
    log: ['A bell tolls somewhere above. A pilgrim crawls in on its knees and stands.', '{actor} raises a hand; a worshipper answers with a knife.'],
  }),
  atk('enemy_rain_of_blood', 'Rain of Blood', 'occult', 5, 8, {
    target: FOES,
    acc: 95,
    then: [bleed(0.4), stress(3)],
    cd: 3,
    anim: 'cast',
    sfx: 'spell_blood',
    log: ['It rains indoors, warm and red; where it lands on {target\'s} {part} it burns.', 'The vault weeps blood on {target}.'],
  }),
  atk('enemy_bridal_kiss', 'Bridal Kiss', 'pierce', 8, 11, {
    acc: 85,
    called: { parts: ['head', 'torso'], weight: 2 },
    then: [selfHeal(3, 5), bleed(0.35)],
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['{actor} kisses {target\'s} {part}. Her teeth are behind it.', '{actor} lifts her veil just far enough to drink from {target\'s} {part}.'],
  }),
  util(
    'enemy_veil_dance',
    'Veil Dance',
    SELF,
    [{ kind: 'buff', name: 'Veil Dance', turns: 2, positive: true, bonus: { modifiers: [{ target: 'dodge', kind: 'flat', value: 20 }] } }, { kind: 'status', status: 'riposte', duration: 2, potency: 45 }],
    { cd: 4, anim: 'buff', sfx: 'buff', log: ['{actor} turns, and turns, and is not where she was.', 'Red silk fills the air; the Bride is somewhere inside it.'] },
  ),
  dread('enemy_bride_mesmerize', 'Vow', 7, 10, {
    then: [stun(0.35)],
    cd: 4,
    anim: 'cast',
    sfx: 'debuff',
    log: ['"Do you take me," asks {actor}, and {target\'s} mouth starts to answer.', '{actor} holds out a ring. {target} has already reached for it.'],
  }),
  atk('enemy_talon_waltz', 'Talon Waltz', 'slash', 4, 7, {
    target: foeHits(3),
    acc: 86,
    then: [bleed(0.3)],
    cd: 2,
    anim: 'claw',
    sfx: 'hit_flesh',
    log: ['{actor} dances past; her nails part {target\'s} {part} in passing.', 'A step, a turn, and {target\'s} {part} is open.'],
  }),
  util('enemy_call_groom', 'Call the Grooms', SELF, [{ kind: 'summon', creature: 'vampire_thrall', side: 'enemy', turns: 4 }], {
    cd: 7,
    anim: 'cast',
    sfx: 'monster_screech',
    log: ['{actor} claps twice. One of her husbands drops from the rafters.', 'A pale groom in a rotted tailcoat answers {actor\'s} call.'],
  }),
  atk('enemy_wedding_feast', 'Wedding Feast', 'pierce', 12, 16, {
    acc: 82,
    then: [selfHeal(8, 12), bleed(0.4, true), stress(5)],
    cd: 4,
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['{actor} opens {target\'s} {part} with both hands and feeds like a bride at her table.', 'The feast begins at {target\'s} {part}.'],
  }),
  dread('enemy_bride_shriek', 'Widow\'s Shriek', 8, 11, {
    target: FOES,
    then: [{ kind: 'status', status: 'shocked', duration: 2, chance: 0.4 }],
    cd: 4,
    sfx: 'boss_roar',
    log: ['{actor} shrieks, and every candle in the cathedral gutters.', 'The Bride screams for all her dead husbands at once.'],
  }),

  // === Specials ==================================================================================================
  atk('enemy_mimic_chomp', 'Chomp', 'pierce', 9, 13, {
    called: { parts: ['arm'], weight: 4 },
    sever: 0.2,
    then: [bleed(0.4)],
    anim: 'bite',
    sfx: 'chest_open',
    log: ['The lid slams shut on {target\'s} {part}.', 'The chest bites. Iron-banded jaws close on {target\'s} {part}.'],
  }),
  atk('enemy_mimic_tongue', 'Tongue', 'blunt', 5, 8, {
    target: REACH,
    then: [stun(0.35)],
    cd: 3,
    anim: 'throw',
    sfx: 'gore_squelch',
    log: ['A tongue like a wet rope lashes around {target\'s} {part}.', 'The mimic\'s tongue hauls {target} off balance by the {part}.'],
  }),
  atk('enemy_mimic_spit', 'Digestive Spit', 'blight', 5, 8, {
    target: FOE,
    acc: 88,
    then: [blight(0.6, 2), wears(3, 'all')],
    cd: 3,
    anim: 'breath',
    sfx: 'gore_squelch',
    log: ['The mimic spits something that smokes on {target\'s} {part}.', 'A gout of stomach juice lands on {target\'s} {part} and starts to work.'],
  }),
  // What any creature does when every skill it knows needs a part it no longer has.
  atk('enemy_flail', 'Flail', 'blunt', 1, 3, {
    acc: 75,
    anim: 'slam',
    sfx: 'hit_flesh',
    log: ['{actor} throws what is left of itself at {target\'s} {part}.', '{actor} batters at {target\'s} {part} with a ruined stump.'],
  }),
  // ADR 0024 (the limb cliff, the creatures' side): what a creature with arms does once every arm is ruined. Its
  // armed skills (blades, bows, claws) are dropped and these take their share of its choices (engine:
  // src/sim/combat/enemy-ai.ts). They carry a `bodyAnim` for renderers.
  { ...atk('enemy_kick', 'Kick', 'blunt', 2, 5, {
    acc: 78,
    called: { parts: ['leg'], weight: 2 },
    then: [{ kind: 'gauge', amount: -150, chance: 0.3 }],
    anim: 'slam',
    sfx: 'hit_flesh',
    log: ['{actor} kicks at {target\'s} {part}.', 'Armless, {actor} drives a foot into {target\'s} {part}.'],
  }), bodyAnim: 'kick' },
  { ...atk('enemy_headbutt', 'Headbutt', 'blunt', 3, 5, {
    acc: 74,
    called: { parts: ['head'], weight: 3 },
    then: [stun(0.1)],
    cd: 2,
    anim: 'slam',
    sfx: 'bone_crunch',
    log: ['{actor} smashes its head into {target\'s} {part}.', '{actor} lunges forehead first at {target\'s} {part}.'],
  }), bodyAnim: 'headbutt' },
  { ...atk('enemy_bite', 'Bite', 'pierce', 2, 4, {
    acc: 80,
    then: [bleed(0.2)],
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['With nothing left to strike with, {actor} bites {target\'s} {part}.', '{actor\'s} teeth find {target\'s} {part}.'],
  }), bodyAnim: 'bite' },
  atk('enemy_thrall_strike', 'Bone Strike', 'slash', 5, 8, {
    acc: 88,
    sfx: 'hit_bone',
    log: ['{actor} hacks at {target\'s} {part} with a sharpened shin.', '{actor} stabs a splintered bone into {target\'s} {part}.'],
  }),
  atk('enemy_thrall_shove', 'Rattling Shove', 'blunt', 3, 5, {
    then: [stun(0.25)],
    cd: 3,
    anim: 'slam',
    sfx: 'skeleton_rattle',
    log: ['{actor} throws its whole clattering weight into {target\'s} {part}.'],
  }),

  // === Drowned Abbey (post-MVP, ADR 0029) ========================================================================
  // The abbey's own verbs: `drowning` (held under: suffocation and panic every turn), nets and coils that hamper
  // (negative buffs), tides that chill and DOUSE THE TORCH (`light` effects), and salt-water mending.
  // Gear (ADR 0031): salt water gets into everything (`wears(n, 'all')` on the tides: the armour on the part struck
  // and what is held), and an anchor or a coil crushes plate (`wears(2)`). Fixed amounts, never rolled.
  // Sounds: an explicit `sfx` wins over the audio director's cue by creature, so the abbey's own cues are named
  // here where they fit (the gurgle of a drowning, the bell under water, the eel's lash, a net hitting the water).
  // --- drowned monk ---
  atk('enemy_bell_flail', 'Bell Flail', 'blunt', 8, 11, {
    anim: 'swing_heavy',
    sfx: 'swing_heavy',
    log: ['{actor} brings a cracked bronze bell down on {target\'s} {part}. It rings under the skin.', '{actor\'s} drowned bell swings on its chain into {target\'s} {part}.', 'Verdigris and bone meet at {target\'s} {part} as {actor\'s} bell lands.'],
  }),
  atk('enemy_drag_under', 'Drag Under', 'blunt', 3, 5, {
    acc: 82,
    then: [drown(0.75, 3), stress(4)],
    cd: 3,
    anim: 'slam',
    sfx: 'sfx_drown_gurgle',
    log: ['{actor} folds swollen arms around {target} and bears down into the black water.', '{actor} takes {target} by the {part} and walks into the flood, as it once walked in itself.'],
  }),
  dread('enemy_drowned_toll', 'Drowned Toll', 6, 9, {
    cd: 4,
    anim: 'cast',
    sfx: 'sfx_tide_bell',
    log: ['{actor} tolls its bell. The note comes up through the water, late, from far below.', 'The cracked bell rings once for {target}. Something under the floor counts it.'],
  }),
  // --- fishman ---
  atk('enemy_trident_thrust', 'Trident Thrust', 'pierce', 5, 8, {
    target: REACH,
    pierce: 0.2,
    anim: 'thrust',
    sfx: 'swing_light',
    log: ['{actor} drives three barbed tines into {target\'s} {part}.', '{actor\'s} trident punches into {target\'s} {part} and comes out slow.', 'The fishman lunges; the tines find {target\'s} {part}.'],
  }),
  atk('enemy_gaff_hook', 'Gaff Hook', 'slash', 5, 8, {
    called: { parts: ['leg'], weight: 2.5 },
    then: [bleed(0.4), bleed(0.15, true), { kind: 'gauge', amount: -150, chance: 0.3 }],
    cd: 2,
    anim: 'swing_light',
    sfx: 'hit_flesh',
    log: ['{actor} sets a rusted hook in {target\'s} {part} and hauls, as it would land a fish.', '{actor\'s} gaff bites behind {target\'s} {part} and drags.'],
  }),
  util(
    'enemy_cast_net',
    'Cast Net',
    FOE,
    [{ kind: 'buff', name: 'Netted', turns: 2, positive: false, bonus: { modifiers: [{ target: 'dodge', kind: 'flat', value: -12 }, { target: 'speed', kind: 'more', value: -10 }] } }],
    { cd: 4, anim: 'throw', sfx: 'sfx_splash_step', log: ['{actor} throws a rotten net, corks and all, over {target}.', 'Wet cord and dead fish drop over {target\'s} shoulders; {actor} pulls the line tight.'] },
  ),
  // --- abyssal priest ---
  atk('enemy_brine_bolt', 'Brine Bolt', 'frost', 6, 9, {
    target: FOE,
    acc: 88,
    then: [frostbite(0.2)],
    anim: 'cast',
    sfx: 'spell_frost',
    log: ['{actor} flings a rope of freezing brine into {target\'s} {part}.', 'Deep water, colder than ice, strikes {target\'s} {part} from {actor\'s} lure.'],
  }),
  atk('enemy_call_the_tide', 'Call the Tide', 'frost', 4, 6, {
    target: FOES,
    acc: 92,
    then: [frostbite(0.3), wears(1, 'all'), { kind: 'light', amount: -5, to: 'self' }],
    cd: 4,
    anim: 'cast',
    sfx: 'spell_frost',
    log: ['{actor} raises the anchor-crozier and the tide comes when called: a cold wall over {target\'s} {part}.', 'The floor fills at {actor\'s} word. The water takes {target\'s} {part}, and the torch hisses.'],
  }),
  util('enemy_benediction_of_salt', 'Benediction of Salt', ALLY, [{ kind: 'heal', amount: { min: 8, max: 11, scale: 'none' } }], {
    cd: 3,
    anim: 'cast',
    sfx: 'heal',
    log: ['{actor} signs a wave over {target}; brine runs into its wounds and closes them.', 'Salt water crawls up {target} at {actor\'s} blessing and knits what was cut.'],
  }),
  dread('enemy_litany_of_the_deep', 'Litany of the Deep', 8, 11, {
    cd: 3,
    anim: 'cast',
    sfx: 'debuff',
    log: ['{actor} recites the depths, fathom by fathom, and {target} feels each one settle on the chest.', '{actor} names what waits under the abbey. {target} had hoped it had no name.'],
  }),
  // --- eel horror (elite) ---
  atk('enemy_lamprey_bite', 'Lamprey Bite', 'pierce', 10, 14, {
    // it goes for the trunk and holds on (and so spares the limbs a two-hander needs: measured, ADR 0029)
    called: { parts: ['torso'], weight: 3 },
    then: [bleed(0.4)],
    anim: 'bite',
    sfx: 'gore_squelch',
    log: ['{actor\'s} ring of hooked teeth fastens on {target\'s} {part} and begins to turn.', '{actor} latches onto {target\'s} {part} and drinks before it lets go.', 'The round maw closes over {target\'s} {part}; the rasp inside it works.'],
  }),
  atk('enemy_constrict', 'Constrict', 'blunt', 6, 9, {
    acc: 84,
    called: { parts: ['leg'], weight: 2 },
    then: [
      { kind: 'buff', name: 'Coiled', turns: 2, positive: false, bonus: { modifiers: [{ target: 'accuracy', kind: 'flat', value: -15 }, { target: 'dodge', kind: 'flat', value: -15 }] } },
      { kind: 'wound', wound: 'fracture', chance: 0.15 },
      wears(2),
    ],
    cd: 3,
    anim: 'slam',
    sfx: 'sfx_eel_lash',
    log: ['{actor} throws a loop of itself round {target\'s} {part} and tightens until something gives.', 'A coil thick as a thigh winds {target\'s} {part} and binds it to the body.'],
  }),
  atk('enemy_pull_under', 'Pull Under', 'blunt', 5, 8, {
    acc: 80,
    then: [drown(0.8, 3), stress(5)],
    cd: 4,
    anim: 'bite',
    sfx: 'sfx_drown_gurgle',
    log: ['{actor} takes {target} by the {part} and sinks back into its hole, and {target} goes with it.', 'The eel drops like a rope let go. {target} is dragged down by the {part} into black water.'],
  }),
  atk('enemy_eel_thrash', 'Thrash', 'blunt', 5, 7, {
    target: FOES,
    acc: 82,
    then: [stun(0.15)],
    cd: 4,
    anim: 'slam',
    sfx: 'sfx_eel_lash',
    log: ['{actor\'s} tail breaks the water and comes across {target\'s} {part} like a wet beam.', 'The whole length of {actor} whips round the chamber; {target\'s} {part} is in its way.'],
  }),
  // --- the Tidebound Abbess ---
  atk('enemy_anchor_flail', 'Anchor Flail', 'blunt', 10, 14, {
    target: REACH,
    then: [{ kind: 'wound', wound: 'fracture', chance: 0.15 }, wears(2)],
    anim: 'swing_heavy',
    sfx: 'swing_heavy',
    log: ['{actor} swings a ship\'s anchor on its chain into {target\'s} {part}.', 'Rusted flukes come round out of the dark and bury themselves in {target\'s} {part}.', 'The anchor falls on {target\'s} {part} with the weight of the hull it once held.'],
  }),
  atk('enemy_undertow', 'Undertow', 'blunt', 6, 9, {
    acc: 84,
    then: [drown(0.75, 3), stress(4)],
    cd: 3,
    anim: 'slam',
    sfx: 'sfx_drown_gurgle',
    log: ['The skirt of {actor} opens into arms; they take {target} by the {part} and pull down.', '{actor\'s} tentacles close on {target\'s} {part}. "Kneel," she says, and the water rises to help.'],
  }),
  dread('enemy_bells_beneath', 'Bells Beneath', 8, 11, {
    target: FOES,
    cd: 4,
    anim: 'cast',
    sfx: 'sfx_tide_bell',
    log: ['The little bells on {actor\'s} circlet ring, and under the floor the great ones answer.', '{actor} shakes her drowned bells. Every one of them is a name; one of them is {target\'s}.'],
  }),
  atk('enemy_flood_the_nave', 'Flood the Nave', 'frost', 5, 8, {
    target: FOES,
    acc: 92,
    then: [frostbite(0.4), wears(1, 'all'), { kind: 'light', amount: -8, to: 'self' }],
    cd: 4,
    anim: 'cast',
    sfx: 'spell_frost',
    log: ['{actor} raises a hand and the sea comes in through the doors, over {target\'s} {part}. The torch gutters.', 'The Pearl flares; the nave fills to {target\'s} {part} with water that has never seen the sun.'],
  }),
  util('enemy_call_the_drowned', 'Call the Drowned', SELF, [{ kind: 'summon', creature: 'drowned_monk', side: 'enemy', turns: 4 }], {
    cd: 6,
    anim: 'cast',
    sfx: 'sfx_tide_bell',
    log: ['{actor} rings for compline. A brother stands up out of the flood, streaming, to keep the office.', 'One of her monks rises through the floor at {actor\'s} bell, bringing the water with him.'],
  }),
  atk('enemy_riptide', 'Riptide', 'slash', 4, 7, {
    target: foeHits(3),
    acc: 86,
    then: [bleed(0.3)],
    cd: 2,
    anim: 'claw',
    sfx: 'sfx_eel_lash',
    log: ['A tentacle lashes out of the water and its sucker-hooks open {target\'s} {part}.', '{actor\'s} skirt unravels across the nave; one arm of it flays {target\'s} {part}.'],
  }),
  atk('enemy_pearl_gaze', 'The Pearl Looks Back', 'occult', 9, 13, {
    target: FOE,
    acc: 92,
    then: [stress(5), { kind: 'status', status: 'marked', duration: 2, chance: 0.5 }],
    cd: 3,
    anim: 'cast',
    sfx: 'spell_occult',
    log: ['The Pearl between {actor\'s} ribs turns like an eye and finds {target\'s} {part}.', 'Pale light out of {actor\'s} open chest goes through {target\'s} {part} as through water.'],
  }),
  atk('enemy_deluge', 'Deluge', 'frost', 8, 11, {
    target: FOES,
    acc: 95,
    then: [drown(0.6, 3), stress(4), wears(2, 'all'), { kind: 'light', amount: -10, to: 'self' }],
    cd: 4,
    anim: 'cast',
    sfx: 'boss_roar',
    log: ['The abbey remembers that it drowned. The vault comes down as water on {target\'s} {part}.', '{actor} calls the whole sea home at once; it arrives over {target\'s} {part}.'],
  }),
];
