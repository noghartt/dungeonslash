/**
 * Combat effects of the first-person fight in world space: hit sparks, element bursts, bolts in flight, rising
 * motes. Each is a pure function of the time since it started; the layer keeps what is playing and adds its
 * points and lights to the stage of a frame.
 *
 * ADAPTER for fp/fx's `playEffect(id, at, t)` (board #19): the battle scene only says WHAT happened WHERE
 * (`EffectLayer.add`); when the fx registry lands, `stage` asks it for the billboards / lights / particles of each
 * playing effect and the stand-ins below go.
 */
import type { DamageType } from '../../../data/ids';
import { PAL } from '../../pixel/palette';
import type { RGB } from '../../pixel/light';
import { hash3 } from '../../pixel/prng';
import type { FpLightEx } from '../../fp/core';
import type { Stage } from '../../fp/scenes/kit';

export type EffectKind = 'hit' | 'burst' | 'bolt' | 'motes' | 'sparks';

export interface EffectSpec {
  kind: EffectKind;
  /** element / damage type: picks the colours */
  element: DamageType | 'heal' | 'steel' | 'blood';
  at: { x: number; y: number; z: number };
  /** bolts fly from here */
  from?: { x: number; y: number; z: number };
  /** fight-clock time it starts */
  t0: number;
  ms?: number;
  heavy?: boolean;
  seed?: number;
}

const COLORS: Record<EffectSpec['element'], { core: number; edge: number; light: RGB }> = {
  slash: { core: PAL.bone[7]!, edge: PAL.steel[6]!, light: [1.15, 1.1, 1.0] },
  pierce: { core: PAL.bone[7]!, edge: PAL.steel[6]!, light: [1.15, 1.1, 1.0] },
  blunt: { core: PAL.bone[6]!, edge: PAL.stone[6]!, light: [1.1, 1.05, 1.0] },
  fire: { core: PAL.gold[7]!, edge: PAL.gold[4]!, light: [1.35, 0.8, 0.4] },
  frost: { core: PAL.teal[7]!, edge: PAL.teal[4]!, light: [0.7, 1.0, 1.3] },
  shock: { core: PAL.steel[8]!, edge: PAL.teal[6]!, light: [0.9, 1.05, 1.35] },
  holy: { core: PAL.gold[7]!, edge: PAL.bone[6]!, light: [1.3, 1.15, 0.8] },
  occult: { core: PAL.violet[7]!, edge: PAL.violet[4]!, light: [1.0, 0.6, 1.3] },
  blight: { core: PAL.sick[6]!, edge: PAL.sick[3]!, light: [0.75, 1.15, 0.5] },
  heal: { core: PAL.sick[6]!, edge: PAL.teal[5]!, light: [0.7, 1.2, 0.8] },
  steel: { core: PAL.steel[8]!, edge: PAL.gold[5]!, light: [1.1, 1.1, 1.2] },
  blood: { core: PAL.blood[6]!, edge: PAL.blood[3]!, light: [1.3, 0.45, 0.4] },
  stress: { core: PAL.violet[6]!, edge: PAL.violet[3]!, light: [0.9, 0.6, 1.2] },
};

const DEFAULT_MS: Record<EffectKind, number> = { hit: 260, burst: 460, bolt: 340, motes: 900, sparks: 320 };

const unit = (seed: number, i: number, k: number): number => (hash3(i, k, seed) % 1000) / 1000;

export class EffectLayer {
  private playing: (EffectSpec & { ms: number; seed: number })[] = [];
  private serial = 1;

  add(e: EffectSpec): void {
    this.playing.push({ ...e, ms: e.ms ?? DEFAULT_MS[e.kind], seed: e.seed ?? this.serial++ * 7919 });
    if (this.playing.length > 48) this.playing.splice(0, this.playing.length - 48);
  }

  clear(): void {
    this.playing = [];
  }

  get count(): number {
    return this.playing.length;
  }

