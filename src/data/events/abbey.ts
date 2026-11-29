import type { EventDef } from '../../sim/types';

/**
 * Text events exclusive to The Drowned Abbey (`drowned_abbey`, the tide-sunk cloister; post-MVP, ADR 0029).
 * Pure data in the format of ADR 0016: prices paid on choice, flags cleared on payoff, once per expedition, the
 * closed effect vocabulary, shared art props.
 *
 * What the abbey's events are about: water (cold, salt, the torch going out), bells that ring below the floor,
 * the brothers who stayed, and the things that came in with the tide. One small chain: the anchoress's word
 * (`abbey_anchoress_word`, given for bread at her squint) opens the sacristy.
 */
export const ABBEY_EVENTS: EventDef[] = [
  {
    id: 'abbey_tide_clock',
    kind: 'event',
    title: 'The Tide Clock',
    text: 'A brass clock taller than a man stands in the cloister walk, green to the shoulders. It has one hand and no hours: only EBB and FLOOD, engraved in a monk\'s careful capitals. The hand stands a hair short of FLOOD, and it is moving. Somewhere under the flags, water answers each tick.',
    art: 'mirror',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'read_the_tables',
        label: 'Study the tide tables scratched inside the case',
        check: { attributes: ['INT', 'PER'], difficulty: 24 },
        success: [
          {
            text: 'The brothers kept good tables. For a moment you see the abbey as they did: which stairs drown first, which doors the water spares. You copy what matters onto your sleeve.',
            effects: [
              { kind: 'reveal', what: 'map' },
              { kind: 'xp', amount: 22 },
            ],
          },
        ],
        failure: [
          {
            text: 'The figures crawl like things in a rock pool. While you squint at them the hand reaches FLOOD, and a cold breath out of the floor all but takes your flame.',
            effects: [
              { kind: 'light', amount: -14 },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
      },
      {
        id: 'break_it_for_brass',
        label: 'Break the case open and strip the brass',
        check: { attributes: ['STR'], difficulty: 13 },
        success: [
          {
            text: 'The case splits along a seam of verdigris. Wheels and weights ring on the flags, and behind the movement a sexton hid his savings from the sea.',
            effects: [
              { kind: 'gold', amount: [24, 46] },
              { kind: 'item', baseId: 'ancient_coin', count: 2 },
            ],
          },
        ],
        failure: [
          {
            text: 'The great weight drops out of the case onto your foot and goes on through a rotten flag into the water below. The clock keeps ticking without it.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 6, max: 11 } },
              { kind: 'stress', amount: 8 },
            ],
          },
        ],
      },
      {
        id: 'let_it_keep_time',
        label: 'Let it keep its time and walk on before FLOOD',
        success: [
          {
            text: 'You leave the hand to its work. Whatever it is counting toward, you would rather be elsewhere when it gets there.',
            effects: [{ kind: 'stress', amount: -4 }],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_choir_that_sings',
    kind: 'event',
    title: 'The Choir That Still Sings',
    text: 'The brothers drowned at their stalls and nobody told them. They sit in two facing rows, habits swollen, mouths open on a psalm that comes out as a slow stream of bubbles. The antiphon has a gap in it, the length of one voice, and every head in the choir has turned to see whether you will fill it.',
    art: 'organ',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'sing_the_response',
        label: 'Take the empty stall and sing the response',
        check: { attributes: ['WIL'], difficulty: 13 },
        success: [
          {
            text: 'Your voice is the only dry thing in the choir. The psalm closes round it like a hand. When it ends the brothers bow, and something in your chest that had been clenched for days lets go.',
            effects: [
              { kind: 'stress', amount: -24 },
              { kind: 'buff', name: 'Compline', fights: 2, positive: true, bonus: { modifiers: [{ target: 'stressResist', kind: 'flat', value: 20 }] } },
            ],
          },
        ],
        failure: [
          {
            text: 'You come in a breath late. Thirty drowned faces close their mouths at once, and in the silence you hear how much water there is above this room.',
            effects: [
              { kind: 'stress', amount: 20 },
              { kind: 'trauma', trauma: 'night_terrors', chance: 0.3 },
            ],
          },
        ],
      },
      {
        id: 'search_the_stalls',
        label: 'Go down the rows and search under the misericords',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 22 },
        success: [
          {
            text: 'Monks hide things where they sit for eight offices a day. Your fingers find a ledge under the third stall and what a careful brother left on it.',
            effects: [{ kind: 'loot', table: 'drowned_abbey_event' }],
          },
        ],
        failure: [
          {
            text: 'The brother in the third stall takes your wrist. He does not let go to stand up, and he does stand up.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 5, max: 9 } },
              { kind: 'combat', encounterId: 'drowned_monk' },
            ],
          },
        ],
      },
      {
        id: 'pass_with_ears_stopped',
        label: 'Stop your ears with candle wax and walk the length of the choir',
        success: [
          {
            text: 'You walk between the rows with your eyes on the floor. You do not hear the psalm. You feel it through your boots all the same.',
            effects: [{ kind: 'stress', amount: 5 }],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_font_of_brine',
    kind: 'event',
    title: 'The Font of Brine',
    text: 'The baptismal font has not stopped filling since the night of the flood. Seawater wells over its rim and runs across the flags toward the west door, cold enough to smoke. Something lies on the bottom, catching your light: a hard blue point, like an eye that has learned not to blink.',
    art: 'font',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'reach_to_the_bottom',
        label: 'Plunge your arm in to the shoulder and take what glints',
        check: { attributes: ['AGI'], difficulty: 12 },
        success: [
          {
            text: 'Your hand closes on a stone and a length of chain, and comes back out before the cold can decide to keep it.',
            effects: [
              { kind: 'item', baseId: 'sapphire' },
              { kind: 'item', baseId: 'silver_chain' },
            ],
          },
        ],
        failure: [
          {
            text: 'Fingers lace through yours at the bottom of the font, gently, the way a child takes a hand. It is a long time before you get your arm back, and it comes back blue.',
            effects: [
              { kind: 'damage', damageType: 'frost', amount: { min: 7, max: 12 } },
              { kind: 'stress', amount: 14 },
            ],
          },
        ],
      },
      {
        id: 'wash_in_the_brine',
        label: 'Wash your wounds in the salt water',
        check: { attributes: ['VIT'], difficulty: 12 },
        success: [
          {
            text: 'It hurts the way cautery hurts. When your sight clears the cuts are white and shut, and what had been festering in them is gone.',
            effects: [
              { kind: 'cleanse', statuses: ['bleed', 'blight'] },
              { kind: 'heal', amount: { min: 8, max: 14 } },
            ],
          },
        ],
        failure: [
          {
            text: 'The salt finds every opening you have. You bite through your lip keeping quiet, and the water in the font turns faintly pink, and seems pleased.',
            effects: [
              { kind: 'damage', damageType: 'frost', amount: { min: 4, max: 8 } },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
      },
      {
        id: 'bless_the_font',
        label: 'Empty a flask of holy water into the font',
        requires: { item: 'holy_water', consumesItem: true },
        success: [
          {
            text: 'Where the two waters meet a skin of frost runs out across the basin. You break off what you can carry: it does not melt in the hand, and steel that touches it comes away rimed.',
            effects: [
              { kind: 'item', baseId: 'frost_resin', count: 2 },
              { kind: 'stress', amount: -8 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_anchoress',
    kind: 'event',
    title: 'The Anchoress Behind the Wall',
    text: 'A squint no wider than a hand is cut through the chancel wall, and behind it someone is breathing. The anchoress was bricked into her cell forty years before the sea came. The water in there stands to her chin. "I have not eaten since Lauds," she says, quite calmly. "I could not tell you which Lauds."',
    art: 'window',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'bread_through_the_squint',
        label: 'Pass a ration through the squint',
        requires: { item: 'ration', consumesItem: true },
        success: [
          {
            text: 'She eats like a bird, and thanks you like a queen. "The sacrist kept the good things behind a word," she says, and gives it to you: an old word, with salt on it. Her blessing follows you down the nave.',
            effects: [
              { kind: 'flag', key: 'abbey_anchoress_word', value: true },
              { kind: 'stress', amount: -14 },
              { kind: 'buff', name: 'Anchoress\'s Blessing', rooms: 6, positive: true, bonus: { modifiers: [{ target: 'deathblowResist', kind: 'flat', value: 10 }] } },
            ],
          },
        ],
      },
      {
        id: 'ask_what_she_has_seen',
        label: 'Ask her what goes past the squint at night',
        check: { attributes: ['WIL', 'INT'], difficulty: 24 },
        success: [
          {
            text: 'Forty years of watching one corridor have made her exact. She tells you who walks it, how many, at which bell, and what they carry. You could draw the abbey from it.',
            effects: [
              { kind: 'reveal', what: 'map' },
              { kind: 'xp', amount: 26 },
            ],
          },
        ],
        failure: [
          {
            text: 'She tells you. She is very thorough, and she does not stop when you ask her to, and afterwards you cannot make yourself look at the squint.',
            effects: [{ kind: 'stress', amount: 18 }],
          },
        ],
      },
      {
        id: 'break_the_cell',
        label: 'Break the wall down and take her reliquary',
        check: { attributes: ['STR'], difficulty: 14 },
        success: [
          {
            text: 'The cell empties across the chancel floor in one cold rush. There is a reliquary in the niche. There is nobody in the cell, and from the state of the bones there has not been for a long time.',
            effects: [
              { kind: 'item', baseId: 'bone_reliquary' },
              { kind: 'stress', amount: 16 },
              { kind: 'trauma', trauma: 'survivors_guilt', chance: 0.4 },
            ],
          },
        ],
        failure: [
          {
            text: 'The masons who walled her in were paid by the course. The wall holds, your shoulder does not, and from the squint comes a small disappointed sigh.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 6, max: 10 } },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_wreckers_light',
    kind: 'event',
    title: 'The Wreckers\' Light',
    text: 'In a side chapel open to the sea a lantern swings from the rood beam, turned to face the water. Under it, sorted with a shopkeeper\'s care, lie the cargoes it has called in: casks, sea chests, a figurehead with her face hacked off. Wet prints, three-toed and webbed, lead from the pile down the steps into the surf.',
    art: 'cart',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 10,
    once: true,
    choices: [
      {
        id: 'douse_and_take_the_oil',
        label: 'Douse the false light and take its oil',
        success: [
          {
            text: 'No more ships tonight. The lantern\'s reservoir fills two of your flasks with good whale oil, and your own torch likes it.',
            effects: [
              { kind: 'item', baseId: 'torch_bundle', count: 2 },
              { kind: 'light', amount: 10 },
            ],
          },
        ],
      },
      {
        id: 'pick_over_the_salvage',
        label: 'Pick over the salvage before its owners come back',
        check: { attributes: ['PER', 'LCK'], stat: 'searchPower', difficulty: 22 },
        success: [
          {
            text: 'A purser\'s chest, staved in but not emptied. You take what a drowned man was paid to guard and leave the figurehead her privacy.',
            effects: [
              { kind: 'loot', table: 'drowned_abbey_treasure' },
              { kind: 'gold', amount: [10, 24] },
            ],
          },
        ],
        failure: [
          {
            text: 'You are elbow deep in a cask when the water at the foot of the steps stands up, shakes itself, and levels a trident at your back.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 6, max: 10 } },
              { kind: 'combat', encounterId: 'fishman' },
            ],
          },
        ],
      },
      {
        id: 'wait_in_the_dark',
        label: 'Leave the light burning and wait beside the steps',
        check: { attributes: ['AGI'], difficulty: 13 },
        success: [
          {
            text: 'It comes up the steps dragging a net, sees nothing wrong, and turns its back on the dark you are standing in. You are quick about it. Its belt purse was a ship\'s captain\'s once.',
            effects: [
              { kind: 'gold', amount: [18, 36] },
              { kind: 'xp', amount: 24 },
            ],
          },
        ],
        failure: [
          {
            text: 'Your boot finds the one loose cork float on the floor. The thing on the steps is already looking straight at you, and it is not alone on the steps.',
            effects: [
              { kind: 'stress', amount: 10 },
              { kind: 'combat', encounterId: 'fishman' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_bell_below',
    kind: 'event',
    title: 'The Bell Under the Floor',
    text: 'A bell rope hangs through the vault and goes on down, through a hole worn smooth in the flags, into water you cannot see the bottom of. The ringers\' chamber was a storey lower once. The rope is taut. Every little while it gives one slow tug, as if something at the far end were checking that the line still held.',
    art: 'pillar',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'haul_it_up',
        label: 'Brace your feet and haul up whatever is on the rope',
        check: { attributes: ['STR', 'VIT'], difficulty: 26 },
        success: [
          {
            text: 'Hand over hand, forty fathoms of it. What comes over the lip of the hole is the sanctus bell, small and silver, with the sacristan\'s arm still through the loop and his rings still on the hand.',
            effects: [
              { kind: 'item', baseId: 'candelabra' },
              { kind: 'item', baseId: 'silver_ring' },
              { kind: 'gold', amount: [12, 28] },
            ],
          },
        ],
        failure: [
          {
            text: 'It lets you take up ten fathoms. Then it pulls back, once, and you are on your face at the edge of the hole with your shoulder out of its seat and your arms in the water to the elbow.',
            effects: [
              { kind: 'damage', damageType: 'blunt', amount: { min: 7, max: 12 } },
              { kind: 'wound', wound: 'fracture', part: 'arm', chance: 0.35 },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
      },
      {
        id: 'ring_it_once',
        label: 'Ring the bell once, as the office requires',
        check: { attributes: ['WIL'], difficulty: 12 },
        success: [
          {
            text: 'The note comes up through the water a long while after, softened, like a voice through a door. For as long as it lasts nothing in the abbey moves, and you find you can breathe.',
            effects: [
              { kind: 'stress', amount: -18 },
              { kind: 'xp', amount: 16 },
            ],
          },
        ],
        failure: [
          {
            text: 'The bell does not ring. Under your feet something laughs instead, in a voice like a hull going down, and the damp it sends up the hole halves your flame.',
            effects: [
              { kind: 'stress', amount: 22 },
              { kind: 'light', amount: -10 },
            ],
          },
        ],
      },
      {
        id: 'cut_the_rope',
        label: 'Cut the rope and let it go',
        success: [
          {
            text: 'The cut end whips down the hole and is gone. No splash comes back up. You stand listening for one rather longer than you meant to.',
            effects: [
              { kind: 'stress', amount: 6 },
              { kind: 'xp', amount: 10 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_ledger_of_the_drowned',
    kind: 'event',
    title: 'The Cellarer\'s Ledger',
    text: 'On a lectern above the tide line the cellarer\'s ledger lies open, dry as the day it was ruled. It lists what the abbey has taken in: barrels, tithes, and, from a certain date, names. The last entry is in ink that has not finished soaking into the page. It is your name, and the hand that writes it is not in the room.',
    art: 'lectern',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'strike_out_the_name',
        label: 'Take the pen and strike your name out',
        check: { attributes: ['INT'], difficulty: 13 },
        success: [
          {
            text: 'You rule the line through as a clerk would and initial the correction. The ledger accepts it. Accounts are accounts, even here, and for the first time today nothing is expecting you.',
            effects: [
              { kind: 'stress', amount: -20 },
              { kind: 'xp', amount: 20 },
            ],
          },
        ],
        failure: [
          {
            text: 'The ink will not take the pen. Under your name, in the same patient hand, a second line begins: the day, the hour, and the depth.',
            effects: [{ kind: 'stress', amount: 24 }],
          },
        ],
      },
      {
        id: 'sign_it_yourself',
        label: 'Sign beneath it in your own hand',
        success: [
          {
            text: 'If you are owed to the sea, then nothing down here can ask more of you than that. It is a cold comfort. It is also a steadying one, and your arm strikes the harder for it.',
            effects: [
              { kind: 'stress', amount: 14 },
              { kind: 'buff', name: 'Entered in the Ledger', fights: 3, positive: true, bonus: { modifiers: [{ target: 'damage', kind: 'increased', value: 12 }] } },
            ],
          },
        ],
      },
      {
        id: 'tear_out_the_pages',
        label: 'Tear the written pages out for the Scriptorium',
        check: { attributes: ['LCK', 'PER'], difficulty: 22 },
        success: [
          {
            text: 'Between the gatherings somebody pressed two leaves that were never accounts: a litany against storm and a charm of rime, in a much older hand.',
            effects: [
              { kind: 'item', baseId: 'scroll_storm_litany' },
              { kind: 'item', baseId: 'scroll_rime_shard' },
            ],
          },
        ],
        failure: [
          {
            text: 'The pages come away wet. They are wet all the way through, and what runs out of them over your hands is not water, and smells of the hold of a ship.',
            effects: [
              { kind: 'status', status: 'blight', duration: -1, potency: 2, stacks: 1 },
              { kind: 'stress', amount: 12 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_undercroft_pool',
    kind: 'event',
    title: 'The Feeding Pool',
    text: 'The undercroft floor is gone, and where it was there is a round black pool with a rail about it. Chains run down from the vault into the water, each ending in a hook the size of a hand; the brothers fed something here, and kept count of the feedings in chalk on the wall. The tally stops. The water does not: it turns, slowly, against the tide.',
    art: 'hooks',
    dungeons: ['drowned_abbey'],
    // an elite-tier fight is possible: never on the first level (R8)
    minDepth: 2,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'bait_a_hook',
        label: 'Bait a hook with a ration and lower it',
        requires: { item: 'ration', consumesItem: true },
        success: [
          {
            text: 'The chain runs out, stops, and comes back light. The hook has been straightened like a pin. Caught in its barb is what the last meal was wearing.',
            effects: [
              { kind: 'loot', table: 'gear_any' },
              { kind: 'stress', amount: 6 },
            ],
            weight: 3,
          },
          {
            text: 'The chain runs out and keeps running. Then the pool stands up. It has a ring of teeth where a face should be, and it has been fed from this rail before.',
            effects: [
              { kind: 'stress', amount: 10 },
              { kind: 'combat', encounterId: 'eel_horror' },
            ],
            weight: 2,
          },
        ],
      },
      {
        id: 'fish_the_old_hooks',
        label: 'Draw up the old hooks and see what they kept',
        check: { attributes: ['PER'], difficulty: 13 },
        success: [
          {
            text: 'Most come up bare. One brings a satchel, grown over with mussels, that some brother was carrying when he leaned too far over the rail.',
            effects: [{ kind: 'loot', table: 'valuables_any' }],
          },
        ],
        failure: [
          {
            text: 'The third chain comes up fast, all at once, with nothing pulling it. The hook goes through the meat of your forearm before you have understood that it was thrown.',
            effects: [
              { kind: 'damage', damageType: 'pierce', amount: { min: 7, max: 12 } },
              { kind: 'status', status: 'bleed', duration: -1, potency: 2, stacks: 1, severity: 'light' },
            ],
          },
        ],
      },
      {
        id: 'keep_to_the_wall',
        label: 'Keep to the wall and go round without a sound',
        success: [
          {
            text: 'You go round with your back to the chalk tallies. The water turns to follow you the whole way, like a head.',
            effects: [{ kind: 'stress', amount: 7 }],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_sacristy_door',
    kind: 'event',
    title: 'The Sacristy of Salt',
    text: 'The sacristy door is oak bound in bronze, and the sea has not been through it: the wood is dry and the hinges are bright. There is no keyhole. Carved round the frame in letters the height of a thumb is the first half of a sentence, and a monk\'s neat note beneath: THE SACRIST HAS THE REST BY HEART.',
    art: 'door',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 8,
    once: true,
    choices: [
      {
        id: 'speak_the_word',
        label: 'Finish the sentence with the anchoress\'s word',
        requires: { flag: 'abbey_anchoress_word' },
        success: [
          {
            text: 'The door opens inward on a room that still smells of beeswax. Chalices, a tray of rings, vestments folded in cedar: forty years of the best the abbey had, kept from the water by one old word.',
            effects: [
              { kind: 'flag', key: 'abbey_anchoress_word', value: false },
              { kind: 'loot', table: 'drowned_abbey_treasure' },
              { kind: 'item', baseId: 'silver_chalice' },
              { kind: 'stress', amount: -10 },
            ],
          },
        ],
      },
      {
        id: 'force_the_door',
        label: 'Put your shoulder to the bronze',
        check: { attributes: ['STR'], difficulty: 15 },
        success: [
          {
            text: 'A hinge gives before you do. You get an arm and a lantern through the gap and rake out what you can reach before the frame settles again.',
            effects: [
              { kind: 'loot', table: 'drowned_abbey_event' },
              { kind: 'stress', amount: 6 },
            ],
          },
        ],
        failure: [
          {
            text: 'The carved letters are warm. On the third blow they are hot, and the door throws you back across the passage with the sentence printed white on your shoulder.',
            effects: [
              { kind: 'damage', damageType: 'holy', amount: { min: 7, max: 12 } },
              { kind: 'stress', amount: 10 },
            ],
          },
        ],
      },
      {
        id: 'leave_it_shut',
        label: 'Leave it shut: someone meant it to stay that way',
        success: [
          {
            text: 'You read the half sentence once more for luck and go on. It stays with you, the way an unfinished tune does.',
            effects: [{ kind: 'stress', amount: 3 }],
          },
        ],
      },
    ],
  },
  {
    id: 'abbey_pilgrims_of_the_ebb',
    kind: 'event',
    title: 'Pilgrims of the Ebb',
    text: 'They are alive, which is the worst of it. A dozen pilgrims in travelling cloaks come down the nave two by two with candles, singing, and walk into the water at the crossing as if it were a second, lower church. The water takes each candle without hurry. Near the back a child is being led by the hand, and has started to look about.',
    art: 'pilgrims',
    dungeons: ['drowned_abbey'],
    minDepth: 1,
    weight: 9,
    once: true,
    choices: [
      {
        id: 'take_the_child',
        label: 'Take the child out of the line',
        check: { attributes: ['STR', 'WIL'], difficulty: 25 },
        success: [
          {
            text: 'The hand that holds the child lets go without a struggle, as if it had been waiting to be asked. You set the child on the stair that leads up and out, and it runs, and does not look back. Neither do you.',
            effects: [
              { kind: 'stress', amount: -16 },
              { kind: 'xp', amount: 30 },
              { kind: 'trauma', trauma: 'randomPositive', chance: 0.25 },
            ],
          },
        ],
        failure: [
          {
            text: 'The whole line stops singing and turns its faces to you. You are waist deep, with the cold closing on your ribs, before you understand that you have been walking with them.',
            effects: [
              { kind: 'damage', damageType: 'frost', amount: { min: 6, max: 11 } },
              { kind: 'stress', amount: 20 },
            ],
          },
        ],
      },
      {
        id: 'buy_their_relics',
        label: 'Buy their relics before the sea has them',
        requires: { gold: 30, consumesGold: true },
        success: [
          {
            text: 'A pilgrim has no use for coin where he is going, and takes yours anyway, from habit. He presses a saint\'s knuckle and a flask from the shrine well into your hands and rejoins the song.',
            effects: [
              { kind: 'item', baseId: 'saint_finger_bone' },
              { kind: 'item', baseId: 'holy_water' },
            ],
          },
        ],
      },
      {
        id: 'stand_aside',
        label: 'Stand aside and let the procession pass',
        success: [
          {
            text: 'You hold your torch high for them, since they have lost theirs. The last candle goes under. The song goes on a little longer than the candle.',
            effects: [{ kind: 'stress', amount: 9 }],
          },
        ],
      },
    ],
  },
];
