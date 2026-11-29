// Dev tool, not a test of behaviour: `MIND_SHOTS=<filter> pnpm test src/render/fp/fx/mind/shots` writes every
// catalog entry of the `mind` group whose id contains <filter> (or all for `1`) to artifacts/mind-shots/<id>.png,
// without a browser. MIND_T sets the time (ms, default 0), MIND_SCALE the upscale (default 2),
// MIND_CROP=x,y,w,h a detail.

import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { PixelBuffer } from '../../../pixel/buffer';
import { MIND_CATALOG } from './entries';

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function png(src: PixelBuffer, scale: number): Buffer {
  const b = { w: src.w * scale, h: src.h * scale, data: new Uint32Array(src.w * scale * src.h * scale) };
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) b.data[y * b.w + x] = src.data[Math.floor(y / scale) * src.w + Math.floor(x / scale)]!;
  const raw = Buffer.alloc((b.w * 4 + 1) * b.h);
  for (let y = 0; y < b.h; y++) {
    raw[y * (b.w * 4 + 1)] = 0;
    for (let x = 0; x < b.w; x++) {
      const c = b.data[y * b.w + x]!;
      const o = y * (b.w * 4 + 1) + 1 + x * 4;
      raw[o] = c & 255;
      raw[o + 1] = (c >>> 8) & 255;
      raw[o + 2] = (c >>> 16) & 255;
      raw[o + 3] = 255;
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(b.w, 0);
  ihdr.writeUInt32BE(b.h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const filter = process.env.MIND_SHOTS;

describe.runIf(!!filter)('mind shots', () => {
  it('writes PNGs', () => {
    const t = Number(process.env.MIND_T ?? 0);
    const scale = Number(process.env.MIND_SCALE ?? 2);
    const dir = 'artifacts/mind-shots';
    mkdirSync(dir, { recursive: true });
    const wanted = filter === '1' ? MIND_CATALOG : MIND_CATALOG.filter((e) => filter!.split(',').some((f) => e.id.includes(f)));
    const crop = process.env.MIND_CROP?.split(',').map(Number);
    for (const e of wanted) {
      let b = e.render(t);
      if (crop) b = b.crop(crop[0]!, crop[1]!, crop[2]!, crop[3]!);
      writeFileSync(`${dir}/${e.id}${t ? `_${t}` : ''}${crop ? '_crop' : ''}.png`, png(b, crop ? scale : e.w > 700 ? 1 : scale));
    }
    expect(wanted.length).toBeGreaterThan(0);
  }, 300_000);
});
