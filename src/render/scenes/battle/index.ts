/**
 * The battle scene and its session (GDD §5, §11; ADR 0004, 0009). Importing this module registers the scene for the
 * `battle` screen; src/ui/screens/battle.tsx imports it, so the registration is in place before the first screen
 * is shown.
 *
 *   battle           the session: signals for the HUD (`view`, `log`, `banner`…) and the player's controls
 *   BattleScene      the canvas side: actors, room, FX, sound
 *   layout / view    pure helpers shared with the HUD (where a plate floats, what a combatant looks like now)
 */
import { registerScene } from '../../../app/scenes';
import { BattleScene } from './scene';

export { BattleScene } from './scene';
export type { BattleDebug, BattlePerf } from './scene';
export { battle, BattleSession } from './session';
export { ESCALATION_WARN_TURNS } from './timeline';
export type { Banner, Escalation, LogLine, RuleFired, Snapshot } from './session';
export { COMPANY_PLATE, STAGE, companyFloatSpot, companyRows, platePosition, slotSpot, slotX, slotY, strikeX } from './layout';
export type { CompanyRow } from './layout';
export { companyOfView, companyRowsOf, effectiveLight, findCombatant, heroOfView, isStaged, onStage, standing, viewOf } from './view';
export type { BattleView, ViewBuff, ViewCombatant, ViewPart, ViewStatus } from './view';
export type { BannerTone } from './timeline';

registerScene('battle', () => new BattleScene());
