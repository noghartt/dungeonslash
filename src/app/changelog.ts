/**
 * What changed, version by version, newest first (the title's Changelog, ADR 0028). Plain typed data.
 * The newest entry IS the game's version: package.json "version" must equal `CHANGELOG[0].version` (changelog.test.ts)
 * and the title footer reads `APP_VERSION` from here.
 *
 * The history before 0.5.0 was reconstructed from the git log (no tags existed): the `merge:` milestones and the ADRs.
 */

export interface ChangelogEntry {
  /** Semantic version, `MAJOR.MINOR.PATCH`. */
  version: string;
  /** YYYY-MM-DD. */
  date: string;
  /** A few words. */
  title: string;
  /** Player-facing bullets. */
  changes: string[];
}

export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    version: '0.5.0',
    date: '2026-11-29',
    title: 'Post-MVP',
    changes: [
      'Permadeath: choose it when a new hunt begins. The dead stay dead: no Gravedigger, no debt, the save is gone.',
      'The Graveyard on the title remembers the last 50 permadeath heroes who fell: name, origin, level, where and how.',
      'The title shows the changelog (this window) and links to the source on GitHub.',
      'The Drowned Abbey opens: a third, tier III dungeon behind the Gravedigger\'s Gate, once the shepherd of the Crimson Cathedral is dead.',
      'New foes: Drowned Monks, Fishmen, Abyssal Priests, the Eel Horror, and the Tidebound Abbess, who returns with a new phase on every deeper level.',
      'Drowning: be held under and lose breath and nerve each turn. Nets and coils hamper you; tides douse your torch. Flooded rooms cost light and slow you.',
      'Ten abbey events, new curios, traps, a shrine and a rest site, three abbey-only uniques, and the abbey\'s own drowned-organ score and sounds.',
      'Gear wears: weapons, shields and armour lose durability as they fight, are worn below a quarter and broken at zero. Repair at Iron & Ichor or with a field repair kit.',
      'The Flea Market at the Pale Market: list Vault items at your own price; buyers come while you are away. Overpricing raises the fee.',
      'The market remembers: selling many of the same item lowers what it fetches, buying raises it, and it fades with each expedition. Tooltips show fair value and trend.',
      'Gamepad support: move between buttons, inventory cells and tree nodes with the D-pad or stick; A confirms, B goes back, X rotates, Start pauses.',
      'Hirelings: sign up to three at the Gravedigger\'s Gate (Sellsword, Marksman, Flagellant, Plague Doctor) for a fee, a wage each expedition and a ration at every meal.',
      'Order your line in the new Company tab: whoever stands in front takes the blows meant for the front; you may fight from behind them.',
      'The company fights on its own, levels up, bleeds, breaks and dies for good; enemies are harder to hurt while hirelings stand.',
      'New players get a guided tour of Gravenhold and their hunter, then of the first level map and the first fight; "I know the way" skips it, Settings replays it.',
      'One-time hints for later firsts: wounds, afflictions, level-ups, worn gear, hirelings, the flea market, the Drowned Abbey.',
      'Highlighted game words everywhere: hover for an explanation, and its own highlighted words open further ones, up to four deep (tap to pin on a phone).',
      'The Codex: every stat, attribute, status, wound and rule, searchable, on the character screen and in Settings.',
      'Settings, Controls: rebind any action on keyboard or gamepad, with clash detection and reset to defaults. A dice button names your hunter.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-29',
    title: 'Phones and tablets',
    changes: [
      'The game plays on phones and tablets: a compact layout uses the largest scale that fits the screen.',
      'Touch controls: tap, long press for tooltips, drag items with a finger, pinch and pan the passive tree.',
      'A rotate-your-device layer in portrait and a fullscreen toggle where the browser allows it.',
      'Install it to the home screen (web app manifest); notches and home indicators are kept clear.',
      'Sound wakes on the first tap and sleeps while the page is hidden; the game saves when the phone locks.',
      'On-screen alternatives for every keyboard shortcut.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-11-29',
    title: 'The game in the window',
    changes: [
      'The game is never cropped: on a desktop window it is drawn at the largest whole pixel scale that leaves room for its frame (phones later got fractional scales, 0.4.0).',
      'A gothic frame, generated in code, fills the margin around it: full, slim or hairline as space allows.',
      'Identical stackable items merge everywhere; what does not fit splits off.',
      'A trailer and README screenshots of the core loop, filmed from the game itself.',
      'Finer gore: cuts leave a hairline along the wound, mists and splats on painted floors.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-11-29',
    title: 'First person',
    changes: [
      'The dungeon is first-person: a raycast 2.5D view with stepped torchlight, fog and falling-sand blood.',
      'Enemies stand at four distances that are their combat ranks; the hero is seen as hands, weapons and light.',
      'New creature rosters for the Ossuary, the Crimson Cathedral and the Drowned Abbey, with full gore and boss forms.',
      'Every room type has its own look in every dungeon; Gravenhold sits on a causeway.',
      'Forged item icons and inspect portraits, 36 uniques and 12 easter eggs, a desecration loot table.',
      'Spells, auras, hits and the mind (stress, darkness, afflictions, Death\'s Door) have their own effects.',
      'A disarmed hero fights on: punches, kicks, head-butts, bites and the stump; a free hand takes up a weapon.',
      'A loading screen while the art of the next level is made.',
    ],
  },
  {
    version: '0.1.1',
    date: '2026-11-28',
    title: 'Brutal but fair',
    changes: [
      'Death is billed: the Gravedigger patches you up for half the price of a proper treatment; the rest is debt (at most 300).',
      'Never stranded: a burial kit waits in the stash after a death, and the market always stocks the staples.',
      'Fleeing slips past the room; trap rooms are never free; detected traps stay detected.',
      'Long fights escalate (patience runs out, every blow hits harder) so no battle stalls.',
      'Scroll slots beyond your stat are sealed, never lost.',
      'Balance passes measured on seeded bot-played fights and expeditions: XP, stress, enemies and bosses retuned.',
      'Gate cards show the danger, the recommended level and a warning when you are under-levelled.',
      'Event choices name their risks and what they need.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-28',
    title: 'Foundations',
    changes: [
      'Gravenhold, the village: market, smithy, apothecary, scriptorium, vault, chapel and surgeon.',
      'Four origins, a large passive tree, attributes, and a body with per-part HP, wounds, stress, afflictions and traumas.',
      'Grid inventory with containers, a belt for combat items, a secure pouch and a stash.',
      'Item bases, affixes, rarities, relics and sets.',
      'An autobattler with tactics you write: ATB turns, skills, spells, statuses, ranks and bosses.',
      'Procedural dungeons of branching rooms: fights, elites, treasure, curios, traps, shrines, rests, merchants and 42 text events.',
      'Light and hunger: the torch burns down, the dark brings stress and better loot.',
      'Every pixel and every note generated in code: pixel art, an 8-track score and 58 sound effects.',
    ],
  },
];

/** The game's version (the newest changelog entry; equals package.json "version"). */
export const APP_VERSION: string = CHANGELOG[0]!.version;
