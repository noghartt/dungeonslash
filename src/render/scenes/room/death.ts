/**
 * The death scene behind "YOU DIED", in first person: the hunter lies where they fell. The view has dropped to
 * the flagstones and tilted, the room is in pitch darkness but for one guttering candle, blood creeps across the
 * floor toward the eye and a red vignette closes in. Slow: the pool grows over seconds, the vignette breathes.
 * Reads the store only.
 */
import { settings } from '../../../app/settings';
import { gameStore } from '../../../app/store';
import type { GoreLevel } from '../../../data/ids';
import { bayer4 } from '../../pixel/dither';
import { LIGHT } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { isSolid, type FpCamera, type FpLightEx, type FpMap } from '../../fp/core';
import { GoreWorld } from '../../fp/fx';
import type { Scene, SceneContext } from '../../stage';
import { GAME_H, GAME_W, gameFrame } from '../fp/frame';
import { poolDecal } from '../fp/gore';
import { placeFog, placeOf, stagePlace, type PlaceSpec } from '../fp/place';

const FRAME_MS = 1000 / 10;

/**
 * The hero's own blood on the flags: a pool spreading from under the cheek for ~6 s. The gore setting decides how
 * much of it there is (the scenes' one pool policy, ../fp/gore.ts): none at `off` (the scene is the dark and the
 * candle), a small stain that does not grow at `reduced`.
 */
export function deathPool(map: FpMap, cam: Pick<FpCamera, 'x' | 'y'>, level: GoreLevel): GoreWorld | null {
  if (level === 'off') return null;
  const gore = new GoreWorld({ w: map.w, h: map.h }, (cx, cy) => isSolid(map, cx, cy), map.wallHeight, 91, { setting: level });
  poolDecal(gore, level, 0, { x: cam.x + 0.55, y: cam.y + 0.12, material: 'blood', amount: 1500, durationMs: 6000 });
  if (level === 'full') poolDecal(gore, level, 400, { x: cam.x + 0.9, y: cam.y - 0.2, material: 'blood', amount: 500, durationMs: 4000, jitter: 7 });
  return gore;
}

const BL = PAL.blood;

export class DeathScene implements Scene {
  private t = 0;
  private step = -1;
  private place: PlaceSpec | null = null;
  private gore: GoreWorld | null = null;
  /** the gore setting the pool was made for */
  private pooled: GoreLevel | null = null;

  enter(_ctx: SceneContext): void {
    this.t = 0;
    this.step = -1;
    const s = gameStore.get();
    this.place = s.run || s.hero ? placeOf(s, 'combat') : null;
    this.gore = null;
    this.pooled = null;
  }

  exit(): void {
    this.place = null;
    this.gore = null;
  }

  update(dtMs: number): void {
    this.t += dtMs;
  }

  render(g: CanvasRenderingContext2D): void {
    const frame = gameFrame();
    const step = Math.floor(this.t / FRAME_MS);
    if (step !== this.step) {
      this.step = step;
      this.compose();
    }
    frame.present(g);
  }

  private compose(): void {
    const frame = gameFrame();
    const place = this.place;
    const buf = frame.buf;
    const t = this.t;
    if (place) {
      const level = settings.peek().gore;
      const st = stagePlace(place, 0, t, { goreLevel: level });
      // the eye is a hand's breadth above the flags, the head rolled to one side
      const cam = st.camera;
      st.camera = { ...cam, eye: 0.12, horizon: Math.round(GAME_H * 0.36), angle: cam.angle + 0.16 };
      if (this.pooled !== level) {
        this.pooled = level;
        this.gore = deathPool(st.map, cam, level);
      }
      if (this.gore) st.gore(this.gore.at(Math.min(t, 9000)));
      // one candle left, low, by the body
      const candle: FpLightEx = { x: cam.x + 1.1, y: cam.y + 0.5, z: 0.12, radius: 1.8, color: LIGHT.candle, intensity: 0.9, flicker: 0.3, seed: 77, falloff: 1.5 };
      st.lights.push(candle);
      st.fixture('candle_cluster', cam.x + 1.15, cam.y + 0.55, 0, { seed: 5, index: 0, level: 0.5, noLight: true });
      frame.render(st.scene(placeFog(place)));
    } else buf.clear(PAL.stone[0]!);

    // the dark closes in, breathing; the title band sinks into black so the letters stand clear
    const breathe = 0.5 + 0.5 * Math.sin(t / 1400);
    const reach = 0.62 - 0.1 * Math.min(1, t / 4000) - 0.04 * breathe;
    const d = buf.data;
    for (let y = 0; y < GAME_H; y++) {
      const band = y < 80 ? 1 : y < 120 ? (120 - y) / 40 : 0;
      for (let x = 0; x < GAME_W; x++) {
        const b = bayer4(x, y);
        if (band > 0) {
          if (band > b + 0.15) {
            d[y * GAME_W + x] = PAL.stone[0]!;
            continue;
          }
          if (band > b * 0.6) d[y * GAME_W + x] = BL[0]!;
        }
        const r = Math.hypot((x - GAME_W / 2) / (GAME_W / 2), (y - 200) / 200);
        if (r < reach) continue;
        const k = (r - reach) * 2.4;
        if (k > b + 0.6) d[y * GAME_W + x] = PAL.stone[0]!;
        else if (k > b) d[y * GAME_W + x] = BL[1]!;
      }
    }
    frame.commit();
  }
}
