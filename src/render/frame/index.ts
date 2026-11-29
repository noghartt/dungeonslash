// The window frame (shell): where the game sits in the window and the ornamental frame + wall around it.
//   layout.ts  pure: scale policy, frame tier, backdrop grid (unit-tested)
//   art.ts     DOM-free: the frame's pixel art per tier (cached)
//   wall.ts    DOM-free: the wall + vignette + candle light behind it, composed with the frame
//   shell-art.ts DOM-free: the rotate-your-device plaque and the fullscreen glyph (phones, ADR 0027)
//   layer.ts   DOM: the canvas behind the stage (src/render/stage.ts owns one)
export { COMPACT_BELOW, FRAME_BANDS, FRAME_ORNAMENT, FULL_BAND, NO_INSETS, ROTATE_BELOW, backdropGrid, computeLayout, cornerTarget, frameExtent, measureViewport, rotateAdvised } from './layout';
export type { BackdropGrid, FrameSpec, Insets, LayoutOptions, StageLayout, ViewportProbe } from './layout';
export { frameArt, plaqueArt } from './art';
export type { FrameArt, FrameLight } from './art';
export { backdropArt, wallAround } from './wall';
export { ROTATE_MIN_COLS, ROTATE_MIN_ROWS, ROTATE_PANEL_H, ROTATE_PANEL_W, ROTATE_PICTURE_H, fullscreenGlyph, rotateArt } from './shell-art';
export type { RotateArt } from './shell-art';
export { createFrameLayer } from './layer';
export type { FrameLayer } from './layer';
