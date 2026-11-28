/**
 * The death scene behind "YOU DIED": the room in pitch darkness, the hero's body crumpled where it fell in a
 * spreading pool, one guttering candle, a red vignette closing in. Slow: the pool grows over seconds, the
 * vignette breathes. Reads the store only.
 */
import { gameStore } from '../../../app/store';
import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import { bayer4 } from '../../pixel/dither';
import { LIGHT } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { createHeroActor, heroLook } from '../../sprites';
import type { ActorSprite } from '../../sprites';
import type { Scene, SceneContext } from '../../stage';
import { roomBackdrop } from './backdrop';

const FRAME_MS = 1000 / 10;
const BL = PAL.blood;

export class DeathScene implements Scene {
  private t = 0;
  private frame: PixelBuffer | null = null;
  private step = -1;
  private hero: ActorSprite | null = null;

  enter(_ctx: SceneContext): void {
    this.t = 0;
    this.frame = null;
    this.step = -1;
    const s = gameStore.get();
    if (s.hero) {
      this.hero = createHeroActor(heroLook(s.hero, { bloodied: 1 }));
      this.hero.play('death');
    }
  }

  exit(): void {
    this.hero = null;
    this.frame = null;
  }

  update(dtMs: number): void {
    this.t += dtMs;
    this.hero?.update(dtMs);
  }

  render(ctx: CanvasRenderingContext2D): void {
    const step = Math.floor(this.t / FRAME_MS);
    if (!this.frame || step !== this.step) {
      this.step = step;
      this.frame = this.compose();
    }
    putBuffer(ctx, this.frame);
  }

  private compose(): PixelBuffer {
    const s = gameStore.get();
    const bd = roomBackdrop({ dungeon: s.run?.dungeon ?? 'ossuary', roomType: 'combat' });
    const f = bd.begin(this.t, 0);
    const floor = bd.floorY;
    const x = 320;
    // the pool spreads for ~6 s
    const grow = Math.min(1, this.t / 6000);
    const pw = Math.round(18 + 46 * grow);
    const ph = Math.round(3 + 6 * grow);
    for (let y = -ph; y <= ph; y++) {
      for (let dx = -pw; dx <= pw; dx++) {
        const d = (dx / pw) ** 2 + (y / ph) ** 2;
        if (d > 1) continue;
        const c = d < 0.25 ? BL[4]! : d < 0.6 ? BL[3]! : d > 0.92 && bayer4(x + dx, floor + y) < 0.5 ? BL[1]! : BL[2]!;
        f.g.set(x + dx - 6, floor + 2 + y, c);
      }
    }
    f.g.set(x - 12, floor, BL[7]!);
    f.g.set(x + 4, floor + 3, BL[6]!);
    if (this.hero) this.hero.draw(f.g, x, floor, { emissive: f.emissive, occlusion: f.occ });
    // one candle left, low, by the body
    f.lights.push({ x: x + 40, y: floor - 12, radius: 70, color: LIGHT.candle, flicker: 0.3, seed: 77, intensity: 0.55 });
    const t = this.t;
    return bd.finish(f, {
      after: (g) => {
        const breathe = 0.5 + 0.5 * Math.sin(t / 1400);
        const reach = 0.62 - 0.1 * Math.min(1, t / 4000) - 0.04 * breathe;
        for (let y = 0; y < g.h; y++) {
          for (let xx = 0; xx < g.w; xx++) {
            const d = Math.hypot((xx - 320) / 320, (y - 200) / 200);
            if (d < reach) continue;
            const k = (d - reach) * 2.4;
            const b = bayer4(xx, y);
            if (k > b + 0.6) g.set(xx, y, PAL.stone[0]!);
            else if (k > b) g.set(xx, y, BL[1]!);
          }
        }
        // the title band: the rose window and the vault sink into black so the letters stand clear
        for (let y = 0; y < 120; y++) {
          const k = y < 80 ? 1 : (120 - y) / 40;
          for (let xx = 0; xx < g.w; xx++) {
            const b = bayer4(xx, y);
            if (k > b + 0.15) g.set(xx, y, PAL.stone[0]!);
            else if (k > b * 0.6) g.set(xx, y, BL[0]!);
          }
        }
        // the candle
        g.vline(x + 40, floor - 10, floor - 2, PAL.bone[5]!);
        const fl = Math.floor(t / 130) % 3;
        g.set(x + 40, floor - 12 - (fl === 1 ? 1 : 0), PAL.gold[5]!);
        g.set(x + 40, floor - 11, PAL.gold[6]!);
      },
    });
  }
}
