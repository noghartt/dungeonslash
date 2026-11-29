/**
 * The Equipment tab of the character screen (collected by src/ui/screens/character.tsx through
 * `import.meta.glob('../*\/character-tab.tsx')`). Route: `navigate('character', { tab: 'equipment' })`.
 */
import type { CharacterTabDef } from '../character/tabs';
import { EquipmentTab } from './equipment-tab';

export const characterTab: CharacterTabDef = { id: 'equipment', label: 'Equipment', order: 5, Component: EquipmentTab };
