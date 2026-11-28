/**
 * The "Gear" tab of the character screen (collected by ui-character through
 * an eager `import.meta.glob` of `../<area>/character-tab.tsx`): the paper doll and everything carried.
 */
import { InventoryPanel } from './panel';

function GearTab() {
  return (
    <div class="inv-gear-tab" data-testid="character-gear">
      <InventoryPanel bare />
      <div class="inv-gear-tab__help">Drag to equip or swap · R rotates · double click sends it away · right click for more · Shift compares</div>
    </div>
  );
}

export const characterTab = { id: 'gear', label: 'Gear', order: 10, Component: GearTab };
