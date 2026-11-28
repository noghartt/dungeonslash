/**
 * Which canvas scene runs behind each screen. The title has its real scene built in (scenes/title.ts); the other
 * screens start with placeholder backdrops that their owners replace:
 *
 *   registerScene('battle', () => new BattleScene());     // render/scenes, Phase 3
 *
 * Rules (`pickScene`):
 *  - A FLOW screen (title, village, dungeon_select, level_map, room, battle, aftermath, death, extraction) has a
 *    scene of its own. Its factory is called each time the flow ENTERS that screen; changing only the route
 *    params, or coming back from a side screen, keeps the running scene.
 *  - A SIDE screen (character, stash, shop, tree, settings) shows the scene of the flow screen underneath it (the
 *    battle goes on behind the character sheet; if the flow moves on meanwhile, the scene follows it) unless a
 *    scene was registered for the side screen itself; in that case the flow screen's scene is created anew on
 *    return, so scenes whose state must survive should not be covered by a registered side scene.
 */
import type { ScreenId } from '../../data/ids';
import type { Scene } from '../../render/stage';
import { isSideScreen } from '../flow';
import { BackdropScene } from './backdrop';
import type { BackdropMood } from './backdrop';
import { TitleScene } from './title';

export type SceneFactory = () => Scene;

const DEFAULT_MOOD: Record<ScreenId, BackdropMood> = {
  title: 'title',
  village: 'village',
  character: 'village',
  stash: 'village',
  shop: 'village',
  tree: 'village',
  dungeon_select: 'village',
  level_map: 'crypt',
  room: 'crypt',
  battle: 'battle',
  aftermath: 'victory',
  death: 'death',
  extraction: 'victory',
  settings: 'title',
};

const backdrops = new Map<BackdropMood, Scene>();

// the title has real art (art-env); one shared instance so its night goes on across visits
let titleScene: TitleScene | null = null;
const BUILT_IN: Partial<Record<ScreenId, SceneFactory>> = {
  title: () => (titleScene ??= new TitleScene()),
};
const factories = new Map<ScreenId, SceneFactory>(Object.entries(BUILT_IN) as [ScreenId, SceneFactory][]);

/** Use `factory` for `screen` from now on (pass null to go back to the built-in scene / placeholder backdrop). */
export function registerScene(screen: ScreenId, factory: SceneFactory | null): void {
  const fallback = BUILT_IN[screen];
  if (factory) factories.set(screen, factory);
  else if (fallback) factories.set(screen, fallback);
  else factories.delete(screen);
}

/**
 * The scene for a screen. Placeholder backdrops are shared per mood, so moving between screens of the same mood
 * (village → stash → shop) does not restart the scene.
 */
export function sceneForScreen(screen: ScreenId): Scene {
  const factory = factories.get(screen);
  if (factory) return factory();
  const mood = DEFAULT_MOOD[screen];
  let scene = backdrops.get(mood);
  if (!scene) {
    scene = new BackdropScene(mood);
    backdrops.set(mood, scene);
  }
  return scene;
}

/**
 * Decide what the stage should run for `screen`. `activeKey` is the screen whose scene is running now (null =
 * none) and `flowScreen` the screen of the current flow phase. Returns null to keep the running scene, else the
 * new scene with its key.
 */
export function pickScene(screen: ScreenId, flowScreen: ScreenId, activeKey: ScreenId | null): { key: ScreenId; scene: Scene } | null {
  // a side screen without a scene of its own shows the scene of the flow screen underneath it, also when the
  // flow moves on while it is open (a battle ends behind the settings) or nothing runs yet (deep link at boot)
  const wanted = isSideScreen(screen) && !factories.has(screen) ? flowScreen : screen;
  if (activeKey === wanted) return null;
  return { key: wanted, scene: sceneForScreen(wanted) };
}
