// Staging shared by every room backdrop (ART_DIRECTION.md §4.1 "Screen layout and staging").
//
// One room, one framing: exploration and battle use the same 640×360 diorama. These numbers are the style frame's
// (`OSSUARY_LAYOUT`, `HUD_SAFE`, `SLOTS` in src/render/pixel/styleframe/ossuary.ts; a unit test keeps them equal)
// so the battle scene can place actors without knowing which biome it is in.

export const ROOM_W = 640;
export const ROOM_H = 360;

/** Perspective and detail scale of every room (the battle close-up framing, detail scale k = 1.5). */
export const STAGE = {
  /** detail scale of walls, props and light radii */
  k: 1.5,
  /** eye level; floor rows sit at y(z) = horizon + (wallY − horizon) / z */
  horizon: 135,
  /** where the back wall meets the floor */
  wallY: 205,
  /** top of the bone wall / candle ledge (Ossuary) */
  ledgeY: 112,
  /** every combatant's feet */
  floorY: 270,
  /** vanishing point x */
  vpX: 320,
} as const;

/** HUD-safe stage: top strip y 0..top (turn order, light meter), bottom deck y bottom..360 (hero panel, log). */
export const HUD_SAFE = { top: 16, bottom: 290 } as const;

/** Stage slots on the floor line: hero home x, where a melee attacker strikes, enemy ranks 1..4 (80 px apart). */
export const SLOTS = { heroHome: 140, heroStrike: 236, ranks: [332, 412, 492, 572] } as const;

/**
 * Where every room's interactable stands (chest, curio, shrine, campfire, trap, event prop, the peddler's stall,
 * the exit ladder): between ranks 2 and 3, behind the floor line, so a room that turns into a fight (mimic,
 * ambush) keeps its prop behind the actors. The room scene and the battle scene both read it from here.
 */
export const PROP_ANCHOR = { x: 460, y: 258 } as const;

/** Screen y of the floor row at depth z (1 = the wall foot, smaller = nearer). */
export const floorRowY = (z: number): number => STAGE.horizon + (STAGE.wallY - STAGE.horizon) / z;
/** Screen x of world X at depth z. */
export const floorX = (X: number, z: number): number => STAGE.vpX + X / z;
/** Depth z of the floor row at screen y (y > horizon). */
export const floorZ = (y: number): number => (STAGE.wallY - STAGE.horizon) / Math.max(1e-3, y - STAGE.horizon);

/** A point on the stage (feet / base of something standing on the floor). */
export interface StagePoint {
  x: number;
  y: number;
}
