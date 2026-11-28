/**
 * The character screen's own tabs (collected by src/ui/screens/character.tsx through
 * `import.meta.glob('../*\/character-tab.tsx')`, like `ui-inventory`'s Gear tab).
 */
import type { CharacterTabDef } from './tabs';
import { BodyTab } from './body-tab';
import { SheetTab } from './sheet';
import { TacticsTab } from './tactics-tab';

export const characterTabs: CharacterTabDef[] = [
  { id: 'sheet', label: 'Sheet', order: 0, Component: SheetTab },
  { id: 'body', label: 'Body & mind', order: 20, Component: BodyTab },
  { id: 'tactics', label: 'Tactics', order: 30, Component: TacticsTab },
];
