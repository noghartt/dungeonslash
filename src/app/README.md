# The app shell — how UI and scene code plugs in

Owner: `foundation` (Phase 1). Read this before writing a screen, a HUD or a scene.

```
index.html → src/main.tsx → app/bootstrap.ts boot()
   settings (ds.settings) → stage (render/stage.ts) → saved game (ds.save) → URL params → first screen
   <App/> (app/app.tsx) is rendered into stage.overlay: the current screen + the tooltip layer
```

| File | What it is |
|---|---|
| `store.ts` | `gameStore` + signals `state`, `hero`, `run`, `village`, `combat`; save manager |
| `game.ts` | the controller: `game.*` actions, `navigate`, `back`, `syncScreen`, `appEvents`, `phase`, `simReady` |
| `flow.ts` | pure flow machine: phases, transitions, screen guards (`screenAllowed`), `phaseOfState` |
| `router.ts` | `route` signal, hash format `#/shop?building=market`, `ScreenProps` |
| `screens.tsx` | `ScreenId → component` table (one file per screen in `src/ui/screens/`) |
| `scenes/` | `registerScene(screen, factory)`; placeholder backdrops until real scenes exist; `loading.ts`: the loading scene |
| `loading.ts` | `loading` signal + `runLoading(job)`: asset warm-up in ≤ 10 ms slices behind the loading screen; `runBackground(steps)`: the rest, 5 ms per frame, behind play |
| `warm.ts` | which warm-up runs when (boot; a dungeon level whose art was not made this session) |
| `loading-view.tsx` | the words of the loading screen (title, step, flavour) and its accessible progress bar |
| `settings.ts` | `settings` signal, `updateSettings(patch)` (persisted, pushes volumes to audio) |
| `audio-port.ts` | `audio`: the only exit to the audio engine (remembers volumes / track until a gesture unlocks sound) |
| `sound.ts` | attaches the audio director: it alone owns music, battle intensity, exploration cues, the error sound |
| `ui-sound.ts` | `uiSound('click' \| 'hover' \| 'open' \| 'close' \| 'error' \| 'pickup' \| 'drop' \| 'rotate' \| 'equip' \| 'purchase' \| 'sell')` |
| `debug.ts` | `window.__ds` (tests, tools, playtests) and the URL parameters |
| `lifecycle.ts` | the page's life on a phone: save + stage hold + audio suspend when hidden, audio unlock on every accepted gesture (ADR 0027) |
| `graveyard.ts` | permadeath (ADR 0028): `buryIfFallen` (Graveyard entry + save erased, on every commit and before every save), `graveyard` signal |
| `changelog.ts` | the changelog data, newest first; `APP_VERSION` (= package.json `version`, tested) |
| `tutorial.ts` | the tours' runtime (`tourRun`, `activeHint`, start / step / end, replay, hints switch) and the session switch `?tutorial=off\|on` (automation browsers default to off); pure progress and sequencing in `tutorial-progress.ts`; content and layer in `src/ui/tutorial/` (ADR 0035) |
| `mobile.ts` | the shell's chrome outside the game rect: the rotate-your-device layer and the fullscreen toggle (ADR 0027) |
| `input/` | input actions + default keys / pad buttons, rebinding (`settings.controls`), `isAction(event, id)`, gamepad polling, spatial focus navigation, modality (ADR 0033) |

## Rules

1. **Read state from signals, never write it.** `hero.value`, `run.value`, `state.value` inside components.
   Every commit replaces the whole object graph (`core/store.ts`): keep **ids**, not object references, in
   component state (drag state, selections).
2. **Change state only through sim actions inside a transaction:**
   `const r = game.act((s) => moveItem(s, itemId, target));` — atomic; a failed `Result` or a throw changes
   nothing, plays `ui_error` and emits `appEvents 'rejected'`. Never reimplement a rule in the UI: ask the sim
   (`canPlace`, `canAllocate`, `listServices`, `roomPrompt` …).
3. **Flow actions move the screen for you:** `game.newGame`, `continueGame`, `openGate`, `enterDungeon`, `moveTo`,
   `resolveRoom`, `leaveRoom`, `descend`, `extract`, `returnToVillage`, `buryHero` (permadeath: a fallen hunt → title),
   `quitToTitle`. After them the screen is
   whatever `phaseOfState(state)` says. A battle is different: call `game.advanceCombat()` per action, animate the
   returned events, and call `game.finishBattle()` only when the `combatEnd` animation is done.
4. **Open side screens with `navigate`**, close with `back()`:
   `navigate('shop', { building: 'smithy' })`, `navigate('character', { tab: 'tactics' })`, `navigate('stash')`,
   `navigate('tree')`, `navigate('settings')`. Guards (`flow.ts`) send illegal requests back to the current screen.
5. **Every interactive element has a stable `data-testid`**: `<screen>-<element>[-<id>]`
   (`village-building-market`, `stash-cell-3-4`, `tree-node-blood_magic`, `battle-flee`). `Button`, `Tabs` and
   `Modal` require a `testid` prop. The screen host carries `data-testid="screen-<id>"`. The e2e runner
   (`docs/TESTING.md`) clicks by test id.