  /** Add what is playing at fight-clock `clock` to the stage; forget what is over. */
  stage(st: Stage, clock: number): void {
    this.playing = this.playing.filter((e) => clock - e.t0 <= e.ms);
    for (const e of this.playing) {
      const t = clock - e.t0;
      if (t < 0) continue;
      const k = t / e.ms;
      const c = COLORS[e.element] ?? COLORS.slash;
      // stepped at 12 fps like every animation here
      const kt = Math.floor(t / 83) * 83;
      const ks = Math.min(1, kt / e.ms);
      switch (e.kind) {
        case 'hit':
        case 'sparks':
        case 'burst': {
          const n = e.kind === 'burst' ? 22 : e.heavy ? 16 : 9;
          const speed = e.kind === 'burst' ? 0.9 : 0.6;
          for (let i = 0; i < n; i++) {
            const a = unit(e.seed, i, 1) * Math.PI * 2;
            const up = unit(e.seed, i, 2) * 1.4 - 0.4;
            const r = speed * (0.4 + 0.6 * unit(e.seed, i, 3)) * ks;
            // the burst opens in the plane facing the camera
            const p = st.shift(e.at.x, e.at.y, Math.cos(a) * r, 0.02);
            const z = e.at.z + Math.sin(a) * r * 0.8 + up * 0.1 - ks * ks * 0.25;
            if (z < 0.01) continue;
            st.points.push({ x: p.x, y: p.y, z, color: i % 3 === 0 ? c.core : c.edge, size: e.kind === 'burst' ? 4 : 3, emissive: true, streak: [(-Math.cos(a) * 0.05 * (p.x - e.at.x)) / (r || 1), 0, -Math.sin(a) * 0.05] });
          }
          const l: FpLightEx = { x: e.at.x, y: e.at.y, z: e.at.z, radius: e.kind === 'burst' ? 3.2 : 2.0, color: c.light, intensity: (e.kind === 'burst' ? 1.5 : 1.1) * (1 - k), falloff: 1.4, shadow: false };
          const toCam = st.shift(l.x, l.y, 0, 0.25);
          st.lights.push({ ...l, x: toCam.x, y: toCam.y });
          break;
        }
        case 'bolt': {
          const from = e.from ?? e.at;
          const x = from.x + (e.at.x - from.x) * k;
          const y = from.y + (e.at.y - from.y) * k;
          const z = from.z + (e.at.z - from.z) * k + Math.sin(k * Math.PI) * 0.08;
          for (let i = 0; i < 10; i++) {
            const back = i * 0.035;
            const jx = (unit(e.seed, i, kt) - 0.5) * 0.05;
            const jz = (unit(e.seed, i + 20, kt) - 0.5) * 0.05;
            const dx = (e.at.x - from.x) * back;
            const dy = (e.at.y - from.y) * back;
            st.points.push({ x: x - dx + jx, y: y - dy, z: z + jz, color: i < 3 ? c.core : c.edge, size: i < 3 ? 6 : 4, emissive: true });
          }
          st.lights.push({ x, y, z, radius: 2.4, color: c.light, intensity: 1.2, falloff: 1.4, shadow: false } as FpLightEx);
          break;
        }
        case 'motes': {
          for (let i = 0; i < 14; i++) {
            const a = unit(e.seed, i, 1) * Math.PI * 2;
            const r = 0.12 + 0.2 * unit(e.seed, i, 2);
            const life = (ks + unit(e.seed, i, 3)) % 1;
            const p = st.shift(e.at.x, e.at.y, Math.cos(a) * r, Math.sin(a) * r * 0.3);
            st.points.push({ x: p.x, y: p.y, z: 0.05 + life * (e.at.z + 0.25), color: life > 0.6 ? c.core : c.edge, size: 3, emissive: true });
          }
          st.lights.push({ x: e.at.x, y: e.at.y, z: e.at.z * 0.6, radius: 1.8, color: c.light, intensity: 0.9 * Math.sin(Math.PI * k), falloff: 1.4, shadow: false } as FpLightEx);
          break;
        }
        default:
          e.kind satisfies never;
      }
    }
  }
}
