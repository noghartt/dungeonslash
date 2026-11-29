/** ui/equipment — the Equipment tab (gothic paper doll, body state, enchants, boons, stat summary). */
export { EquipmentTab } from './equipment-tab';
export { equipmentModel, handReason, neighbourSlot, slotView, DOLL_BOXES } from './model';
export type { EquipmentModel, SlotView, SlotState } from './model';
export { equipmentIcon, hasFpIcon } from './icons';
export { useEquipmentHotkey, openEquipment, isEquipmentKey, EQUIPMENT_KEY } from './hotkey';
