/** Display classification of wounds for the body tab (presentation only: rules live in sim/body). */
import type { WoundId } from '../../data/ids';

export type WoundSeverity = 'grave' | 'severe' | 'moderate' | 'minor';

const SEVERITY: Record<WoundId, WoundSeverity> = {
  severed: 'grave',
  sepsis: 'grave',
  eyeLost: 'grave',
  mangled: 'severe',
  infection: 'severe',
  fracture: 'moderate',
  concussion: 'moderate',
  eyeInjured: 'moderate',
  deathsDoorRecovery: 'minor',
};

export const woundSeverity = (id: WoundId): WoundSeverity => SEVERITY[id];
