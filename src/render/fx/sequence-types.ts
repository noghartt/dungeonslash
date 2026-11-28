import type { SpellId, SkillId } from '../../data/ids';
import type { Fluid, PartImage } from './decals';
export const signatureSkills = [
  'cleave',
  'overhead_smash',
  'rend_limb',
  'skull_bash',
  'impale',
  'gouge_eye',
  'reap',
  'harvest',
  'saw',
  'shoot',
  'point_blank',
  'shield_bash',
  'burn',
  'ember_strike',
  'rime_cut',
  'arc_lash',
  'blood_spray',
  'smite',
  'void_rend',
] as const satisfies readonly SkillId[];
export type SignatureSkill = (typeof signatureSkills)[number];
export type BossBeat = 'phase_change' | 'vicar_transform' | 'boss_death';
export type SignatureId = SpellId | SignatureSkill | BossBeat;
export interface Aim {
  x: number;
  y: number;
  feet: number;
}
export interface SignatureOrigin extends Aim {
  sx: number;
  sy: number;
  dir: 1 | -1;
  targets?: readonly Aim[];
  actorImage?: PartImage;
  /** Current target pose + stage anchor; used only during a brief boss-body flash. */
  subjectPose?: () => { part: PartImage; x: number; feet: number } | undefined;
  fluid?: Fluid;
  /** False on a missed weapon strike: keep the swing, suppress on-body blood/debris. */
  contact?: boolean;
  /** Hero side's first occupied rank, for the bone thrall assembly. */ summonX?: number;
}
export interface Sequence extends SignatureOrigin {
  id: SignatureId;
  age: number;
  duration: number;
  seed: number;
  aims: readonly Aim[];
  fluid: Fluid;
  gory: boolean;
  flashGain: number;
}
export function isSignatureSkill(s: string): s is SignatureSkill {
  return (signatureSkills as readonly string[]).includes(s);
}
export const spellLengths = {
  ember_volley: 1100,
  pyre: 1400,
  rime_shard: 1000,
  grave_chill: 1330,
  storm_litany: 940,
  lux_benedicta: 1240,
  rite_of_mending: 1280,
  consecrate: 1390,
  sanguine_lance: 930,
  hemoplague: 1370,
  blood_pact: 1140,
  whispers_of_the_void: 1380,
  eldritch_gaze: 1400,
  corpse_explosion: 1050,
  bone_thrall: 1360,
  sanctuary: 1400,
  sight_beyond: 1000,
  umbral_step: 960,
} satisfies Record<SpellId, number>;
export const isSpellSignature = (s: SignatureId): s is SpellId => Object.hasOwn(spellLengths, s);
export const signatureDuration = (id: SignatureId): number =>
  isSpellSignature(id)
    ? spellLengths[id]
    : id === 'boss_death'
      ? 1850
      : id === 'vicar_transform'
        ? 1300
        : id === 'phase_change'
          ? 1000
          : id === 'saw'
            ? 820
            : 620;
export function target(s: Sequence, i: number) {
  return s.aims[i % s.aims.length]!;
}