6. **Layout is in 640×360 virtual pixels** (the overlay is scaled by the stage; where the game sits in the window and
   the frame around it are the stage's business, `render/frame/layout.ts`, ADR 0026). Nothing may be wider than
   640: a row that can grow (HUD strips, toolbars) needs a part that gives way. Integer sizes only; use the
   `--ds-*` variables and classes of `src/ui/theme.css`; fonts only at the sizes listed there. Mouse → view
   coordinates: `stage.toView(clientX, clientY)` or `viewRect(element)` from `ui/base`.
7. **Sound has one owner per kind.** Music, battle intensity, exploration cues (`run` events) and the error
   sound of a rejected action belong to the audio director (`sound.ts`): never call `audio.playMusic` in UI code.
   UI gestures: `uiSound(kind)` from `app/ui-sound.ts` (`Button`, `Tabs`, `Modal` already do; `<Button sound="close">`
   picks another sound, `sound={null}` silences). Combat SFX: the battle scene plays
   `playCues(combatCue(event, combat.combatants))` (src/audio/director.ts) when it ANIMATES each event and
   cancels the returned handle on skip / unmount; the app does not play them at resolve time.

8. **Player-facing rules text uses glossary markup** (ADR 0034): name a stat, attribute, status, wound or rule as
   `{t:id}` / `{t:id|label}` and render the string with `<RichText text>` (from `ui/base`); a sim formatter's plain
   line goes through `<LinkedText text>`. Ids and entries live in `src/data/glossary` (`statTermId('dodge')` →
   `stat_dodge`); a concept the glossary lacks gets an entry there (the coverage test checks references).

## Writing a screen

Replace the placeholder file in `src/ui/screens/<screen>.tsx`, keeping the export name and props:

```tsx
import type { ScreenProps } from '../../app/router';
import { game, navigate } from '../../app/game';
import { hero } from '../../app/store';
import { Button, Panel } from '../base';

export function VillageScreen({ params }: ScreenProps) {
  const h = hero.value; // re-renders when the state changes
  return (
    <div class="ds-screen">{/* fills the overlay; empty areas let the canvas show through */}
      <Panel title="Gravenhold" testid="village-panel">…</Panel>
      <Button testid="village-gate" variant="primary" onClick={() => game.openGate()}>Descend</Button>
    </div>
  );
}
```

`src/ui/screens/skeleton.tsx` and the `skeletonOnly` buttons exist only while the sim is stubbed
(`simReady.value === false`); delete them with the last placeholder.

## Writing a scene

The dungeon is first-person (ADR 0025): room, aftermath, death and battle scenes draw the fp renderer's 640×360
frame through `src/render/scenes/fp/` (`gameFrame()`, the place / actors / hero / effects adapters). While a
loading job runs (`loadingActive`) the stage shows the loading scene and the screen is mounted but hidden; the
screen's own scene is entered when the job ends.

Implement `Scene` (`render/stage.ts`: `enter(ctx)`, fixed-step `update(dtMs)`, `render(g)` drawing the full
640×360 frame, `exit()`) and register it: `registerScene('battle', () => new BattleScene())` (call it from the
module that owns the scene, imported by `bootstrap.ts`). Scenes read `gameStore.get()` / `settings.value`, listen to
`appEvents` (`combat`, `run`) and never mutate state.

## Debug hook and URL parameters

`window.__ds`: `ready`, `screen()`, `params()`, `phase()`, `state()`, `settings()`, `navigate(screen, params?)`,
`back()`, `newGame({ name?, origin?, seed? })`, `loadState(state)`, `save()`, `clearSave()`, `simReady()`,
`audio()`, `stage.{scale(),frame(),timeMs(),advance(ms),layout()}`, `game` (the controller), `tutorial` (ADR 0035), `loading()` (the loading job
in progress or null), `errors: string[]`. `ready` turns true after the boot warm-up (and the dungeon's, when the
save resumes inside one).

URL: `?seed=N` (seed of new games) · `?fresh=1` (ignore the saved game at boot) · `?new=1[&name=…&origin=…]`
(create a game at boot) · `?dungeon=<id>[&room=<type|any>[&choice=<id>]]` (walk the game into a dungeon, the
first room of that type and one prompt choice: `choice=fight` starts the fight) · `?loading=<0..100>` (pin the
loading screen) · `?tutorial=off|on` (tours and hints this session) · `?tour=<id>[&step=N]` (open a tour at a step) · hash `#/<screen>?k=v` (deep link, guarded). Example:
`/?fresh=1&seed=1&new=1#/shop?building=market`.

Keys: `Esc` closes a side screen · `I` opens / closes the character sheet on its Equipment tab.
Keys are **actions** (`src/app/input`, ADR 0033): never compare `event.key` in a handler, ask
`isAction(event, 'back')` — that is what makes rebinding and the gamepad (whose presses arrive as synthetic `keydown`s
carrying their actions) reach your screen. New shortcut = new action in `input/actions.ts` with its default key.

Storage keys: `ds.save` (game, versioned + migrations in `store.ts`), `ds.settings`, `ds.graveyard` (the Fallen of
permadeath, ADR 0028; outlives every save).
