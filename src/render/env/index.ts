// render/env — environments of DungeonSlash (owner: art-env). Everything is generated in code (ADR 0002), lit with
// the toolkit's LightMap (ADR 0009) and palette-clamped. DOM-free except the `draw*` helpers (canvas output).
//
// ROOM BACKDROPS (battle + exploration share one staging: floor line y 270, HUD-safe stage y 16..290)
//
//   const bd = createBackdrop({ dungeon: run.dungeon, roomType: room.type, variant: room.variant, seed: room.seed,
//                               depth: run.depth /*, boss, curio */ });
//   const f = bd.begin(tMs, { light: run.light });          // static layers + banners/cages/censers + wall-foot fog
//   fx.drawBack(f.g);                                       // FX: persistent decals, back particles (render/fx)
//   drawRoomProps(f, propsForRoom(room, run.dungeon), bd.anchors.prop);   // chest / curio / shrine / stall …
//   f.put(heroBuf, hx, hy, HERO_EMISSIVE); f.addHeroLight(lanternX, lanternY);
//   f.put(enemyBuf, ex, ey, ENEMY_EMISSIVE);               // actors: light floor + shafts pass behind them
//   f.lights.push(...fx.lights());                         // impact flashes, spell glow
//   const frame = bd.finish(f, { overlay: (g, lm) => fx.drawGlow(g, lm) });   // fog, light, glow, fg, clamp
//   putBuffer(ctx, frame);
//
//   bd.anchors   hero / heroStrike / ranks[4] / prop / boss / exit   (stage pixels, feet points)
//   bd.fixtures  torches, braziers, candles, censers (moving: f.at(t)), lamps, ghost-fire, drips, fonts — FX emitters
//   bd.floorMask / bd.wallMask   where floor decals / wall splats may land (640×360 bytes)
//   bd.fogSpec   colour and strength of the room's fog (FX may draw its own: begin/finish { fog: false })
//   bd.lights(meter, t), bd.lightMap(meter)   fixture lights gutter with the meter (lightLevel rules, §7)
//
// PROPS      renderProp(spec, t) -> PropSprite { buf, ox, oy, emissive, lights, emitters, hit }; placeProp(f, sprite, at)
//            propsForRoom(room, dungeon, art?) maps the sim's RoomState.detail (+ the prompt's `art` key) to props.
// VILLAGE    renderVillage(t, { hover, camX }) 640×360; villageHit(x, y) -> BuildingId | null; villageLayout()
//            renderInterior(buildingId, t) 320×180 shop vignettes
// LEVEL MAP  drawn by the map scene (src/render/scenes/map, ui-run): one chart, top (entrance) to bottom (boss)
// TITLE      renderTitle(t) / drawTitle(ctx, t); TITLE_LOGO_AREA keeps the logo's corner quiet
//
// ASSETS V2 (ADR 0036): renderTitle, renderVillage / villageLayout / villageHit / gravenholdArt and renderInterior
//            answer with the PAINTED scenes of the pack (assets/v2/scenes, drawn by ./v2) while the player's art set
//            is v2 and they are decoded, else with the procedural art; the `…Legacy` twins are always procedural.

export { createBackdrop, resolveSpec, backdropKey } from './backdrops';
export {
  Backdrop,
  defaultAnchors,
  fixtureLit,
  heroLight,
  type Anchors,
  type BackdropFrame,
  type BackdropSpec,
  type BeginOptions,
  type FinishOptions,
  type Fixture,
  type FixtureKind,
  type ResolvedSpec,
} from './room';
export { HUD_SAFE, PROP_ANCHOR, ROOM_H, ROOM_W, SLOTS, STAGE, floorRowY, floorX, floorZ, type StagePoint } from './stage';
export type { FogSpec } from './draw';
export { ossuaryStyle, type OssuaryStyle } from './ossuary';
export { cathedralStyle, type CathedralStyle } from './cathedral';

export {
  EVENT_ART,
  drawRoomProps,
  normalizeEventArt,
  placeProp,
  propAnimated,
  propsForRoom,
  renderProp,
  roomArtKey,
  type CampfireState,
  type ChestState,
  type ChestStyle,
  type CorpseKind,
  type CurioState,
  type EventArt,
  type PropPlacement,
  type PropSpec,
  type PropSprite,
  type ShrineKind,
  type ShrineState,
  type TrapKind,
  type TrapState,
} from './props';

export { drawVillage, gravenholdArt, renderVillage, renderVillageLegacy, villageHit, villageLayout, villageLayoutLegacy, type GravenholdRect, type VillageBuilding, type VillageOptions } from './village';
export { INTERIOR_H, INTERIOR_W, drawInterior, renderInterior, renderInteriorLegacy } from './interiors';
export { TITLE_LOGO_AREA, drawTitle, renderTitle, renderTitleLegacy } from './title';

import type { RoomState } from '../../sim/types';
import type { PixelBuffer } from '../pixel/buffer';
import { createBackdrop } from './backdrops';
import { drawRoomProps, propsForRoom } from './props';
import type { BackdropFrame, BackdropSpec, BeginOptions, FinishOptions } from './room';

/**
 * One call for a room screen without actors (exploration of a cleared room, event/curio/shop rooms): the backdrop,
 * the room's props in their current state, `compose` for anything else (hero, FX), lit at `light`.
 */
export function renderRoom(
  spec: BackdropSpec,
  room: Pick<RoomState, 'type' | 'detail'> & { prompt?: { art?: string } | null },
  tMs: number,
  opts: BeginOptions & FinishOptions & { compose?: (f: BackdropFrame) => void; art?: string } = {},
): PixelBuffer {
  const bd = createBackdrop(spec);
  return bd.render(tMs, {
    ...opts,
    compose: (f) => {
      drawRoomProps(f, propsForRoom(room, spec.dungeon, opts.art), bd.anchors.prop);
      opts.compose?.(f);
    },
  });
}
