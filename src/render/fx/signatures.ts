import type { SpellId } from '../../data/ids';
import { PixelBuffer } from '../pixel/buffer';
import { LIGHT, type Light } from '../pixel/light';
import { ramp, shiftColor } from '../pixel/palette';
import { bayer4 } from '../pixel/dither';
import { prng } from '../pixel/prng';
import { elements, spells } from './spells';
import {
  isSignatureSkill,
  isSpellSignature,
  signatureDuration,
  target,
  type Sequence,
  type SignatureId,
  type SignatureOrigin,
} from './sequence-types';
import { liturgyBack, liturgyGlow } from './liturgies';
import { bossBack, bossGlow, weaponBack, weaponGlow } from './weapon-beats';
import { clamp, mix } from './etch';
import type { FxSystem } from './system';
/** Time from the hand/catalyst release, not the beginning of the actor's attack clip. */
export function spellFx(fx: FxSystem, id: SpellId, origin: SignatureOrigin) {
  fx.signature(id, origin);
}
const runeTint = {
  ember_strike: 'fire',
  rime_cut: 'frost',
  arc_lash: 'shock',
  blood_spray: 'bleed',
  smite: 'holy',
  void_rend: 'occult',
} as const;
export class Signatures {
  private active: Sequence[] = [];
  start(id: SignatureId, p: SignatureOrigin, f: FxSystem) {
    const aims = (p.targets?.length ? p.targets : [p]).map(({ x, y, feet }) => ({ x, y, feet }));
    const s: Sequence = {
      ...p,
      id,
      aims,
      fluid: p.fluid ?? 'fresh',
      gory: f.gore !== 'off' && p.contact !== false,
      flashGain: f.screenShake,
      duration: signatureDuration(id),
      age: 0,
      seed: f.rng.int(1, 65535),
    };
    if (this.active.length >= 12) this.active.shift();
    this.active.push(s);
  }
  update(f: FxSystem, dt: number) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const s = this.active[i]!,
        last = s.age / s.duration;
      s.age += dt;
      const u = s.age / s.duration,
        at = (q: number) => last < q && u >= q;
      const { x, y, feet, dir: d } = s,
        angle = d > 0 ? -0.34 : Math.PI + 0.34;
      switch (s.id) {
        case 'ember_volley':
          for (let j = 0; j < 5; j++)
            if (at(0.51 + j * 0.078)) {
              const q = target(s, j);
              scorch(f, q.x, q.feet, 17, j + s.seed);
              f.tick('fire', q.x, q.y);
            }
          break;
        case 'pyre':
          if (at(0.28)) {
            scorch(f, x, feet, 45, s.seed);
            f.jolt(0.38);
          }
          for (let j = 0; j < 8; j++)
            if (at(0.24 + j * 0.082)) f.tick('fire', x + ((j % 3) - 1) * 6, feet - 28 - j * 4);
          break;
        case 'rime_shard':
          if (at(0.55)) floorFracture(f, x, feet, s.seed, true);
          break;
        case 'storm_litany':
          if (at(0.22) || at(0.49)) f.jolt(0.63);
          break;
        case 'sanguine_lance':
          if (at(0.23)) f.tick('bleed', s.sx, s.sy, 'fresh');
          if (at(0.55)) {
            f.mark('streak', x + d * 17, feet, s.fluid, angle);
            f.spray(x, y, angle, s.fluid, 0.7);
          }
          break;
        case 'hemoplague':
          for (let j = 0; j < s.aims.length; j++)
            if (at(0.42 + j * 0.075)) {
              const q = target(s, j);
              f.tick('bleed', q.x, q.y, s.fluid);
            }
          break;
        case 'blood_pact':
          if (at(0.42) || at(0.62)) f.tick('bleed', s.sx, s.sy, 'fresh');
          break;
        case 'corpse_explosion':
          if (at(0.29)) f.corpseExplosion(x, y, s.fluid);
          break;
        case 'overhead_smash':
          if (at(0.36)) {
            floorFracture(f, x, feet, s.seed, false);
            f.jolt(0.7);
          }
          break;
        case 'rend_limb':
        case 'impale':
        case 'harvest':
        case 'blood_spray':
          if (s.contact !== false && at(0.37)) f.spray(x, y, angle, s.fluid, s.id === 'impale' ? 2 : 1);
          break;
        case 'skull_bash':
          if (s.contact !== false && at(0.34)) {
            f.boneShatter(x, y, angle);
            f.jolt(0.5);
          }
          break;
        case 'gouge_eye':
          if (s.contact !== false && at(0.31)) f.tick('bleed', x, y, s.fluid);
          break;
        case 'saw':
          for (let j = 0; j < 4; j++)
            if (s.contact !== false && at(0.2 + j * 0.16))
              f.spray(x, y + (j % 2) * 3, angle + j * 0.18, s.fluid, 0.55);
          break;
        case 'shoot':
          if (s.contact !== false && at(0.36)) {
            for (let j = 0; j < 3; j++) f.tick('fire', x + j * d, y + j);
            f.dustBurst(x, y, angle, 7);
          }
          break;
        case 'point_blank':
          if (at(0.12)) {
            f.jolt(0.84);
            f.dustBurst(s.sx, s.sy, angle, 14);
          }
          if (s.contact !== false && at(0.31)) {
            for (let j = -1; j < 2; j++) f.spray(x + d * 8, y + j * 5, angle + j * 0.32, s.fluid, 0.72);
            f.mark('splat', x + d * 27, feet, s.fluid, angle);
          }
          break;
        case 'burn':
          if (s.contact !== false && (at(0.42) || at(0.57) || at(0.69))) f.tick('fire', x, y);
          break;
        case 'ember_strike':
          if (s.contact !== false && at(0.43)) for (let j = 0; j < 5; j++) f.tick('fire', x + d * j * 3, y - 3 * j);
          break;
        case 'phase_change':
        case 'vicar_transform':
          if (at(0.18)) {
            f.jolt(0.78);
            if (s.id === 'vicar_transform') for (let j = 0; j < 4; j++) f.spray(x, y, j * 1.57 - 0.7, s.fluid);
          }
          break;
        case 'boss_death':
          for (let j = 0; j < 3; j++) if (at(0.15 + j * 0.2)) f.jolt(0.84 - j * 0.17);
          if (at(0.28)) for (let j = 0; j < 5; j++) f.spray(x + (j - 2) * 4, y, -2.8 + j * 0.63, s.fluid, 1.25);
          if (at(0.58)) {
            f.dustBurst(x - 12, feet - 4, -2.6, 30);
            f.dustBurst(x + 12, feet - 4, -0.6, 30);
            f.mark('splat', x, feet, s.fluid);
          }
          if (at(0.67)) f.mark('pool', x, feet, s.fluid);
          break;
      }
      if (u >= 1) this.active.splice(i, 1);
    }
  }
  opacity(x: number, feet: number) {
    let a = 1;
    for (const s of this.active)
      if (s.id === 'umbral_step' && Math.abs(s.x - x) < 24 && Math.abs(s.feet - feet) < 8)
        a = Math.min(a, 1 - Math.sin((Math.PI * s.age) / s.duration) ** 0.7 * 0.94);
    return a;
  }
  lights(out: Light[]) {
    for (const s of this.active) {
      const u = s.age / s.duration,
        id = s.id,
        env = Math.sin(Math.PI * u),
        elem = isSpellSignature(id)
          ? spells[id][0]
          : Object.hasOwn(runeTint, id)
            ? runeTint[id as keyof typeof runeTint]
            : undefined;
      if (u < 0.26 && elem)
        out.push({ x: s.sx, y: s.sy, color: elements[elem][1], radius: 35, intensity: env * 0.85 });
      if (id === 'pyre' || id === 'sight_beyond') {
        out.push({
          x: s.x,
          y: s.y - 24,
          radius: id === 'pyre' ? 370 : 490,
          color: id === 'pyre' ? [0.93, 0.91, 0.87] : LIGHT.moon,
          intensity: env * (id === 'pyre' ? 0.46 : 0.76),
          falloff: 1.15,
        });
        if (id === 'pyre')
          out.push({ x: s.x, y: s.feet - 32, color: LIGHT.torch, radius: 70, intensity: 0.64 * env });
        continue;
      }
      if (id === 'storm_litany') {
        if ((u > 0.2 && u < 0.28) || (u > 0.47 && u < 0.53))
          out.push({ x: s.x, y: 100, radius: 475, intensity: 1.08, color: [1.08, 1.12, 1.2], falloff: 1 });
        continue;
      }
      if (id === 'shoot' || id === 'point_blank') {
        if (u < 0.47)
          out.push({
            x: s.sx,
            y: s.sy,
            radius: id === 'point_blank' ? 114 : 75,
            color: LIGHT.muzzle,
            intensity: (1 - u / 0.47) * 0.87,
          });
        continue;
      }
      if (elem) {
        const k = clamp((u - 0.13) / 0.42),
          q = target(s, 0);
        out.push({
          x: mix(s.sx, q.x, k),
          y: mix(s.sy, q.y, k),
          color: elements[elem][1],
          radius: id === 'lux_benedicta' ? 144 : 52,
          intensity: env * 0.46,
        });
      } else if (id === 'vicar_transform' || id === 'boss_death' || id === 'phase_change')
        out.push({
          x: s.x,
          y: s.feet + 3,
          color: [0.94, 0.9, 0.97],
          squash: 0.22,
          radius: 98,
          intensity: env * 0.29,
        });
    }
  }
  back(g: PixelBuffer) {
    for (const s of this.active) {
      if (isSpellSignature(s.id)) liturgyBack(g, s.id, s);
      else if (isSignatureSkill(s.id)) weaponBack(g, s.id, s);
      else {
        bossVignette(g, s);
        bossBack(g, s.id, s);
      }
    }
  }
  glow(g: PixelBuffer) {
    let dark = 0,
      flash = 0;
    for (const s of this.active) {
      const u = s.age / s.duration;
      if (s.id === 'eldritch_gaze') dark = Math.max(dark, Math.sin(Math.PI * u));
      // A single short exposure, not a strobe. Shake-off also disables the flash.
      if (s.id === 'storm_litany' && u >= 0.215 && u < 0.255) flash = Math.max(flash, s.flashGain);
    }
    if (dark > 0.01 || flash) veil(g, dark, flash);
    for (const s of this.active) {
      if (isSpellSignature(s.id)) liturgyGlow(g, s.id, s);
      else if (isSignatureSkill(s.id)) weaponGlow(g, s.id, s);
      else {
        bossGlow(g, s.id, s);
        const u = s.age / s.duration;
        if (s.id === 'boss_death' && u > 0.7 && u < 0.79 && s.subjectPose) {
          const pose = s.subjectPose();
          if (pose)
            g.blitDithered(
              pose.part.buf,
              pose.x - pose.part.pivot[0],
              pose.feet - pose.part.pivot[1],
              Math.sin((Math.PI * (u - 0.7)) / 0.09) * 0.77 * s.flashGain,
              { map: () => ramp('bone', 7) },
            );
        }
      }
    }
  }
}
const dim = new Map<number, number>();
/** Radial falloff on the ROOM only, in the pre-actor pass: absolutely no colour wash on
 * animated boss faces or their occlusion masks. Also leaves an intact pool at the subject. */
