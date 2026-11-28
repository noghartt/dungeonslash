/**
 * Words of the inventory UI: why a move was refused (from the sim's `FailReason`), slot and kind names.
 * Display only: the rules themselves live in sim/inventory and sim/village.
 */
import type { EquipSlot, ItemKind, ProstheticSocket } from '../../data/ids';
import type { FailReason } from '../../sim/types';

const REASONS: Partial<Record<FailReason, string>> = {
  not_implemented: 'Not yet in this world',
  invalid: 'That cannot be done',
  not_found: 'It is gone',
  out_of_bounds: 'It does not fit there',
  overlap: 'Something is in the way',
  filter: 'That will not hold it',
  container_rule: 'Too large to nest in there',
  stash_only: 'Only the Vault may hold it',
  wrong_slot: 'It does not go there',
  requirements: 'Requirements not met',
  two_handed: 'Both hands grip the two-hander',
  hand_unusable: 'That hand is useless',
  slot_blocked: 'The secure pouch stays where it is',
  no_space: 'No room for it',
  stack_full: 'The stack is full',
  not_enough_gold: 'Not enough gold',
  not_in_village: 'The Vault is far above',
  not_in_run: 'The expedition is over',
  in_combat: 'Not while fighting',
  locked: 'Locked',
  blind: 'You cannot see',
  afflicted: 'Your mind refuses',
  unavailable: 'Not here',
};

/** A short sentence for a refused action; the sim's `message` (e.g. "STR 11") is appended. */
export function reasonText(reason: FailReason | string | undefined, message?: string): string {
  const base = (reason && REASONS[reason as FailReason]) || (reason ? String(reason).replace(/_/g, ' ') : 'Refused');
  return message ? `${base}: ${message}` : base;
}

export const SLOT_LABELS: Record<EquipSlot, string> = {
  head: 'Head',
  chest: 'Chest',
  hands: 'Hands',
  legs: 'Legs',
  feet: 'Feet',
  neck: 'Neck',
  medallion: 'Medallion',
  ring1: 'Ring',
  ring2: 'Ring',
  mainHand: 'Main hand',
  offHand: 'Off hand',
  belt: 'Belt',
  backpack: 'Backpack',
  pouch: 'Secure pouch',
};

export const SOCKET_LABELS: Record<ProstheticSocket, string> = {
  armL: 'Left arm',
  armR: 'Right arm',
  legL: 'Left leg',
  legR: 'Right leg',
  eyeL: 'Left eye',
  eyeR: 'Right eye',
};

export const KIND_LABELS: Record<ItemKind, string> = {
  weapon: 'Weapon',
  offhand: 'Off hand',
  armor: 'Armour',
  jewelry: 'Jewellery',
  belt: 'Belt',
  backpack: 'Backpack',
  pouch: 'Pouch',
  container: 'Container',
  consumable: 'Consumable',
  ammo: 'Ammunition',
  oil: 'Oil',
  rune: 'Rune',
  scroll: 'Scroll',
  tome: 'Tome',
  key: 'Key',
  valuable: 'Valuable',
  currency: 'Coin',
  prosthetic: 'Prosthetic',
};
