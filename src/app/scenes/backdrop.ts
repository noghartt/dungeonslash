/**
 * Placeholder backdrops for every screen until the real scenes (render/scenes, Phase 3) replace them: a night sky
 * with a blood moon over gothic silhouettes, or a torch-lit crypt, with drifting fog and embers. Drawn with plain
 * Canvas2D calls and a seeded RNG; static layers are cached in an offscreen canvas on `enter`.
 */
import { createRng } from '../../core/rng';
import type { Rng } from '../../core/rng';
import type { Scene, SceneContext } from '../../render/stage';

export type BackdropMood = 'title' | 'village' | 'crypt' | 'battle' | 'death' | 'victory';

interface Look {
  /** Sky / wall bands from top to bottom. */
  bands: string[];
  silhouette: 'spires' | 'village' | 'arches';
  moon: string | null;
  moonGlow: string;
  far: string;
  near: string;
  fog: string;
  spark: string;
  /** Sparks rise (embers) or fall (ash). */
  rise: boolean;
}

const LOOKS: Record<BackdropMood, Look> = {
  title: { bands: ['#07050c', '#0d0814', '#160a18', '#240c1a', '#3a0f1c', '#571420'], silhouette: 'spires', moon: '#b3231f', moonGlow: '#5a1218', far: '#1a0b16', near: '#050308', fog: '#3a1420', spark: '#e17a2d', rise: true },
  village: { bands: ['#06060d', '#0a0a16', '#10101f', '#191526', '#261a2a', '#35202c'], silhouette: 'village', moon: '#a8261f', moonGlow: '#4a1418', far: '#12101c', near: '#050409', fog: '#2a2233', spark: '#d9a441', rise: true },
  crypt: { bands: ['#040406', '#07070a', '#0b0a0f', '#100e14', '#16131a', '#1c1820'], silhouette: 'arches', moon: null, moonGlow: '#3a2410', far: '#0d0b11', near: '#020203', fog: '#1d1a24', spark: '#8a8294', rise: false },
  battle: { bands: ['#060304', '#0b0507', '#12070a', '#1b090d', '#260b10', '#330d13'], silhouette: 'arches', moon: null, moonGlow: '#5a1810', far: '#12070a', near: '#020102', fog: '#2c0c10', spark: '#e17a2d', rise: true },
  death: { bands: ['#000000', '#030102', '#070203', '#0c0305', '#120407', '#1a0509'], silhouette: 'spires', moon: '#3a0a0e', moonGlow: '#1a0509', far: '#080305', near: '#000000', fog: '#1a0509', spark: '#6f1219', rise: false },
  victory: { bands: ['#08070c', '#0e0c14', '#17121c', '#231a22', '#342428', '#4a3230'], silhouette: 'spires', moon: '#c8a149', moonGlow: '#5a4420', far: '#17111a', near: '#060509', fog: '#3a3038', spark: '#ecdf9c', rise: true },
};

/** 4×4 Bayer matrix for ordered dithering (values 0..15). */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
}

export class BackdropScene implements Scene {
  private readonly look: Look;
  private layer: HTMLCanvasElement | null = null;
  private fogLayer: HTMLCanvasElement | null = null;
  private sparks: Spark[] = [];
  private rng: Rng;
  private t = 0;
  private w = 640;
  private h = 360;

  constructor(
    readonly mood: BackdropMood,
    private readonly seed: number = 7,
  ) {
    this.look = LOOKS[mood];
    this.rng = createRng(`backdrop:${mood}:${seed}`);
  }

  enter(ctx: SceneContext): void {
    this.w = ctx.width;
    this.h = ctx.height;
    this.t = 0;
    this.rng = createRng(`backdrop:${this.mood}:${this.seed}`);
    const doc = ctx.stage.canvas.ownerDocument;
    this.layer = doc.createElement('canvas');
    this.layer.width = this.w;
    this.layer.height = this.h;
    const g = this.layer.getContext('2d');
    if (g) this.paintStatic(g);
    this.fogLayer = doc.createElement('canvas');
    this.fogLayer.width = this.w * 2;
    this.fogLayer.height = 96;
    const fg = this.fogLayer.getContext('2d');
    if (fg) this.paintFog(fg);
    this.sparks = [];
    for (let i = 0; i < 40; i++) this.sparks.push(this.spawn(true));
  }

