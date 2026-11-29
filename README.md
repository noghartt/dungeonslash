# DungeonSlash

A neo-gothic autobattle roguelike dungeon crawler for the browser: 2.5D pixel art, brutal grid inventory,
body-part injuries, stress and traumas, a PoE-style passive tree, scroll spells and procedural dungeons.
Every pixel and every note is generated in code; there are no asset files.

## Run it

```sh
nix develop -c pnpm install
nix develop -c pnpm dev      # http://localhost:5173
```

* `/` the game · `/gallery.html` every generated sprite, room, icon and effect · `/jukebox.html` the score and SFX
* Useful URL parameters: `?fresh=1` (ignore the saved game), `?seed=N`, `?new=1&origin=templar` (start a game at boot)

## How it plays

You build a hero (equipment, a grid inventory, a passive tree, prepared scrolls and an ordered list of tactics) in the
village of Gravenhold, then watch that build fight its way down a procedurally generated dungeon. Fights resolve
themselves by your tactics; you can pause, change speed, use a belt item or flee. Limbs get mangled and severed, eyes
are lost, minds break. Die and you lose what you carried, except the secure pouch; the Gravedigger drags you home and
bills you for it. Kill a level's boss and choose: return with the loot, or descend.

## Verify it

```sh
nix develop -c pnpm verify          # typecheck, unit tests, layer boundaries, build, smoke, every e2e scenario
nix develop -c pnpm verify --full   # + art lint, audio check, sim fuzz, expedition statistics
nix develop -c pnpm sim:balance     # seeded fight matrix against the balance targets
nix develop -c pnpm sim:expeditions # bot-played expeditions against the expedition targets
```

What each tool proves and how to read its artifacts: [`docs/TESTING.md`](docs/TESTING.md).

## Documents

[`docs/GDD.md`](docs/GDD.md) (design) · [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (layers, ownership, commands) ·
[`docs/ART_DIRECTION.md`](docs/ART_DIRECTION.md) (style bible) · [`docs/systems/`](docs/systems) (character, items,
combat, world: formulas and tables) · [`docs/adr/`](docs/adr) (decisions, with an index) · [`TODO.md`](TODO.md)
(what is done, known open items, open decisions).
