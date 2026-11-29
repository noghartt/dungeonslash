/**
 * Room events owned by sim-world: curios, traps, shrines, rest sites, treasure chests, exits (GDD §9.3), plus a
 * few generic text events used when the `data/events` registry has nothing fitting. Same `EventDef` shape as the
 * text events so the room screen needs one panel.
 *
 * Conventions read by sim/run (docs/systems/world.md "Room events"):
 *  - choice ids starting with `_` are internal: never shown, triggered by the run (`_sprung`: an undetected trap).
 *  - treasure choices `inspect`, `open`, `unlock`, `force`, `leave` have built-in behaviour (locks, mimics, loot);
 *    their outcomes here only add flavour text and side effects.
 *  - flat `damage` amounts in room events scale with depth (+25% per level below the first).
 */
import type { EventDef } from '../../sim/types';

const leave = { id: 'leave', label: 'Leave it be', success: [{ text: 'You leave it to the dark.', effects: [] }] };

// --- curios -----------------------------------------------------------------------------------------------------

export const CURIO_EVENTS: readonly EventDef[] = [
  {
    id: 'curio_coffin_sealed',
    kind: 'curio',
    curio: 'coffin',
    title: 'A Sealed Coffin',
    text: 'A coffin of black oak, its lid nailed shut with iron spikes. Something inside shifts its weight when you lean close.',
    art: 'coffin',
    weight: 10,
    choices: [
      {
        id: 'search',
        label: 'Pry it open and search',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 22 },
        success: [{ text: 'Grave-goods, wrapped in rotten linen. The corpse does not object.', effects: [{ kind: 'loot', table: 'curio_coffin' }] }],
        failure: [
          { text: 'A desiccated hand closes on your wrist. You tear free, bleeding.', effects: [{ kind: 'damage', damageType: 'slash', amount: { min: 3, max: 6 } }, { kind: 'stress', amount: 8 }], weight: 2 },
          { text: 'Corpse-gas bursts from the seam. You retch until your ribs ache.', effects: [{ kind: 'status', status: 'blight', duration: -1, potency: 1 }, { kind: 'stress', amount: 5 }], weight: 1 },
        ],
      },
      {
        id: 'bless',
        label: 'Say the rite for the dead',
        check: { attributes: ['WIL'], difficulty: 11 },
        success: [{ text: 'The shifting stops. A calm settles on you like ash.', effects: [{ kind: 'stress', amount: -12 }] }],
        failure: [{ text: 'Your words echo back in a voice that is not yours.', effects: [{ kind: 'stress', amount: 10 }] }],
      },
      leave,
    ],
  },
  {
    id: 'curio_altar_bone',
    kind: 'curio',
    curio: 'altar',
    title: 'An Altar of Knucklebones',
    text: 'Thousands of finger bones, fitted together without mortar into a table. A bowl of cold tallow sits at its heart.',
    art: 'altar',
    dungeons: ['ossuary'],
    weight: 8,
    choices: [
      {
        id: 'search',
        label: 'Sift the offerings',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 21 },
        success: [{ text: 'Coins and a tarnished trinket, left by mourners long dead.', effects: [{ kind: 'loot', table: 'curio_altar' }] }],
        failure: [{ text: 'The bones shift and slice. You pull back a bleeding hand.', effects: [{ kind: 'status', status: 'bleed', duration: -1, potency: 1, severity: 'light' }, { kind: 'stress', amount: 6 }] }],
      },
      {
        id: 'tallow',
        label: 'Feed the tallow to your torch',
        success: [{ text: 'The tallow spits and burns blue. Your flame swells.', effects: [{ kind: 'light', amount: 20 }, { kind: 'stress', amount: 4 }] }],
      },
      leave,
    ],
  },
  {
    id: 'curio_altar_blood',
    kind: 'curio',
    curio: 'altar',
    title: 'A Weeping Altar',
    text: 'The altar cloth is soaked through and still dripping. The drops land in a channel carved toward a grate.',
    art: 'altar',
    dungeons: ['crimson_cathedral'],
    weight: 8,
    choices: [
      {
        id: 'search',
        label: 'Search beneath the cloth',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 22 },
        success: [{ text: 'A purse of tithes, sticky and heavy.', effects: [{ kind: 'loot', table: 'curio_altar' }] }],
        failure: [{ text: 'The cloth clings to your arm like a mouth. It drinks before you peel it free.', effects: [{ kind: 'damage', damageType: 'occult', amount: { min: 3, max: 6 } }, { kind: 'stress', amount: 8 }] }],
      },
      {
        id: 'drink',
        label: 'Drink from the channel',
        check: { attributes: ['VIT'], difficulty: 12 },
        success: [{ text: 'Warm, coppery, alive. Your wounds close a little.', effects: [{ kind: 'heal', amount: { min: 8, max: 14 } }, { kind: 'stress', amount: 6 }] }],
        failure: [{ text: 'It was not blood. Not only.', effects: [{ kind: 'status', status: 'blight', duration: -1, potency: 2 }, { kind: 'stress', amount: 10 }] }],
      },
      leave,
    ],
  },
  {
    id: 'curio_bookshelf',
    kind: 'curio',
    curio: 'bookshelf',
    title: 'A Mouldering Bookshelf',
    text: 'Ledgers of the dead, psalters swollen with damp, a lectern chained to the wall. Some of the spines are bound in something paler than vellum.',
    art: 'bookshelf',
    weight: 9,
    choices: [
      {
        id: 'search',
        label: 'Search the shelves',
        check: { attributes: ['INT', 'PER'], stat: 'searchPower', difficulty: 22 },
        success: [{ text: 'Between two psalters, a scroll still crackling with power.', effects: [{ kind: 'loot', table: 'curio_bookshelf' }] }],
        failure: [{ text: 'You read a line you should not have. It reads you back.', effects: [{ kind: 'stress', amount: 14 }] }],
      },
      {
        id: 'study',
        label: 'Study the chained tome',
        check: { attributes: ['INT'], difficulty: 13 },
        success: [{ text: 'The marginalia teach you something about the dead and how they move.', effects: [{ kind: 'xp', amount: 30 }] }],
        failure: [
          { text: 'The words crawl. You lose an hour and some of yourself.', effects: [{ kind: 'stress', amount: 12 }, { kind: 'light', amount: -8 }] },
        ],
      },
      leave,
    ],
  },
  {
    id: 'curio_corpse_pile',
    kind: 'curio',
    curio: 'corpse_pile',
    title: 'A Pile of the Fallen',
    text: 'Hunters, like you. Stripped of their armour, stacked like cordwood. One still clutches a satchel to its chest.',
    art: 'corpse_pile',
    weight: 9,
    choices: [
      {
        id: 'search',
        label: 'Dig through the bodies',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 20 },
        success: [{ text: 'Their loss, your supplies.', effects: [{ kind: 'loot', table: 'curio_corpse_pile' }, { kind: 'stress', amount: 3 }] }],
        failure: [
          { text: 'A splintered rib opens your palm. The wound smells already of rot.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 2, max: 5 } }, { kind: 'wound', wound: 'infection' }], weight: 1 },
          { text: 'One of them has your face. You look away too late.', effects: [{ kind: 'stress', amount: 15 }], weight: 2 },
        ],
      },
      {
        id: 'burn',
        label: 'Burn them (costs light)',
        success: [{ text: 'They go up quickly. You feel lighter for it.', effects: [{ kind: 'light', amount: -12 }, { kind: 'stress', amount: -15 }] }],
      },
      leave,
    ],
  },
  {
    id: 'curio_reliquary',
    kind: 'curio',
    curio: 'reliquary',
    title: 'A Gilded Reliquary',
    text: 'A glass-fronted box on a pedestal. Behind the glass, a dried heart, still faintly pulsing.',
    art: 'reliquary',
    weight: 7,
    choices: [
      {
        id: 'search',
        label: 'Break the glass',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 23 },
        success: [{ text: 'Gold leaf, a saint\u2019s bone, a ring sized for a child.', effects: [{ kind: 'loot', table: 'curio_reliquary' }] }],
        failure: [{ text: 'The glass bursts inward and outward at once. Shards find your face.', effects: [{ kind: 'damage', damageType: 'slash', amount: { min: 3, max: 6 } }, { kind: 'wound', wound: 'eyeInjured', chance: 0.25 }, { kind: 'stress', amount: 6 }] }],
      },
      {
        id: 'pray',
        label: 'Kneel and pray',
        check: { attributes: ['WIL', 'LCK'], difficulty: 21 },
        success: [{ text: 'The heart beats once, loud. You feel watched over.', effects: [{ kind: 'buff', name: 'Relic\u2019s Favour', bonus: { modifiers: [{ target: 'stressResist', kind: 'flat', value: 15 }] }, rooms: 6, positive: true }] }],
        failure: [{ text: 'The heart stops. Silence presses against your ears.', effects: [{ kind: 'stress', amount: 10 }] }],
      },
      leave,
    ],
  },
  {
    id: 'curio_ossuary_niche',
    kind: 'curio',
    curio: 'coffin',
    title: 'A Niche of Skulls',
    text: 'A wall niche packed with skulls, each with a coin pressed between its teeth. A toll for a ferryman who never came.',
    art: 'coffin',
    dungeons: ['ossuary'],
    weight: 6,
    choices: [
      {
        id: 'search',
        label: 'Take the coins',
        check: { attributes: ['LCK'], stat: 'searchPower', difficulty: 11 },
        success: [{ text: 'The jaws open easily. Too easily.', effects: [{ kind: 'gold', amount: [8, 24] }, { kind: 'stress', amount: 4 }] }],
        failure: [{ text: 'A jaw snaps shut on your fingers.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 2, max: 5 } }, { kind: 'wound', wound: 'fracture', part: 'armL', chance: 0.2 }, { kind: 'stress', amount: 8 }] }],
      },
      leave,
    ],
  },
];

// --- traps ------------------------------------------------------------------------------------------------------

export const TRAP_EVENTS: readonly EventDef[] = [
  {
    id: 'trap_pendulum',
    kind: 'trap',
    title: 'Pendulum Blades',
    text: 'A slot in the ceiling, a hairline in the floor. A blade waits above, rusted brown with old work.',
    art: 'trap_pendulum',
    weight: 10,
    choices: [
      {
        id: 'disarm',
        label: 'Jam the mechanism',
        check: { attributes: ['AGI', 'PER'], stat: 'trapSense', difficulty: 23 },
        success: [{ text: 'The gears grind and stop. Behind the panel, someone\u2019s forgotten tools.', effects: [{ kind: 'xp', amount: 15 }, { kind: 'loot', table: 'field_supplies', chance: 0.5 }] }],
        failure: [{ text: 'The blade comes down early.', effects: [{ kind: 'damage', damageType: 'slash', amount: { min: 6, max: 11 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 2, severity: 'heavy', chance: 0.4 }, { kind: 'stress', amount: 6 }] }],
      },
      {
        id: 'edge',
        label: 'Time the swing and run',
        check: { attributes: ['AGI'], difficulty: 11 },
        success: [{ text: 'You feel the wind of it on your neck.', effects: [] }],
        failure: [{ text: 'It catches your shoulder.', effects: [{ kind: 'damage', damageType: 'slash', amount: { min: 4, max: 8 } }, { kind: 'stress', amount: 4 }] }],
      },
      {
        id: '_sprung',
        label: 'Sprung',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [{ text: 'A click overhead. You throw yourself forward; the blade shears the air behind you.', effects: [{ kind: 'stress', amount: 3 }] }],
        failure: [{ text: 'A click overhead, and then the blade.', effects: [{ kind: 'damage', damageType: 'slash', amount: { min: 7, max: 12 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 2, severity: 'heavy', chance: 0.5 }, { kind: 'stress', amount: 8 }] }],
      },
    ],
  },
  {
    id: 'trap_dart_plate',
    kind: 'trap',
    title: 'Pressure Plate',
    text: 'One flagstone sits a finger higher than the rest. The walls on either side are pocked with tiny holes.',
    art: 'trap_darts',
    weight: 10,
    choices: [
      {
        id: 'disarm',
        label: 'Wedge the plate',
        check: { attributes: ['AGI', 'PER'], stat: 'trapSense', difficulty: 21 },
        success: [{ text: 'The plate holds. You pry the darts loose: their tips still glisten.', effects: [{ kind: 'xp', amount: 12 }, { kind: 'item', baseId: 'throwing_knives', count: 2 }] }],
        failure: [{ text: 'A hiss from the walls. Needles in your neck.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 3, max: 6 } }, { kind: 'status', status: 'blight', duration: -1, potency: 2 }, { kind: 'stress', amount: 5 }] }],
      },
      {
        id: 'edge',
        label: 'Step around it',
        check: { attributes: ['PER'], difficulty: 10 },
        success: [{ text: 'You find the other plates too. You step on none of them.', effects: [] }],
        failure: [{ text: 'There was a second plate.', effects: [{ kind: 'status', status: 'blight', duration: -1, potency: 2 }, { kind: 'stress', amount: 4 }] }],
      },
      {
        id: '_sprung',
        label: 'Sprung',
        check: { attributes: ['AGI'], difficulty: 12 },
        success: [{ text: 'The stone sinks under your boot. You drop flat; darts rattle off the wall above you.', effects: [{ kind: 'stress', amount: 3 }] }],
        failure: [{ text: 'The stone sinks under your boot. A dozen needles find you.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 4, max: 7 } }, { kind: 'status', status: 'blight', duration: -1, potency: 3 }, { kind: 'stress', amount: 7 }] }],
      },
    ],
  },
  {
    id: 'trap_rotten_floor',
    kind: 'trap',
    title: 'Rotten Floor',
    text: 'The boards here sag over a black gap. You hear water, far below, and something that is not water.',
    art: 'trap_floor',
    weight: 8,
    choices: [
      {
        id: 'disarm',
        label: 'Test every board',
        check: { attributes: ['PER', 'INT'], stat: 'trapSense', difficulty: 21 },
        success: [{ text: 'Slow work, but you cross dry and whole.', effects: [{ kind: 'xp', amount: 10 }, { kind: 'light', amount: -4 }] }],
        failure: [{ text: 'A board gives. Your leg goes through to the knee and something cracks.', effects: [{ kind: 'damage', damageType: 'blunt', amount: { min: 4, max: 8 } }, { kind: 'wound', wound: 'fracture', part: 'leg', chance: 0.5 }, { kind: 'stress', amount: 6 }] }],
      },
      {
        id: 'edge',
        label: 'Leap across',
        check: { attributes: ['AGI', 'STR'], difficulty: 22 },
        success: [{ text: 'You land hard, but on stone.', effects: [] }],
        failure: [{ text: 'You land short. The edge takes your shin.', effects: [{ kind: 'damage', damageType: 'blunt', amount: { min: 5, max: 9 } }, { kind: 'wound', wound: 'fracture', part: 'leg', chance: 0.35 }, { kind: 'stress', amount: 5 }] }],
      },
      {
        id: '_sprung',
        label: 'Sprung',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [{ text: 'The floor gives way; you catch the beam and haul yourself out.', effects: [{ kind: 'stress', amount: 4 }] }],
        failure: [{ text: 'The floor gives way under you.', effects: [{ kind: 'damage', damageType: 'blunt', amount: { min: 6, max: 10 } }, { kind: 'wound', wound: 'fracture', part: 'leg', chance: 0.6 }, { kind: 'stress', amount: 9 }] }],
      },
    ],
  },
  {
    id: 'trap_bone_spikes',
    kind: 'trap',
    title: 'Bone Spikes',
    text: 'Sharpened femurs bristle from slots in the floor, retracted, waiting. The grout around them is stained dark.',
    art: 'trap_spikes',
    dungeons: ['ossuary'],
    weight: 8,
    choices: [
      {
        id: 'disarm',
        label: 'Snap the spikes one by one',
        check: { attributes: ['STR', 'PER'], stat: 'trapSense', difficulty: 22 },
        success: [{ text: 'The bones break like dry bread. A coin was hidden in the marrow of one.', effects: [{ kind: 'xp', amount: 12 }, { kind: 'gold', amount: [5, 15] }] }],
        failure: [{ text: 'The floor shudders and the spikes punch upward.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 6, max: 10 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 1, severity: 'light' }, { kind: 'stress', amount: 6 }] }],
      },
      {
        id: 'edge',
        label: 'Walk the wall ledge',
        check: { attributes: ['AGI'], difficulty: 12 },
        success: [{ text: 'You hug the wall and pass.', effects: [] }],
        failure: [{ text: 'You slip. A spike opens your calf.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 4, max: 7 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 1, severity: 'light' }] }],
      },
      {
        id: '_sprung',
        label: 'Sprung',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [{ text: 'The spikes erupt a heartbeat after you have passed.', effects: [{ kind: 'stress', amount: 3 }] }],
        failure: [{ text: 'The spikes erupt beneath you.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 7, max: 12 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 2, severity: 'heavy', chance: 0.35 }, { kind: 'stress', amount: 7 }] }],
      },
    ],
  },
  {
    id: 'trap_blood_hooks',
    kind: 'trap',
    title: 'Hanging Hooks',
    text: 'Meat-hooks on chains, swaying though there is no wind. Some still hold what they were made for.',
    art: 'trap_hooks',
    dungeons: ['crimson_cathedral'],
    weight: 8,
    choices: [
      {
        id: 'disarm',
        label: 'Cut the chains',
        check: { attributes: ['STR', 'AGI'], stat: 'trapSense', difficulty: 23 },
        success: [{ text: 'They fall in a clatter. The bodies thank you in no voice at all.', effects: [{ kind: 'xp', amount: 14 }, { kind: 'stress', amount: -5 }] }],
        failure: [{ text: 'A hook swings back and bites into your arm.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 5, max: 9 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 2, severity: 'heavy', chance: 0.4 }, { kind: 'stress', amount: 6 }] }],
      },
      {
        id: 'edge',
        label: 'Crawl beneath them',
        check: { attributes: ['AGI'], difficulty: 11 },
        success: [{ text: 'Cold drips on your back. Nothing more.', effects: [{ kind: 'stress', amount: 3 }] }],
        failure: [{ text: 'A hook snags your coat and drags you back.', effects: [{ kind: 'damage', damageType: 'slash', amount: { min: 3, max: 7 } }, { kind: 'stress', amount: 6 }] }],
      },
      {
        id: '_sprung',
        label: 'Sprung',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [{ text: 'The hooks swing for you all at once; you duck through.', effects: [{ kind: 'stress', amount: 4 }] }],
        failure: [{ text: 'The hooks swing for you all at once.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 6, max: 11 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 2, severity: 'heavy', chance: 0.5 }, { kind: 'stress', amount: 8 }] }],
      },
    ],
  },
];

// --- shrines ----------------------------------------------------------------------------------------------------

const shrineBoon = (name: string, mods: { target: 'critChance' | 'dodge' | 'damage' | 'accuracy' | 'stressResist' | 'armor' | 'magicFind'; value: number }[], fights: number) =>
  ({ kind: 'buff', name, bonus: { modifiers: mods.map((m) => ({ target: m.target, kind: 'flat' as const, value: m.value })) }, fights, positive: true }) as const;
const shrineCurse = (name: string, mods: { target: 'critChance' | 'dodge' | 'damage' | 'accuracy' | 'stressResist' | 'armor'; value: number }[], fights: number) =>
  ({ kind: 'buff', name, bonus: { modifiers: mods.map((m) => ({ target: m.target, kind: 'flat' as const, value: m.value })) }, fights, positive: false }) as const;

export const SHRINE_EVENTS: readonly EventDef[] = [
  {
    id: 'shrine_bone_saint',
    kind: 'shrine',
    title: 'Shrine of the Bone Saint',
    text: 'A saint assembled from a hundred skeletons, arms spread in benediction. Candle stubs gutter at its feet; none of them were lit by you.',
    art: 'shrine_bone',
    weight: 10,
    choices: [
      {
        id: 'pray',
        label: 'Pray',
        shrineAction: 'pray',
        check: { attributes: ['WIL', 'LCK'], difficulty: 20 },
        success: [
          { text: 'A warmth like a hand on your head.', effects: [shrineBoon('Saint\u2019s Blessing', [{ target: 'accuracy', value: 8 }, { target: 'stressResist', value: 10 }], 3), { kind: 'stress', amount: -10 }], weight: 2 },
          { text: 'The candles flare. Your torch drinks their fire.', effects: [{ kind: 'light', amount: 30 }], weight: 1 },
        ],
        failure: [
          { text: 'The saint\u2019s skull turns to look at you.', effects: [{ kind: 'stress', amount: 15 }], weight: 2 },
          { text: 'You rise with a weight on your shoulders that was not there before.', effects: [shrineCurse('Saint\u2019s Disfavour', [{ target: 'dodge', value: -8 }], 3)], weight: 1 },
        ],
      },
      {
        id: 'offer_blood',
        label: 'Offer blood',
        shrineAction: 'offer_blood',
        requires: { hp: 8 },
        success: [{ text: 'The bones drink. Strength floods back up your arm.', effects: [shrineBoon('Blood Covenant', [{ target: 'damage', value: 15 }, { target: 'critChance', value: 5 }], 3)] }],
      },
      {
        id: 'desecrate',
        label: 'Desecrate it',
        shrineAction: 'desecrate',
        check: { attributes: ['STR', 'WIL'], difficulty: 22 },
        success: [{ text: 'Gold teeth and silver rings rattle out of the collapsing saint.', effects: [{ kind: 'loot', table: 'shrine_desecrated' }, { kind: 'stress', amount: 8 }] }],
        failure: [{ text: 'The saint collapses on you. Its blessing becomes a curse.', effects: [{ kind: 'damage', damageType: 'blunt', amount: { min: 4, max: 8 } }, { kind: 'trauma', trauma: 'ossophobia' }, { kind: 'stress', amount: 12 }] }],
      },
    ],
  },
  {
    id: 'shrine_red_font',
    kind: 'shrine',
    title: 'The Red Font',
    text: 'A stone font brimming with something too thick to be water. Your reflection in it is smiling.',
    art: 'shrine_blood',
    weight: 10,
    choices: [
      {
        id: 'pray',
        label: 'Pray',
        shrineAction: 'pray',
        check: { attributes: ['WIL', 'LCK'], difficulty: 21 },
        success: [{ text: 'The surface stills. So does your heart, for a moment, gratefully.', effects: [{ kind: 'stress', amount: -20 }] }],
        failure: [{ text: 'Your reflection keeps smiling after you stop.', effects: [{ kind: 'stress', amount: 14 }] }],
      },
      {
        id: 'offer_blood',
        label: 'Bleed into the font',
        shrineAction: 'offer_blood',
        requires: { hp: 10 },
        success: [
          { text: 'The font accepts. Your skin knits tighter over your bones.', effects: [shrineBoon('Red Communion', [{ target: 'armor', value: 3 }, { target: 'dodge', value: 5 }], 4)], weight: 2 },
          { text: 'The font gives back more than it took.', effects: [{ kind: 'heal', amount: { min: 12, max: 20 } }], weight: 1 },
        ],
      },
      {
        id: 'desecrate',
        label: 'Overturn the font',
        shrineAction: 'desecrate',
        check: { attributes: ['STR'], difficulty: 13 },
        success: [{ text: 'At the bottom, coins and a ruby bound in hair.', effects: [{ kind: 'loot', table: 'shrine_desecrated' }, { kind: 'stress', amount: 6 }] }],
        failure: [{ text: 'It splashes you. It burns like lye.', effects: [{ kind: 'damage', damageType: 'occult', amount: { min: 5, max: 9 } }, { kind: 'trauma', trauma: 'hemophobia', chance: 0.5 }, { kind: 'stress', amount: 10 }] }],
      },
    ],
  },
  {
    id: 'shrine_hooded_idol',
    kind: 'shrine',
    title: 'The Hooded Idol',
    text: 'A small idol under a cowl of stone, its face hidden. The offering bowl before it holds teeth, and one eye.',
    art: 'shrine_idol',
    weight: 7,
    choices: [
      {
        id: 'pray',
        label: 'Pray for sight',
        shrineAction: 'pray',
        check: { attributes: ['PER', 'LCK'], difficulty: 21 },
        success: [{ text: 'For a moment you see the whole level laid out in your mind.', effects: [{ kind: 'reveal', what: 'map' }, shrineBoon('Idol\u2019s Sight', [{ target: 'magicFind', value: 20 }], 3)] }],
        failure: [{ text: 'You see something see you.', effects: [{ kind: 'stress', amount: 16 }] }],
      },
      {
        id: 'offer_blood',
        label: 'Offer blood',
        shrineAction: 'offer_blood',
        requires: { hp: 6 },
        success: [{ text: 'The idol\u2019s hood drips. You feel quicker.', effects: [shrineBoon('Hooded Favour', [{ target: 'dodge', value: 8 }, { target: 'critChance', value: 4 }], 3)] }],
      },
      {
        id: 'desecrate',
        label: 'Smash the idol',
        shrineAction: 'desecrate',
        check: { attributes: ['STR', 'WIL'], difficulty: 21 },
        success: [{ text: 'It cracks open. It was hollow, and full of coins.', effects: [{ kind: 'gold', amount: [15, 40] }, { kind: 'loot', table: 'shrine_desecrated' }, { kind: 'stress', amount: 6 }] }],
        failure: [{ text: 'It cracks open. It was hollow, and full of something that gets in your eyes.', effects: [{ kind: 'wound', wound: 'eyeInjured' }, { kind: 'stress', amount: 10 }] }],
      },
    ],
  },
];

// --- rest, treasure, exit ---------------------------------------------------------------------------------------

export const REST_EVENTS: readonly EventDef[] = [
  {
    id: 'rest_crypt_alcove',
    kind: 'rest',
    title: 'A Quiet Alcove',
    text: 'A dry niche with a door that bars from the inside. Someone rested here before you; their ashes are still warm.',
    art: 'rest',
    weight: 10,
    choices: [
      {
        id: 'rest',
        label: 'Eat and sleep (1 ration)',
        requires: { item: 'ration', consumesItem: true },
        success: [{ text: 'You eat, bind what you can, and sleep without dreams.', effects: [{ kind: 'feed' }, { kind: 'heal', amount: { min: 0, max: 0, pctMaxHp: 35 } }, { kind: 'stress', amount: -20 }, { kind: 'cleanse', statuses: ['bleed'], maxSeverity: 'light' }] }],
      },
      {
        id: 'vigil',
        label: 'Keep vigil without food',
        check: { attributes: ['WIL'], difficulty: 11 },
        success: [{ text: 'You keep the dark at bay with old prayers.', effects: [{ kind: 'stress', amount: -15 }, { kind: 'heal', amount: { min: 0, max: 0, pctMaxHp: 10 } }] }],
        failure: [{ text: 'Every sound outside the door is a footstep.', effects: [{ kind: 'stress', amount: 8 }] }],
      },
      { id: 'leave', label: 'Move on', success: [{ text: 'No time to rest.', effects: [] }] },
    ],
  },
];

export const TREASURE_EVENTS: readonly EventDef[] = [
  {
    id: 'treasure_iron_chest',
    kind: 'treasure',
    title: 'An Iron-Bound Chest',
    text: 'A chest of black wood bound in iron, dragged here by someone who meant to come back for it.',
    art: 'chest',
    weight: 10,
    choices: [
      { id: 'inspect', label: 'Inspect it first', check: { attributes: ['PER'], stat: 'searchPower', difficulty: 12 }, success: [{ text: 'You look it over carefully.', effects: [] }], failure: [{ text: 'You see nothing amiss.', effects: [] }] },
      { id: 'open', label: 'Open it', success: [{ text: 'The lid groans open.', effects: [] }] },
      { id: 'unlock', label: 'Use a crypt key', requires: { item: 'crypt_key', consumesItem: true }, success: [{ text: 'The key turns with a sound like a sigh.', effects: [] }] },
      {
        id: 'force',
        label: 'Force the lock',
        check: { attributes: ['STR'], difficulty: 13 },
        success: [{ text: 'The hasp tears out of the wood.', effects: [{ kind: 'stress', amount: 2 }] }],
        failure: [{ text: 'The lock holds. Your hand does not.', effects: [{ kind: 'damage', damageType: 'blunt', amount: { min: 2, max: 5 } }, { kind: 'wound', wound: 'fracture', part: 'armR', chance: 0.2 }, { kind: 'stress', amount: 5 }] }],
      },
      leave,
    ],
  },
  {
    id: 'treasure_sarcophagus',
    kind: 'treasure',
    title: 'A Noble Sarcophagus',
    text: 'A stone sarcophagus carved with a knight at rest, sword on his chest. The lid has been moved before.',
    art: 'sarcophagus',
    dungeons: ['ossuary'],
    weight: 7,
    choices: [
      { id: 'inspect', label: 'Inspect it first', check: { attributes: ['PER'], stat: 'searchPower', difficulty: 12 }, success: [{ text: 'You run your fingers along the seam.', effects: [] }], failure: [{ text: 'Stone is stone.', effects: [] }] },
      { id: 'open', label: 'Slide the lid', success: [{ text: 'Stone grinds on stone.', effects: [] }] },
      { id: 'unlock', label: 'Use a crypt key', requires: { item: 'crypt_key', consumesItem: true }, success: [{ text: 'A keyhole in the knight\u2019s heart. It fits.', effects: [] }] },
      {
        id: 'force',
        label: 'Lever it open',
        check: { attributes: ['STR'], difficulty: 14 },
        success: [{ text: 'The lid crashes to the floor.', effects: [{ kind: 'stress', amount: 3 }] }],
        failure: [{ text: 'The lid slips back onto your fingers.', effects: [{ kind: 'damage', damageType: 'blunt', amount: { min: 3, max: 6 } }, { kind: 'wound', wound: 'fracture', part: 'arm', chance: 0.25 }, { kind: 'stress', amount: 6 }] }],
      },
      leave,
    ],
  },
  {
    id: 'treasure_tithe_box',
    kind: 'treasure',
    title: 'A Tithe Box',
    text: 'A lacquered box behind the altar rail, heavy with the congregation\u2019s offerings. The lacquer is red, and still tacky.',
    art: 'chest',
    dungeons: ['crimson_cathedral'],
    weight: 7,
    choices: [
      { id: 'inspect', label: 'Inspect it first', check: { attributes: ['PER'], stat: 'searchPower', difficulty: 12 }, success: [{ text: 'You study it by torchlight.', effects: [] }], failure: [{ text: 'Just a box.', effects: [] }] },
      { id: 'open', label: 'Open it', success: [{ text: 'The lid lifts.', effects: [] }] },
      { id: 'unlock', label: 'Use a crypt key', requires: { item: 'crypt_key', consumesItem: true }, success: [{ text: 'The key fits, as if it was always meant to.', effects: [] }] },
      {
        id: 'force',
        label: 'Smash it open',
        check: { attributes: ['STR'], difficulty: 12 },
        success: [{ text: 'Lacquer splinters.', effects: [] }],
        failure: [{ text: 'A hidden needle in the lock.', effects: [{ kind: 'status', status: 'blight', duration: -1, potency: 2 }, { kind: 'stress', amount: 5 }] }],
      },
      leave,
    ],
  },
];

export const EXIT_EVENTS: readonly EventDef[] = [
  {
    id: 'exit_rope_ladder',
    kind: 'exit',
    title: 'A Rope Ladder',
    text: 'A frayed rope ladder hangs from a shaft above. Far up, a grey smudge that might be sky. It will hold one climb, perhaps.',
    art: 'exit',
    weight: 10,
    choices: [
      { id: 'climb', label: 'Climb out (end the expedition)', success: [{ text: 'You climb toward the grey, and do not look down.', effects: [{ kind: 'extract' }] }] },
      { id: 'stay', label: 'Press on deeper', success: [{ text: 'Not yet. The dark still owes you.', effects: [] }] },
    ],
  },
];

// --- generic text events (fallback when data/events has none that fits) ----------------------------------------

export const FALLBACK_EVENTS: readonly EventDef[] = [
  {
    id: 'world_lost_pilgrim',
    kind: 'event',
    title: 'A Lost Pilgrim',
    text: 'A pilgrim in a sackcloth hood sits against the wall, counting beads that are not beads. He asks for light.',
    art: 'pilgrim',
    weight: 5,
    choices: [
      {
        id: 'share',
        label: 'Share your light',
        success: [{ text: 'He lights a candle from your torch and presses a coin into your hand.', effects: [{ kind: 'light', amount: -10 }, { kind: 'gold', amount: [10, 30] }, { kind: 'stress', amount: -5 }] }],
      },
      {
        id: 'question',
        label: 'Ask what he counts',
        check: { attributes: ['WIL'], difficulty: 12 },
        success: [{ text: '"The ones who went down before you." He names a path. It is true.', effects: [{ kind: 'reveal', what: 'map' }] }],
        failure: [{ text: 'He begins to count you.', effects: [{ kind: 'stress', amount: 12 }] }],
      },
      { id: 'leave', label: 'Walk past', success: [{ text: 'His counting follows you for a while.', effects: [{ kind: 'stress', amount: 2 }] }] },
    ],
  },
  {
    id: 'world_weeping_statue',
    kind: 'event',
    title: 'A Weeping Statue',
    text: 'A statue of a veiled woman. Its tears are real, and they pool in its cupped hands.',
    art: 'statue',
    weight: 5,
    choices: [
      {
        id: 'drink',
        label: 'Drink the tears',
        check: { attributes: ['VIT', 'WIL'], difficulty: 21 },
        success: [{ text: 'Salt and grief. Your wounds ease.', effects: [{ kind: 'heal', amount: { min: 10, max: 18 } }, { kind: 'stress', amount: -8 }] }],
        failure: [{ text: 'Salt and grief. Mostly grief.', effects: [{ kind: 'stress', amount: 14 }] }],
      },
      {
        id: 'pry',
        label: 'Pry the jewels from her veil',
        check: { attributes: ['AGI', 'LCK'], difficulty: 21 },
        success: [{ text: 'Two small gems come free.', effects: [{ kind: 'loot', table: 'valuables_any' }, { kind: 'stress', amount: 5 }] }],
        failure: [{ text: 'She turns her head.', effects: [{ kind: 'stress', amount: 18 }, { kind: 'trauma', trauma: 'night_terrors', chance: 0.3 }] }],
      },
      { id: 'leave', label: 'Leave her to her grief', success: [{ text: 'You leave her weeping.', effects: [] }] },
    ],
  },
];

// --- post-MVP: the Drowned Abbey (ADR 0029) ---------------------------------------------------------------------
// Its own curios, traps, shrine, rest and chest, next to the ones every dungeon shares. Appended to ROOM_EVENTS after
// everything else, and every one carries `dungeons: ['drowned_abbey']`: the pools of the other dungeons are the same
// lists in the same order as before. What is the abbey's: cold (frost), salt, and water that takes the torch
// (`light` effects in failures).

export const ABBEY_ROOM_EVENTS: readonly EventDef[] = [
  {
    id: 'curio_altar_tide',
    kind: 'curio',
    curio: 'altar',
    title: 'An Altar Under the Tide',
    text: 'The high altar stands a hand deep in clear, cold water. The frontal still hangs, heavy as lead, and six drowned candles stand in their sticks with their wicks grown over in salt.',
    art: 'altar',
    dungeons: ['drowned_abbey'],
    weight: 9,
    choices: [
      {
        id: 'search',
        label: 'Feel beneath the frontal',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 22 },
        success: [{ text: 'A pyx, an offering plate, and what the last celebrant left on it when the water reached the step.', effects: [{ kind: 'loot', table: 'curio_altar' }] }],
        failure: [
          { text: 'Something lives under the altar cloth and resents the hand. It lets go when it has made its point.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 3, max: 6 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 1, severity: 'light' }, { kind: 'stress', amount: 6 }], weight: 2 },
          { text: 'The water under the cloth is far colder than the water round your boots. Your fingers come out white and do not close.', effects: [{ kind: 'damage', damageType: 'frost', amount: { min: 3, max: 6 } }, { kind: 'stress', amount: 8 }], weight: 1 },
        ],
      },
      {
        id: 'pray',
        label: 'Scrape the wicks clean and light the six candles',
        check: { attributes: ['WIL'], difficulty: 11 },
        success: [{ text: 'They take, one after another, with a small blue flame that gives more light than it should. You carry a little of it away on your torch.', effects: [{ kind: 'light', amount: 18 }, { kind: 'stress', amount: -8 }] }],
        failure: [{ text: 'They take. Then all six go out at once, from the top down, as if a hand had been laid on each.', effects: [{ kind: 'stress', amount: 10 }, { kind: 'light', amount: -6 }] }],
      },
      leave,
    ],
  },
  {
    id: 'curio_reliquary_barnacled',
    kind: 'curio',
    curio: 'reliquary',
    title: 'A Barnacled Reliquary',
    text: 'A silver reliquary in the shape of a ship, grown over with barnacles until only the masthead cross shows. Through a gap in the crust a small window of crystal, and behind it a knuckle bone, perfectly dry.',
    art: 'reliquary',
    dungeons: ['drowned_abbey'],
    weight: 8,
    choices: [
      {
        id: 'search',
        label: 'Prise the crust away with a blade',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 23 },
        success: [{ text: 'The shell comes off in plates. Under it the silver is bright, and the hold of the little ship is full.', effects: [{ kind: 'loot', table: 'curio_reliquary' }] }],
        failure: [{ text: 'The barnacles open. Every one of them has a mouth, and the mouths begin, very quietly, to recite.', effects: [{ kind: 'stress', amount: 14 }] }],
      },
      {
        id: 'pray',
        label: 'Kiss the crystal, as a pilgrim would',
        check: { attributes: ['WIL', 'LCK'], difficulty: 21 },
        success: [{ text: 'The saint of this ship drowned once and thought little of it. Some of that passes to you.', effects: [{ kind: 'stress', amount: -15 }, { kind: 'buff', name: 'Mariner\u2019s Saint', bonus: { modifiers: [{ target: 'resistFrost', kind: 'flat', value: 20 }, { target: 'stressResist', kind: 'flat', value: 10 }] }, fights: 3, positive: true }] }],
        failure: [{ text: 'Salt on your lips, and under the salt something else. You spit, and go on spitting.', effects: [{ kind: 'status', status: 'blight', duration: -1, potency: 1 }, { kind: 'stress', amount: 6 }] }],
      },
      leave,
    ],
  },
  {
    id: 'curio_corpse_pile_jetsam',
    kind: 'curio',
    curio: 'corpse_pile',
    title: 'What the Tide Left',
    text: 'The ebb has heaped a corner of the cloister with what it did not want: spars, cordage, and the crew that went with them, sorted by nobody. Crabs go about their business in the heap and do not look up.',
    art: 'corpse_pile',
    dungeons: ['drowned_abbey'],
    weight: 9,
    choices: [
      {
        id: 'search',
        label: 'Go through the sailors\u2019 pockets',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 21 },
        success: [{ text: 'Sea boots keep a purse dry longer than you would think. So do oilskin wallets.', effects: [{ kind: 'loot', table: 'drowned_abbey_curio' }] }],
        failure: [
          { text: 'One of the crew has been dead rather less long than the others, and not of drowning. The rot is on your hands before you see it.', effects: [{ kind: 'status', status: 'blight', duration: -1, potency: 2 }, { kind: 'stress', amount: 6 }], weight: 2 },
          { text: 'The heap shifts under your knee. A hand comes up out of it, open, as if to be helped to its feet.', effects: [{ kind: 'stress', amount: 14 }], weight: 1 },
        ],
      },
      {
        id: 'rite',
        label: 'Close their eyes and say the words for those lost at sea',
        check: { attributes: ['WIL'], difficulty: 11 },
        success: [{ text: 'It takes a while. There are a good many of them. You feel the better for every one.', effects: [{ kind: 'stress', amount: -14 }, { kind: 'xp', amount: 14 }] }],
        failure: [{ text: 'Halfway through you lose count of how many there are, and begin again, and lose it again.', effects: [{ kind: 'stress', amount: 9 }] }],
      },
      leave,
    ],
  },
  {
    id: 'trap_sluice',
    kind: 'trap',
    title: 'The Sluice Gate',
    text: 'The passage runs under the abbey cistern. Overhead a bronze sluice sweats and ticks, held shut by one corroded pawl; a cord runs from the pawl across the floor at the height of a shin.',
    art: 'trap_floor',
    dungeons: ['drowned_abbey'],
    weight: 9,
    choices: [
      {
        id: 'disarm',
        label: 'Wedge the pawl and cut the cord',
        check: { attributes: ['AGI', 'PER'], stat: 'trapSense', difficulty: 22 },
        success: [{ text: 'The wedge bites and the sluice settles with a groan. The cord was good hemp; so were the coins some engineer left in the pawl housing for luck.', effects: [{ kind: 'xp', amount: 14 }, { kind: 'gold', amount: [6, 18] }] }],
        failure: [{ text: 'The pawl shears. The cistern comes down the passage in one piece and takes you along it, and your torch with you.', effects: [{ kind: 'damage', damageType: 'frost', amount: { min: 6, max: 10 } }, { kind: 'light', amount: -12 }, { kind: 'stress', amount: 8 }] }],
      },
      {
        id: 'edge',
        label: 'Step over the cord, slowly',
        check: { attributes: ['AGI'], difficulty: 12 },
        success: [{ text: 'One boot, then the other. The sluice ticks on above you, unoffended.', effects: [] }],
        failure: [{ text: 'Your heel takes the cord with it. You are most of the way clear when the water arrives.', effects: [{ kind: 'damage', damageType: 'frost', amount: { min: 3, max: 6 } }, { kind: 'light', amount: -8 }] }],
      },
      {
        id: '_sprung',
        label: 'Sprung',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [{ text: 'Something parts against your shin and the ceiling opens. You are already running; the flood only gets your back.', effects: [{ kind: 'light', amount: -5 }, { kind: 'stress', amount: 4 }] }],
        failure: [{ text: 'Something parts against your shin. Then the cistern is on top of you, black and enormous, and for a while there is no up.', effects: [{ kind: 'damage', damageType: 'frost', amount: { min: 7, max: 12 } }, { kind: 'light', amount: -15 }, { kind: 'stress', amount: 10 }] }],
      },
    ],
  },
  {
    id: 'trap_hook_lines',
    kind: 'trap',
    title: 'Hook Lines',
    text: 'The floor here is under a foot of dark water, and the water is strung: tarred lines at ankle height, each set with barbed hooks as long as a finger. Whatever fishes this corridor does not mean to eat fish.',
    art: 'trap_hooks',
    dungeons: ['drowned_abbey'],
    weight: 8,
    choices: [
      {
        id: 'disarm',
        label: 'Find the lines by feel and cut them',
        check: { attributes: ['PER', 'AGI'], stat: 'trapSense', difficulty: 23 },
        success: [{ text: 'Eleven lines. You coil the last one: the hooks are good iron, and there was a float on it made of somebody\u2019s purse.', effects: [{ kind: 'xp', amount: 14 }, { kind: 'gold', amount: [5, 16] }] }],
        failure: [{ text: 'You find the twelfth with your wrist. The line goes taut at once, hauled from somewhere under the wall.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 5, max: 9 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 2, severity: 'heavy', chance: 0.4 }, { kind: 'stress', amount: 6 }] }],
      },
      {
        id: 'edge',
        label: 'Wade through sliding your feet',
        check: { attributes: ['AGI'], difficulty: 12 },
        success: [{ text: 'The lines stroke your shins and let you by.', effects: [{ kind: 'stress', amount: 3 }] }],
        failure: [{ text: 'A hook sets behind your knee. You get it out. It takes both hands and most of your composure.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 4, max: 7 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 1, severity: 'light' }] }],
      },
      {
        id: '_sprung',
        label: 'Sprung',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [{ text: 'Something plucks at your boot under the water. You stand quite still, and then step back the way you came, exactly.', effects: [{ kind: 'stress', amount: 4 }] }],
        failure: [{ text: 'Hooks in your calf and a line that pulls. You go down in the black water and are dragged a yard before you can cut yourself loose.', effects: [{ kind: 'damage', damageType: 'pierce', amount: { min: 6, max: 11 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 2, severity: 'heavy', chance: 0.5 }, { kind: 'wound', wound: 'fracture', part: 'leg', chance: 0.25 }, { kind: 'stress', amount: 8 }] }],
      },
    ],
  },
  {
    id: 'shrine_drowned_bell',
    kind: 'shrine',
    title: 'The Bell That Fell',
    text: 'The great bell came down through three floors on the night of the flood and lies here on its side, mouth toward you, big enough to stand in. Votive anchors of tin are nailed all round its lip. From inside comes the sound a shell makes.',
    art: 'shrine_idol',
    dungeons: ['drowned_abbey'],
    weight: 10,
    choices: [
      {
        id: 'pray',
        label: 'Strike it once and pray while it sounds',
        shrineAction: 'pray',
        check: { attributes: ['WIL', 'LCK'], difficulty: 21 },
        success: [
          { text: 'One clear note, and no echo. For as long as you can hear it your hands are steady.', effects: [shrineBoon('Clear Bell', [{ target: 'accuracy', value: 8 }, { target: 'stressResist', value: 10 }], 3), { kind: 'stress', amount: -10 }], weight: 2 },
          { text: 'The note shakes the damp out of the air. Your torch stands up straight and burns white.', effects: [{ kind: 'light', amount: 28 }], weight: 1 },
        ],
        failure: [
          { text: 'It does not ring. It speaks, from a long way inside, and it has your mother\u2019s voice a little wrong.', effects: [{ kind: 'stress', amount: 16 }], weight: 2 },
          { text: 'The note goes on after it should have stopped. You are still hearing it three rooms later.', effects: [shrineCurse('Cracked Bell', [{ target: 'accuracy', value: -8 }], 3)], weight: 1 },
        ],
      },
      {
        id: 'offer_blood',
        label: 'Bleed into the mouth of the bell',
        shrineAction: 'offer_blood',
        requires: { hp: 9 },
        success: [{ text: 'It runs down the bronze and is gone before it reaches the floor. Whatever drank it lends you its cold.', effects: [shrineBoon('Tide\u2019s Due', [{ target: 'armor', value: 3 }, { target: 'damage', value: 12 }], 3)] }],
      },
      {
        id: 'desecrate',
        label: 'Tear the votive anchors from its lip',
        shrineAction: 'desecrate',
        check: { attributes: ['STR', 'WIL'], difficulty: 22 },
        success: [{ text: 'Tin, mostly. But sailors\u2019 wives nail up what they have, and some of them had silver.', effects: [{ kind: 'loot', table: 'shrine_desecrated' }, { kind: 'stress', amount: 8 }] }],
        failure: [{ text: 'The bell rolls. Not far: a hand\u2019s breadth, onto your foot, with the patience of a tide.', effects: [{ kind: 'damage', damageType: 'blunt', amount: { min: 5, max: 9 } }, { kind: 'wound', wound: 'fracture', part: 'leg', chance: 0.3 }, { kind: 'stress', amount: 12 }] }],
      },
    ],
  },
  {
    id: 'rest_bell_loft',
    kind: 'rest',
    title: 'The Ringers\u2019 Loft',
    text: 'A timber loft above the tide line, reached by a ladder you can pull up after you. The ropes hang slack through their holes. It is the first dry floor you have stood on since the gate.',
    art: 'rest',
    dungeons: ['drowned_abbey'],
    weight: 12,
    choices: [
      {
        id: 'rest',
        label: 'Eat and sleep (1 ration)',
        requires: { item: 'ration', consumesItem: true },
        success: [{ text: 'You wring out what you can, eat, and sleep with the ladder drawn up beside you. The water goes about its business below.', effects: [{ kind: 'feed' }, { kind: 'heal', amount: { min: 0, max: 0, pctMaxHp: 35 } }, { kind: 'stress', amount: -20 }, { kind: 'cleanse', statuses: ['bleed'], maxSeverity: 'light' }] }],
      },
      {
        id: 'vigil',
        label: 'Keep vigil without food',
        check: { attributes: ['WIL'], difficulty: 11 },
        success: [{ text: 'You count the tide by the sound of it on the stair, and it does not come higher.', effects: [{ kind: 'stress', amount: -15 }, { kind: 'heal', amount: { min: 0, max: 0, pctMaxHp: 10 } }] }],
        failure: [{ text: 'One of the bell ropes tightens, slowly, and slackens again. You watch it until morning.', effects: [{ kind: 'stress', amount: 8 }] }],
      },
      { id: 'leave', label: 'Move on', success: [{ text: 'No time to rest.', effects: [] }] },
    ],
  },
  {
    id: 'treasure_sea_chest',
    kind: 'treasure',
    title: 'A Sea Chest',
    text: 'A ship\u2019s chest, tarred at the seams and roped twice round, wedged on the choir step where a wave set it down. Its owner cut his initials into the lid and a date. Neither helped.',
    art: 'chest',
    dungeons: ['drowned_abbey'],
    weight: 9,
    choices: [
      { id: 'inspect', label: 'Inspect it first', check: { attributes: ['PER'], stat: 'searchPower', difficulty: 12 }, success: [{ text: 'You go over the tar and the rope and the hinges.', effects: [] }], failure: [{ text: 'Wet wood. Nothing you can read in it.', effects: [] }] },
      { id: 'open', label: 'Cut the ropes and lift the lid', success: [{ text: 'The tar lets go with a long kiss.', effects: [] }] },
      { id: 'unlock', label: 'Use a crypt key', requires: { item: 'crypt_key', consumesItem: true }, success: [{ text: 'The key is the wrong shape and fits regardless. Keys from Gravenhold usually do.', effects: [] }] },
      {
        id: 'force',
        label: 'Break the hasp',
        check: { attributes: ['STR'], difficulty: 13 },
        success: [{ text: 'Salt has done half the work for you.', effects: [{ kind: 'stress', amount: 2 }] }],
        failure: [{ text: 'The hasp holds and the rusted staple opens your palm.', effects: [{ kind: 'damage', damageType: 'slash', amount: { min: 2, max: 5 } }, { kind: 'status', status: 'bleed', duration: -1, potency: 1, severity: 'light', chance: 0.5 }, { kind: 'stress', amount: 5 }] }],
      },
      leave,
    ],
  },
];

export const ROOM_EVENTS: readonly EventDef[] = [
  ...CURIO_EVENTS,
  ...TRAP_EVENTS,
  ...SHRINE_EVENTS,
  ...REST_EVENTS,
  ...TREASURE_EVENTS,
  ...EXIT_EVENTS,
  ...FALLBACK_EVENTS,
  ...ABBEY_ROOM_EVENTS,
];
