/**
 * Which canvas scene runs behind each screen. Phase 1 ships placeholder backdrops; later owners replace them:
 *
 *   registerScene('battle', () => new BattleScene());     // render/scenes, Phase 3
 *
 * A factory is called every time the screen is entered, so scenes may keep per-visit state.
 */
import type { ScreenId } from '../../data/ids';
import type { Scene } from '../../render/stage';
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