function bossVignette(g: PixelBuffer, s: Sequence) {
  const power = Math.sin((Math.PI * s.age) / s.duration) * 0.77,
    xx = s.x,
    yy = s.y;
  for (let y = 16; y < Math.min(290, g.h); y++)
    for (let x = 0; x < g.w; x++) {
      const q = ((x - xx) / 220) ** 2 + ((y - yy) / 140) ** 2,
        attenuation = power * clamp(q - 0.12);
      if (bayer4(x, y) > attenuation) continue;
      const i = y * g.w + x,
        c = g.data[i]!;
      if (!c) continue;
      let d = dim.get(c);
      if (d === undefined) {
        d = shiftColor(c, -2);
        dim.set(c, d);
      }
      g.data[i] = d;
    }
}
function veil(g: PixelBuffer, dark: number, flash: number) {
  for (let y = 16; y < Math.min(290, g.h); y++)
    for (let x = 0; x < g.w; x++) {
      let i = y * g.w + x,
        threshold = bayer4(x, y);
      if (flash) {
        const c = g.data[i]!;
        if (c === 0) continue;
        // Print the room in pale silver, retaining the eye sockets and capital shadows.
        // A uniform full-frame stipple over the actors reads as television static.
        const v = c & 255,
          step = Math.min(8, Math.round(2 + Math.sqrt(v / 255) * 7));
        g.data[i] = flash >= 0.5 ? ramp('steel', step) : shiftColor(c, 1);
        continue;
      }
      if (threshold >= dark * 0.78) continue;
      const c = g.data[i]!;
      let d = dim.get(c);
      if (d === undefined) {
        d = shiftColor(c, -2);
        dim.set(c, d);
      }
      g.data[i] = d;
    }
}
function scorch(f: FxSystem, x: number, y: number, w: number, seed: number) {
  const b = new PixelBuffer(w, 9),
    r = prng(seed);
  for (let j = 0; j < 19; j++) {
    const u = r.int(1, w - 2),
      v = r.int(2, 6);
    b.hline(Math.max(0, u - r.int(2, 6)), u, v, ramp('rust', r.int(0, 2)));
    if (j % 4 === 0) b.set(u, v - 1, ramp('gold', 3));
  }
  f.decals.stamp(x, y, b);
}
function floorFracture(f: FxSystem, x: number, y: number, seed: number, ice: boolean) {
  const b = new PixelBuffer(75, 23),
    r = prng(seed);
  for (const side of [-1, 1]) {
    let px = 37,
      py = 11;
    for (let j = 0; j < 6; j++) {
      const xx = px + side * r.int(3, 7),
        yy = py + r.int(-3, 3);
      b.line(px, py + 1, xx, yy + 1, ramp(ice ? 'teal' : 'stone', ice ? 5 : 6));
      b.line(px, py, xx, yy, ramp(ice ? 'teal' : 'stone', ice ? 3 : 0));
      if (j % 2 === 0) b.line(xx, yy, xx - side * 3, yy + 4, ramp(ice ? 'teal' : 'stone', ice ? 5 : 1));
      px = xx;
      py = yy;
    }
  }
  f.decals.stamp(x, y, b);
}
