// Assets v2 (ADR 0036, docs/ASSETS_V2.md): the generated gothic set, loaded from `assets/v2`, behind the player's
// `artSet` setting, with the procedural art as the fallback of every asset the pack does not have.
//
//   types / parse / pack / discover   what exists (JSON), pure
//   store                             the chosen set, decoded images, `artEpoch` / `onArtChange`
//   loader                            fetch + decode (browser only)
//   clips                             actor poses → cels and timings
//   cels                              sheets → billboards, textures, view-model and effect cels (cached)
//   lighting                          the lighting model's numbers and the hooks for later passes
//   scenes                            the full-screen scenes (title, village, map, loading, interiors): stills + loops
//
// The scenes never import this: they talk to the adapters (src/render/scenes/fp), which ask here first.

export * from './cels';
export * from './clips';
export * from './lighting';
export * from './loader';
export * from './pack';
export * from './parse';
export * from './scenes';
export * from './store';
export * from './types';
