import type { EventDef } from '../../sim/types';

/**
 * Text events usable in any dungeon (`dungeons` omitted).
 * Pure data: no DOM, no randomness, no imports outside `sim/types`.
 */
export const COMMON_EVENTS: EventDef[] = [
  {
    id: 'ash_pilgrims',
    kind: 'event',
    title: 'The Ash-Veiled Pilgrims',
    text: 'Three stooped wayfarers crouch around a cold tin brazier, their faces smeared thick with grey hearth-ash and bound in ragged strips of shroud. They neither shiver nor blink in the damp gloom, chanting a slow reckoning of sins committed above ground. One extends a cracked wooden bowl without raising her head.',
    art: 'pilgrims',
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'share_ration',
        label: 'Place a ration into the cracked wooden bowl',
        requires: { item: 'ration', consumesItem: true },
        success: [
          {
            text: 'The eldest presses an ash-stained thumb to your brow, murmuring a road-blessing older than Gravenhold. Warmth steadies your nerves, and she slips a small tin of smelling salts into your sleeve.',
            effects: [
              { kind: 'flag', key: 'pilgrim_ash_blessing', value: true },
              { kind: 'stress', amount: -22 },
              { kind: 'item', baseId: 'smelling_salts', count: 1 },
              { kind: 'xp', amount: 15 },
            ],
          },
        ],
      },
      {
        id: 'give_alms_gold',
        label: 'Drop thirty gold pieces into their cold brazier',
        requires: { gold: 30, consumesGold: true },
        success: [
          {
            text: 'They bow in lockstep as the coins settle in the ash. One traces a crooked mark across your cloak and hands you a waxed taper that burns clean and bright.',
            effects: [
              { kind: 'flag', key: 'pilgrim_ash_blessing', value: true },
              { kind: 'light', amount: 24 },
              { kind: 'stress', amount: -14 },
            ],
          },
        ],
      },
      {
        id: 'ransack_pilgrims',
        label: 'Kick over the brazier and strip their bundles by force',
        check: { attributes: ['STR', 'AGI'], mode: 'best', difficulty: 13 },
        success: [
          {
            text: 'They do not fight—only scatter into the dark whispering your true name over and over. Among their rags you gather silver trinkets and lamp fuel, though guilt gnaws cold.',
            effects: [
              { kind: 'gold', amount: [40, 70] },
              { kind: 'item', baseId: 'torch_bundle', count: 1 },
              { kind: 'stress', amount: 22 },
              { kind: 'trauma', trauma: 'kleptomania', chance: 0.25 },
            ],
          },
        ],
        failure: [
          {
            text: 'As you lunge, the ash-veils part over hollow jaws and dry smoke pours into your lungs. When your eyes stop watering, the pilgrims are gone and your pack feels cursedly light.',
            effects: [
              { kind: 'stress', amount: 24 },
              { kind: 'status', status: 'blight', duration: -1, potency: 2, stacks: 1 },
              { kind: 'light', amount: -16 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'weeping_statue',
    kind: 'event',
    title: 'The Weeping Statue',
    text: 'A pitted marble saint stands alone at a damp crossing, her carved eyes streaming dark brine that smells faintly of iron and rain. Candles melted to stumps ring her cracked plinth, alongside rusted needles and tarnished offerings left by older delvers. The black tears hiss softly wherever they strike the flagstones.',
    art: 'statue',
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'wipe_tears_barehand',
        label: 'Cup the dark tears in your palms and bathe your brow',
        check: { attributes: ['WIL', 'VIT'], mode: 'best', difficulty: 12 },
        success: [
          {
            text: 'Cold salt stings your cuts, then ebbs into a profound stillness. Your breathing slows, and the bruises beneath your mail knit perceptibly.',
            effects: [
              { kind: 'heal', amount: { min: 14, max: 22 }, part: 'all' },
              { kind: 'stress', amount: -24 },
              { kind: 'cleanse', statuses: ['bleed'] },
            ],
          },
        ],
        failure: [
          {
            text: 'The dark brine burns like lye across your eyelids, filling your thoughts with the grief of a hundred drowned parishes.',
            effects: [
              { kind: 'damage', damageType: 'occult', amount: { min: 8, max: 14 } },
              { kind: 'stress', amount: 22 },
              {
                kind: 'buff',
                name: 'Salt-Stung Sight',
                rooms: 2,
                positive: false,
                bonus: { modifiers: [{ target: 'accuracy', kind: 'flat', value: -12 }] },
              },
            ],
          },
        ],
      },
      {
        id: 'gather_plinth_offerings',
        label: 'Sweep the tarnished coins and votives from around her feet',
        check: { attributes: ['LCK'], difficulty: 13 },
        success: [
          {
            text: 'The marble saint weeps on in silence as you pocket the forgotten silver and a clean vial of holy water wedged behind the plinth.',
            effects: [
              { kind: 'gold', amount: [35, 65] },
              { kind: 'item', baseId: 'holy_water', count: 1 },
            ],
          },
        ],
        failure: [
          {
            text: 'A rusted votive needle buried in the wax drives deep beneath your thumbnail, and the weeping quickens to a cold, accusing patter.',
            effects: [
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'wound', wound: 'infection', chance: 0.4 },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
      {
        id: 'meditate_with_will',
        label: 'Hold her blind marble gaze without flinching',
        requires: { attributes: { WIL: 13 } },
        success: [
          {
            text: 'You meet sorrow with stone of your own. Something in the statue\'s chest cracks softly, dropping a pale saint-medallion into the candle wax.',
            effects: [
              { kind: 'item', baseId: 'medallion_of_saints', rarity: 'magic' },
              { kind: 'stress', amount: -16 },
              { kind: 'xp', amount: 20 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'starving_child',
    kind: 'event',
    title: 'The Starving Child in the Alcove',
    text: 'Huddled in a recessed stone bench is a rail-thin waif wrapped in a man\'s torn greatcoat, gnawing on a strip of boiled boot-leather. Its eyes shine far too wide in the torchlight, reflecting amber like a cellar hound\'s, while small bruised fingers clutch a tarnished silver locket. No living child could have walked this deep alone.',
    art: 'pilgrims',
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'feed_child',
        label: 'Break off a ration and set it gently within reach',
        requires: { item: 'ration', consumesItem: true },
        success: [
          {
            text: 'The waif devours the dry fare without blinking, then slides the tarnished locket across the flagstones and slips away through a fissure too narrow for any adult.',
            effects: [
              { kind: 'item', baseId: 'silver_chain', rarity: 'magic' },
              { kind: 'stress', amount: -20 },
              { kind: 'trauma', trauma: 'lucky', chance: 0.2 },
            ],
          },
        ],
      },
      {
        id: 'study_waif',
        label: 'Hold your flame close and inspect the creature behind the coat',
        check: { attributes: ['PER'], stat: 'searchPower', difficulty: 14 },
        success: [
          {
            text: 'The shadows fold wrong beneath the ragged hem—a carrion-lure fashioned by hungry things. You back away cleanly, spotting a dead delver\'s pouch tucked beside the bench.',
            effects: [
              { kind: 'gold', amount: [30, 55] },
              { kind: 'item', baseId: 'bandage', count: 1 },
              { kind: 'xp', amount: 18 },
            ],
          },
        ],
        failure: [
          {
            text: 'As your flame dips near, the greatcoat bursts open into wet snapping claws. The pale thing tears across your wrist before bolting into the dark.',
            effects: [
              { kind: 'damage', damageType: 'slash', amount: { min: 10, max: 16 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'stress', amount: 22 },
            ],
          },
        ],
      },
      {
        id: 'walk_past_coldly',
        label: 'Keep your steel raised and pass without speaking',
        success: [
          {
            text: 'A thin whimper follows you down the corridor until the stone turns. Mercy kills down here, yet the sound clings behind your ribs.',
            effects: [
              { kind: 'stress', amount: 14 },
              { kind: 'trauma', trauma: 'survivors_guilt', chance: 0.25 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'dying_hunter',
    kind: 'event',
    title: 'The Dying Hunter',
    text: 'Slumped against a blood-slick column sits a veteran of Gravenhold, one leg sheared off below the knee and cinched tight with a snapped belt. A smoked flintlock rests useless across his lap, and a wax-sealed tin hangs from his pale neck. "Swear you\'ll find my dead-drop ahead," he wheezes, "before the dark takes what I earned."',
    art: 'corpse',
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'swear_last_request',
        label: 'Take his wax-sealed tin and swear to finish his hunt',
        success: [
          {
            text: 'He presses the cold tin and a chalk mark into your glove, whispering the sign of his hidden cache deeper in the floor before his chin drops to his chest.',
            effects: [
              { kind: 'flag', key: 'dying_hunter_oath', value: true },
              { kind: 'item', baseId: 'quicksilver_bullets', count: 2 },
              { kind: 'stress', amount: 10 },
              { kind: 'xp', amount: 15 },
            ],
          },
        ],
      },
      {
        id: 'ease_his_passing',
        label: 'Spend a blood vial to steady his final hour',
        requires: { item: 'blood_vial', consumesItem: true },
        success: [
          {
            text: 'Colour returns to his grey lips long enough for a crooked smile. He unbuckles his own hunter\'s steel and tells you where his deeper cache lies before closing his eyes.',
            effects: [
              { kind: 'flag', key: 'dying_hunter_oath', value: true },
              { kind: 'item', baseId: 'throwing_knives', count: 2 },
              { kind: 'stress', amount: -18 },
              {
                kind: 'buff',
                name: "Hunter's Testament",
                fights: 3,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'accuracy', kind: 'flat', value: 10 },
                    { target: 'critChance', kind: 'flat', value: 6 },
                  ],
                },
              },
            ],
          },
        ],
      },
      {
        id: 'strip_the_dying',
        label: 'Take his coin and coat while he is too weak to stop you',
        success: [
          {
            text: 'He watches without blinking as you cut his purse free and unhook his gear. His last breath is a quiet spit of blood against your boot.',
            effects: [
              { kind: 'gold', amount: [55, 85] },
              { kind: 'item', baseId: 'hunter_boots', rarity: 'magic' },
              { kind: 'stress', amount: 24 },
              { kind: 'trauma', trauma: 'survivors_guilt', chance: 0.35 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'mirror_of_blindness',
    kind: 'event',
    title: 'The Quicksilver Mirror',
    text: 'Leaning upright in a dry recess stands a tall tarnished looking-glass framed in blackened pewter, spotless amid the damp rot. Within its cold silver pane stands your own likeness—except both sockets are hollowed dark and stitched shut with wet red thread. The reflection tilts its head a beat after you do.',
    art: 'mirror',
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'stare_into_glass',
        label: 'Meet the blind reflection eye for eye without looking away',
        check: { attributes: ['WIL'], difficulty: 15 },
        success: [
          {
            text: 'The stitched lids in the glass tear wide to reveal a sharp, silver clarity. You turn away with uncanny sight—every hairline crack and hidden seam in the stone now leaps out.',
            effects: [
              { kind: 'reveal', what: 'map' },
              {
                kind: 'buff',
                name: 'Quicksilver Clarity',
                rooms: 4,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'searchPower', kind: 'flat', value: 10 },
                    { target: 'trapSense', kind: 'flat', value: 10 },
                  ],
                },
              },
              { kind: 'trauma', trauma: 'eagle_eye', chance: 0.45 },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
        failure: [
          {
            text: 'A sudden needle-pain lances behind your brow as the reflection reaches toward the glass. Warm blood blurs your left sight before you wrench free.',
            effects: [
              { kind: 'wound', wound: 'eyeInjured', part: 'head', eye: 'eyeL', chance: 0.65 },
              { kind: 'stress', amount: 28 },
              { kind: 'damage', damageType: 'occult', amount: { min: 8, max: 14 } },
            ],
          },
        ],
      },
      {
        id: 'shatter_mirror',
        label: 'Drive your pommel straight through the silvered glass',
        check: { attributes: ['STR', 'LCK'], mode: 'best', difficulty: 13 },
        success: [
          {
            text: 'The pane bursts into harmless frost-bright shards, exposing a velvet pocket sewn behind the backing board containing an eerie carved medallion.',
            effects: [
              { kind: 'item', baseId: 'eye_medallion', rarity: 'magic' },
              { kind: 'stress', amount: -8 },
            ],
          },
        ],
        failure: [
          {
            text: 'Razor-sharp quicksilver sprays back over your gauntlets and face, slicing skin while a jagged chime echoes through your skull.',
            effects: [
              { kind: 'damage', damageType: 'slash', amount: { min: 10, max: 16 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'stress', amount: 20 },
            ],
          },
        ],
      },
      {
        id: 'drape_cloth_over_glass',
        label: 'Avert your eyes and turn the mirror face-first against the stone',
        success: [
          {
            text: 'You refuse its bargain. Wedged beneath the pewter foot lies a cold silver coin dropped by a wiser soul before you.',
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
    id: 'lantern_beggar',
    kind: 'event',
    title: 'The Lantern-Beggar',
    text: 'Beneath a crumbling archway sits a hunched figure clutching a cold iron hurricane-lantern to his chest, shivering violently in the dark. His teeth click together like dice as he begs for a single spark of tallow, promising secrets of the passages ahead. Around his waist clink sealed apothecary vials.',
    art: 'pilgrims',
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'give_torch_bundle',
        label: 'Hand him a torch bundle to kindle his dead lantern',
        requires: { item: 'torch_bundle', consumesItem: true },
        success: [
          {
            text: 'Amber flame catches inside his iron cage, throwing long relief across his hollow cheeks. In gratitude he unhooks two dark flasks from his belt and sketches the safe paths ahead.',
            effects: [
              { kind: 'reveal', what: 'map' },
              { kind: 'item', baseId: 'laudanum', count: 1 },
              { kind: 'item', baseId: 'antiseptic', count: 1 },
              { kind: 'stress', amount: -14 },
            ],
          },
        ],
      },
      {
        id: 'share_own_flame',
        label: 'Dip your own torch to light his wick, spending your own fuel',
        requires: { lightBands: ['radiant', 'dim', 'shadowy'] },
        success: [
          {
            text: 'Your light dims as his lantern flares bright. He mutters a hurried blessing and presses a tarnished sapphire into your palm before vanishing down a side stair.',
            effects: [
              { kind: 'light', amount: -18 },
              { kind: 'item', baseId: 'sapphire' },
              { kind: 'stress', amount: -10 },
            ],
          },
        ],
      },
      {
        id: 'rob_beggar',
        label: 'Cut the vial-strap from his trembling waist in the gloom',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [
          {
            text: 'You slice the rotten leather before he can recoil and make off with his glassware, leaving him weeping into the pitch dark.',
            effects: [
              { kind: 'item', baseId: 'blood_vial', count: 1 },
              { kind: 'item', baseId: 'fire_bomb', count: 1 },
              { kind: 'stress', amount: 18 },
              { kind: 'trauma', trauma: 'nyctophobia', chance: 0.25 },
            ],
          },
        ],
        failure: [
          {
            text: 'He swings the heavy iron lantern wildly into your temple, sending sparks across your vision before scrambling away into the dark.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 9, max: 15 } },
              { kind: 'wound', wound: 'concussion', part: 'head', chance: 0.4 },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'pilgrim_waystone',
    kind: 'event',
    title: 'The Ash-Smeared Waystone',
    text: 'At a fork in the damp corridor rises a knee-high boundary stone daubed with fresh hearth-ash and ringed by three unlit candle stubs. Scratched into its hollow base is the crooked road-sigil of the Ash-Veiled Pilgrims. A loose capstone sits flush atop the cairn, heavy with hidden wax.',
    art: 'altar',
    minDepth: 1,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'invoke_pilgrim_blessing',
        label: 'Touch the ash-mark upon your brow to the waystone sigil',
        requires: { flag: 'pilgrim_ash_blessing' },
        success: [
          {
            text: 'The ash-mark flakes away as the capstone lifts easily to your touch. Beneath rests a pilgrim\'s secret cache—clean rations, bright tallow, and a calm that steadies your stride.',
            effects: [
              { kind: 'flag', key: 'pilgrim_ash_blessing', value: false },
              { kind: 'item', baseId: 'ration', count: 2 },
              { kind: 'item', baseId: 'torch_bundle', count: 1 },
              { kind: 'item', baseId: 'greater_blood_vial', count: 1 },
              { kind: 'stress', amount: -20 },
              { kind: 'xp', amount: 22 },
            ],
          },
        ],
      },
      {
        id: 'pry_capstone',
        label: 'Lever the heavy capstone aside and take what lies hidden',
        check: { attributes: ['STR', 'PER'], mode: 'best', difficulty: 14 },
        success: [
          {
            text: 'You slip a rusted pin free before lifting the lid, uncovering a modest stash of silver coin and dry linen.',
            effects: [
              { kind: 'gold', amount: [35, 60] },
              { kind: 'item', baseId: 'bandage', count: 2 },
            ],
          },
        ],
        failure: [
          {
            text: 'A dried ash-ward snaps beneath the lid, blinding you in choking soot while your torch gutters low.',
            effects: [
              { kind: 'light', amount: -20 },
              { kind: 'status', status: 'blight', duration: -1, potency: 2, stacks: 1 },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
      {
        id: 'rest_by_stone',
        label: 'Light the three stubs and pause to bind your gear',
        success: [
          {
            text: 'The small flames throw back the chill for a brief span. You catch your breath and step onward with steadier footing.',
            effects: [
              { kind: 'light', amount: 14 },
              { kind: 'stress', amount: -10 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'hunter_blood_trail',
    kind: 'event',
    title: 'The Quicksilver Trail',
    text: 'Spent brass casings and dried black blood lead into a shadowed side-niche where a tarpaulin covers an iron-bound footlocker. A crooked chalk mark—three slashes crossed by a hook—is scrawled beside the lintel. The iron clasp looks freshly oiled, though faint scraping echoes from inside.',
    art: 'chest',
    minDepth: 2, // R8 (#907): can start an elite/mimic fight — never at depth 1
    weight: 8,
    once: true,
    choices: [
      {
        id: 'use_hunter_token',
        label: 'Press the dying hunter\'s wax-sealed tin against the false latch',
        requires: { flag: 'dying_hunter_oath' },
        success: [
          {
            text: 'The secret catch beneath the rim clicks open cleanly, bypassing the decoy chest entirely. Your oath fulfilled, you claim the veteran\'s true hoard of silvered gear and coin.',
            effects: [
              { kind: 'flag', key: 'dying_hunter_oath', value: false },
              { kind: 'loot', table: 'gear_any' },
              { kind: 'item', baseId: 'quicksilver_bullets', count: 2 },
              { kind: 'gold', amount: [55, 90] },
              { kind: 'xp', amount: 25 },
            ],
          },
        ],
      },
      {
        id: 'inspect_footlocker',
        label: 'Tap the iron clasp with your weapon and listen closely',
        check: { attributes: ['PER'], stat: 'trapSense', difficulty: 15 },
        success: [
          {
            text: 'The iron lid shivers and drools saliva—a hunting mimic! Forewarned, you hook a loose leather satchel from behind it and back out unharmed.',
            effects: [
              { kind: 'loot', table: 'field_supplies' },
              {
                kind: 'buff',
                name: 'Wary Eye',
                rooms: 4,
                positive: true,
                bonus: { modifiers: [{ target: 'trapSense', kind: 'flat', value: 8 }] },
              },
              { kind: 'xp', amount: 18 },
            ],
          },
        ],
        failure: [
          {
            text: 'Your fingers barely brush the hasp before the iron lid splits wide into rows of wet yellow teeth!',
            effects: [
              { kind: 'stress', amount: 18 },
              { kind: 'combat', encounterId: 'mimic' },
            ],
          },
        ],
      },
      {
        id: 'leave_trail_behind',
        label: 'Pocket the spent silver casings and leave the locker shut',
        success: [
          {
            text: 'A hunter\'s instinct whispers that easy treasure down here always has teeth. You salvage a handful of loose coin and move on.',
            effects: [
              { kind: 'gold', amount: [18, 32] },
              { kind: 'stress', amount: -5 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'gallows_apothecary',
    kind: 'event',
    title: "The Apothecary's Wrecked Trunk",
    text: 'Beneath a fallen lintel lies an iron-bound physician\'s chest, half its green glass phials smashed into a pungent puddle of camphor, ether, and black venom. Several stoppered bottles survive intact in the splintered velvet trays, their paper labels soaked blank by seepage. Fumes curl sharp and dizzying into the corridor.',
    art: 'chest',
    minDepth: 2,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'identify_tinctures',
        label: 'Sniff and tilt the unlabelled glass to tell medicine from rot',
        check: { attributes: ['INT', 'PER'], mode: 'best', difficulty: 13 },
        success: [
          {
            text: 'Your eye catches the amber sheen of laudanum and the sharp vinegar bite of clean antiseptic. You stow the true remedies and leave the blight-rot behind.',
            effects: [
              { kind: 'item', baseId: 'laudanum', count: 1 },
              { kind: 'item', baseId: 'antiseptic', count: 1 },
              { kind: 'item', baseId: 'antidote', count: 1 },
              { kind: 'xp', amount: 15 },
            ],
          },
        ],
        failure: [
          {
            text: 'A cracked stopper gives way under your thumb, splashing caustic black blight across your sleeve and filling your lungs with bitter fumes.',
            effects: [
              { kind: 'status', status: 'blight', duration: -1, potency: 3, stacks: 1 },
              { kind: 'damage', damageType: 'blight', amount: { min: 7, max: 13 } },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
      },
      {
        id: 'grab_blindly',
        label: 'Hold your breath and snatch a handful of unbroken phials',
        check: { attributes: ['LCK'], difficulty: 13 },
        success: [
          {
            weight: 2,
            text: 'Your glove closes around two sound vials of blood tonic and a clean cedar splint before the fumes force you back.',
            effects: [
              { kind: 'item', baseId: 'blood_vial', count: 1 },
              { kind: 'item', baseId: 'splint', count: 1 },
            ],
          },
          {
            weight: 1,
            text: 'Fortune favours quick hands: both intact flasks hold rich restorative blood and rare apothecary laudanum.',
            effects: [
              { kind: 'item', baseId: 'greater_blood_vial', count: 1 },
              { kind: 'item', baseId: 'laudanum', count: 1 },
            ],
          },
        ],
        failure: [
          {
            text: 'Broken glass bites through your glove as you pull back empty-handed, stinging with foul residue.',
            effects: [
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
              { kind: 'wound', wound: 'infection', chance: 0.45 },
              { kind: 'damage', damageType: 'slash', amount: { min: 6, max: 10 } },
            ],
          },
        ],
      },
      {
        id: 'salvage_box_frame',
        label: 'Disarm the needle-latch on the Guild contraband compartment',
        check: { attributes: ['INT'], difficulty: 16 },
        success: [
          {
            text: 'You unhook the poisoned spring beneath the velvet tray and lift out a sealed phial of Lethe water alongside a clean surgical kit.',
            effects: [
              { kind: 'item', baseId: 'field_surgery_kit', count: 1 },
              { kind: 'item', baseId: 'lethe_water', count: 1 },
              { kind: 'xp', amount: 22 },
            ],
          },
        ],
        failure: [
          {
            text: 'The hidden Guild needle snaps through your thumb, flooding your veins with grey venom as the false bottom jams fast.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 10, max: 16 } },
              { kind: 'status', status: 'blight', duration: -1, potency: 3, stacks: 1 },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'drowned_fountain',
    kind: 'event',
    title: 'The Black-Water Basin',
    text: 'Dark mineral water trickles from a cracked gargoyle\'s throat into a shallow stone font, rippling in slow rings despite the stillness of the chamber. Tarnished coins glitter at the bottom beside an ivory scroll-case half-submerged in silt. The water smells cold, metallic, and faintly sweet.',
    art: 'font',
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'drink_black_water',
        label: 'Kneel and drink deeply from the cold stone lip',
        check: { attributes: ['VIT'], difficulty: 13 },
        success: [
          {
            weight: 2,
            text: 'Iron-cold clarity floods your chest, dulling hunger and knitting torn sinew with austere vigour.',
            effects: [
              { kind: 'heal', amount: { min: 16, max: 26 }, part: 'all' },
              { kind: 'feed' },
              { kind: 'stress', amount: -10 },
            ],
          },
          {
            weight: 1,
            text: 'The bitter mineral draught burns straight to your marrow, leaving your stomach hardened against the dungeon\'s filth.',
            effects: [
              { kind: 'heal', amount: { min: 14, max: 22 }, part: 'all' },
              { kind: 'feed' },
              { kind: 'trauma', trauma: 'iron_gut', chance: 0.35 },
            ],
          },
        ],
        failure: [
          {
            text: 'Halfway down your throat the sweetness turns to corpse-silt. Violent cramps double you over beside the rim.',
            effects: [
              { kind: 'status', status: 'blight', duration: -1, potency: 3, stacks: 1 },
              { kind: 'damage', damageType: 'blight', amount: { min: 8, max: 14 } },
              { kind: 'stress', amount: 14 },
            ],
          },
        ],
      },
      {
        id: 'toss_coin_for_omen',
        label: 'Cast forty gold pieces into the black mirror for fortune',
        requires: { gold: 40, consumesGold: true },
        success: [
          {
            weight: 3,
            text: 'Your gold sinks without a splash. The water stills to obsidian glass, easing the tremor behind your eyes and blessing your search.',
            effects: [
              { kind: 'stress', amount: -20 },
              {
                kind: 'buff',
                name: 'Omen of Dark Water',
                rooms: 5,
                positive: true,
                bonus: { modifiers: [{ target: 'magicFind', kind: 'flat', value: 20 }] },
              },
            ],
          },
          {
            weight: 2,
            text: 'Ripples circle outward once and the gargoyle spits a tarnished silver ring onto the stone lip.',
            effects: [
              { kind: 'item', baseId: 'silver_ring', rarity: 'magic' },
              { kind: 'stress', amount: -12 },
            ],
          },
          {
            weight: 1,
            text: 'Your coin vanishes into the dark throat, and from beneath the silt rises a gleaming, unblemished ring of rare workmanship.',
            effects: [
              { kind: 'item', baseId: 'silver_ring', rarity: 'rare' },
              { kind: 'stress', amount: -16 },
            ],
          },
        ],
      },
      {
        id: 'fish_scroll_case',
        label: 'Hook the half-submerged ivory tube from the silt',
        check: { attributes: ['AGI', 'PER'], mode: 'best', difficulty: 14 },
        success: [
          {
            text: 'You snag the leather strap with your steel without wetting your hand. The wax plug held—inside waits a dry occult scroll.',
            effects: [
              { kind: 'loot', table: 'scrolls_any' },
              { kind: 'item', baseId: 'scroll_rime_shard' },
            ],
          },
        ],
        failure: [
          {
            text: 'The gargoyle\'s jaw shifts with a wet snap as cold water floods your gauntlet, numbing your fingers to the bone.',
            effects: [
              { kind: 'damage', damageType: 'frost', amount: { min: 10, max: 16 } },
              {
                kind: 'buff',
                name: 'Numbed Fingers',
                fights: 2,
                positive: false,
                bonus: {
                  modifiers: [
                    { target: 'speed', kind: 'flat', value: -10 },
                    { target: 'dodge', kind: 'flat', value: -8 },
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
    id: 'iron_confession_box',
    kind: 'event',
    title: 'The Iron Alms-Box',
    text: 'Bolted to a scarred crossroads pillar sits a rusted iron alms-box crowned with an engraved skull, its coin-slot bent wide enough for a gaunt hand to slip inside. Old brown stains crust the jagged rim of the slot, yet heavy metal clinks softly within when you nudge the side. Greed has fed this box before.',
    art: 'chest',
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'reach_inside_slot',
        label: 'Slip your fingers carefully through the jagged coin-slot',
        check: { attributes: ['AGI', 'LCK'], mode: 'best', difficulty: 15 },
        success: [
          {
            text: 'Your knuckles clear the hidden downward barbs by a hair\'s breadth, dragging out a heavy gold purse and a carved bone ring.',
            effects: [
              { kind: 'gold', amount: [55, 95] },
              { kind: 'item', baseId: 'bone_ring', rarity: 'magic' },
              { kind: 'trauma', trauma: 'quick_reflexes', chance: 0.2 },
            ],
          },
        ],
        failure: [
          {
            text: 'Hidden iron teeth snap shut around your wrist like a bear-snare. You tear yourself free in a spray of crimson, bone grinding horribly.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 14, max: 20 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 3, stacks: 1, severity: 'heavy' },
              { kind: 'wound', wound: 'fracture', part: 'armR', chance: 0.45 },
              { kind: 'stress', amount: 16 },
            ],
          },
        ],
      },
      {
        id: 'wrench_box_from_pillar',
        label: 'Tear the corroded iron box clean off its masonry bolts',
        check: { attributes: ['STR'], difficulty: 16 },
        success: [
          {
            text: 'The rusted anchor bolts shear with a shriek of iron. You crack the back plate on the flagstones and empty every coin safely.',
            effects: [
              { kind: 'gold', amount: [60, 100] },
              { kind: 'item', baseId: 'onyx' },
              { kind: 'xp', amount: 18 },
            ],
          },
        ],
        failure: [
          {
            text: 'The box holds fast, jarring your shoulder and dropping a shower of rusted masonry dust that draws a scavenging ghoul out of the dark.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 8, max: 12 } },
              { kind: 'combat', encounterId: 'ghoul' },
            ],
          },
        ],
      },
      {
        id: 'drop_tithe_in_slot',
        label: 'Feed thirty coins to the iron skull and ask nothing in return',
        requires: { gold: 30, consumesGold: true },
        success: [
          {
            text: 'The coins vanish into the iron throat with a resonant toll. The dread pressing at your temples loosens, and fortune seems to tilt faintly in your favour.',
            effects: [
              { kind: 'stress', amount: -22 },
              {
                kind: 'buff',
                name: 'Alms of the Crossroads',
                rooms: 5,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'magicFind', kind: 'flat', value: 20 },
                    { target: 'goldFind', kind: 'flat', value: 20 },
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
    id: 'corpse_cartographer',
    kind: 'event',
    title: 'The Corpse-Cartographer',
    text: 'A desiccated surveyor leans rigid against a damp stairwell, his brass compass still clamped between stiffening fingers and an ink-stylus jammed clean through his own ribs. Half-chewed vellum charts sprawl across his knees, covered in shaky red lines marking traps, dead-ends, and vaulted hoards. His cracked oil-lamp still holds a finger of clear spirits.',
    art: 'corpse',
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'study_charts',
        label: 'Piece together the blood-spattered vellum maps',
        check: { attributes: ['INT', 'PER'], mode: 'sum', difficulty: 25 },
        success: [
          {
            text: 'Beneath the mad marginalia, the dead man\'s drafting is exact. Every chamber and ambush-choke ahead unfolds clearly in your mind.',
            effects: [
              { kind: 'reveal', what: 'map' },
              { kind: 'xp', amount: 25 },
              {
                kind: 'buff',
                name: "Surveyor's Notes",
                rooms: 5,
                positive: true,
                bonus: {
                  modifiers: [
                    { target: 'trapSense', kind: 'flat', value: 8 },
                    { target: 'searchPower', kind: 'flat', value: 8 },
                  ],
                },
              },
            ],
          },
        ],
        failure: [
          {
            text: 'The red ink spirals inward like a snare until you realise the map depicts the inside of a skull—your own. You drop the sheets in cold sweat.',
            effects: [
              { kind: 'stress', amount: 24 },
              { kind: 'trauma', trauma: 'tremors', chance: 0.3 },
            ],
          },
        ],
      },
      {
        id: 'take_lamp_and_scroll',
        label: 'Pry the brass lantern and belt-scroll from his stiff fingers',
        success: [
          {
            text: 'His dry knuckles snap softly as you claim the lamp spirits and a creased parchment tucked beneath his doublet.',
            effects: [
              { kind: 'light', amount: 24 },
              { kind: 'item', baseId: 'scroll_umbral_step' },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
      },
      {
        id: 'burn_mad_maps',
        label: 'Set the fevered vellum alight to warm your flame and clear the gloom',
        success: [
          {
            text: 'The ink burns pale green before collapsing to clean ash. Whatever madness drove the stylus into his ribs dies with the parchment.',
            effects: [
              { kind: 'light', amount: 18 },
              { kind: 'stress', amount: -14 },
              { kind: 'xp', amount: 12 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'whispering_threshold',
    kind: 'event',
    title: 'The Breathing Cellar-Door',
    text: 'Set flush into the worn flagstones lies an iron-strapped trapdoor whose rusted ring vibrates with a slow, steady thump from beneath. Warm air smelling of wet copper and old incense seeps up through the cracks, making your torch-flame bend sideways. Something waits below in a room not marked on any plan.',
    art: 'door',
    minDepth: 2,
    weight: 7,
    once: true,
    choices: [
      {
        id: 'heave_trapdoor',
        label: 'Grip the iron ring and haul the trapdoor open',
        check: { attributes: ['STR', 'WIL'], mode: 'best', difficulty: 15 },
        success: [
          {
            text: 'Rust rains from the hinges as the heavy oak lifts. Steep, narrow steps descend into a candle-lit cellar thick with iron scent.',
            effects: [{ kind: 'xp', amount: 15 }],
            next: 'whispering_cellar',
          },
        ],
        failure: [
          {
            text: 'As the door cracks wide, a wave of freezing occult wind blasts upward, snuffing half your light and rattling your teeth with terror.',
            effects: [
              { kind: 'light', amount: -24 },
              { kind: 'stress', amount: 24 },
              { kind: 'damage', damageType: 'frost', amount: { min: 8, max: 14 } },
            ],
          },
        ],
      },
      {
        id: 'listen_at_seam',
        label: 'Kneel beside the crack and gauge what breathes below',
        requires: { attributes: { PER: 13 } },
        success: [
          {
            text: 'Not a monster\'s heart—a slow bellows feeding an abandoned reliquary stove. Forewarned, you unbolt the iron latch and descend without fear.',
            effects: [
              { kind: 'stress', amount: -8 },
              { kind: 'xp', amount: 18 },
            ],
            next: 'whispering_cellar',
          },
        ],
      },
      {
        id: 'wedge_door_shut',
        label: 'Kick a fallen stone over the ring and keep moving',
        success: [
          {
            text: 'The muffled thumping fades behind your boots. You keep your blood in your veins and your blade dry.',
            effects: [
              { kind: 'stress', amount: -6 },
              { kind: 'trauma', trauma: 'night_owl', chance: 0.15 },
            ],
          },
        ],
      },
    ],
  },

  {
    id: 'whispering_cellar',
    kind: 'event',
    title: 'The Reliquary Cellar',
    text: 'At the foot of the steep stair stands a cramped stone vault lined with melted votives, an untouched reliquary coffer, and a blackened iron idol weeping greasy smoke. The idol\'s hollow eyes reflect your torch brighter than gold, promising power to whoever carries its weight upward. The stair behind you creaks with drafts.',
    art: 'door',
    minDepth: 2,
    weight: 0,
    once: true,
    choices: [
      {
        id: 'claim_cursed_idol_and_hoard',
        label: 'Seize both the weeping idol and the vaulted treasure',
        success: [
          {
            text: 'The iron idol burns cold through your pack, whispering incessantly as you sweep the cellar\'s gold and arcane relics beside it.',
            effects: [
              { kind: 'item', baseId: 'cursed_idol' },
              { kind: 'loot', table: 'valuables_any' },
              { kind: 'item', baseId: 'rune_void' },
              { kind: 'gold', amount: [60, 100] },
              { kind: 'stress', amount: 22 },
            ],
          },
        ],
      },
      {
        id: 'take_clean_coffer_only',
        label: 'Leave the smoking idol untouched and take only the sealed coffer',
        success: [
          {
            text: 'You refuse the idol\'s heavy whisper, claiming the dry coin and clean remedies from the stone shelf before pulling the trapdoor shut behind you.',
            effects: [
              { kind: 'loot', table: 'field_supplies' },
              { kind: 'gold', amount: [40, 70] },
              { kind: 'item', baseId: 'greater_blood_vial', count: 1 },
              { kind: 'stress', amount: -10 },
            ],
          },
        ],
      },
    ],
  },
];
