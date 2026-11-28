// Scenes: determinism, palette, and a per-frame cost table (renderer core vs. the full scene with staging, sprites,
// gore, view models and HUD). `FP_SHOTS=<dir>` also writes every scene as a ×2 PNG there (fast visual iteration
// without the browser): FP_SHOTS=/tmp/fp pnpm vitest run src/render/fp/scenes/perf.test.ts

import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { isOnPalette } from '../../pixel/palette';
import { FP_H, FP_W } from '../types';
import { renderFpFrame } from '../core';
import { FP_SCENES, renderScene } from './index';
import { finishFrame } from './kit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SHOTS = env.FP_SHOTS;
const ONLY = env.FP_ONLY;
const SHOT_T = (env.FP_T ?? '0').split(',').map(Number);

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** Minimal RGBA PNG writer (dev screenshots only). */
function png(buf: PixelBuffer, scale: number): Uint8Array {
  const w = buf.w * scale;
  const h = buf.h * scale;
  const raw = new Uint8Array(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    for (let x = 0; x < w; x++) {
      const c = buf.data[Math.floor(y / scale) * buf.w + Math.floor(x / scale)]!;
      const o = row + 1 + x * 4;
      raw[o] = c & 255;
      raw[o + 1] = (c >>> 8) & 255;
      raw[o + 2] = (c >>> 16) & 255;
      raw[o + 3] = 255;
    }
  }
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const offPalette = (buf: PixelBuffer): number => {
  let n = 0;
  for (let i = 0; i < buf.data.length; i++) if (buf.data[i]! >>> 24 !== 255 || !isOnPalette(buf.data[i]!)) n++;
  return n;
};

const scenes = FP_SCENES.filter((s) => !ONLY || ONLY.split(',').some((o) => s.id.includes(o)));

describe('fp scenes', () => {
  if (SHOTS) {
    it('writes screenshots', () => {
      mkdirSync(SHOTS, { recursive: true });
      for (const def of scenes) {
        for (const t of SHOT_T) {
          const frame = renderScene(def, t);
          writeFileSync(`${SHOTS}/${def.id}${SHOT_T.length > 1 ? `_t${t}` : ''}.png`, png(frame, 2));
        }
      }
    });
    return;
  }

  it.each(scenes.map((s) => [s.id, s] as const))('%s is opaque, on-palette and deterministic', { timeout: 30_000 }, (_id, def) => {
    for (const t of [0, 733]) {
      const a = renderScene(def, t);
      expect(offPalette(a)).toBe(0);
      // render something else in between: the shared renderer / sim caches must not leak into the result
      renderScene(scenes[(scenes.indexOf(def) + 1) % scenes.length]!, 250);
      const b = renderScene(def, t);
      let diff = 0;
      for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) diff++;
      expect(diff).toBe(0);
    }
  });

  it('cost per frame (ms, Node): renderer core vs. the full scene', () => {
    const N = 16;
    const out = new PixelBuffer(FP_W, FP_H);
    const rows: string[] = [];
    const now = (): number => performance.now(); // boundaries:allow perf-now
    const f = (v: number): string => (v / N).toFixed(2).padStart(6);
    for (const def of scenes) {
      // warm the caches (textures, sprites at this camera, the sims up to the first measured time)
      for (let i = 0; i < 4; i++) renderScene(def, i * 66, out);
      let stage = 0;
      let core = 0;
      let overlay = 0;
      let light = 0;
      let sprites = 0;
      let lights = 0;
      // time runs forward at 15 fps like the catalog page (sims step incrementally)
      for (let i = 0; i < N; i++) {
        const t = 300 + i * 66;
        const t0 = now();
        const c = def.compose(t);
        const t1 = now();
        const { stats } = renderFpFrame(c.scene, out);
        const t2 = now();
        c.overlay(out);
        finishFrame(out);
        const t3 = now();
        stage += t1 - t0;
        core += t2 - t1;
        overlay += t3 - t2;
        light += stats.msLight;
        sprites = stats.spritesDrawn;
        lights = stats.lightsUsed;
      }
      rows.push(`${def.id.padEnd(28)} ${f(stage)} ${f(core)} ${f(light)} ${f(overlay)} ${f(stage + core + overlay)}   ${String(sprites).padStart(3)} ${String(lights).padStart(3)}`);
    }
    const head = `${'scene'.padEnd(28)} ${'stage'.padStart(6)} ${'core'.padStart(6)} ${'(light'.padStart(6)} ${'hud'.padStart(6)} ${'total'.padStart(6)}   spr lights`;
    console.log(`\nfp scenes, ms per frame at ${FP_W}x${FP_H} (Node, mean of ${N} frames at 15 fps)\n` + `stage = staging (fx sims, flames, fog, sprites); core = renderFpFrame (of which the light pass); hud = view models + HUD + palette clamp\n${head}\n${rows.join('\n')}\n`);
    expect(rows.length).toBe(scenes.length);
  }, 60_000);
});
