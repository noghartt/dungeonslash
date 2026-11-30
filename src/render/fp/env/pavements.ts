// Inlaid ceremonial paths and mechanical floor fittings, built over the local flagstone rather than a black void.
import type { RoomType } from '../../../data/ids';
import type { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import type { FpTexture } from '../types';
export function aisle(t: FpTexture, room: RoomType): FpTexture {
  const still = pave(t.buf, room);
  const out: FpTexture = { id: `${t.id}:${room}:aisle`, buf: still };
  // assets v2 (ADR 0036): an animated floor (water) keeps moving under what the room lays on it — the same
  // pavement is drawn on every frame
  if (t.frames && t.frames.length > 1 && t.frames.every((f) => f.buf.w === t.buf.w && f.buf.h === t.buf.h)) {
    out.frames = [{ buf: still }, ...t.frames.slice(1).map((f) => ({ buf: pave(f.buf, room) }))];
    if (t.fps !== undefined) out.fps = t.fps;
  }
  return out;
}

/** The room's pavement drawn on a copy of a floor tile. */
function pave(src: PixelBuffer, room: RoomType): PixelBuffer {
  const buf = src.clone(),
    s = PAL.stone,
    r = PAL.rust,
    g = PAL.gold;
  if (room === 'trap') {
    buf.fillRect(6, 9, 52, 46, s[1]!);
    buf.fillRect(8, 11, 48, 42, (x, y) => ((x + y) % 15 === 0 ? s[6] : s[4])!);
    for (const x of [11, 51])
      for (const y of [14, 48]) {
        buf.fillRect(x, y, 3, 3, PAL.steel[2]!);
        buf.set(x, y, PAL.steel[6]!);
      }
    for (let i = 0; i < 5; i++) buf.line(19 + i * 6, 24, 16 + i * 6, 39, PAL.steel[2]!);
  } else if (room === 'elite' || room === 'shrine' || room === 'boss') {
    for (let x = 0; x < 64; x++)
      for (const y of [5, 8, 55, 58]) buf.set(x, y, x % 18 < 2 ? s[2]! : room === 'elite' ? r[3]! : g[y % 2 ? 3 : 2]!);
    if (room === 'shrine')
      for (let j = 0; j < 4; j++) {
        const x = 8 + j * 16;
        buf.polyline(
          [
            [x, 19],
            [x + 5, 32],
            [x, 45],
            [x - 5, 32],
          ],
          g[3]!,
          true,
        );
      }
  } else if (room === 'rest' || room === 'merchant') {
    // Walkboards above the wet floor; staggered repair boards, nail heads and grain.
    for (let x = 0; x < 64; x++)
      for (let y = 10; y < 55; y++) {
        const plank = x >> 3,
          top = x % 8 === 0,
          end = y === (plank % 3) * 13 + 17,
          xk = x % 8,
          wear = Math.sin(y * 0.2 + plank * 3) * 1.2;
        buf.set(x, y, r[end ? 1 : top ? 5 : xk === 7 ? 1 : xk === 2 + Math.floor(wear) ? 4 : 3]!);
      }
    for (let x = 4; x < 64; x += 8) for (const y of [12, 51]) buf.set(x, y, PAL.steel[4]!);
  } else if (room === 'exit') {
    for (let x = 0; x < 64; x += 16) for (let j = 0; j < 4; j++) buf.line(x + j, 6, x + j, 57, s[[6, 4, 2, 3][j]!]!);
  }
  return buf;
}

/**
 * assets v2 (ADR 0036): a painted floor tile laid over the floor under it. A tile without clear texels is itself
 * (it covers the floor); one WITH them (planks over water, a grating) shows the floor through its gaps — every
 * frame of an animated floor, so the water keeps moving between the boards. The tile's own frames, if it has
 * any, play over a still floor. No tile: undefined.
 */
export function laidOver(top: FpTexture | undefined | '' | null, under: FpTexture): FpTexture | undefined {
  if (!top) return undefined;
  const n = top.buf.w * top.buf.h;
  let clear = false;
  for (let i = 0; i < n && !clear; i++) clear = top.buf.data[i]! >>> 24 === 0;
  if (!clear || under.buf.w !== top.buf.w || under.buf.h !== top.buf.h) return top;
  const lay = (t: { buf: PixelBuffer; emissive?: Uint8Array }, u: { buf: PixelBuffer; emissive?: Uint8Array }): { buf: PixelBuffer; emissive?: Uint8Array } => {
    const buf = u.buf.clone();
    let em: Uint8Array | undefined;
    for (let i = 0; i < n; i++) {
      const c = t.buf.data[i]!;
      const over = c >>> 24 !== 0;
      if (over) buf.data[i] = c;
      if (over ? t.emissive?.[i] : u.emissive?.[i]) (em ??= new Uint8Array(n))[i] = 1;
    }
    return em ? { buf, emissive: em } : { buf };
  };
  const whole = (f: { buf: PixelBuffer }): boolean => f.buf.w === top.buf.w && f.buf.h === top.buf.h;
  const moving = under.frames && under.frames.length > 1 && under.frames.every(whole) ? under : top.frames && top.frames.length > 1 && top.frames.every(whole) ? top : undefined;
  const still = lay(top, under);
  const out: FpTexture = { id: `${top.id}:over:${under.id}`, buf: still.buf, authored: true };
  if (still.emissive) out.emissive = still.emissive;
  if (moving) {
    out.frames = [still, ...moving.frames!.slice(1).map((f) => (moving === under ? lay(top, f) : lay(f, under)))];
    if (moving.fps !== undefined) out.fps = moving.fps;
  }
  if (top.glow || under.glow) out.glow = true;
  return out;
}
