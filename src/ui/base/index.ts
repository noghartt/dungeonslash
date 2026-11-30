/** Base components of the DungeonSlash UI. Import from here: `import { Panel, Button } from '../base';` */
export { Panel } from './panel';
export type { PanelProps } from './panel';
export { Button } from './button';
export type { ButtonProps } from './button';
export { Bar } from './bar';
export type { BarProps } from './bar';
export { Tabs } from './tabs';
export type { TabDef, TabsProps } from './tabs';
export { Modal, useModalLayer } from './modal';
export type { ModalProps } from './modal';
export { Tooltip, TooltipLayer, showTooltip, hideTooltip, viewRect, viewPoint, tooltip, touchTip, touchTipOf, tapActs, tipHandlers } from './tooltip';
// --- post-MVP glossary terms (ADR 0034) ---
export { GRACE_MS, LOCK_MS, MAX_TIP_LEVELS, closeTipsFrom, heldLevel, lockTipLevel, nestedTips, openTipLevels, showNestedTip, tipLevelOf, tipLocked } from './tooltip';
export type { NestedTip } from './tooltip';
export { LinkedText, RichText, Term, TermAction, TermTip, TERM_HOVER_MS } from './term';
export type { TermProps } from './term';
export type { TipHandlerOptions, TooltipOptions, TooltipProps, TooltipState } from './tooltip';
export { Icon, useIconsVersion } from './icon';
export { KeyHint, hintSuffix, hintText } from './key-hint';
export type { KeyHintProps } from './key-hint';
export { padGlyph } from './pad-glyph';
export { FocusRing } from './focus-ring';
export type { IconProps } from './icon';
export { placeTip } from './tip-place';
export type { TipPlacement, TipRect } from './tip-place';
export { LONG_PRESS_MS, TOUCH_SLOP, LongPress, claimTip, clickFromTouch, coarsePointer, focusFromTouch, inputKind, isTouch, lastPointerType, noteKey, notePress, pressGesture, recentTouch, suppressReleaseClick, useLongPress } from './touch';
export type { LongPressConfig, PressEnd, PressHandlers } from './touch';
