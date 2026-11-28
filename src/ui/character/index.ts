/** Character screen parts (GDD §11): sheet, body & mind, tactics. Owner: ui-character. */
export { characterTabs } from './character-tab';
export { collectTabs, resolveTab, TAB_ALIASES } from './tabs';
export type { CharacterTabDef, CharacterTabModule } from './tabs';
export { BodyDiagram, partTone } from './body-diagram';
export { StatBreakdown } from './sheet';
export { summarizeRule, describeCondition, describeAction } from './tactics-model';
