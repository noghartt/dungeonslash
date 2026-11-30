/**
 * Boot sequence of the game page: settings → stage → saved game → URL parameters → first screen → UI → loop.
 * Everything that touches `window` / `document` / storage for the app lives here.
 */
import { effect } from '@preact/signals';
import { h, render } from 'preact';
import { isDungeonId, isOriginId } from '../data/ids';
import type { ScreenId } from '../data/ids';
import type { GameState } from '../sim/types';
import { createStage } from '../render/stage';
import type { Stage } from '../render/stage';
import { loadFonts } from '../ui/fonts';
import { hideTooltip } from '../ui/base';
import { installSkin } from '../ui/art';
import { audio as audioEngine } from '../audio';
import { App } from './app';
import { audio, connectAudio } from './audio-port';
import { installDebug } from './debug';
import type { DebugHook } from './debug';
import { PHASE_SCREEN } from './flow';
import { applyHash, back, defaultSeed, game, navigate, phase, probeSim, reportError } from './game';
import { installInput, isAction } from './input';
import { installLifecycle } from './lifecycle';
import { LOADING_FLAVOUR, loading, loadingActive, onLoadingError, runLoading } from './loading';
import { installMobileShell } from './mobile';
import { formatRoute, parseRoute, route } from './router';
import { pickScene } from './scenes';
import { LoadingScene } from './scenes/loading';
import { artOverride, artSetInUse, loadSettings, settings, soundOverride } from './settings';
import { setArtSet } from '../render/v2/store';
import { attachSound } from './sound';
import { GAME_SAVE_KEY, createGameSave, gameStore, run } from './store';
import { GRAVEYARD_KEY, createGraveyard, createPermadeathGuard, graveyard, localDate, readSaveSlot } from './graveyard';
import { defaultStorage } from '../core/save';
import { artSetJob, bootJob, dungeonJob, stageRoomArt } from './warm';
import { isTourId, readTutorialParam, startTour } from './tutorial';

const AUTOSAVE_DELAY_MS = 250;

export interface BootResult {
  stage: Stage;
  debug: DebugHook;
}

