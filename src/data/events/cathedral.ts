import type { EventDef } from '../../sim/types';

/**
 * Text events exclusive to The Crimson Cathedral (`crimson_cathedral`, blood cult).
 * Pure data: no DOM, no randomness, no imports outside `sim/types`.
 */
export const CATHEDRAL_EVENTS: EventDef[] = [
  {
    id: 'bleeding_confessional',
    kind: 'event',
    title: 'The Confessional That Bleeds',
    text: 'Warm scarlet drips steadily through the brass lattice of a carved oak confessional, pooling across the kneeler in a slick mirror. Behind the velvet curtain something draws ragged, wet breaths and taps three fingernails against the grille. A voice like torn silk bids you kneel and name your darkest sin.',
    art: 'lectern',
    dungeons: ['crimson_cathedral'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'confess_at_grille',
        label: 'Kneel in the warm pool and speak your confession',
        check: { attributes: ['WIL'], difficulty: 12 },
        success: [
          {
            text: 'You hold your voice steady as blood beads down the lattice onto your brow. The presence exhales a cold absolution, lifting a weight from your skull and sliding a vial beneath the curtain.',
            effects: [
              { kind: 'stress', amount: -26 },
              { kind: 'item', baseId: 'blood_vial', count: 1 },
              { kind: 'xp', amount: 18 },
            ],
          },
        ],
        failure: [
          {
            text: 'The voice mimics your own tone, reciting failures you have not yet lived to commit. You stumble upright, drenched in sweat and iron reek.',
            effects: [
              { kind: 'stress', amount: 26 },
              { kind: 'trauma', trauma: 'hemophobia', chance: 0.35 },
            ],
          },
        ],
      },
      {
        id: 'rip_curtain_aside',
        label: 'Tear back the velvet curtain and strike what hides inside',
        check: { attributes: ['STR', 'AGI'], mode: 'best', difficulty: 14 },
        success: [
          {
            text: 'No priest sits within—only a silver chalice bolted to a severed throat still pulsing by occult art. You wrench the vessel free before the mechanism stills.',
            effects: [
              { kind: 'item', baseId: 'silver_chalice' },
              { kind: 'item', baseId: 'vial_of_ichor' },
              { kind: 'stress', amount: 14 },
            ],
          },
        ],
        failure: [
          {
            text: 'A robed fanatic bursts from the dark booth with a serrated blade flashing at your ribs.',
            effects: [
              { kind: 'damage', damageType: 'slash', amount: { min: 8, max: 14 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'combat', encounterId: 'blood_cultist' },
            ],
          },
        ],
      },
      {
        id: 'pour_holy_water',
        label: 'Drench the bleeding lattice with holy water',
        requires: { item: 'holy_water', consumesItem: true },
        success: [
          {
            text: 'The crimson boils to black cinder with an inhuman shriek. When the smoke clears, a hallowed calm settles over the transept and your weapon shines pale.',
            effects: [
              { kind: 'stress', amount: -20 },
              {
                kind: 'buff',
                name: 'Hallowed Vestry',
                fights: 3,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'resistOccult', kind: 'flat', value: 20 },
                    { target: 'damage', kind: 'increased', value: 15, when: { versusTags: ['cultist', 'vampire'] } },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'flagellant_procession',
    kind: 'event',
    title: 'The Flagellant Procession',
    text: 'A ragged line of hooded penitents shuffles through the candlelit nave, scourging their bare backs with knotted iron wire in lockstep. Blood streaks the marble tiles in parallel ribbons, and their hollow chant echoes off the ribs of the vault. At the rear walks a blind thurifer carrying an overflowing alms-censer.',
    art: 'pilgrims',
    dungeons: ['crimson_cathedral'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'join_scourging',
        label: 'Bare your shoulder and take three lashes in their procession',
        requires: { hp: 20 },
        success: [
          {
            weight: 2,
            text: 'Iron wire bites deep across your back, yet the chorus drowns every tremor in your mind. A penitent presses a sealed blood vial into your fist as the line shuffles past.',
            effects: [
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'stress', amount: -24 },
              { kind: 'item', baseId: 'blood_vial', count: 1 },
              { kind: 'trauma', trauma: 'flagellant_urge', chance: 0.3 },
            ],
          },
          {
            weight: 1,
            text: 'Iron wire bites deep across your back, yet the chorus drowns every tremor in your mind. The blind thurifer halts to press a blood-warm rune into your bleeding fist.',
            effects: [
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'stress', amount: -24 },
              { kind: 'item', baseId: 'rune_blood' },
              { kind: 'trauma', trauma: 'flagellant_urge', chance: 0.35 },
            ],
          },
        ],
      },
      {
        id: 'pickpocket_thurifer',
        label: 'Slip into the smoke and lift the gold from the rear censer',
        check: { attributes: ['AGI', 'LCK'], mode: 'best', difficulty: 14 },
        success: [
          {
            text: 'Your fingers dip cleanly beneath the swinging chains, drawing out blood-slick coins and a heavy ruby ring without breaking their hymn.',
            effects: [
              { kind: 'gold', amount: [45, 75] },
              { kind: 'item', baseId: 'blood_ruby_ring', rarity: 'magic' },
            ],
          },
        ],
        failure: [
          {
            text: 'The thurifer snaps his head toward the chink of coin and shrieks "HERETIC!" Two scourgers whirl from the line with hooked flails raised.',
            effects: [
              { kind: 'stress', amount: 14 },
              { kind: 'combat', encounterId: 'flagellant_zealot' },
            ],
          },
        ],
      },
      {
        id: 'hide_in_alcove',
        label: 'Extinguish your flame and press flat behind a pillar until they pass',
        success: [
          {
            text: 'You hold your breath in the pitch dark as wet footprints slap past your boots. When the chant fades, you relight your wick and gather a dropped bandage.',
            effects: [
              { kind: 'light', amount: -14 },
              { kind: 'item', baseId: 'bandage', count: 2 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'font_of_warm_blood',
    kind: 'event',
    title: 'The Font of Warm Blood',
    text: 'A basin of veined porphyry stands in the baptistery, brimming with arterial blood that stays fever-warm despite the chill of the stones. Tiny bubbles rise from the drain as if something breathes deep beneath the nave. A tarnished silver ladle hangs hooked over the rim.',
    art: 'font',
    dungeons: ['crimson_cathedral'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'drink_from_ladle',
        label: 'Dip the silver ladle and drink deep of the warm sacrament',
        check: { attributes: ['VIT'], difficulty: 13 },
        success: [
          {
            weight: 2,
            text: 'Thick copper fire floods your veins, knitting torn muscle and steadying your pulse despite the iron tang.',
            effects: [
              { kind: 'heal', amount: { min: 18, max: 28 }, part: 'all' },
              { kind: 'stress', amount: 12 },
            ],
          },
          {
            weight: 1,
            text: 'Feverish vigour surges straight to your limbs; your wounds seal visibly and your heartbeat hammers with predatory hunger.',
            effects: [
              { kind: 'heal', amount: { min: 26, max: 36 }, part: 'all' },
              { kind: 'stress', amount: 16 },
              { kind: 'trauma', trauma: 'bloodlust', chance: 0.35 },
            ],
          },
        ],
        failure: [
          {
            text: 'Your gorge rises as the foul sacrament curdles in your throat. Fever blooms at once, leaving your vision swimming in red.',
            effects: [
              { kind: 'status', status: 'blight', duration: -1, potency: 3, stacks: 1 },
              { kind: 'stress', amount: 22 },
              { kind: 'damage', damageType: 'blight', amount: { min: 8, max: 14 } },
            ],
          },
        ],
      },
      {
        id: 'fill_vials',
        label: 'Decant the warm ichor carefully into empty glass',
        check: { attributes: ['INT', 'PER'], mode: 'best', difficulty: 13 },
        success: [
          {
            text: 'You skim only the clear crimson from the surface, avoiding the clotted dregs. Two sealed flasks join your stores.',
            effects: [
              { kind: 'item', baseId: 'blood_vial', count: 2 },
              { kind: 'xp', amount: 12 },
            ],
          },
        ],
        failure: [
          {
            text: 'The surface ripples violently and something pale hooks your knuckle from beneath the rim, dragging you half across the marble before tearing loose.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 10, max: 16 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 3, stacks: 1, severity: 'heavy' },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
      {
        id: 'bathe_blade',
        label: 'Steep your weapon in the simmering basin',
        success: [
          {
            text: 'The iron drinks the red heat with a low hiss. A gluttonous edge clings to your strikes for the battles ahead, though your pulse hammers unnaturally.',
            effects: [
              {
                kind: 'buff',
                name: 'Sanguine Anointing',
                fights: 3,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'lifesteal', kind: 'flat', value: 8 },
                    { target: 'physDamage', kind: 'increased', value: 12 },
                  ],
                },
              },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'hanging_choir',
    kind: 'event',
    title: 'The Hanging Choir',
    text: 'Seven silk-robed choristers dangle from the rafters by iron hooks threaded beneath their collarbones, turning slowly in the hot candle-draft. Their swollen throats still emit a wet, discordant chord whenever the chains creak. Beneath their dripping hems glints a scatter of dropped reliquaries and parchment hymns.',
    art: 'hooks',
    dungeons: ['crimson_cathedral'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'cut_down_corpses',
        label: 'Sever the winch-rope and end their wretched chorus',
        check: { attributes: ['STR'], difficulty: 13 },
        success: [
          {
            text: 'The hemp parts and the choir collapses in a wet heap of silk and bone. Silence returns to the nave, and from the lead cantor\'s sleeve rolls a scroll of blood magic.',
            effects: [
              { kind: 'stress', amount: -16 },
              { kind: 'item', baseId: 'scroll_sanguine_lance' },
              { kind: 'xp', amount: 18 },
            ],
          },
        ],
        failure: [
          {
            text: 'The winch jams half-lowered, spilling a slick curtain of spoiled blood across your face while the surviving cantor\'s claws rake your brow.',
            effects: [
              { kind: 'damage', damageType: 'slash', amount: { min: 9, max: 15 } },
              { kind: 'wound', wound: 'eyeInjured', part: 'head', eye: 'eyeR', chance: 0.35 },
              { kind: 'stress', amount: 22 },
            ],
          },
        ],
      },
      {
        id: 'study_hymn_sheets',
        label: 'Endure the discordant drone and read the blood-inked hymn sheets',
        check: { attributes: ['INT', 'WIL'], mode: 'sum', difficulty: 24 },
        success: [
          {
            text: 'Beneath the agony lies a precise cadence of vein and essence. You fold the clearest parchment into your coat, your arcane focus sharpened.',
            effects: [
              { kind: 'item', baseId: 'scroll_hemoplague' },
              {
                kind: 'buff',
                name: 'Blood-Hymn Cadence',
                fights: 3,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'spellPower', kind: 'increased', value: 15 },
                    { target: 'essenceRegen', kind: 'flat', value: 2 },
                  ],
                },
              },
              { kind: 'xp', amount: 22 },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
        failure: [
          {
            text: 'The wheezing harmony worms behind your temples until your own jaw clenches to the rhythm. You stagger away with blood trickling from one nostril.',
            effects: [
              { kind: 'stress', amount: 28 },
              { kind: 'damage', damageType: 'occult', amount: { min: 6, max: 12 } },
            ],
          },
        ],
      },
      {
        id: 'loot_floor_quickly',
        label: 'Dart beneath the dripping hems and snatch what fell to the tiles',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [
          {
            text: 'You weave between the swaying chains before a single drop touches your neck, scooping up tarnished offerings and a silver chain.',
            effects: [
              { kind: 'gold', amount: [35, 65] },
              { kind: 'item', baseId: 'silver_chain', rarity: 'magic' },
            ],
          },
        ],
        failure: [
          {
            text: 'A swaying iron hook catches your sleeve, tearing flesh and summoning a crimson-robed priest from the choir loft.',
            effects: [
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'combat', encounterId: 'crimson_priest' },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'saints_incorrupt_hand',
    kind: 'event',
    title: "The Saint's Incorrupt Hand",
    text: 'Inside a shattered glass reliquary rests the severed right hand of a martyred saint, pale and supple as sleeping flesh after three centuries. Fresh scarlet beads along the wrist-stump, yet it smells faintly of myrrh and cold rain. A heavy iron signet still encircles the fourth finger.',
    art: 'statue',
    dungeons: ['crimson_cathedral'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'kiss_relic',
        label: 'Bow your brow to the incorrupt knuckles in solemn veneration',
        check: { attributes: ['WIL'], difficulty: 13 },
        success: [
          {
            text: 'Warmth passes from the cold skin straight into your marrow. Your wounds close slightly, foul humours ebb, and your mind grows clear as winter glass.',
            effects: [
              { kind: 'heal', amount: { min: 15, max: 25 }, part: 'all' },
              { kind: 'cleanse', statuses: 'negative' },
              { kind: 'stress', amount: -20 },
            ],
          },
        ],
        failure: [
          {
            text: 'The saint\'s fingers twitch shut against your lips in silent rebuke. Shame and hollow dread settle in your throat.',
            effects: [
              { kind: 'stress', amount: 18 },
              { kind: 'trauma', trauma: 'survivors_guilt', chance: 0.25 },
            ],
          },
        ],
      },
      {
        id: 'steal_signet_and_hand',
        label: 'Twist off the signet and pocket the saint\'s relic for coin',
        success: [
          {
            text: 'The bone-cold fingers resist until the tendon snaps. You wrap the bleeding hand in oilcloth alongside the signet, though your torch shrinks as though the cathedral itself watched.',
            effects: [
              { kind: 'item', baseId: 'saint_finger_bone', count: 2 },
              { kind: 'item', baseId: 'signet_ring', rarity: 'rare' },
              { kind: 'light', amount: -20 },
              { kind: 'stress', amount: 22 },
            ],
          },
        ],
      },
      {
        id: 'anoint_with_rosary',
        label: 'Lay your rosary across the relic to draw its benediction',
        requires: { item: 'rosary' },
        success: [
          {
            text: 'Your silver beads chime once against the shattered glass. A pale radiance clings to your chest, promising steadiness through the slaughter ahead.',
            effects: [
              { kind: 'stress', amount: -18 },
              {
                kind: 'buff',
                name: 'Grace of the Incorrupt',
                rooms: 5,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'resistBleed', kind: 'flat', value: 25 },
                    { target: 'healingReceived', kind: 'increased', value: 20 },
                  ],
                },
              },
              { kind: 'item', baseId: 'scroll_rite_of_mending' },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'scarlet_censers',
    kind: 'event',
    title: 'The Three Scarlet Censers',
    text: 'Three iron thuribles swing on blackened chains above an altar of clotted red wax, pouring out thick sweet smoke that tastes of clove and slaughtered calf. Painted in wet crimson across the altar cloth is the cult\'s three-word oath of kinship. To breathe deep is to feel the cathedral\'s pulse answer your own.',
    art: 'altar',
    dungeons: ['crimson_cathedral'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'swear_blood_oath',
        label: 'Inhale the scarlet smoke and speak the cult\'s oath aloud',
        success: [
          {
            text: 'A hot brand sears your tongue as the censers swing in unison. You carry the scent of the blood-choir now—terrible to your conscience, yet useful among its servants.',
            effects: [
              { kind: 'flag', key: 'cathedral_blood_oath', value: true },
              { kind: 'stress', amount: 18 },
              {
                kind: 'buff',
                name: 'Oath-Smoke',
                fights: 3,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'critChance', kind: 'flat', value: 8 },
                    { target: 'damage', kind: 'increased', value: 15, when: { damageTypes: ['slash', 'pierce'] } },
                  ],
                },
              },
            ],
          },
        ],
      },
      {
        id: 'quench_censers',
        label: 'Snap the chains and stamp the smoking coals into the marble',
        check: { attributes: ['VIT', 'STR'], mode: 'best', difficulty: 13 },
        success: [
          {
            text: 'Hot embers hiss beneath your heel without biting through your leather. Inside the shattered brass bowls gleam unmelted silver coins and a clean oil vial.',
            effects: [
              { kind: 'gold', amount: [35, 60] },
              { kind: 'item', baseId: 'fire_oil', count: 1 },
              { kind: 'stress', amount: -10 },
            ],
          },
        ],
        failure: [
          {
            text: 'The swinging iron strikes your ribs and spills glowing coals down your vambrace, filling the nave with choking crimson fumes.',
            effects: [
              { kind: 'damage', damageType: 'fire', amount: { min: 10, max: 16 } },
              {
                kind: 'buff',
                name: 'Blistered Hands',
                fights: 2,
                positive: false,
                bonus: { modifiers: [{ target: 'accuracy', kind: 'flat', value: -10 }] },
              },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
      },
      {
        id: 'salvage_censer_vessel',
        label: 'Unlatch the coolest censer cleanly for your own off-hand',
        check: { attributes: ['PER'], difficulty: 14 },
        success: [
          {
            text: 'You spot the cold iron pin above the swivelling hook and slip the ornate vessel free without spilling a single ember.',
            effects: [
              { kind: 'item', baseId: 'holy_censer', rarity: 'magic' },
              { kind: 'light', amount: 15 },
            ],
          },
        ],
        failure: [
          {
            text: 'Your grip slips on the blistered chain; hot resin splatters across your wrist and the clang brings a hunting hound bounding out of the aisle.',
            effects: [
              { kind: 'damage', damageType: 'fire', amount: { min: 6, max: 10 } },
              { kind: 'combat', encounterId: 'beast_hound' },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'choir_of_flayed_vespers',
    kind: 'event',
    title: 'The Lectern of Flayed Vespers',
    text: 'Before a drapery of stitched crimson damask stand three sightless cantors whose eyelids are sewn shut with gold wire. Their hands hover over a bronze reliquary casket laid upon the lectern, waiting for the passphrase of the night-watch. Their nostrils flare toward the iron tang on your coat.',
    art: 'lectern',
    dungeons: ['crimson_cathedral'],
    minDepth: 1,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'invoke_blood_oath',
        label: 'Whisper the crimson oath you swore beneath the censers',
        requires: { flag: 'cathedral_blood_oath' },
        success: [
          {
            text: 'The three cantors incline their stitched brows in silence and slide the bronze casket across the cloth. Your vow spent, you claim the spoils meant for the inner priesthood.',
            effects: [
              { kind: 'flag', key: 'cathedral_blood_oath', value: false },
              { kind: 'loot', table: 'crimson_cathedral_treasure' },
              { kind: 'item', baseId: 'blood_medallion', rarity: 'rare' },
              { kind: 'xp', amount: 25 },
            ],
          },
        ],
      },
      {
        id: 'bluff_litany',
        label: 'Chant a half-remembered vesper line and reach for the casket',
        check: { attributes: ['INT', 'LCK'], mode: 'best', difficulty: 15 },
        success: [
          {
            text: 'Your cadence holds just long enough. The blind cantors part a half-step, letting you lift a silver chalice and a blood-sealed scroll before slipping into the shadows.',
            effects: [
              { kind: 'item', baseId: 'silver_chalice' },
              { kind: 'item', baseId: 'scroll_blood_pact' },
            ],
          },
        ],
        failure: [
          {
            text: 'A false syllable catches in your throat. Three sewn faces snap toward you in unison as an acolyte drops from the pulpit with a sacrificial blade.',
            effects: [
              { kind: 'stress', amount: 18 },
              { kind: 'combat', encounterId: 'crimson_priest' },
            ],
          },
        ],
      },
      {
        id: 'retreat_quietly',
        label: 'Back softly out of the candlelight before their chant breaks',
        success: [
          {
            text: 'You step only where the blood is dry, fading behind the nave columns unnoticed while your pulse slows.',
            effects: [
              { kind: 'stress', amount: -8 },
              { kind: 'xp', amount: 10 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'sanguine_tithe_scales',
    kind: 'event',
    title: 'The Sanguine Tithe-Scales',
    text: 'A tall bronze balance stands bolted to the vestry floor, one pan crusted with gold dust and the other stained black with dried gore. Carved along the beam is a single decree: "Pay the weight of your sin, and the door of grace unlocks." Behind the pedestal sits an open coffer gleaming with ruby and silver.',
    art: 'altar',
    dungeons: ['crimson_cathedral'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'pay_gold_tithe',
        label: 'Pour sixty gold pieces into the tarnished pan',
        requires: { gold: 60, consumesGold: true },
        success: [
          {
            text: 'The bronze beam levels with a heavy chime. The coffer clasp springs open cleanly, offering fine relics worth far more in blood and survival.',
            effects: [
              { kind: 'loot', table: 'crimson_cathedral_treasure' },
              { kind: 'item', baseId: 'greater_blood_vial', count: 1 },
            ],
          },
        ],
      },
      {
        id: 'pay_flesh_tithe',
        label: 'Open your palm across the blackened pan until the beam tips',
        requires: { hp: 25 },
        success: [
          {
            text: 'Hot scarlet fills the iron saucer until the balance shudders level. You bind your hand hastily and claim the coffer\'s crimson spoils.',
            effects: [
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'loot', table: 'crimson_cathedral_treasure' },
              { kind: 'item', baseId: 'ruby' },
            ],
          },
        ],
      },
      {
        id: 'rig_balance',
        label: 'Jam the bronze pivot with a dagger tip and raid the coffer',
        check: { attributes: ['AGI', 'PER'], mode: 'best', difficulty: 15 },
        success: [
          {
            text: 'Your steel wedges the fulcrum silent. You strip the coffer of gold and vials before the counterweight ever knows it was cheated.',
            effects: [
              { kind: 'gold', amount: [50, 85] },
              { kind: 'item', baseId: 'blood_vial', count: 2 },
              { kind: 'trauma', trauma: 'steady_hands', chance: 0.2 },
            ],
          },
        ],
        failure: [
          {
            text: 'The fulcrum snaps your pin and trips a hidden spring-blade from the pedestal, gashing your thigh as the coffer slams locked.',
            effects: [
              { kind: 'damage', damageType: 'slash', amount: { min: 14, max: 20 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 3, stacks: 1, severity: 'heavy' },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'weeping_reliquary_window',
    kind: 'event',
    title: 'The Window of the Bleeding Saint',
    text: 'High in the apse burns a rose window of ruby and blackened lead, lit from beyond by some unnatural red moon that should not reach this deep underground. Beads of warm crimson wax weep down the leaded panes, spelling half-legible scripture across the sill. Several panes are cut from true unpolished rubies.',
    art: 'window',
    dungeons: ['crimson_cathedral'],
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'read_crimson_scripture',
        label: 'Trace the weeping wax-script beneath the red moonlight',
        check: { attributes: ['INT'], difficulty: 15 },
        success: [
          {
            text: 'The dripping letters form a forgotten verse of radiance and blood. You copy its sigils before the wax cools, gaining keen insight into the cathedral\'s halls.',
            effects: [
              { kind: 'reveal', what: 'map' },
              { kind: 'item', baseId: 'scroll_lux_benedicta' },
              { kind: 'xp', amount: 25 },
            ],
          },
        ],
        failure: [
          {
            text: 'The blood-red moon behind the glass seems to dilate like an eye. Your vision blurs with crimson afterimages that refuse to fade.',
            effects: [
              { kind: 'stress', amount: 24 },
              {
                kind: 'buff',
                name: 'Crimson Glare',
                rooms: 2,
                positive: false,
                bonus: { modifiers: [{ target: 'accuracy', kind: 'flat', value: -12 }] },
              },
            ],
          },
        ],
      },
      {
        id: 'pry_ruby_panes',
        label: 'Chip the ruby glass free from the softened lead',
        check: { attributes: ['PER', 'LCK'], mode: 'best', difficulty: 14 },
        success: [
          {
            text: 'Two uncut crimson stones pop free cleanly into your glove, and the shaft of strange red light warms your dwindling flame.',
            effects: [
              { kind: 'item', baseId: 'ruby', count: 2 },
              { kind: 'light', amount: 14 },
            ],
          },
        ],
        failure: [
          {
            text: 'The whole rose pane implodes in a shriek of glass, slicing your cheek and drawing a pale, starving thrall down from the rafters.',
            effects: [
              { kind: 'damage', damageType: 'slash', amount: { min: 10, max: 16 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'combat', encounterId: 'vampire_thrall' },
            ],
          },
        ],
      },
      {
        id: 'bask_in_red_light',
        label: 'Stand beneath the crimson beam and gather its stark warmth',
        success: [
          {
            text: 'The unnatural glow stings your eyes yet drives the chill out of your joints, leaving your blood fierce and hot.',
            effects: [
              { kind: 'light', amount: 20 },
              {
                kind: 'buff',
                name: 'Blood-Moon Warmth',
                fights: 3,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'spellPower', kind: 'increased', value: 12 },
                    { target: 'critChance', kind: 'flat', value: 5 },
                  ],
                },
              },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'abattoir_baptistery',
    kind: 'event',
    title: 'The Abattoir Baptistery',
    text: 'Iron meat-hooks dangle on greased chains above a fluted marble drain still steaming with fresh slaughter. A fallen hunter\'s pack hangs snagged on the furthest hook, swaying above a heap of gnawed bone and torn cassocks. From the shadowed kennel-arch beyond comes a low, wet growl.',
    art: 'hooks',
    dungeons: ['crimson_cathedral'],
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'cut_pack_quietly',
        label: 'Edge along the bloody drain and unhook the hunter\'s pack',
        check: { attributes: ['AGI'], difficulty: 15 },
        success: [
          {
            text: 'You lift the strap free without clinking a single chain link. Inside wait silvered bullets, heavy dressings, and a tarnished flask.',
            effects: [
              { kind: 'item', baseId: 'quicksilver_bullets', count: 2 },
              { kind: 'item', baseId: 'tourniquet', count: 1 },
              { kind: 'item', baseId: 'greater_blood_vial', count: 1 },
            ],
          },
        ],
        failure: [
          {
            text: 'Your boot skids in fresh gore and the iron hooks clash like bells. A slavering cathedral hound lunges straight from the kennel-arch.',
            effects: [
              { kind: 'stress', amount: 14 },
              { kind: 'combat', encounterId: 'beast_hound' },
            ],
          },
        ],
      },
      {
        id: 'shoot_chain_free',
        label: 'Snap the rusted chain link with a single pistol shot',
        requires: { item: 'flintlock_pistol' },
        success: [
          {
            text: 'The gunshot booms down the vault, startling the kennel-beasts back into the dark as the pack drops neatly to your feet.',
            effects: [
              { kind: 'loot', table: 'crimson_cathedral_curio' },
              { kind: 'item', baseId: 'tourniquet', count: 1 },
              { kind: 'xp', amount: 15 },
            ],
          },
        ],
      },
      {
        id: 'toss_ration_to_kennel',
        label: 'Pitch a ration into the dark kennel to buy a quiet minute',
        requires: { item: 'ration', consumesItem: true },
        success: [
          {
            text: 'Wet jaws snap in the gloom, giving you ample time to strip both the hanging pack and the butcher\'s tray.',
            effects: [
              { kind: 'loot', table: 'crimson_cathedral_curio' },
              { kind: 'gold', amount: [35, 60] },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'vicar_ledger_pew',
    kind: 'event',
    title: "The Vicar's Chained Strongbox",
    text: 'Bolted beneath the front pew of a private chapel sits an iron-banded strongbox sealed with crimson wax and bound by silver wire etched with warding knots. A faint warmth pulses from the padlock whenever your hand draws near. Only heresy or high treasure warrants such locks.',
    art: 'chest',
    dungeons: ['crimson_cathedral'],
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'open_with_key',
        label: 'Work a crypt key past the wax seal and turn the bolt',
        requires: { item: 'crypt_key', consumesItem: true },
        success: [
          {
            text: 'The warded bolt yields without sparking. Inside rest cathedral tithes, a rare rune, and a parchment roll marked with the Vicar\'s own seal.',
            effects: [
              { kind: 'loot', table: 'crimson_cathedral_treasure' },
              { kind: 'gold', amount: [55, 95] },
              { kind: 'item', baseId: 'rune_holy' },
            ],
          },
        ],
      },
      {
        id: 'unravel_ward_knots',
        label: 'Unpick the silver warding wire by occult craft',
        check: { attributes: ['INT', 'PER'], mode: 'best', difficulty: 16 },
        success: [
          {
            text: 'You sever the binding thread at its third node, bleeding the hex harmlessly into the flagstones before lifting the lid.',
            effects: [
              { kind: 'loot', table: 'crimson_cathedral_treasure' },
              { kind: 'item', baseId: 'vial_of_ichor' },
              { kind: 'xp', amount: 22 },
            ],
          },
        ],
        failure: [
          {
            text: 'The silver wire whips white-hot across your knuckles as an occult shock slams you backward against the oak pew.',
            effects: [
              { kind: 'damage', damageType: 'shock', amount: { min: 14, max: 22 } },
              {
                kind: 'buff',
                name: 'Ward-Numbed',
                fights: 2,
                positive: false,
                bonus: { modifiers: [{ target: 'speed', kind: 'flat', value: -12 }] },
              },
              { kind: 'stress', amount: 18 },
            ],
          },
        ],
      },
      {
        id: 'smash_lock',
        label: 'Shatter the iron clasp with brute force and endure the ward',
        check: { attributes: ['STR', 'VIT'], mode: 'sum', difficulty: 26 },
        success: [
          {
            text: 'Your strike shears the padlock in two. The dying ward singes your gauntlets, yet the hoard within lies open.',
            effects: [
              { kind: 'damage', damageType: 'occult', amount: { min: 10, max: 14 } },
              { kind: 'gold', amount: [60, 100] },
              { kind: 'item', baseId: 'candelabra' },
            ],
          },
        ],
        failure: [
          {
            text: 'The blow rebounds with a violent jolt up your wrist, cracking bone while the alarm-bell bolted beneath the pew rings out.',
            effects: [
              { kind: 'wound', wound: 'fracture', part: 'armR', chance: 0.45 },
              { kind: 'damage', damageType: 'blunt', amount: { min: 10, max: 15 } },
              { kind: 'combat', encounterId: 'executioner' },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'crimson_barber_chair',
    kind: 'event',
    title: "The Surgeon-Priest's Iron Chair",
    text: 'In a tiled side vestry stands a bolted iron barber\'s chair fitted with salt-stiff leather straps, brass blood-bowls, and a rack of gleaming trephines. A yellowed placard hung from the headrest reads: "Let the bad blood out, and the trembling mind obeys." Fresh laudanum and clean surgical steel still line the tray.',
    art: 'hooks',
    dungeons: ['crimson_cathedral'],
    minDepth: 2,
    weight: 7,
    once: true,
    choices: [
      {
        id: 'undergo_bloodletting',
        label: 'Open a vein over the brass bowl to purge a lingering torment',
        requires: { hp: 25 },
        success: [
          {
            text: 'Dark blood threads into the basin until your ears ring and the room tilts. When you bind the cut, an old terror has drained away with the filth.',
            effects: [
              { kind: 'stress', amount: -32 },
              { kind: 'trauma', trauma: 'randomNegative', remove: true },
            ],
          },
        ],
      },
      {
        id: 'treat_own_wounds',
        label: 'Use the clean clamps and spirits to dress your own injuries',
        check: { attributes: ['INT', 'VIT'], mode: 'best', difficulty: 14 },
        success: [
          {
            text: 'With clenched teeth and steady steel, you cleanse festering tissue and bind torn flesh far better than any trail dressing.',
            effects: [
              { kind: 'heal', amount: { min: 18, max: 28 }, part: 'worst' },
              { kind: 'treatWound', wound: 'infection' },
              { kind: 'treatWound', wound: 'fracture' },
              { kind: 'cleanse', statuses: ['bleed', 'blight'] },
            ],
          },
        ],
        failure: [
          {
            text: 'The rusted clamp slips on wet skin, reopening the gash and leaving you dizzy from the waste of blood.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 10, max: 16 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'stress', amount: 14 },
            ],
          },
        ],
      },
      {
        id: 'strip_instrument_tray',
        label: 'Sweep the surgical kit and laudanum from the tray and leave',
        success: [
          {
            text: 'You leave the iron chair empty and pocket every sealed bottle and clean clamp that fits your pack.',
            effects: [
              { kind: 'item', baseId: 'field_surgery_kit', count: 1 },
              { kind: 'item', baseId: 'laudanum', count: 1 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'iron_maiden_vestibule',
    kind: 'event',
    title: 'The Whispering Iron Maiden',
    text: 'At the end of a narrow reliquary gallery stands a tall iron effigy forged in the likeness of a weeping matron, its hinged chest ajar by a finger\'s breadth. Dried crimson crusts the inner spikes, yet a faint voice inside repeats your own name in an exhausted rasp. A heavy iron bar rests across the clasp.',
    art: 'door',
    dungeons: ['crimson_cathedral'],
    minDepth: 3,
    weight: 7,
    once: true,
    choices: [
      {
        id: 'unbar_maiden',
        label: 'Lift the iron bar and swing the spiked doors wide',
        check: { attributes: ['STR', 'WIL'], mode: 'best', difficulty: 15 },
        success: [
          {
            text: 'The rusted hinges scream as the heavy doors part, revealing what still clings to breath inside the spiked dark.',
            effects: [{ kind: 'xp', amount: 18 }],
            next: 'iron_maiden_reckoning',
          },
        ],
        failure: [
          {
            text: 'The heavy door lurches back on its crooked pin, slamming its rusted spikes into your shoulder as the voice inside dissolves into wet laughter.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 16, max: 24 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 3, stacks: 1, severity: 'heavy' },
              { kind: 'stress', amount: 22 },
            ],
          },
        ],
      },
      {
        id: 'seal_bar_shut',
        label: 'Drive the iron bar deeper and silence the voice forever',
        success: [
          {
            text: 'The muffled pleading cuts off in a dull thud. Your hands shake, yet a cold clarity steadies you as you gather a fallen silver band from the plinth.',
            effects: [
              { kind: 'stress', amount: -10 },
              { kind: 'item', baseId: 'silver_ring', rarity: 'magic' },
              { kind: 'trauma', trauma: 'hardened', chance: 0.25 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'iron_maiden_reckoning',
    kind: 'event',
    title: 'The Prisoner of Spikes',
    text: 'Impaled upright within the iron matron is a flayed priest who has somehow outlived his own blood, clutching a gilded reliquary box against his ruined ribs. He opens two milk-white eyes and begs you either to end him with clean steel or to drink the relic-ichor sealed in his box before the executioner returns.',
    art: 'door',
    dungeons: ['crimson_cathedral'],
    minDepth: 3,
    weight: 0,
    once: true,
    choices: [
      {
        id: 'grant_mercy_kill',
        label: 'Grant him clean steel and take the sealed reliquary',
        success: [
          {
            text: 'One swift thrust ends his ragged breathing. His stiff fingers relax around the box, yielding hallowed parchment and gold without curse.',
            effects: [
              { kind: 'item', baseId: 'scroll_sanctuary' },
              { kind: 'gold', amount: [70, 110] },
              { kind: 'stress', amount: -12 },
              { kind: 'xp', amount: 30 },
            ],
          },
        ],
      },
      {
        id: 'drink_relic_ichor',
        label: 'Break the wax seal and swallow the dark relic-ichor he guarded',
        success: [
          {
            text: 'The bitter fire scorches your throat and hardens every sinew, even as heavy footsteps echo down the nave behind you.',
            effects: [
              { kind: 'heal', amount: { min: 25, max: 35 }, part: 'all' },
              {
                kind: 'buff',
                name: 'Martyr Ichor',
                rooms: 6,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'damage', kind: 'increased', value: 20 },
                    { target: 'deathblowResist', kind: 'flat', value: 15 },
                  ],
                },
              },
              { kind: 'stress', amount: 20 },
              { kind: 'combat', encounterId: 'executioner' },
            ],
          },
        ],
      },
    ],
  },
];
