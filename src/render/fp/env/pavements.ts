// Inlaid ceremonial paths and mechanical floor fittings, built over the local flagstone rather than a black void.
import type { RoomType } from '../../../data/ids';
import { PAL } from '../../pixel/palette';
import type { FpTexture } from '../types';
export function aisle(t: FpTexture, room: RoomType): FpTexture {
  const buf = t.buf.clone(),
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
  return { id: `${t.id}:${room}:aisle`, buf };
}