export async function boot(parent: HTMLElement): Promise<BootResult> {
  const win = parent.ownerDocument.defaultView ?? window;
  const doc = parent.ownerDocument;

  win.addEventListener('error', (event) => reportError(event.error ?? event.message));
  win.addEventListener('unhandledrejection', (event) => reportError(event.reason));

  const query = new URLSearchParams(win.location.search);
  const seedParam = query.get('seed');
  if (seedParam !== null && seedParam !== '' && Number.isFinite(Number(seedParam))) defaultSeed.value = Math.floor(Number(seedParam)) >>> 0;
  const fresh = query.get('fresh') === '1';

  // the engine stays silent until `audio.init()` runs on the first user gesture (see `unlock` below)
  connectAudio(audioEngine);
  // assets v2 (ADR 0037): `?sound=legacy|v2` picks a sound set for this session only (applied with the settings)
  const soundParam = query.get('sound');
  soundOverride.value = soundParam === 'legacy' || soundParam === 'v2' ? soundParam : null;
  loadSettings();
  // assets v2 (ADR 0036): the art set of the settings, before anything is drawn or warmed; `?art=legacy|v2` picks
  // one for this session only (screenshots and tools: nothing is saved)
  const artParam = query.get('art');
  artOverride.value = artParam === 'legacy' || artParam === 'v2' ? artParam : null;
  setArtSet(artSetInUse.peek());
  // `?tutorial=off|on`: tours and hints for this session only (ADR 0035)
  readTutorialParam(query);

  // `?safe=top,right,bottom,left`: safe-area insets in CSS px instead of the device's (a notch on a desktop browser)
  const safeParam = (query.get('safe') ?? '').split(',').map(Number);
  const safeArea = safeParam.length === 4 && safeParam.every((v) => Number.isFinite(v) && v >= 0) ? { top: safeParam[0]!, right: safeParam[1]!, bottom: safeParam[2]!, left: safeParam[3]! } : null;

  const stage = createStage({ parent, onError: (error) => reportError(error), safeArea });
  // phones and tablets: the rotate-your-device layer and the fullscreen toggle, outside the game rect (mobile.ts)
  const mobile = installMobileShell({ stage, parent, onError: reportError });

  // The pixel-art skin (src/ui/art): frames, bar strips and cursors as CSS variables. theme.css switches to them
  // under `:root[data-skin]`; if generating it fails the flat fallback look stays and the game still runs.
  try {
    installSkin(doc.documentElement);
    doc.documentElement.dataset.skin = '1';
  } catch (error) {
    reportError(error);
  }

  // --- saved game ---------------------------------------------------------------------------------------------
  const storage = defaultStorage();
  const saves = createGameSave(storage);
  // permadeath (ADR 0028): a fallen hunt is buried — tombstone + Graveyard entry written, then its save erased — and
  // no tab ever saves a buried hunt again (graveyard.ts)
  const graves = createGraveyard(storage);
  graveyard.value = graves.load();
  const guard = createPermadeathGuard({ graves, storage, today: () => localDate() });
  const bury = (s: GameState): boolean => guard.bury(s);
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const saveNow = (): boolean => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const current = gameStore.get();
    if (bury(current) || !guard.maySave(current)) return false;
    return current.hero ? saves.save(current) : false;
  };

  const debug = installDebug(win, { stage, save: saveNow, clearSave: () => saves.clear(), mobile });

  if (!fresh) {
    // a tombstone in the slot (a buried permadeath hunt, ADR 0028) is no save: nothing to load, nothing to quarantine
    const loaded = readSaveSlot(storage).kind === 'tombstone' ? ({ ok: false, reason: 'empty', message: 'a buried hunt' } as const) : saves.load();
    // a permadeath hunt buried in another tab (or session) is never resumed
    if (loaded.ok && guard.maySave(loaded.data)) gameStore.set(loaded.data);
    else if (loaded.ok) console.warn('[save] not loaded: that permadeath hunt is buried');
    else if (loaded.reason !== 'empty') console.warn(`[save] not loaded (${loaded.reason}): ${loaded.message}`);
  }
  bury(gameStore.get());
  gameStore.subscribe((next) => {
    // at once, not debounced: a reload or a killed tab right after the death must not find the hunt still saved
    bury(next);
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, AUTOSAVE_DELAY_MS);
  });
  // another tab buried a hunt (or wrote the Graveyard): show it, and leave a living copy of a buried hunt
  win.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== GRAVEYARD_KEY && event.key !== GAME_SAVE_KEY) return;
    graveyard.value = graves.load();
    if (guard.buriedElsewhere(gameStore.get())) game.forgetHunt();
  });
  // saved when the page is hidden or left, silent while hidden, and audio unlocked by the first accepted gesture
  // (lifecycle.ts; a locked phone often never fires `pagehide`)
  installLifecycle({ win, doc, save: saveNow, audio });

  // --- first screen -------------------------------------------------------------------------------------------
  probeSim();
  if (query.get('new') === '1') {
    const origin = query.get('origin') ?? '';
    const name = query.get('name');
    game.newGame({ ...(name ? { name } : {}), ...(isOriginId(origin) ? { origin } : {}) });
  }
  // `?dungeon=<id>[&room=<type|any>[&choice=<id>]]`: walk a (new or saved) game straight into a dungeon, its first
  // room of that type and one choice of its prompt (`choice=fight` starts the fight) — for screenshots and tools
  const dungeonParam = query.get('dungeon') ?? '';
  if (isDungeonId(dungeonParam) && gameStore.get().hero && !gameStore.get().run) {
    try {
      game.enterDungeon(dungeonParam);
      const roomParam = query.get('room');
      const nodes = gameStore.get().run?.map.nodes.filter((n) => n.row === 0) ?? [];
      const node = roomParam ? (nodes.find((n) => n.type === roomParam) ?? nodes[0]) : undefined;
      if (node) {
        game.moveTo(node.id);
        const choice = query.get('choice');
        if (choice && gameStore.get().run?.room?.prompt?.choices.some((c) => c.id === choice && c.enabled)) game.resolveRoom(choice);
      }
    } catch (error) {
      reportError(error);
    }
  }
  const linked = parseRoute(win.location.hash);
  if (linked) {
    // a deep link into the game resumes the saved flow first, then opens the screen if the flow allows it
    if (linked.screen !== 'title' && gameStore.get().hero && phase.peek() === 'title') game.continueGame();
    navigate(linked.screen, linked.params);
  }

  // `?tour=<id>[&step=N]`: open a tour at a step (screenshots of its cards; the tutorial must be on to show it)
  const tourParam = query.get('tour');
  if (isTourId(tourParam)) startTour(tourParam, { step: Math.max(0, Math.floor(Number(query.get('step') ?? 0)) || 0) });

  // --- reactions ----------------------------------------------------------------------------------------------
  onLoadingError(reportError);
  const loadingScene = new LoadingScene();
  let sceneKey: ScreenId | 'loading' | null = null;
  effect(() => {
    const current = route.value;
    hideTooltip();
    if (loadingActive.value) {
      // the art of what comes next is being made: the loading scene has the stage, the screen's scene waits
      if (sceneKey !== 'loading') {
        sceneKey = 'loading';
        stage.setScene(loadingScene);
      }
    } else {
      // reads `phase.value` too: the scene under a side screen follows the flow when it moves on
      const next = pickScene(current.screen, PHASE_SCREEN[phase.value], sceneKey === 'loading' ? null : sceneKey);
      if (next) {
        sceneKey = next.key;
        stage.setScene(next.scene);
      }
    }
    const hash = formatRoute(current);
    if (win.location.hash !== hash) win.history.replaceState(null, '', hash);
    stage.overlay.dataset.screen = current.screen;
  });
  win.addEventListener('hashchange', () => {
    // a refused / corrected / unknown hash is replaced by the hash of the screen actually shown
    const shown = applyHash(win.location.hash);
    if (win.location.hash !== shown) win.history.replaceState(null, '', shown);
  });
  // The procedural art is made ahead of use behind the loading screen (loading.ts, warm.ts): once at boot, and
  // whenever the hero stands in a dungeon level whose stones and creatures have not been made this session
  // (entering a dungeon, descending to another boss, resuming or loading a save inside one).
  const boot = bootJob();
  let bootLoading: Promise<void> = boot ? runLoading(boot) : Promise.resolve();
  // assets v2: the creatures of the room the hero is in are decoded while its prompt is read (warm.ts)
  effect(() => {
    void run.value;
    void artSetInUse.value;
    stageRoomArt(gameStore.get());
  });
  let dungeonLevel = '';
  effect(() => {
    const r = run.value;
    const level = r ? `${r.id}|${r.dungeon}|${r.depth}` : '';
    if (level === dungeonLevel) return;
    dungeonLevel = level;
    const job = dungeonJob(gameStore.get());
    if (!job) return;
    const done = runLoading(job);
    if (!debug.ready) bootLoading = done;
  });

  // assets v2: switching the art set in the settings takes effect at once — the caches of the other set are
  // dropped and, inside a dungeon, its level is warmed again behind the loading screen (warm.ts `artSetJob`)
  // (the set in use: the player's setting, or the session's `?art=` override until the player picks one)
  let artSeen = artSetInUse.peek();
  effect(() => {
    const inUse = artSetInUse.value;
    if (inUse === artSeen) return;
    artSeen = inUse;
    const job = artSetJob(inUse, gameStore.get());
    if (job) void runLoading(job);
  });

  // music, battle intensity, exploration cues and the error sound: the audio director, and only it (sound.ts)
  attachSound();
  effect(() => {
    doc.documentElement.dataset.gore = settings.value.gore;
  });

  // actions, rebinding, the gamepad and its focus navigation (ADR 0033)
  installInput(win);
  win.addEventListener('keydown', (event) => {
    // back (Escape) closes a side screen, unless a modal is open (it handles back itself)
    if (isAction(event, 'back') && !doc.querySelector('.ds-modal')) back();
    // sheet (I): the hunter's equipment (the character sheet's Equipment tab) from any screen of a game; again closes it.
    // (C in the village and E in the dungeon HUDs are the UI's own keys for the same sheet.)
    const target = event.target as HTMLElement | null;
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    if (!typing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat && !event.defaultPrevented && isAction(event, 'sheet') && !doc.querySelector('.ds-modal') && !loadingActive.peek()) {
      if (route.peek().screen === 'character') back();
      else if (gameStore.get().hero) navigate('character', { tab: 'equipment' });
    }
    // menu (the pad's Start outside a fight): the settings, again closes them
    if (!typing && isAction(event, 'menu') && !event.defaultPrevented && !doc.querySelector('.ds-modal') && !loadingActive.peek()) {
      const screen = route.peek().screen;
      if (screen === 'settings') back();
      else if (screen !== 'battle') navigate('settings');
    }
  });

  // --- go -----------------------------------------------------------------------------------------------------
  render(h(App, null), stage.overlay);
  stage.start();
  await loadFonts(doc).catch((error: unknown) => reportError(error));
  // ready = the first screen can be played: the boot warm-up (and the dungeon's, when the save resumes in one) is done
  for (let waited: Promise<void> | null = null; waited !== bootLoading; ) {
    waited = bootLoading;
    await waited;
  }
  // `?loading=<0..100>`: keep the loading screen up at that much, for looking at it (screenshots)
  const hold = query.get('loading');
  if (hold !== null && hold !== '' && Number.isFinite(Number(hold))) {
    const done = Math.max(0, Math.min(100, Math.round(Number(hold))));
    loading.value = { title: 'Descending into the Ossuary', flavour: LOADING_FLAVOUR[done % LOADING_FLAVOUR.length]!, label: 'Waking the ghoul', done, total: 100 };
  }
  await new Promise<void>((resolve) => win.requestAnimationFrame(() => resolve()));
  debug.ready = true;
  doc.documentElement.dataset.ready = 'true';
  return { stage, debug };
}