  exit(): void {
    this.layer = null;
    this.fogLayer = null;
    this.sparks = [];
  }

  update(dtMs: number): void {
    this.t += dtMs;
    const dt = dtMs / 1000;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i] as Spark;
      s.life += dt;
      s.x += (s.vx + Math.sin((this.t / 900 + i) * 1.3) * 4) * dt;
      s.y += s.vy * dt;
      if (s.life > s.max || s.y < -4 || s.y > this.h + 4) this.sparks[i] = this.spawn(false);
    }
  }

  render(g: CanvasRenderingContext2D): void {
    if (!this.layer) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, this.w, this.h);
      return;
    }
    g.drawImage(this.layer, 0, 0);
    if (this.fogLayer) {
      const drift = Math.floor(this.t / 90) % this.w;
      g.drawImage(this.fogLayer, -drift, this.h - 132);
      g.drawImage(this.fogLayer, -((drift * 2) % this.w), this.h - 96);
    }
    g.fillStyle = this.look.spark;
    for (const s of this.sparks) {
      const fade = 1 - s.life / s.max;
      // stepped flicker instead of alpha blending keeps it pixel-crisp
      if (fade < 0.25 && Math.floor(this.t / 60 + s.x) % 2 === 0) continue;
      g.fillRect(Math.round(s.x), Math.round(s.y), 1, 1);
      if (fade > 0.75) g.fillRect(Math.round(s.x), Math.round(s.y) - 1, 1, 1);
    }
  }

  private spawn(anywhere: boolean): Spark {
    const r = this.rng;
    const rise = this.look.rise;
    return {
      x: r.range(0, this.w),
      y: anywhere ? r.range(0, this.h) : rise ? this.h + 2 : -2,
      vx: r.range(-6, 6),
      vy: rise ? r.range(-22, -8) : r.range(6, 16),
      life: 0,
      max: r.range(4, 11),
    };
  }

  private paintStatic(g: CanvasRenderingContext2D): void {
    const { w, h, look } = this;
    const r = createRng(`backdrop-static:${this.mood}:${this.seed}`);
    // dithered vertical gradient
    const bands = look.bands;
    const bandH = h / (bands.length - 1);
    for (let y = 0; y < h; y++) {
      const pos = y / bandH;
      const i = Math.min(bands.length - 2, Math.floor(pos));
      const f = pos - i;
      for (let x = 0; x < w; x += 1) {
        const threshold = ((BAYER[(y & 3) * 4 + (x & 3)] ?? 0) + 0.5) / 16;
        g.fillStyle = (f > threshold ? bands[i + 1] : bands[i]) as string;
        g.fillRect(x, y, 1, 1);
      }
    }
    if (look.silhouette !== 'arches') {
      // stars
      for (let i = 0; i < 90; i++) {
        g.fillStyle = r.chance(0.2) ? '#8a8294' : '#4d4659';
        g.fillRect(r.int(0, w - 1), r.int(0, Math.floor(h * 0.55)), 1, 1);
      }
    }
    if (look.moon) this.paintMoon(g, Math.round(w * 0.82), Math.round(h * 0.24), 34, r);
    if (look.silhouette === 'spires') {
      this.paintSpires(g, r, look.far, h - 70, 26, 90, 22);
      this.paintSpires(g, r, look.near, h - 24, 34, 150);
    } else if (look.silhouette === 'village') {
      this.paintSpires(g, r, look.far, h - 84, 30, 70);
      this.paintVillage(g, r);
    } else {
      this.paintArches(g, r);
    }
  }

  private paintMoon(g: CanvasRenderingContext2D, cx: number, cy: number, radius: number, r: Rng): void {
    const { look } = this;
    // dithered glow rings
    for (let y = -radius * 2; y <= radius * 2; y++) {
      for (let x = -radius * 2; x <= radius * 2; x++) {
        const d = Math.hypot(x, y);
        if (d <= radius || d > radius * 2) continue;
        const strength = 1 - (d - radius) / radius;
        const threshold = ((BAYER[((cy + y) & 3) * 4 + ((cx + x) & 3)] ?? 0) + 0.5) / 16;
        if (strength * 0.55 > threshold) {
          g.fillStyle = look.moonGlow;
          g.fillRect(cx + x, cy + y, 1, 1);
        }
      }
    }
    g.fillStyle = look.moon as string;
    for (let y = -radius; y <= radius; y++) {
      const half = Math.floor(Math.sqrt(radius * radius - y * y));
      g.fillRect(cx - half, cy + y, half * 2 + 1, 1);
    }
    // craters and a shadowed limb
    g.fillStyle = look.moonGlow;
    for (let i = 0; i < 9; i++) {
      const a = r.range(0, Math.PI * 2);
      const d = r.range(0, radius - 7);
      const s = r.int(2, 6);
      g.fillRect(Math.round(cx + Math.cos(a) * d), Math.round(cy + Math.sin(a) * d), s, Math.max(1, s - 2));
    }
    for (let y = -radius; y <= radius; y++) {
      const half = Math.floor(Math.sqrt(radius * radius - y * y));
      for (let x = Math.floor(half * 0.45); x <= half; x++) {
        const threshold = (BAYER[((cy + y) & 3) * 4 + ((cx + x) & 3)] ?? 0) / 16;
        if ((x - half * 0.45) / (half * 0.55 + 1) > threshold) g.fillRect(cx + x, cy + y, 1, 1);
      }
    }
  }

  /** A skyline of towers with pointed roofs, pinnacles and lancet windows. */
  private paintSpires(g: CanvasRenderingContext2D, r: Rng, color: string, baseY: number, minW: number, maxH: number, gap = 4): void {
    const { w, h } = this;
    g.fillStyle = color;
    g.fillRect(0, baseY, w, h - baseY);
    let x = -r.int(0, 20);
    while (x < w) {
      const tw = r.int(minW, minW + 30);
      const th = r.int(Math.floor(maxH * 0.35), maxH);
      const top = baseY - th;
      g.fillRect(x, top, tw, th);
      if (r.chance(0.7)) {
        // pointed roof
        const roofH = r.int(14, 44);
        for (let i = 0; i < roofH; i++) {
          const half = Math.round(((roofH - i) / roofH) * (tw / 2));
          g.fillRect(x + Math.floor(tw / 2) - half, top - i - 1, half * 2, 1);
        }
        g.fillRect(x + Math.floor(tw / 2), top - roofH - 6, 1, 6);
        g.fillRect(x + Math.floor(tw / 2) - 1, top - roofH - 4, 3, 1);
      } else {
        // crenellations with corner pinnacles
        for (let c = 0; c < tw; c += 6) g.fillRect(x + c, top - 3, 3, 3);
        g.fillRect(x, top - 10, 2, 10);
        g.fillRect(x + tw - 2, top - 10, 2, 10);
      }
      x += tw + r.int(-8, gap);
    }
  }

  private paintVillage(g: CanvasRenderingContext2D, r: Rng): void {
    const { w, h, look } = this;
    const baseY = h - 30;
    g.fillStyle = look.near;
    g.fillRect(0, baseY, w, h - baseY);
    let x = -r.int(0, 12);
    while (x < w) {
      const hw = r.int(34, 62);
      const hh = r.int(26, 58);
      const top = baseY - hh;
      g.fillStyle = look.near;
      g.fillRect(x, top, hw, hh);
      const roofH = r.int(12, 26);
      for (let i = 0; i < roofH; i++) {
        const half = Math.round(((roofH - i) / roofH) * (hw / 2 + 3));
        g.fillRect(x + Math.floor(hw / 2) - half, top - i - 1, half * 2, 1);
      }
      if (r.chance(0.5)) g.fillRect(x + r.int(4, hw - 8), top - roofH - 4, 4, roofH);
      // lit windows
      const cols = Math.max(1, Math.floor(hw / 16));
      for (let c = 0; c < cols; c++) {
        if (!r.chance(0.55)) continue;
        const wx = x + 6 + c * 14;
        const wy = top + r.int(6, Math.max(7, hh - 16));
        g.fillStyle = '#86692d';
        g.fillRect(wx, wy, 4, 6);
        g.fillStyle = '#e0bb4c';
        g.fillRect(wx + 1, wy + 1, 2, 4);
        g.fillStyle = look.near;
        g.fillRect(wx, wy + 3, 4, 1);
      }
      x += hw + r.int(-4, 10);
    }
  }

  /** A crypt wall: a row of pointed arches between pillars, with a floor. */
  private paintArches(g: CanvasRenderingContext2D, r: Rng): void {
    const { w, h, look } = this;
    const floorY = h - 64;
    const span = 128;
    for (let x0 = -span / 2; x0 < w; x0 += span) {
      const cx = x0 + span / 2;
      // arch opening, darker than the wall
      g.fillStyle = look.near;
      for (let y = 60; y < floorY; y++) {
        const k = y < 150 ? Math.sqrt(Math.max(0, 1 - ((150 - y) / 90) ** 1.6)) : 1;
        const half = Math.round(44 * k);
        g.fillRect(cx - half, y, half * 2, 1);
      }
      // pillar
      g.fillStyle = look.far;
      g.fillRect(x0 - 9, 40, 18, floorY - 40);
      g.fillStyle = look.bands[5] as string;
      g.fillRect(x0 - 12, 40, 24, 5);
      g.fillRect(x0 - 12, floorY - 6, 24, 6);
      g.fillRect(x0 - 9, 40, 2, floorY - 40);
      // torch glow on every other pillar
      if (Math.round(x0 / span) % 2 === 0) {
        for (let y = -34; y <= 34; y++) {
          for (let x = -34; x <= 34; x++) {
            const d = Math.hypot(x, y);
            if (d > 34) continue;
            const threshold = ((BAYER[((120 + y) & 3) * 4 + ((x0 + x) & 3)] ?? 0) + 0.5) / 16;
            if ((1 - d / 34) * 0.7 > threshold) {
              g.fillStyle = look.moonGlow;
              g.fillRect(x0 + x, 120 + y, 1, 1);
            }
          }
        }
        g.fillStyle = '#e17a2d';
        g.fillRect(x0 - 1, 114, 3, 5);
        g.fillStyle = '#ecdf9c';
        g.fillRect(x0, 116, 1, 3);
        g.fillStyle = look.near;
        g.fillRect(x0 - 1, 119, 3, 8);
      }
    }
    // floor: flagstones in perspective bands
    g.fillStyle = look.far;
    g.fillRect(0, floorY, w, h - floorY);
    g.fillStyle = look.near;
    let rowY = floorY;
    let rowH = 4;
    while (rowY < h) {
      g.fillRect(0, rowY, w, 1);
      const offset = r.int(0, 40);
      for (let x = -offset; x < w; x += rowH * 9) g.fillRect(x, rowY, 1, rowH);
      rowY += rowH;
      rowH += 3;
    }
    // scattered bones
    g.fillStyle = look.spark;
    for (let i = 0; i < 26; i++) {
      const bx = r.int(0, w - 4);
      const by = r.int(floorY + 6, h - 3);
      g.fillRect(bx, by, r.int(2, 4), 1);
    }
  }

  private paintFog(g: CanvasRenderingContext2D): void {
    const w = this.w;
    const r = createRng(`fog:${this.mood}`);
    g.clearRect(0, 0, w * 2, 96);
    g.fillStyle = this.look.fog;
    // blobs drawn twice, one screen apart, so the layer tiles horizontally
    for (let i = 0; i < 16; i++) {
      const cx = r.int(0, w);
      const cy = r.int(20, 80);
      const rx = r.int(40, 120);
      const ry = r.int(5, 14);
      for (let y = -ry; y <= ry; y++) {
        const half = Math.round(rx * Math.sqrt(1 - (y * y) / (ry * ry)));
        for (let x = -half; x <= half; x++) {
          const edge = 1 - Math.hypot(x / (rx + 1), y / (ry + 1));
          const threshold = ((BAYER[((cy + y) & 3) * 4 + ((cx + x) & 3)] ?? 0) + 0.5) / 16;
          if (edge * 0.42 > threshold) {
            g.fillRect((cx + x + w) % w, cy + y, 1, 1);
            g.fillRect(((cx + x + w) % w) + w, cy + y, 1, 1);
          }
        }
      }
    }
  }
}
