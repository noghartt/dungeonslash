// Catalog group `game`: the frames the GAME draws (ADR 0025) — 640 × 360, the fp renderer at the stage's size with
// the catalog's focal length — composed by the same adapters the room and battle scenes use (src/render/scenes/fp),
// so what is seen here is what is played: a place of each dungeon staged for a light value, creatures on their
// ranks in the battle fan, the hero's hands for what is equipped (fight stance above the deck's line), the hero's
// light in the colour of what is carried, the mind's hold; and the loading screen. The HUD is not in these frames:
// it is the Preact layer over the canvas.

import { LoadingScene } from '../../../../app/scenes/loading';
import { putBuffer } from '../../../pixel/canvas';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import { GAME_H, GAME_W, GameFrame } from '../../../scenes/fp/frame';
import { composeGamePreview, type GamePreview } from '../../../scenes/fp/preview';

let frame: GameFrame | undefined;
let loading: LoadingScene | undefined;

const game = (id: string, label: string, p: GamePreview): GalleryEntry => ({
  id,
  group: 'game',
  w: GAME_W,
  h: GAME_H,
  scale: 2,
  animated: true,
  label,
  draw: (ctx, tMs) => putBuffer(ctx, composeGamePreview(p, tMs, (frame ??= new GameFrame()))),
});

export const fpCatalogEntries: GalleryEntry[] = [
  {
    id: 'loading_screen',
    group: 'game',
    w: GAME_W,
    h: GAME_H,
    scale: 2,
    animated: true,
    label: 'the loading screen (asset warm-up at boot and on entering a dungeon): a candle niche relit by its cellular flame, the bar of blood at 62 %; title / step / flavour are set over it by the UI',
    draw: (ctx, tMs) => putBuffer(ctx, (loading ??= new LoadingScene()).paint(tMs, 0.62)),
  },
  game('fight_ossuary_templar', 'Ossuary fight at light 94: templar (longsword, kite shield, fight stance) vs skeleton soldier, ghoul, skeleton archer, bone rat swarm on ranks 1–4', { dungeon: 'ossuary', roomType: 'combat', origin: 'templar', light: 94, enemies: ['skeleton_soldier', 'ghoul', 'skeleton_archer', 'bone_rat_swarm'] }),
  game('fight_ossuary_elite_gravedigger', 'Ossuary elite room: gravedigger (shovel) vs grave knight and crypt acolyte, the knight striking', { dungeon: 'ossuary', roomType: 'elite', origin: 'gravedigger', light: 80, enemies: ['grave_knight', 'crypt_acolyte'], poses: ['attack', 'cast'] }),
  game('fight_cathedral_hunter', 'Crimson Cathedral fight: hunter (cleaver, pistol) vs blood cultist, flagellant zealot, beast hound, crimson priest', { dungeon: 'crimson_cathedral', roomType: 'combat', origin: 'hunter', light: 70, enemies: ['blood_cultist', 'flagellant_zealot', 'beast_hound', 'crimson_priest'] }),
  game('fight_abbey_occultist', 'Drowned Abbey fight: occultist (dagger, grimoire) vs fishman, drowned monk, eel horror, abyssal priest', { dungeon: 'drowned_abbey', roomType: 'combat', origin: 'occultist', light: 60, enemies: ['fishman', 'drowned_monk', 'eel_horror', 'abyssal_priest'] }),
  game('fight_dark_afflicted', 'the same hall at light 12 with a paranoid hunter at stress 150: the dark and the mind close in (fp/fx/mind), the actor light floor keeps the ranks readable', { dungeon: 'ossuary', roomType: 'combat', origin: 'hunter', light: 12, stress: 150, affliction: 'paranoid', enemies: ['ghoul', 'skeleton_soldier', 'skeleton_archer'] }),
  game('boss_ossuary', 'boss hall: the Bone Warden (size 2, on the axis) before the templar', { dungeon: 'ossuary', roomType: 'boss', origin: 'templar', light: 85, enemies: ['bone_warden'] }),
  game('room_ossuary_treasure', 'exploration, Ossuary treasure vault (chest opened), templar hands at rest', { dungeon: 'ossuary', roomType: 'treasure', origin: 'templar', light: 90, opened: true }),
  game('room_cathedral_shrine', 'exploration, Crimson Cathedral shrine, occultist', { dungeon: 'crimson_cathedral', roomType: 'shrine', origin: 'occultist', light: 75 }),
  game('room_abbey_rest', 'exploration, Drowned Abbey rest camp, gravedigger', { dungeon: 'drowned_abbey', roomType: 'rest', origin: 'gravedigger', light: 55 }),
  game('room_ossuary_deaths_door', "exploration at Death's Door, light 30: the blood rim and the dark", { dungeon: 'ossuary', roomType: 'curio', origin: 'hunter', light: 30, deathsDoor: true, stress: 90 }),
];
