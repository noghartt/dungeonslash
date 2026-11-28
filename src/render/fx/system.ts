import { Signatures } from './signatures';
import type { SignatureId, SignatureOrigin } from './sequence-types';
import type { GoreLevel, StatusId, SpellId } from '../../data/ids';
import { PixelBuffer } from '../pixel/buffer';
import { bayer4 } from '../pixel/dither';
import { textBuffer } from '../pixel/font';
import { ramp, type RampName } from '../pixel/palette';
import { prng } from '../pixel/prng';
import { LIGHT, type Light } from '../pixel/light';
import { splatDecal } from '../pixel/styleframe/gore';
import { swapRamp, outline } from '../pixel/post';
import { Decals, fluidRamp, gibFlight, type Fluid, type Mark, type PartImage, type DecalMasks } from './decals';
import { castPosition, drawCast, drawStatus, elements, type Cast, type Delivery, type Element } from './spells';
import { airLights, fixtures, fog, smoke, type Atmosphere } from './air';

export type Impact = 'slash' | 'pierce' | 'blunt' | 'block' | 'parry' | 'miss' | 'muzzle';
type Grain = 'drop' | 'chip' | 'dust' | 'spark' | 'mist';
interface Particle {
  kind: Grain;
  x: number;
  y: number;
  vx: number;
  vy: number;
  floor: number;
  remaining: number;
  size: number;
  color: number;
  rim: number;
  front: boolean;
  stamp: PixelBuffer;
}
interface Timed {
  age: number;
  life: number;
  x: number;
  y: number;
}
interface Gib extends Timed {
  part: PartImage;
  dir: number;
  fluid: Fluid;
}
interface Scar extends Timed {
  kind: Impact;
  dir: number;
}
interface Caption extends Timed {
  im: PixelBuffer;
  fade: boolean;
}
const grain = (im: PixelBuffer): Particle => ({
  kind: 'dust',
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  floor: 0,
  remaining: 0,
  size: 1,
  color: 0,
  rim: 0,
  front: true,
  stamp: im,
});
const capped = <T>(list: T[], v: T, cap = 32) => {
  if (list.length === cap) list.shift();
  list.push(v);
};
function age<T extends Timed>(list: T[], dt: number) {
  for (let i = list.length - 1; i >= 0; i--) {
    const v = list[i]!;
    if ((v.age += dt) >= v.life) list.splice(i, 1);
  }
}
const dropCache = new Map<string, PixelBuffer>();
function stamp(f: Fluid, size: number) {
  let key = f + size,
    b = dropCache.get(key);
  if (!b) {
    b = new PixelBuffer(size * 2 + 1, size + 1);
    let n = fluidRamp(f),
      k = f === 'undead' ? 2 : 4;
    b.fillEllipse(0, 0, b.w, b.h, ramp(n, k - 1));
    b.hline(1, size, 0, ramp(n, k + 1));
    if (size === 2) {
      b = splatDecal(31, 4, { kind: f === 'undead' ? 'undead' : 'fresh', drops: 3 });
      if (n !== 'blood') swapRamp(b, 'blood', n);
    }
    dropCache.set(key, b);
  }
  return b;
}
export interface FxOptions {
  seed?: number;
  gore?: GoreLevel;
  screenShake?: number;
  floorY?: number;
  capacity?: number;
  decalCap?: number;
  masks?: DecalMasks;
  width?: number;
  height?: number;
}
export class FxSystem {
  readonly decals: Decals;
  readonly floorY: number;
  readonly gore: GoreLevel;
  readonly screenShake: number;
  readonly rng: ReturnType<typeof prng>;
  private readonly signatures = new Signatures();
  spellFx(spellId: SpellId, origin: SignatureOrigin) {
    this.signature(spellId, origin);
  }
  signature(id: SignatureId, origin: SignatureOrigin) {
    this.signatures.start(id, origin, this);
  }
  /** Scene may use dithered coverage while drawing an actor undergoing umbral_step. */
  actorOpacity(rootX: number, feet: number) {
    return this.signatures.opacity(rootX, feet);
  }
  jolt(strength: number) {
    this.trauma = Math.min(1, this.trauma + Math.max(0, strength));
  }
  private particles: Particle[];
  private next = 0;
  private now = 0;
  private carry = 0;
  private trauma = 0;
  private stop = 0;
  private hurt = 0;
  deathsDoor = false;
  private gibs: Gib[] = [];
  private streams: (Timed & { dir: number; f: Fluid })[] = [];
  private casts: Cast[] = [];
  private scars: Scar[] = [];
  private words: Caption[] = [];
  private ghosts: Caption[] = [];
  private jets: (Timed & { fluid: Fluid; sent: number })[] = [];
  private statuses = new Map<string, { id: StatusId; x: number; y: number; h: number }>();
  atmosphere?: Atmosphere;
  constructor(o: FxOptions = {}) {
    this.floorY = o.floorY ?? 270;
    this.gore = o.gore ?? 'full';
    this.screenShake = Math.max(0, Math.min(1, o.screenShake ?? 1));
    this.rng = prng(o.seed ?? 42);
    this.decals = new Decals(Math.max(1, o.decalCap ?? 32), o.masks, o.width ?? 640, o.height ?? 360);
    this.particles = Array.from({ length: Math.max(1, o.capacity ?? 512) }, () => grain(stamp('fresh', 1)));
  }
  get particleCount() {
    let n = 0;
    for (const p of this.particles) if (p.remaining > 0) n++;
    return n;
  }
  get timeScale() {
    return this.stop > 0 ? 0 : 1;
  }
  /** Apply to the victim's rig flash parameter (bone-white dither). */
  get flash() {
    return Math.min(1, this.stop / 40);
  }
  get shake() {
    const a = this.trauma ** 2 * this.screenShake * 7;
    return {
      x: Math.round(a * Math.sin(this.now * 0.173 + 2)),
      y: Math.round(a * 0.65 * Math.sin(this.now * 0.11 + 1)),
    };
  }
  hurtFlash() {
    this.hurt = 270;
  }
  private spawn(kind: Grain, x: number, y: number, angle: number, speed: number, f: Fluid) {
    let p = this.particles[this.next]!;
    this.next = (this.next + 1) % this.particles.length;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed;
    p.front = this.rng.chance(0.75);
    p.floor = this.floorY + this.rng.jitter(6);
    p.remaining = kind === 'mist' ? 240 : kind === 'spark' ? 350 : kind === 'dust' ? 650 : 2200;
    p.size = this.rng.chance(0.26) ? 2 : 1;
    const n = kind === 'chip' ? 'bone' : kind === 'dust' ? 'stone' : kind === 'spark' ? 'gold' : fluidRamp(f);
    p.rim = ramp(n, kind === 'chip' ? 3 : 2);
    p.color = ramp(
      n,
      (kind === 'chip' ? 5 : kind === 'dust' ? 7 : f === 'undead' && kind !== 'spark' ? 3 : 5) + this.rng.int(0, 2),
    );
    p.stamp = stamp(f, p.size);
  }
  spray(x: number, y: number, dir: number, f: Fluid = 'fresh', intensity = 1) {
    if (this.gore === 'full' && f !== 'none' && intensity >= 1)
      capped(this.streams, { x, y, dir, f, age: 0, life: 245 }, 12);
    const count = Math.ceil((this.gore === 'off' ? 5 : this.gore === 'reduced' ? 10 : 20) * intensity);
    for (let i = 0; i < count; i++)
      this.spawn(
        this.gore === 'off' || f === 'none' ? 'dust' : 'drop',
        x + this.rng.jitter(2),
        y + this.rng.jitter(2),
        dir + this.rng.jitter(i % 4 ? 0.27 : 0.75),
        this.rng.range(0.035, 0.23),
        f,
      );
    if (this.gore === 'full' && f !== 'none')
      for (let i = 0; i < 1; i++) this.spawn('mist', x, y, dir + this.rng.jitter(0.6), this.rng.range(0.03, 0.08), f);
  }
  dustBurst(x: number, y: number, dir: number, count = 12) {
    for (let j = 0; j < count; j++)
      this.spawn('dust', x + this.rng.jitter(4), y, dir + this.rng.jitter(0.65), this.rng.range(0.03, 0.13), 'none');
  }
  tick(kind: 'bleed' | 'fire' | 'blight', x: number, y: number, f: Fluid = 'fresh') {
    if (kind === 'bleed') {
      if (this.gore !== 'off' && f !== 'none') this.spawn('drop', x, y, 1.5, 0.035, f);
    } else if (kind === 'blight') this.spawn('mist', x, y, -1.5, 0.018, 'bile');
    else for (let i = 0; i < 3; i++) this.spawn('spark', x + i, y, -1.35 - i * 0.2, 0.04, 'fresh');
  }
  mist(x: number, y: number, dir: number, f: Fluid, intensity = 1) {
    if (this.gore === 'full' && f !== 'none')
      for (let i = 0; i < intensity * 4; i++)
        this.spawn('mist', x, y, dir + this.rng.jitter(0.6), this.rng.range(0.02, 0.08), f);
  }
  boneShatter(x: number, y: number, dir = 0) {
    for (let i = 0; i < 24; i++)
      this.spawn(i % 3 ? 'chip' : 'dust', x, y, dir + this.rng.jitter(2.1), this.rng.range(0.04, 0.18), 'undead');
  }
  fountain(x: number, y: number, f: Fluid = 'fresh') {
    this.spray(x, y, -1.35, f, 2);
    if (this.gore !== 'off' && f !== 'none') capped(this.jets, { x, y, age: 0, life: 560, fluid: f, sent: 0 });
  }
  mark(type: Mark, x: number, y = this.floorY, f: Fluid = 'fresh', dir = 0) {
    this.decals.mark(type, x, y, this.rng.int(1, 99999), f, this.gore, dir);
  }
  /** Launch an ActorSprite.detach() result relative to the actor's feet. */
  detach(part: PartImage, rootX: number, feet: number, dir = 1) {
    this.gib(part, rootX + (part.from?.[0] ?? 0), feet + (part.from?.[1] ?? 0), dir, part.blood ?? 'fresh');
  }
  gib(part: PartImage, x: number, y: number, dir = 1, fluid: Fluid = part.blood ?? 'fresh') {
    if (this.gore !== 'off') capped(this.gibs, { part, x, y, dir, fluid, age: 0, life: 3200 }, 16);
  }
  private flight(v: Gib) {
    return gibFlight(v.age, v.x, v.y, v.dir * 0.105, -0.17, v.dir * 0.011, this.floorY - 4, 0.0009);
  }
  impact(kind: Impact, x: number, y: number, dir = 1, heavy = false) {
    capped(this.scars, { kind, x, y, dir, age: 0, life: kind === 'miss' ? 220 : 185 });
    if (kind === 'miss') return;
    this.stop = heavy ? 96 : 60;
    this.trauma = Math.min(1, this.trauma + (heavy ? 0.88 : 0.22));
    if (kind === 'block' || kind === 'parry' || kind === 'muzzle' || kind === 'blunt')
      for (let i = 0; i < (heavy ? 28 : 13); i++)
        this.spawn(
          kind === 'blunt' ? 'chip' : 'spark',
          x,
          y,
          (dir < 0 ? Math.PI : 0) + this.rng.jitter(2.5),
          this.rng.range(0.04, 0.24),
          'fresh',
        );
  }
  cast(element: Element, mode: Delivery, x: number, y: number, tx: number, ty: number, floor = this.floorY) {
    capped(this.casts, { element, mode, x, y, tx, ty, floor, age: 0, seed: this.rng.int(0, 1023) }, 16);
  }
  summon(x: number, y: number, dying = false) {
    this.cast('occult', 'area', x, y + (dying ? -44 : 22), x, y);
    this.boneShatter(x, y, dying ? -0.8 : -Math.PI / 2);
  }
  corpseExplosion(x: number, y: number, f: Fluid) {
    this.cast('blight', 'area', x, this.floorY, x, y);
    if (this.gore !== 'off')
      for (let i = 0; i < 3; i++) {
        const b = new PixelBuffer(11, 10),
          n = fluidRamp(f);
        b.fillPolygon(
          [
            [2, 2],
            [7, 3],
            [9, 7],
            [6, 6],
            [3, 8],
          ],
          ramp(n, 4),
        );
        b.line(3, 3, 7, 4, ramp('bone', 4));
        b.set(3, 2, ramp('bone', 6));
        outline(b);
        this.gib({ buf: b, pivot: [5, 5] }, x + i * 3, y + i * 2, i % 2 ? -0.8 : 1 + i * 0.17, f);
      }
    this.mark('splat', x, this.floorY, f);
    this.boneShatter(x, y, -Math.PI / 2);
    for (const a of [-2.7, -1.6, -0.4]) this.spray(x, y, a, f);
    this.mark('pool', x, this.floorY, f);
    this.impact('blunt', x, y, 1, true);
  }
  /** Call while positioning the actor, with a stable actor:status key. Pass null on expiry. */
  status(key: string, id: StatusId | null, x = 0, feet = this.floorY, h = 90) {
    if (id) this.statuses.set(key, { id, x, y: feet, h });
    else this.statuses.delete(key);
  }
  caption(text: string, x: number, y: number, ink: RampName = 'bone', crit = false) {
    const im = textBuffer(text.toUpperCase(), ramp(ink, crit ? 7 : 6), {
      scale: crit || /^[-+]?\d/.test(text) ? 2 : 1,
    });
    // Same action often applies damage, bleed and stress at one anchor. Stack older
    // captions away from the newest one instead of drawing two words over each other.
    let ceiling = y - 3;
    for (let i = this.words.length - 1; i >= 0; i--) {
      const w = this.words[i]!;
      if (Math.abs(w.x - x) > (w.im.w + im.w) / 2 + 3) continue;
      const top = w.y - w.age * 0.027;
      if (top + w.im.h > ceiling) w.y -= top + w.im.h - ceiling;
      ceiling = Math.min(ceiling, w.y - w.age * 0.027 - 2);
    }
    capped(this.words, { im, x, y, age: 0, life: 950, fade: true });
  }
  afterimage(im: PixelBuffer, left: number, top: number) {
    capped(this.ghosts, { im: im.clone(), x: left, y: top, age: 0, life: 300, fade: true }, 8);
  }
  update(dtMs: number) {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    this.carry += dtMs;
    while (this.carry >= 10) {
      this.step(10);
      this.carry -= 10;
    }
  }
  private step(dt: number) {
    this.now += dt;
    this.trauma = Math.max(0, this.trauma - dt * 0.0025);
    this.stop = Math.max(0, this.stop - dt);
    this.hurt = Math.max(0, this.hurt - dt);
    this.decals.update(dt);
    age(this.words, dt);
    age(this.ghosts, dt);
    age(this.scars, dt);
    this.signatures.update(this, dt);
    age(this.jets, dt);
    age(this.streams, dt);
    for (const j of this.jets)
      if (j.age >= j.sent * 135 + 100) {
        this.spray(j.x, j.y, -1.48 + Math.sin(j.sent) * 0.12, j.fluid, 0.7 - j.sent * 0.12);
        j.sent++;
      }
    for (let i = this.casts.length - 1; i >= 0; i--) if ((this.casts[i]!.age += dt) >= 1500) this.casts.splice(i, 1);
    for (let i = this.gibs.length - 1; i >= 0; i--) {
      const v = this.gibs[i]!;
      v.age += dt;
      const p = this.flight(v);
      if (v.fluid !== 'none' && p.phase === 'air' && v.age % 70 === 0)
        this.spawn('drop', p.x, p.y, 1, 0.025, v.fluid);
      if (p.phase === 'rest') {
        if (this.gore === 'reduced' && v.age < 2200) continue;
        if (this.gore === 'full') {
          const side = Math.ceil(Math.hypot(v.part.buf.w, v.part.buf.h) * 2) + 2;
          const b = new PixelBuffer(side, side);
          b.blitRotated(v.part.buf, ...v.part.pivot, side / 2, side / 2, p.angle);
          const bounds = b.bounds();
          if (bounds)
            this.decals.stamp(
              p.x + bounds.x + bounds.w / 2 - side / 2,
              p.y + bounds.y + bounds.h / 2 - side / 2,
              b.crop(bounds.x, bounds.y, bounds.w, bounds.h),
            );
        }
        this.gibs.splice(i, 1);
      }
    }
    for (const p of this.particles) {
      if (p.remaining <= 0) continue;
      p.remaining -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= p.kind === 'mist' ? 0.98 : 0.998;
      p.vy += dt * (p.kind === 'mist' ? -0.00003 : p.kind === 'dust' ? 0.00009 : 0.00042);
      if (p.y >= p.floor && p.vy > 0) {
        if (p.kind === 'drop') this.decals.stamp(p.x, p.floor, p.stamp);
        p.remaining = 0;
      }
    }
  }
  private grains(g: PixelBuffer, layer: 'back' | 'front' | 'glow') {
    for (const p of this.particles) {
      if (p.remaining <= 0 || (p.kind === 'spark' ? 'glow' : p.front ? 'front' : 'back') !== layer) continue;
      let x = Math.round(p.x),
        y = Math.round(p.y);
      if (p.kind === 'mist') {
        const k = p.remaining / 240,
          r = 2 + (1 - k) * 4;
        for (let j = -r | 0; j < r; j++)
          for (let i = -r | 0; i < r; i++)
            if ((1 - (i * i + j * j) / (r * r)) * k * 0.65 > bayer4(x + i, y + j)) g.set(x + i, y + j, p.rim);
        continue;
      }
      let tail = p.kind === 'drop' ? 19 : p.kind === 'spark' ? 25 : 8;
      g.line(x - p.vx * tail, y - p.vy * tail, x, y, p.rim);
      if (p.kind === 'drop' && p.size === 2) {
        // Fat arterial chords break into beads as they lose speed. Leave the underside
        // dark and catch only the upper edge; bright uniform lines look like lasers.
        const t = Math.min(34, Math.max(8, (p.remaining - 1780) * 0.08));
        g.line(x - p.vx * t, y + 1 - p.vy * t, x, y + 1, p.rim);
        g.line(x - p.vx * t * 0.65, y - p.vy * t * 0.65, x, y, p.color);
      }
      g.set(x, y, p.color);
      if (p.size === 2) g.set(x - 1, y, p.color);
      if (p.kind === 'chip' && p.size === 2) g.set(x, y - 1, ramp('bone', 7));
    }
  }
  drawBack(g: PixelBuffer) {
    this.decals.draw(g);
    if (this.atmosphere) {
      fog(g, this.atmosphere, this.now);
      smoke(g, this.atmosphere, this.now);
    }
    this.signatures.back(g);
    this.grains(g, 'back');
    for (const v of this.ghosts) g.blitDithered(v.im, v.x, v.y, 0.55 * (1 - v.age / v.life));
  }
  drawFront(g: PixelBuffer) {
    this.grains(g, 'front');
    for (const s of this.streams) {
      const k = s.age / s.life,
        n = fluidRamp(s.f),
        len = 8 + Math.sin(Math.PI * k) * 27,
        dx = Math.cos(s.dir),
        dy = Math.sin(s.dir),
        shade = s.f === 'undead' ? 3 : 5;
      for (let j = 0; j < len; j++) {
        const u = j / len;
        if ((k > 0.58 && u < k - 0.58) || (u > 0.62 && Math.sin(j * 0.7 + k * 8) > 0.48)) continue;
        const x = s.x + dx * j,
          y = s.y + dy * j + u * u * k * 8 + Math.sin(u * 7 + k * 5) * 1.3;
        g.set(x, y + 1, ramp(n, shade - 2));
        g.set(x, y, ramp(n, shade + 1));
        if (u < 0.65 && Math.sin(u * 13 + k * 5) > 0.25) g.set(x, y - 1, ramp(n, shade + 2));
      }
    }
    for (const v of this.gibs) {
      const p = this.flight(v);
      const fade = this.gore === 'reduced' && p.phase === 'rest' ? Math.max(0, (2200 - v.age) / 400) : 1;
      g.blitRotated(
        v.part.buf,
        ...v.part.pivot,
        Math.round(p.x),
        Math.round(p.y),
        p.angle,
        fade < 1 ? { map: (c, x, y) => (bayer4(x, y) < fade ? c : 0) } : {},
      );
    }
  }
  appendLights(out: Light[]) {
    this.signatures.lights(out);
    if (this.atmosphere) airLights(this.atmosphere, out);
    for (const c of this.casts) {
      if (c.age >= 850) continue;
      let p = castPosition(c);
      out.push({
        ...p,
        color: elements[c.element][1],
        radius: c.age < 540 ? 40 : 52,
        intensity: 0.46 * Math.min(1, (850 - c.age) / 310),
      });
    }
    for (const s of this.scars)
      if (s.kind !== 'miss')
        out.push({
          x: s.x,
          y: s.y,
          radius: s.kind === 'muzzle' ? 115 : 66,
          color: LIGHT.muzzle,
          intensity: (1 - s.age / s.life) * 0.9,
        });
  }
  drawGlow(g: PixelBuffer) {
    this.signatures.glow(g);
    if (this.atmosphere) fixtures(g, this.atmosphere, this.now);
    this.grains(g, 'glow');
    for (const c of this.casts) drawCast(g, c);
    for (const v of this.statuses.values())
      if (v.id !== 'bleed' || this.gore !== 'off') drawStatus(g, v.id, v.x, v.y, v.h, this.now);
    for (const s of this.scars) drawImpact(g, s);
    const pulse = Math.max(this.hurt / 270, this.deathsDoor ? 0.38 + 0.2 * Math.cos(this.now * 0.009) : 0);
    const y0 = g.h >= 360 ? 17 : 0,
      y1 = g.h >= 360 ? 289 : g.h - 1;
    if (pulse > 0)
      for (let x = 0; x < g.w; x++) {
        // A corner-weighted lens shadow, not a hard rectangular injury frame.
        const edge = Math.abs((2 * x) / (g.w - 1) - 1),
          depth = 2 + 28 * edge ** 5;
        for (let j = 0; j < depth; j++) {
          const alpha = (1 - j / depth) ** 2 * pulse * (0.4 + 0.6 * edge),
            c = ramp('blood', alpha > 0.45 ? 3 : 2);
          if (bayer4(x, y0 + j) < alpha) g.set(x, y0 + j, c);
          if (bayer4(x, y1 - j) < alpha) g.set(x, y1 - j, c);
        }
      }
    for (const w of this.words) {
      const left = Math.max(0, Math.min(g.w - w.im.w, Math.round(w.x - w.im.w / 2))),
        top = Math.max(y0, Math.min(y1 - w.im.h, Math.round(w.y - w.age * 0.027)));
      g.blitDithered(w.im, left, top, Math.min(1, (w.life - w.age) / 200));
    }
  }
}
function drawImpact(g: PixelBuffer, s: Scar) {
  const { x, y, dir, kind } = s,
    k = s.age / s.life;
  const c = ramp(kind === 'miss' ? 'stone' : 'bone', 7 - k * 2);
  if (kind === 'slash' || kind === 'miss') {
    let px = x - dir * 18,
      py = y - 26;
    for (let j = 1; j <= 18; j++) {
      const a = j / 18;
      let nx = x + (Math.sin(a * 2.3) * 26 - 18) * dir,
        ny = y - 26 + a * 55;
      if (a > k * 0.8) {
        g.line(px, py, nx, ny, c);
        if (a > 0.3 && a < 0.8 && kind !== 'miss') g.line(px - dir, py, nx - dir, ny, ramp('steel', 5));
      }
      px = nx;
      py = ny;
    }
    return;
  }
  if (kind === 'pierce' || kind === 'muzzle') {
    g.fillPolygon(
      [
        [x - dir * 38, y + 5],
        [x + dir * 16, y - 2],
        [x - dir * 13, y + 3],
      ],
      c,
    );
    if (kind === 'pierce') return;
  }
  const arms = kind === 'blunt' ? 9 : 6;
  for (let j = 0; j < arms; j++) {
    let a = (j * Math.PI * 2) / arms + 0.4,
      dx = Math.cos(a),
      dy = Math.sin(a),
      lo = k * 12,
      hi = (j % 2 ? 11 : 19) * (1 - k * 0.5);
    g.line(x + dx * lo, y + dy * lo, x + dx * hi, y + dy * hi, c);
  }
}
