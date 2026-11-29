import type { EventDef } from '../../sim/types';

/**
 * Text events exclusive to The Ossuary (`ossuary`, catacombs of bone).
 * Pure data: no DOM, no randomness, no imports outside `sim/types`.
 */
export const OSSUARY_EVENTS: EventDef[] = [
  {
    id: 'whispering_skull_wall',
    kind: 'event',
    title: 'The Wall of Whispering Skulls',
    text: 'A thousand crania are mortared jaw to crown along the gallery, and every hollow orbit tracks your torch. Dry tongues that no longer exist rasp out fragments of forgotten prayers, debts, and hidden vaults. To linger is to feel your own name folded into their dry chorus.',
    art: 'pillar',
    dungeons: ['ossuary'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'listen_closely',
        label: 'Press your ear to the bonework and sort truth from madness',
        check: { attributes: ['WIL', 'INT'], mode: 'best', difficulty: 12 },
        success: [
          {
            text: 'Beneath the gibbering dead, one cracked parish skull murmurs the layout of the catacomb ahead. You commit its directions to memory before the jaw snaps shut.',
            effects: [
              { kind: 'reveal', what: 'map' },
              { kind: 'xp', amount: 18 },
              { kind: 'stress', amount: 8 },
            ],
          },
        ],
        failure: [
          {
            text: 'The chorus swells into a shrill litany of every grave awaiting you. You wrench away with ringing ears and a tremor you cannot quell.',
            effects: [
              { kind: 'stress', amount: 24 },
              { kind: 'trauma', trauma: 'ossophobia', chance: 0.35 },
            ],
          },
        ],
      },
      {
        id: 'pry_gilded_skull',
        label: 'Wrench loose a skull wedged with silver teeth',
        check: { attributes: ['STR'], difficulty: 13 },
        success: [
          {
            text: 'The mortar gives with a wet crunch. Behind the fallen cranium lies a velvet-wrapped reliquary and loose silver coin, though the wall hisses in collective fury.',
            effects: [
              { kind: 'item', baseId: 'bone_reliquary' },
              { kind: 'gold', amount: [25, 45] },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
        failure: [
          {
            text: 'The skull shatters in your grip, driving jagged splinters deep into your palm as an avalanche of teeth cascades across the flagstones.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 8, max: 14 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'stress', amount: 15 },
            ],
          },
        ],
      },
      {
        id: 'burn_incense',
        label: 'Anoint the ossuary wall with holy water',
        requires: { item: 'holy_water', consumesItem: true },
        success: [
          {
            text: 'Steam hisses from blackened bone as the consecration takes hold. The whispering ceases at once, leaving a rare stillness that steadies your breath and blade.',
            effects: [
              { kind: 'stress', amount: -22 },
              {
                kind: 'buff',
                name: 'Consecrated Blade',
                fights: 2,
                positive: true,
                bonus: {
                  modifiers: [{ target: 'damage', kind: 'increased', value: 18, when: { versusTags: ['undead'] } }],
                },
              },
              { kind: 'xp', amount: 15 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'gravediggers_cart',
    kind: 'event',
    title: "The Gravedigger's Abandoned Cart",
    text: 'A wheel-broken barrow lists against a sarcophagus, heaped with lime sacks, iron spades, and shrouds stiff with black crust. Its lantern still smoulders faintly on the shaft, as though the sexton fled in the middle of a burial. Beneath the tarpaulin, something shifts and settles with a dull clatter.',
    art: 'cart',
    dungeons: ['ossuary'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'rummage_carefully',
        label: 'Probe beneath the shroud with cautious hands',
        check: { attributes: ['PER'], stat: 'searchPower', difficulty: 12 },
        success: [
          {
            text: 'You spot the rusted snare wire hooked to the toolbox and unlatch it cleanly. Inside wait tallow torches, clean dressings, and a ring of iron keys.',
            effects: [
              { kind: 'item', baseId: 'torch_bundle', count: 2 },
              { kind: 'item', baseId: 'bandage', count: 2 },
              { kind: 'item', baseId: 'crypt_key', count: 1 },
            ],
          },
        ],
        failure: [
          {
            text: 'A bloated corpse-eater lunges out of the lime dust as you lift the canvas, its yellow teeth snapping for your throat.',
            effects: [
              { kind: 'stress', amount: 12 },
              { kind: 'combat', encounterId: 'ghoul' },
            ],
          },
        ],
      },
      {
        id: 'salvage_lantern',
        label: 'Drink the last warmth from the barrow lamp and take its oil',
        success: [
          {
            text: 'You pour the remaining tallow over your own brand and pocket a spare flask of fire oil before backing out of the lime cloud.',
            effects: [
              { kind: 'light', amount: 22 },
              { kind: 'item', baseId: 'fire_oil', count: 1 },
            ],
          },
        ],
      },
      {
        id: 'dig_grave_hoard',
        label: 'Heave the overturned barrow clear with your shovel',
        requires: { item: 'gravedigger_shovel' },
        success: [
          {
            text: 'You lever the heavy axle upright as a fellow sexton would. Pinned beneath the floorboards is a wax-sealed strongbox packed with burial coin and fresh rations.',
            effects: [
              { kind: 'gold', amount: [45, 75] },
              { kind: 'item', baseId: 'ration', count: 2 },
              { kind: 'stress', amount: -8 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'ossuary_doll',
    kind: 'event',
    title: "The Child's Ossuary Doll",
    text: 'Seated upright upon a cracked funerary urn is a small effigy stitched from bleached finger-bones, hair-cord, and moth-eaten silk. Its button eyes are two polished onyx beads, wet with condensation that smells of milk and cellar rot. The draft dies the instant your shadow falls across its lap.',
    art: 'statue',
    dungeons: ['ossuary'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'pluck_onyx_eyes',
        label: 'Cut the onyx eyes free from the bone-face',
        check: { attributes: ['AGI', 'LCK'], mode: 'best', difficulty: 13 },
        success: [
          {
            text: 'Your blade parts the brittle twine without waking whatever clung to it. The two black stones drop cold and heavy into your palm.',
            effects: [
              { kind: 'item', baseId: 'onyx', count: 2 },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
        failure: [
          {
            text: 'The bone fingers twitch shut around your wrist with impossible strength, scratching deep tracks through skin before crumbling to grey chalk.',
            effects: [
              { kind: 'damage', damageType: 'occult', amount: { min: 7, max: 13 } },
              { kind: 'stress', amount: 22 },
              { kind: 'trauma', trauma: 'night_terrors', chance: 0.3 },
            ],
          },
        ],
      },
      {
        id: 'burn_effigy',
        label: 'Put your torch to the shroud-silk and reduce it to ash',
        success: [
          {
            text: 'The doll curls in the flame with a sound like a stifled whimper. Your brand burns lower for the deed, yet the oppressive dread lifts from your chest.',
            effects: [
              { kind: 'light', amount: -10 },
              { kind: 'stress', amount: -16 },
              { kind: 'xp', amount: 12 },
            ],
          },
        ],
      },
      {
        id: 'carry_doll_talisman',
        label: 'Bind the doll to your belt as a grim fetish',
        check: { attributes: ['WIL'], difficulty: 14 },
        success: [
          {
            text: 'You stare down its hollow gaze until the chill yields to obedience. For the next several chambers, the creeping dead hesitate to strike first.',
            effects: [
              {
                kind: 'buff',
                name: 'Obedient Effigy',
                rooms: 5,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'resistOccult', kind: 'flat', value: 15 },
                    { target: 'ambushChance', kind: 'flat', value: -15 },
                  ],
                },
              },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
        failure: [
          {
            text: 'No sooner do you knot its cord than it begins to chatter softly against your hip, gnawing at your nerve with every step.',
            effects: [
              { kind: 'stress', amount: 20 },
              {
                kind: 'buff',
                name: 'Chattering Fetish',
                rooms: 4,
                positive: false,
                bonus: {
                  modifiers: [{ target: 'stressResist', kind: 'flat', value: -15 }],
                },
              },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'rat_kings_hoard',
    kind: 'event',
    title: "The Bone-Rat King's Hoard",
    text: 'In a sunken drain-arch lies a tangled knot of seventeen skeletal rats fused by their tails into a single dried crown. Beneath their ribs gleams a nest of pilfered rings, tarnished chalices, and gnawed leather pouches. From the dark culverts beyond, dozens of pale snouts twitch at the scent of your blood.',
    art: 'corpse',
    dungeons: ['ossuary'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'snatch_hoard',
        label: 'Reach beneath the fused tails and rake out the hoard',
        check: { attributes: ['AGI'], difficulty: 14 },
        success: [
          {
            text: 'Your hand flashes beneath the brittle cage and draws back heavy with loot before the culverts erupt in squealing fury.',
            effects: [
              { kind: 'loot', table: 'ossuary_treasure' },
              { kind: 'gold', amount: [30, 55] },
            ],
          },
        ],
        failure: [
          {
            text: 'The dry tails snap like dry twigs, spilling a torrent of calcified vermin from the pipes straight onto your boots.',
            effects: [
              { kind: 'status', status: 'blight', duration: -1, potency: 2, stacks: 1 },
              { kind: 'combat', encounterId: 'bone_rat_swarm' },
            ],
          },
        ],
      },
      {
        id: 'bait_with_ration',
        label: 'Toss a ration into the far culvert to draw the brood away',
        requires: { item: 'ration', consumesItem: true },
        success: [
          {
            text: 'A rattling tide scrambles after the dried meat, leaving the drain-arch unguarded. You gather the finest trinkets unhurriedly.',
            effects: [
              { kind: 'item', baseId: 'bone_ring', rarity: 'magic' },
              { kind: 'gold', amount: [35, 60] },
            ],
          },
        ],
      },
      {
        id: 'smash_crown',
        label: 'Crush the fused crown under your heel and move on',
        success: [
          {
            text: 'The skeletal knot splinters with a dry crack, scattering the skulking brood back into the pipes. Amid the dust you kick loose a single ancient coin.',
            effects: [
              { kind: 'item', baseId: 'ancient_coin', count: 1 },
              { kind: 'stress', amount: -6 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'praying_skeleton',
    kind: 'event',
    title: 'The Skeleton Still at Prayer',
    text: 'Kneeling before a defaced reliquary niche is an armoured corpse whose iron greaves have rusted fast to the flagstones. Its finger-bones are interlocked around a silver rosary, and a cracked iron sallet bows over an empty breastplate. Even in ruin, the posture holds a stubborn, accusatory peace.',
    art: 'corpse',
    dungeons: ['ossuary'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'kneel_beside',
        label: 'Kneel beside the dead knight and share a silent vigil',
        check: { attributes: ['WIL'], difficulty: 12 },
        success: [
          {
            text: 'For a dozen heartbeats the catacomb stops pressing in. You rise with clear eyes, steadied breath, and a quiet resolve borrowed from older vows.',
            effects: [
              { kind: 'stress', amount: -25 },
              {
                kind: 'buff',
                name: 'Vigil of the Dead',
                rooms: 4,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'resistHoly', kind: 'flat', value: 15 },
                    { target: 'deathblowResist', kind: 'flat', value: 10 },
                  ],
                },
              },
            ],
          },
        ],
        failure: [
          {
            text: 'Your knees ache on the damp stone as you realise how easily your own bones will match his posture. Dread settles heavier than mail.',
            effects: [{ kind: 'stress', amount: 14 }],
          },
        ],
      },
      {
        id: 'break_fingers_for_rosary',
        label: 'Snap the bone fingers to claim the silver rosary',
        success: [
          {
            text: 'The knuckles part with brittle reports, dropping the tarnished beads into your hand. Something cold settles behind your collar and refuses to leave.',
            effects: [
              { kind: 'item', baseId: 'rosary', rarity: 'magic' },
              { kind: 'stress', amount: 18 },
              {
                kind: 'buff',
                name: 'Desecrator Shiver',
                fights: 2,
                positive: false,
                bonus: {
                  modifiers: [{ target: 'accuracy', kind: 'flat', value: -8 }],
                },
              },
            ],
          },
        ],
      },
      {
        id: 'search_niche',
        label: 'Inspect the shadowed alcove behind the kneeling figure',
        check: { attributes: ['PER'], difficulty: 14 },
        success: [
          {
            text: 'Tucked beneath a loose altar brick behind his knees lies a waxed scroll of consecration, untouched by tomb-robbers.',
            effects: [
              { kind: 'item', baseId: 'scroll_consecrate' },
              { kind: 'xp', amount: 15 },
            ],
          },
        ],
        failure: [
          {
            text: 'Your shoulder brushes the rusted cuirass; the kneeling sentinel jerks upright with a grinding shriek of iron joints and draws a notched blade.',
            effects: [
              { kind: 'stress', amount: 14 },
              { kind: 'combat', encounterId: 'skeleton_soldier' },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'marrow_ledger',
    kind: 'event',
    title: "The Bone-Scribe's Ledger",
    text: 'A lectern of lashed femurs supports a vellum register bound in flayed calfskin, its pages crammed with names written in dried rust. A bone stylus rests beside an inkwell half-full of black marrow-grease. An empty line waits at the bottom of the open leaf, freshly ruled.',
    art: 'lectern',
    dungeons: ['ossuary'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'sign_in_blood',
        label: 'Prick your thumb and sign your name to the ledger',
        requires: { hp: 15 },
        success: [
          {
            text: 'The parchment drinks your blood greedily, and a pale brand blooms across the back of your wrist. The ledger snaps shut, spitting three ancient coins from its spine.',
            effects: [
              { kind: 'flag', key: 'ossuary_marrow_debt', value: true },
              { kind: 'item', baseId: 'ancient_coin', count: 3 },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
      },
      {
        id: 'decipher_entries',
        label: 'Study the older columns for buried vault records',
        check: { attributes: ['INT'], difficulty: 14 },
        success: [
          {
            text: 'Between tallies of plague dead, a sexton recorded the hidden caches of the deeper galleries. You tear away the margin note before the ink fades.',
            effects: [
              { kind: 'reveal', what: 'map' },
              { kind: 'xp', amount: 22 },
              { kind: 'item', baseId: 'scroll_sight_beyond' },
            ],
          },
        ],
        failure: [
          {
            text: 'The script twists beneath your gaze until you find your own name already entered three pages back, dated for tonight.',
            effects: [
              { kind: 'stress', amount: 24 },
              { kind: 'trauma', trauma: 'claustrophobia', chance: 0.3 },
            ],
          },
        ],
      },
      {
        id: 'tear_vellum',
        label: 'Rip the blank leaf out and feed it to your torch',
        success: [
          {
            text: 'The greased skin flares bright and foul, driving back the gloom for a long moment while the bone lectern groans in the dark.',
            effects: [
              { kind: 'light', amount: 18 },
              { kind: 'stress', amount: -8 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'charnel_tollgate',
    kind: 'event',
    title: 'The Toll-Keeper of the Charnel Arch',
    text: 'A rusted portcullis bisects a side vault, behind which a mummified sexton sits propped on a stool with a brass bowl across his knees. Through the bars you glimpse gilded reliquaries and sealed chests stacked like cordwood. The corpse lifts one stiff forefinger toward the bowl.',
    art: 'door',
    dungeons: ['ossuary'],
    minDepth: 2, // R8 (#907): can start an elite/mimic fight — never at depth 1
    weight: 8,
    once: true,
    choices: [
      {
        id: 'show_marrow_brand',
        label: 'Hold the marrow-brand from the Bone-Scribe to the bars',
        requires: { flag: 'ossuary_marrow_debt' },
        success: [
          {
            text: 'The toll-keeper lowers his bony hand and the rusted counterweight drops on its own. As the brand fades from your wrist, you walk into the vault and claim the choicest spoils.',
            effects: [
              { kind: 'flag', key: 'ossuary_marrow_debt', value: false },
              { kind: 'loot', table: 'ossuary_treasure' },
              { kind: 'item', baseId: 'silver_chalice' },
              { kind: 'xp', amount: 25 },
            ],
          },
        ],
      },
      {
        id: 'pay_toll',
        label: 'Drop a handful of coin into the brass bowl',
        requires: { gold: 50, consumesGold: true },
        success: [
          {
            text: 'Each coin rings flat against the tarnished brass. With a grating groan the gate rises just high enough for you to drag out a single buried coffer.',
            effects: [
              { kind: 'loot', table: 'ossuary_curio' },
              { kind: 'item', baseId: 'greater_blood_vial' },
            ],
          },
        ],
      },
      {
        id: 'force_portcullis',
        label: 'Heave the corroded iron bars upward by brute strength',
        check: { attributes: ['STR'], difficulty: 15 },
        success: [
          {
            text: 'Rust rains down as the winch teeth shear loose. You duck beneath the shuddering spikes and strip the nearest shelf before it slams shut.',
            effects: [
              { kind: 'loot', table: 'ossuary_curio' },
              { kind: 'gold', amount: [35, 65] },
              { kind: 'stress', amount: 8 },
            ],
          },
        ],
        failure: [
          {
            text: 'The rotten chain parts halfway up, slamming the iron teeth onto your shoulder while a woken sentinel strides out from the shadows behind the arch.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 12, max: 18 } },
              { kind: 'wound', wound: 'fracture', part: 'armL', chance: 0.4 },
              { kind: 'combat', encounterId: 'grave_knight' },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'tallow_kiln',
    kind: 'event',
    title: 'The Corpse-Tallow Kiln',
    text: 'A low brick furnace wheezes softly in an arched recess, its flue choked with grey grease and charred rib-bones. Rows of pale burial candles cool along an iron rack beside a blackened vat of rendered fat. Whoever tends this kiln stepped away only minutes ago.',
    art: 'altar',
    dungeons: ['ossuary'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'gather_candles',
        label: 'Bundle the fresh corpse-tallow candles for your torch',
        success: [
          {
            text: 'The wax is greasy and reeks of roasted marrow, yet it catches eagerly. Your flame leaps bright even as your stomach heaves.',
            effects: [
              { kind: 'light', amount: 30 },
              { kind: 'item', baseId: 'torch_bundle', count: 1 },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
      },
      {
        id: 'dredge_vat',
        label: 'Fish through the warm tallow vat for melted rings and gold',
        check: { attributes: ['VIT'], difficulty: 13 },
        success: [
          {
            text: 'You endure the scalding grease and the stink of boiled flesh, dredging up a fistful of tarnished bands that never melted.',
            effects: [
              { kind: 'item', baseId: 'silver_ring', rarity: 'magic' },
              { kind: 'gold', amount: [30, 50] },
              { kind: 'stress', amount: 14 },
            ],
          },
        ],
        failure: [
          {
            text: 'The scalding fat blisters your forearm and leaves a foul grey film in the broken skin that begins to throb before you even wipe it clean.',
            effects: [
              { kind: 'damage', damageType: 'fire', amount: { min: 10, max: 16 } },
              { kind: 'wound', wound: 'infection', chance: 0.5 },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
      {
        id: 'topple_kiln',
        label: 'Overturn the iron rack and smother the embers',
        check: { attributes: ['STR', 'VIT'], mode: 'best', difficulty: 12 },
        success: [
          {
            text: 'The brick arch collapses in a hiss of ash, revealing a tin box of apothecary salts hidden in the cold flue.',
            effects: [
              { kind: 'item', baseId: 'antiseptic', count: 1 },
              { kind: 'item', baseId: 'smelling_salts', count: 1 },
              { kind: 'stress', amount: -10 },
            ],
          },
        ],
        failure: [
          {
            text: 'A sudden gust bursts from the flue, showering you with stinging bone-ash and drawing a shriek from the dark corridor beyond.',
            effects: [
              {
                kind: 'buff',
                name: 'Ash-Stung Eyes',
                fights: 2,
                positive: false,
                bonus: { modifiers: [{ target: 'accuracy', kind: 'flat', value: -12 }] },
              },
              { kind: 'stress', amount: 14 },
              { kind: 'combat', encounterId: 'crypt_acolyte' },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'catacomb_bell_rope',
    kind: 'event',
    title: 'The Rope in the Bone-Shaft',
    text: 'A frayed hemp bell-rope hangs from a narrow air-shaft pierced through the vaulting, swaying slightly though the chamber is airless. Tied near the frayed end are three tarnished funeral bells wrapped in damp wool. Far above, metal scrapes softly against stone.',
    art: 'pillar',
    dungeons: ['ossuary'],
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'pull_rope_hard',
        label: 'Haul down on the hemp rope with all your weight',
        check: { attributes: ['LCK'], difficulty: 15 },
        success: [
          {
            weight: 2,
            text: 'With a snap of dry twine above, a leather drop-satchel plummets down the shaft, spilling burial coin and old curios across the stone.',
            effects: [
              { kind: 'loot', table: 'ossuary_curio' },
              { kind: 'gold', amount: [35, 65] },
            ],
          },
          {
            weight: 1,
            text: 'A velvet cord parts high in the darkness and drops a silver-tongued return bell straight into your waiting glove alongside a sexton\'s pouch.',
            effects: [
              { kind: 'loot', table: 'ossuary_curio' },
              { kind: 'item', baseId: 'return_bell', count: 1 },
            ],
          },
        ],
        failure: [
          {
            text: 'A deafening funeral toll booms through the galleries. Before the echo dies, rattling footsteps converge from every archway.',
            effects: [
              { kind: 'stress', amount: 16 },
              { kind: 'combat', encounterId: 'skeleton_archer' },
            ],
          },
        ],
      },
      {
        id: 'cut_bells_quietly',
        label: 'Unwrap and cut free the silver-tongued bells without ringing them',
        check: { attributes: ['AGI', 'PER'], mode: 'best', difficulty: 14 },
        success: [
          {
            text: 'Your fingers work with surgeon stillness. The wool-wrapped bells come free in silence, heavy with hammered silver.',
            effects: [
              { kind: 'gold', amount: [40, 70] },
              { kind: 'xp', amount: 15 },
            ],
          },
        ],
        failure: [
          {
            text: 'One clapper strikes true with a sharp bronze note. Dust pours down the shaft, followed by a shower of rusted masonry that strikes your temple.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 10, max: 15 } },
              { kind: 'wound', wound: 'concussion', part: 'head', chance: 0.45 },
              { kind: 'stress', amount: 14 },
            ],
          },
        ],
      },
      {
        id: 'inspect_shaft',
        label: 'Raise your lantern to study the shaft masonry',
        requires: { item: 'lantern' },
        success: [
          {
            text: 'The steady beam reveals a rusted wall-niche halfway up the flue. Hooked with your weapon, a velvet-wrapped scroll slides safely into your hands.',
            effects: [
              { kind: 'item', baseId: 'scroll_bone_thrall' },
              { kind: 'light', amount: 10 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'calcified_confessor',
    kind: 'event',
    title: 'The Calcified Confessor',
    text: 'Sealed upright within a pillar of cracked lime-mortar stands the dried husk of a cathedral confessor, walled alive for heresy. His jaw is forced wide around a blackened silver chalice, and dried tears of salt-crust streak his hollow cheeks. A Latin curse is chiselled across the lintel above his brow.',
    art: 'pillar',
    dungeons: ['ossuary'],
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'wrench_chalice',
        label: 'Break the lime-encrusted jaw and take the silver chalice',
        check: { attributes: ['STR'], difficulty: 15 },
        success: [
          {
            text: 'The petrified teeth shear away with a sound like snapped slate. Inside the cup rests a dull red gem crusted with old blood.',
            effects: [
              { kind: 'item', baseId: 'silver_chalice' },
              { kind: 'item', baseId: 'ruby' },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
        failure: [
          {
            text: 'The chalice tears free in a cloud of caustic lime dust that sears your eyes and fills your lungs with bitter chalk.',
            effects: [
              { kind: 'item', baseId: 'silver_chalice' },
              { kind: 'wound', wound: 'eyeInjured', part: 'head', eye: 'eyeR', chance: 0.45 },
              { kind: 'status', status: 'blight', duration: -1, potency: 3, stacks: 1 },
              { kind: 'stress', amount: 18 },
            ],
          },
        ],
      },
      {
        id: 'read_curse',
        label: 'Translate the chiselled curse and turn its ward to your purpose',
        check: { attributes: ['INT', 'WIL'], mode: 'sum', difficulty: 25 },
        success: [
          {
            text: 'You speak the counter-litany aloud. Pale ash drifts from the lintel and settles over your armour, sealing your mind against the dark.',
            effects: [
              { kind: 'stress', amount: -18 },
              {
                kind: 'buff',
                name: 'Absolved of Lime',
                rooms: 5,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'resistBlight', kind: 'flat', value: 20 },
                    { target: 'stressResist', kind: 'flat', value: 15 },
                  ],
                },
              },
              { kind: 'xp', amount: 25 },
            ],
          },
        ],
        failure: [
          {
            text: 'You misread a corroded sigil; the dead confessor\'s tongue-stump rattles against the silver cup as an icy panic claws up your spine.',
            effects: [
              { kind: 'stress', amount: 26 },
              { kind: 'damage', damageType: 'occult', amount: { min: 10, max: 16 } },
            ],
          },
        ],
      },
      {
        id: 'leave_alms',
        label: 'Press an offering into his cracked palm and pass quickly',
        requires: { gold: 30, consumesGold: true },
        success: [
          {
            text: 'The coin wedges tight between calcified knuckles. Whether mercy or superstition, your heart beats steadier as you leave the pillar behind.',
            effects: [
              { kind: 'stress', amount: -20 },
              { kind: 'trauma', trauma: 'hardened', chance: 0.2 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'plague_pit_bridge',
    kind: 'event',
    title: 'The Coffin-Lid Bridge',
    text: 'A sunken trench of lime-burned corpses cuts clean across the gallery, spanned only by a bowed oak coffin-lid slick with yellow condensation. Down in the bone-sludge, the iron hilt of a fine weapon and a sodden coin-belt catch your torchlight. The plank groans under a single booted toe.',
    art: 'corpse',
    dungeons: ['ossuary'],
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'cross_swiftly',
        label: 'Dash across the bowing plank before it splits',
        check: { attributes: ['AGI'], stat: 'trapSense', difficulty: 14 },
        success: [
          {
            text: 'Your boots skim the slick oak without losing purchase. On the far ledge you spot a dry traveller\'s pack abandoned by someone less nimble.',
            effects: [
              { kind: 'item', baseId: 'blood_vial', count: 1 },
              { kind: 'item', baseId: 'antidote', count: 1 },
              { kind: 'xp', amount: 15 },
            ],
          },
        ],
        failure: [
          {
            text: 'The damp lid snaps at mid-span, pitching you shoulder-first into the lime-sludge and wrenching your knee against a skull pile.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 10, max: 16 } },
              { kind: 'wound', wound: 'fracture', part: 'legR', chance: 0.4 },
              { kind: 'status', status: 'blight', duration: -1, potency: 2, stacks: 1 },
              { kind: 'stress', amount: 14 },
            ],
          },
        ],
      },
      {
        id: 'wade_for_spoils',
        label: 'Climb down into the plague-pit and haul out the drowned gear',
        check: { attributes: ['VIT'], difficulty: 15 },
        success: [
          {
            text: 'You hold your breath against the caustic stench and wrench the weapon and belt from a ribcage, climbing out filthy yet unharmed.',
            effects: [
              { kind: 'loot', table: 'ossuary_treasure' },
              { kind: 'gold', amount: [45, 80] },
              { kind: 'trauma', trauma: 'iron_gut', chance: 0.25 },
            ],
          },
        ],
        failure: [
          {
            text: 'You drag the sodden loot onto the ledge, but a jagged shinbone slices through your boot and leaves foul rot seeping into the cut.',
            effects: [
              { kind: 'loot', table: 'ossuary_curio' },
              { kind: 'status', status: 'blight', duration: -1, potency: 3, stacks: 1 },
              { kind: 'wound', wound: 'infection', chance: 0.65 },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
      {
        id: 'skirt_with_antiseptic',
        label: 'Douse your boots and hands in antiseptic before descending',
        requires: { item: 'antiseptic', consumesItem: true },
        success: [
          {
            text: 'The bitter spirit stings every scratch yet keeps the pit-rot at bay. You collect the sunken coin-belt cleanly and climb back to dry stone.',
            effects: [
              { kind: 'gold', amount: [55, 90] },
              { kind: 'item', baseId: 'saint_finger_bone' },
              { kind: 'cleanse', statuses: ['blight'] },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'hollow_reliquary_organ',
    kind: 'event',
    title: 'The Femur-Pipe Organ',
    text: 'Built into a vaulted apse stands a portative organ whose ranks of pipes are hollowed thigh-bones bound with tarnished brass wire. Its bellows heave by themselves in slow, wheezing breaths, exhaling a cold mist that smells of grave-moss. The ivory keys are worn smooth by bony fingers.',
    art: 'organ',
    dungeons: ['ossuary'],
    minDepth: 2,
    weight: 7,
    once: true,
    choices: [
      {
        id: 'play_requiem',
        label: 'Strike the worn keys to finish the broken requiem',
        check: { attributes: ['INT'], difficulty: 15 },
        success: [
          {
            text: 'A low, solemn chord shudders through the stonework. A hidden drawer springs open beneath the console, offering a rune etched in pale bone.',
            effects: [
              { kind: 'item', baseId: 'rune_frost' },
              {
                kind: 'buff',
                name: 'Resonant Requiem',
                fights: 3,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'spellPower', kind: 'increased', value: 15 },
                    { target: 'essenceRegen', kind: 'flat', value: 2 },
                  ],
                },
              },
              { kind: 'stress', amount: -14 },
              { kind: 'xp', amount: 25 },
            ],
          },
        ],
        failure: [
          {
            text: 'The dissonant chord curdles into a shrieking wail that cracks your focus and calls something gaunt out of the crypt shadows.',
            effects: [
              { kind: 'stress', amount: 22 },
              { kind: 'combat', encounterId: 'crypt_acolyte' },
            ],
          },
        ],
      },
      {
        id: 'strip_brass_and_ivory',
        label: 'Wrench the brass stops and silver pipe-rings loose',
        success: [
          {
            text: 'The organ groans like a dying beast as you tear away its fittings. The noise leaves your hands shaking, though your pouch hangs heavier.',
            effects: [
              { kind: 'gold', amount: [40, 70] },
              { kind: 'item', baseId: 'bone_charm_necklace', rarity: 'magic' },
              { kind: 'stress', amount: 15 },
            ],
          },
        ],
      },
      {
        id: 'silence_bellows',
        label: 'Slash the leather bellows and let the dead air out',
        success: [
          {
            text: 'A final sigh of frost sweeps across your blade, leaving pale rime along the iron edge and a frozen resin clot beside the valve.',
            effects: [
              { kind: 'item', baseId: 'frost_resin', count: 1 },
              {
                kind: 'buff',
                name: 'Rime-Kissed Edge',
                fights: 3,
                positive: true,
                bonus: { modifiers: [{ target: 'damage', kind: 'increased', value: 10 }] },
              },
              { kind: 'stress', amount: -8 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'crypt_mason_cache',
    kind: 'event',
    title: "The Crypt-Mason's Sealed Niche",
    text: 'One mortuary slab in the corridor bears no name—only a mason\'s compass scratched faintly beneath a layer of soot, and a keyhole clogged with dry wax. Through the hairline crack drifts the cold scent of oiled iron and old incense. Something valuable was walled in here before the ossuary fell.',
    art: 'door',
    dungeons: ['ossuary'],
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'unlock_niche',
        label: 'Clear the wax and turn a crypt key in the hidden lock',
        requires: { item: 'crypt_key', consumesItem: true },
        success: [
          {
            text: 'The tumblers yield with a dry click, swinging the heavy slab inward onto a narrow, torch-blackened vault.',
            effects: [{ kind: 'xp', amount: 15 }],
            next: 'crypt_mason_vault',
          },
        ],
      },
      {
        id: 'pry_slab_open',
        label: 'Wedge your blade into the mortar and lever the slab free',
        check: { attributes: ['STR', 'PER'], mode: 'best', difficulty: 15 },
        success: [
          {
            text: 'The stone shifts an inch, then pivots inward on corroded iron pins, uncovering the mason\'s hidden sanctum.',
            effects: [{ kind: 'xp', amount: 12 }],
            next: 'crypt_mason_vault',
          },
        ],
        failure: [
          {
            text: 'The hidden counter-trap snaps shut across the seam, driving rusted iron teeth into your forearm as the slab jams fast for good.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 12, max: 20 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 3, stacks: 1, severity: 'heavy' },
              { kind: 'stress', amount: 14 },
            ],
          },
        ],
      },
      {
        id: 'leave_sealed',
        label: 'Leave the mason\'s secret untouched and conserve your light',
        success: [
          {
            text: 'Some doors in the Ossuary were mortared shut for good reason. You pocket a fallen tallow stub beside the plinth and move on.',
            effects: [
              { kind: 'light', amount: 10 },
              { kind: 'stress', amount: -6 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'crypt_mason_vault',
    kind: 'event',
    title: 'Inside the Sealed Niche',
    text: 'Within the cramped stone closet sits a velvet cushion holding a pale crown of fused vertebrae, flanked by neat stacks of linen bandages and sealed oil flasks. A mason\'s final testament is chalked on the back wall: "Take the balm, never the bone—for the Warden counts his own."',
    art: 'door',
    dungeons: ['ossuary'],
    minDepth: 2,
    weight: 0,
    once: true,
    choices: [
      {
        id: 'claim_bone_crown',
        label: 'Ignore the chalk warning and seize the bone crown',
        success: [
          {
            text: 'The crown feels cold as river iron in your grasp. Behind you, heavy armoured boots scrape across the corridor flagstones.',
            effects: [
              { kind: 'item', baseId: 'bone_crown', rarity: 'cursed' },
              { kind: 'gold', amount: [50, 85] },
              { kind: 'stress', amount: 18 },
              { kind: 'combat', encounterId: 'grave_knight' },
            ],
          },
        ],
      },
      {
        id: 'heed_warning_take_balm',
        label: 'Heed the mason\'s testament and take only the clean supplies',
        success: [
          {
            text: 'You leave the vertebra crown undisturbed and sweep the dressings, lamp oil, and coin into your pack. The vault closes without a sound.',
            effects: [
              { kind: 'item', baseId: 'field_surgery_kit', count: 1 },
              { kind: 'item', baseId: 'greater_blood_vial', count: 1 },
              { kind: 'item', baseId: 'torch_bundle', count: 2 },
              { kind: 'stress', amount: -10 },
            ],
          },
        ],
      },
    ],
  },
];
