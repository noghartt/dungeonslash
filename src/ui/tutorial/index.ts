/** The tutorial's UI (ADR 0035): tours as data, the layer that shows them, the text renderer. */
export { TutorialLayer, checkTriggers, anchorRect } from './layer';
export { TOURS } from './tours';
export type { TourCtx, TourDef, TourStep } from './tours';
export { HINTS, dueHint } from './hints';
export type { HintDef } from './hints';
export { TourText, renderTourText, stripTerms } from './text';
export { placeCard } from './place';
