/**
 * Which canvas scene runs behind each screen. Phase 1 ships placeholder backdrops; later owners replace them:
 *
 *   registerScene('battle', () => new BattleScene());     // render/scenes, Phase 3
 *
 * Rules (`pickScene`):
 *  - A FLOW screen (title, village, dungeon_select, level_map, room, battle, aftermath, death, extraction) has a
 *    scene of its own. Its factory is called each time the flow ENTERS that screen; changing only the route
 *    params, or coming back from a side screen, keeps the running scene.
 *  - A SIDE screen (character, stash, shop, tree, settings) keeps the scene that is running (the battle goes on
 *    behind the character sheet) unless a scene was registered for it; in that case the flow screen's scene is
 *    created anew on return, so scenes whose state must survive should not be covered by a registered side scene.
 */
import type { ScreenId } from '../../data/ids';
import type { Scene } from '../../render/stage';
import { isSideScreen } from '../flow';
import { BackdropScene } from './backdrop';
import type { BackdropMood } from './backdrop';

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

const factories = new Map<ScreenId, SceneFactory>();
const backdrops = new Map<BackdropMood, Scene>();

/** Use `factory` for `screen` from now on (pass null to go back to the placeholder backdrop). */
export function registerScene(screen: ScreenId, factory: SceneFactory | null): void {
  if (factory) factories.set(screen, factory);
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
  if (isSideScreen(screen) && !factories.has(screen)) {
    // no scene of its own: keep what runs, or start the flow screen's scene when nothing does (deep link at boot)
    return activeKey === null ? { key: flowScreen, scene: sceneForScreen(flowScreen) } : null;
  }
  if (activeKey === screen) return null;
  return { key: screen, scene: sceneForScreen(screen) };
}
