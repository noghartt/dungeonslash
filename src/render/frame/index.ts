// The window frame (shell): where the game sits in the window and the ornamental frame + wall around it.
//   layout.ts  pure: scale policy, frame tier, backdrop grid (unit-tested)
//   art.ts     DOM-free: the frame's pixel art per tier (cached)
//   wall.ts    DOM-free: the wall + vignette + candle light behind it, composed with the frame
//   layer.ts   DOM: the canvas behind the stage (src/render/stage.ts owns one)
export { FRAME_BANDS, FRAME_ORNAMENT, FULL_BAND, backdropGrid, computeLayout, frameExtent } from './layout';
export type { BackdropGrid, FrameSpec, StageLayout } from './layout';
export { frameArt } from './art';
export type { FrameArt, FrameLight } from './art';
export { backdropArt } from './wall';
export { createFrameLayer } from './layer';
export type { FrameLayer } from './layer';
