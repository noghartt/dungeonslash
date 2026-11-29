// What a cathedral creature module provides, and what a painter knows about the frame it draws.

import type { Painter } from './paint';
import type { Clip } from './rig';
import type { ActorPose, Gore } from './state';

export type GibPart = 'head' | 'arm' | 'leg';

export interface Frame {
  pose: ActorPose;
  /** stepped frame of the pose's clip, its length and the impact / release frame */
  frame: number;
  n: number;
  impact: number | undefined;
  /** absolute time for loops (spurts, flames, breathing cloth) */
  tMs: number;
  gore: Gore;
  /** 3 at rank 1 … 0 at rank 4 */
  detail: number;
  rank: number;
  /** boss phase form ('' = base form) */
  form: string;
  seed: number;
  /** hit flash strength of this frame (0..1) */
  flash: number;
}

export interface CreatureDef {
  id: string;
  /** standing height, world units (hat / mitre / halo included) */
  height: number;
  /** design-space box holding every standing pose (x0, y0, x1, y1); dead poses get a wide box automatically */
  box: readonly [number, number, number, number];
  /** casters get a distinct `cast` clip (others reuse a war-cry / gesture) */
  caster: boolean;
  /** body plan the gore uses */
  plan: 'humanoid' | 'beast' | 'saint';
  blood: 'fresh' | 'undead';
  /** dark-furred: the cold moon rim also runs along the top edges (the back, the shoulders) */
  moonRim?: boolean;
  /** has upright scenery (a reliquary) that stays standing when the creature falls */
  upright?: boolean;
  /** boss phase forms ('' first) */
  forms: readonly string[];
  clip(pose: ActorPose, f: Pick<Frame, 'gore' | 'form'>): Clip;
  /** the figure (outlined) */
  paint(p: Painter, f: Frame): void;
  /** unlit / un-outlined layer drawn on top: spurts, drips, glows, sparks */
  over?(p: Painter, f: Frame): void;
  /** floor layer drawn only where the figure isn't: pools, contact shadow */
  under?(p: Painter, f: Frame): void;
  /** a severed part centred on (0, 0) */
  gib(p: Painter, part: GibPart, f: Frame): void;
  /** gib half-size (design units) */
  gibBox: number;
}
