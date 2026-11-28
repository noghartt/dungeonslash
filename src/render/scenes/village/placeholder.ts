/**
 * Placeholder night skyline for Gravenhold under the blood moon (docs/ART_DIRECTION.md §10).
 *
 * Built with the pixel toolkit (`PixelBuffer`, master `PAL` ramps, ordered Bayer dithering, deterministic PRNG).
 * Static layers (sky, stars, blood moon, distant hills, cobblestones and the 8 building silhouettes) are cached
 * once; per frame only torches, embers, ground fog and the 1 px `gold[4]` hover rim are composed.
 */
import { BUILDINGS, VIEW_H, VIEW_W } from '../../../data/ids';
import type { BuildingId } from '../../../data/ids';
import { PAL, PixelBuffer, alpha, bayer4, ditherRamp, prng, putBuffer, quantize, smoothNoise } from '../../pixel';
import type { BuildingRect, VillageArtAdapter } from './types';

const GROUND_Y = 270;

export const PLACEHOLDER_BUILDING_RECTS: Readonly<Record<BuildingId, BuildingRect>> = {
  vault: { id: 'vault', x: 12, y: 174, w: 66, h: 96, labelX: 45, labelY: 170 },
  smithy: { id: 'smithy', x: 86, y: 164, w: 68, h: 106, labelX: 120, labelY: 160 },
  market: { id: 'market', x: 162, y: 184, w: 72, h: 86, labelX: 198, labelY: 180 },
  apothecary: { id: 'apothecary', x: 242, y: 166, w: 64, h: 104, labelX: 274, labelY: 162 },
  scriptorium: { id: 'scriptorium', x: 314, y: 152, w: 68, h: 118, labelX: 348, labelY: 148 },
  chapel: { id: 'chapel', x: 390, y: 128, w: 76, h: 142, labelX: 428, labelY: 124 },
  surgeon: { id: 'surgeon', x: 474, y: 166, w: 68, h: 104, labelX: 508, labelY: 162 },
  gate: { id: 'gate', x: 550, y: 142, w: 80, h: 128, labelX: 590, labelY: 138 },
};

interface TorchSpot {
  x: number;
  y: number;
  seed: number;
  building: BuildingId;
  radius: number;
}

interface EmberSeed {
  x: number;
  y: number;
  speed: number;
  drift: number;
  phase: number;
  period: number;
}

interface BuildingSprite {
  rect: BuildingRect;
  buf: PixelBuffer;
  rimBuf: PixelBuffer;
}

function drawWindow(buf: PixelBuffer, x: number, y: number, w: number, h: number, core = PAL.gold[5]!, bright = PAL.gold[6]!): void {
  buf.fillRect(x - 1, y - 1, w + 2, h + 2, PAL.stone[0]!);
  buf.fillRect(x, y, w, h, core);
  if (w >= 3 && h >= 4) buf.fillRect(x + 1, y + 1, w - 2, h - 2, bright);
  if (h >= 6) buf.hline(x, x + w - 1, y + Math.floor(h / 2), PAL.stone[1]!);
  if (w >= 5) buf.vline(x + Math.floor(w / 2), y, y + h - 1, PAL.stone[1]!);
}

function drawPointedRoof(buf: PixelBuffer, x: number, baseY: number, w: number, h: number, fill: number, rim: number): void {
  const cx = x + Math.floor(w / 2);
  for (let i = 0; i < h; i++) {
    const t = (h - i) / h;
    const half = Math.max(1, Math.round((w / 2) * t));
    const y = baseY - i - 1;
    buf.hline(cx - half, cx + half, y, fill);
    buf.plot(cx - half, y, rim);
    buf.plot(cx + half, y, PAL.blood[2]!);
  }
}

function drawArchOpening(buf: PixelBuffer, cx: number, topY: number, halfW: number, h: number, fill: number): void {
  for (let dy = 0; dy < h; dy++) {
    const archH = Math.min(halfW + 3, Math.floor(h * 0.45));
    const ratio = dy < archH ? Math.sqrt(Math.max(0, 1 - ((archH - dy) / archH) ** 1.7)) : 1;
    const span = Math.max(1, Math.round(halfW * ratio));
    buf.hline(cx - span, cx + span, topY + dy, fill);
  }
}

function buildBuildingSprite(id: BuildingId, rect: BuildingRect): BuildingSprite {
  const { w, h } = rect;
  const buf = new PixelBuffer(w, h);
  const body = PAL.stone[2]!;
  const dark = PAL.stone[1]!;
  const mid = PAL.stone[3]!;
  const rim = PAL.violet[2]!;
  const moonRim = PAL.blood[2]!;

  switch (id) {
    case 'vault': {
      // Fortified stone crypt-keep with crenellations and heavy iron archway
      buf.fillRect(4, 24, w - 8, h - 24, body);
      buf.fillRect(6, 26, w - 12, h - 26, dark);
      buf.fillRect(4, 24, 3, h - 24, mid);
      buf.vline(4, 24, h - 1, rim);
      // Crenellations
      for (let x = 2; x < w - 4; x += 9) {
        buf.fillRect(x, 15, 6, 9, mid);
        buf.hline(x, x + 5, 15, rim);
        buf.plot(x + 5, 15, moonRim);
      }
      // Corner watch turret
      buf.fillRect(10, 6, 16, 18, body);
      drawPointedRoof(buf, 8, 6, 20, 6, dark, rim);
      // Heavy iron door arch
      drawArchOpening(buf, Math.floor(w / 2), h - 38, 12, 38, PAL.stone[0]!);
      for (let bx = Math.floor(w / 2) - 8; bx <= Math.floor(w / 2) + 8; bx += 4) {
        buf.vline(bx, h - 34, h - 1, PAL.steel[3]!);
      }
      buf.hline(Math.floor(w / 2) - 10, Math.floor(w / 2) + 10, h - 20, PAL.steel[4]!);
      // Guard slit windows
      drawWindow(buf, 14, 36, 4, 8);
      drawWindow(buf, w - 18, 36, 4, 8);
      break;
    }
    case 'smithy': {
      // Workshop with tall forge chimney and glowing furnace archway
      buf.fillRect(4, 42, w - 8, h - 42, body);
      buf.fillRect(6, 44, w - 12, h - 44, dark);
      // Tall stone chimney
      buf.fillRect(w - 22, 6, 12, 42, mid);
      buf.fillRect(w - 24, 4, 16, 4, body);
      buf.hline(w - 24, w - 9, 4, rim);
      buf.vline(w - 22, 6, 42, rim);
      // Pitched workshop roof
      drawPointedRoof(buf, 2, 42, w - 6, 20, body, rim);
      // Glowing forge mouth
      drawArchOpening(buf, 26, h - 30, 11, 30, PAL.blood[3]!);
      drawArchOpening(buf, 26, h - 22, 7, 22, PAL.gold[4]!);
      drawArchOpening(buf, 26, h - 14, 4, 14, PAL.gold[6]!);
      // Small side window + anvil outside
      drawWindow(buf, w - 18, 56, 6, 8, PAL.gold[4]!, PAL.gold[6]!);
      buf.fillRect(44, h - 9, 10, 4, PAL.steel[2]!);
      buf.fillRect(46, h - 5, 6, 5, PAL.steel[1]!);
      break;
    }
    case 'market': {
      // Timber-framed guild hall with gabled roof and tattered stall awning
      buf.fillRect(6, 30, w - 12, h - 30, body);
      buf.fillRect(8, 32, w - 16, h - 32, dark);
      drawPointedRoof(buf, 2, 30, w - 4, 24, body, rim);
      // Timber beams
      buf.vline(18, 30, h - 1, PAL.rust[2]!);
      buf.vline(w - 19, 30, h - 1, PAL.rust[2]!);
      buf.hline(6, w - 7, 50, PAL.rust[2]!);
      // Awning stripes
      for (let x = 2; x < w - 2; x += 6) {
        buf.fillRect(x, 52, 4, 7, (x / 6) % 2 === 0 ? PAL.blood[2]! : PAL.stone[3]!);
      }
      buf.hline(2, w - 3, 52, moonRim);
      // Lit upper & counter windows
      drawWindow(buf, 16, 36, 7, 9);
      drawWindow(buf, w - 23, 36, 7, 9);
      drawWindow(buf, 24, 62, 22, 10, PAL.gold[4]!, PAL.gold[5]!);
      // Crates beside stall
      buf.fillRect(4, h - 14, 12, 14, PAL.rust[2]!);
      buf.strokeRect(4, h - 14, 12, 14, PAL.stone[0]!);
      break;
    }
    case 'apothecary': {
      // Narrow Victorian tower-house with steep gable and alembic flue
      buf.fillRect(10, 34, w - 20, h - 34, body);
      buf.fillRect(12, 36, w - 24, h - 36, dark);
      buf.fillRect(6, 58, w - 12, h - 58, body);
      buf.fillRect(8, 60, w - 16, h - 60, dark);
      drawPointedRoof(buf, 6, 34, w - 12, 26, body, rim);
      // Thin flue pipe
      buf.fillRect(w - 16, 8, 4, 26, mid);
      buf.fillRect(w - 18, 6, 8, 3, rim);
      // Alchemical teal-lit upper window + warm amber lower windows
      drawWindow(buf, Math.floor(w / 2) - 4, 40, 8, 12, PAL.teal[4]!, PAL.teal[6]!);
      drawWindow(buf, 13, 66, 6, 10);
      drawWindow(buf, w - 19, 66, 6, 10);
      // Arched door
      drawArchOpening(buf, Math.floor(w / 2), h - 24, 6, 24, PAL.stone[0]!);
      break;
    }
    case 'scriptorium': {
      // Tall pointed archive spire with lancet windows
      buf.fillRect(10, 42, w - 20, h - 42, body);
      buf.fillRect(12, 44, w - 24, h - 44, dark);
      // Upper belfry storey
      buf.fillRect(16, 26, w - 32, 18, mid);
      drawPointedRoof(buf, 12, 26, w - 24, 22, body, rim);
      // Finial needle
      buf.vline(Math.floor(w / 2), 0, 5, PAL.steel[5]!);
      // Side buttresses
      buf.fillRect(5, 62, 6, h - 62, mid);
      buf.fillRect(w - 11, 62, 6, h - 62, mid);
      buf.vline(5, 62, h - 1, rim);
      // Tall lancet windows glowing violet & gold
      drawWindow(buf, Math.floor(w / 2) - 3, 30, 6, 12, PAL.violet[4]!, PAL.violet[6]!);
      drawWindow(buf, 18, 54, 5, 16, PAL.gold[4]!, PAL.gold[6]!);
      drawWindow(buf, w - 23, 54, 5, 16, PAL.gold[4]!, PAL.gold[6]!);
      drawArchOpening(buf, Math.floor(w / 2), h - 28, 8, 28, PAL.stone[0]!);
      break;
    }
    case 'chapel': {
      // Tall gothic chapel steeple with iron cross and stained-glass rose window
      const cx = Math.floor(w / 2);
      // Nave body
      buf.fillRect(6, 68, w - 12, h - 68, body);
      buf.fillRect(8, 70, w - 16, h - 70, dark);
      drawPointedRoof(buf, 4, 68, w - 8, 20, body, rim);
      // Central bell tower
      buf.fillRect(cx - 14, 34, 28, 54, body);
      buf.fillRect(cx - 12, 36, 24, 50, dark);
      buf.vline(cx - 14, 34, 88, rim);
      drawPointedRoof(buf, cx - 16, 34, 32, 24, mid, rim);
      // Iron cross atop spire
      buf.vline(cx, 1, 11, PAL.steel[5]!);
      buf.hline(cx - 4, cx + 4, 4, PAL.steel[5]!);
      // Rose window (emissive blood + gold + violet)
      buf.fillCircle(cx, 82, 8, PAL.stone[0]!);
      buf.fillCircle(cx, 82, 7, PAL.blood[4]!);
      buf.fillCircle(cx, 82, 4, PAL.gold[5]!);
      buf.plot(cx, 82, PAL.gold[7]!);
      buf.hline(cx - 7, cx + 7, 82, PAL.stone[0]!);
      buf.vline(cx, 75, 89, PAL.stone[0]!);
      // Belfry lancet
      drawWindow(buf, cx - 3, 44, 6, 14, PAL.gold[4]!, PAL.gold[6]!);
      // Tall arched chapel doors
      drawArchOpening(buf, cx, h - 34, 10, 34, PAL.stone[0]!);
      buf.vline(cx, h - 32, h - 1, PAL.rust[3]!);
      break;
    }
    case 'surgeon': {
      // Sombre mansard clinic with cupola skylight and tall amber windows
      buf.fillRect(6, 34, w - 12, h - 34, body);
      buf.fillRect(8, 36, w - 16, h - 36, dark);
      // Mansard roof (trapezoid)
      for (let i = 0; i < 16; i++) {
        const inset = Math.floor((i * 8) / 16);
        buf.hline(4 + inset, w - 5 - inset, 33 - i, body);
        buf.plot(4 + inset, 33 - i, rim);
        buf.plot(w - 5 - inset, 33 - i, moonRim);
      }
      // Roof cupola
      buf.fillRect(Math.floor(w / 2) - 8, 8, 16, 10, mid);
      drawPointedRoof(buf, Math.floor(w / 2) - 10, 8, 20, 8, dark, rim);
      drawWindow(buf, Math.floor(w / 2) - 3, 10, 6, 6, PAL.blood[5]!, PAL.gold[5]!);
      // Tall clinic windows
      drawWindow(buf, 14, 44, 7, 14);
      drawWindow(buf, Math.floor(w / 2) - 3, 44, 7, 14);
      drawWindow(buf, w - 21, 44, 7, 14);
      drawArchOpening(buf, Math.floor(w / 2), h - 26, 8, 26, PAL.stone[0]!);
      break;
    }
    case 'gate': {
      // Monumental wrought-iron graveyard gate with twin piers and blazing braziers
      const cx = Math.floor(w / 2);
      // Twin stone piers
      buf.fillRect(6, 26, 16, h - 26, body);
      buf.fillRect(w - 22, 26, 16, h - 26, body);
      buf.fillRect(8, 28, 12, h - 28, dark);
      buf.fillRect(w - 20, 28, 12, h - 28, dark);
      buf.vline(6, 26, h - 1, rim);
      buf.vline(w - 22, 26, h - 1, rim);
      // Pier caps + skull finials
      buf.fillRect(4, 22, 20, 4, mid);
      buf.fillRect(w - 24, 22, 20, 4, mid);
      buf.fillRect(10, 14, 8, 8, PAL.bone[2]!);
      buf.fillRect(w - 18, 14, 8, 8, PAL.bone[2]!);
      buf.plot(12, 17, PAL.stone[0]!);
      buf.plot(16, 17, PAL.stone[0]!);
      buf.plot(w - 16, 17, PAL.stone[0]!);
      buf.plot(w - 12, 17, PAL.stone[0]!);
      // Wrought-iron arch overhead
      for (let x = 14; x <= w - 15; x++) {
        const nx = (x - cx) / (cx - 14);
        const y = Math.round(12 + nx * nx * 24);
        buf.fillRect(x, y, 1, 3, PAL.steel[3]!);
        buf.plot(x, y, PAL.steel[5]!);
      }
      // Arch crest
      buf.vline(cx, 2, 14, PAL.steel[5]!);
      buf.hline(cx - 5, cx + 5, 7, PAL.steel[4]!);
      // Dark catacomb mist inside the gate + iron bars
      drawArchOpening(buf, cx, 36, 18, h - 36, PAL.stone[0]!);
      for (let bx = 26; bx <= w - 26; bx += 6) {
        buf.vline(bx, 34, h - 1, PAL.steel[3]!);
        buf.plot(bx, 33, PAL.steel[5]!);
      }
      buf.hline(22, w - 23, 62, PAL.steel[4]!);
      buf.hline(22, w - 23, 94, PAL.steel[4]!);
      // Brazier bowls atop/beside piers
      buf.fillRect(8, 42, 10, 5, PAL.steel[3]!);
      buf.fillRect(w - 18, 42, 10, 5, PAL.steel[3]!);
      break;
    }
  }

  // Build 1 px gold[4] hover rim buffer around the non-transparent silhouette (ART_DIRECTION §10)
  const rimBuf = new PixelBuffer(w + 2, h + 2);
  const goldRim = PAL.gold[4]!;
  const goldPeak = PAL.gold[6]!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (alpha(buf.get(x, y)) === 0) continue;
      const up = alpha(buf.get(x, y - 1)) === 0;
      const down = alpha(buf.get(x, y + 1)) === 0;
      const left = alpha(buf.get(x - 1, y)) === 0;
      const right = alpha(buf.get(x + 1, y)) === 0;
      if (up) rimBuf.plot(x + 1, y, goldPeak);
      if (down) rimBuf.plot(x + 1, y + 2, goldRim);
      if (left) rimBuf.plot(x, y + 1, goldRim);
      if (right) rimBuf.plot(x + 2, y + 1, goldRim);
    }
  }

  return { rect, buf, rimBuf };
}

function drawTorchGlow(buf: PixelBuffer, cx: number, cy: number, r: number, intensity: number): void {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(buf.w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(buf.h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d = Math.hypot(dx, dy);
      if (d > r) continue;
      const falloff = (1 - d / r) ** 1.7 * intensity;
      if (falloff <= 0.08) continue;
      const thresh = bayer4(x, y);
      if (falloff * 0.55 > thresh) {
        buf.plot(x, y, falloff > 0.58 ? PAL.gold[4]! : falloff > 0.34 ? PAL.rust[5]! : PAL.rust[3]!);
      }
    }
  }
}

function drawFloorPool(buf: PixelBuffer, cx: number, cy: number, rx: number, ry: number, intensity: number): void {
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(buf.w - 1, Math.ceil(cx + rx));
  const y0 = Math.max(GROUND_Y, Math.floor(cy - ry));
  const y1 = Math.min(buf.h - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    const ny = (y - cy) / ry;
    for (let x = x0; x <= x1; x++) {
      const nx = (x - cx) / rx;
      const d = Math.hypot(nx, ny);
      if (d >= 1) continue;
      const f = (1 - d) * intensity;
      if (f * 0.5 > bayer4(x, y)) {
        buf.plot(x, y, f > 0.55 ? PAL.rust[5]! : f > 0.3 ? PAL.rust[3]! : PAL.stone[3]!);
      }
    }
  }
}

function paintStaticSkyAndGround(sprites: Record<BuildingId, BuildingSprite>): PixelBuffer {
  const buf = new PixelBuffer(VIEW_W, VIEW_H);
  const rng = prng('gravenhold:night:v1');

  // 1. Vertical dithered night sky ramp: violet[0] -> violet[2] near horizon (ART_DIRECTION §10)
  const skyRamp = [PAL.stone[0]!, PAL.violet[0]!, PAL.violet[1]!, PAL.violet[2]!];
  for (let y = 0; y < GROUND_Y; y++) {
    const t = Math.min(1, y / (GROUND_Y - 12));
    for (let x = 0; x < VIEW_W; x++) {
      buf.set(x, y, ditherRamp(skyRamp, t, x, y, 4));
    }
  }

  // 2. Sparse stars (bone[6] & stone[8])
  for (let i = 0; i < 84; i++) {
    const sx = rng.int(4, VIEW_W - 5);
    const sy = rng.int(6, 150);
    buf.plot(sx, sy, rng.chance(0.28) ? PAL.bone[6]! : PAL.stone[8]!);
  }

  // 3. The Blood Moon: disc of blood[5-7] with blood[2] dithered halo
  const moonX = 332;
  const moonY = 82;
  const moonR = 26;
  for (let dy = -moonR * 2; dy <= moonR * 2; dy++) {
    for (let dx = -moonR * 2; dx <= moonR * 2; dx++) {
      const d = Math.hypot(dx, dy);
      const px = moonX + dx;
      const py = moonY + dy;
      if (d > moonR && d <= moonR * 2.1) {
        const s = 1 - (d - moonR) / (moonR * 1.1);
        if (s * 0.65 > bayer4(px, py)) {
          buf.plot(px, py, s > 0.55 ? PAL.blood[3]! : PAL.blood[2]!);
        }
      }
    }
  }
  for (let dy = -moonR; dy <= moonR; dy++) {
    for (let dx = -moonR; dx <= moonR; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > moonR) continue;
      const px = moonX + dx;
      const py = moonY + dy;
      const light = 0.65 - (dx / moonR) * 0.25 - (dy / moonR) * 0.15;
      const moonTone = light > 0.72 ? PAL.blood[7]! : light > 0.52 ? PAL.blood[6]! : PAL.blood[5]!;
      buf.plot(px, py, moonTone);
    }
  }
  // Moon craters
  for (let i = 0; i < 7; i++) {
    const a = rng.range(0, Math.PI * 2);
    const dist = rng.range(3, moonR - 6);
    const r = rng.int(2, 4);
    buf.fillEllipse(Math.round(moonX + Math.cos(a) * dist), Math.round(moonY + Math.sin(a) * dist), r, Math.max(1, r - 1), PAL.blood[4]!);
  }

  // 4. Distant dark gothic hills, dead pines and gallows silhouette
  for (let x = 0; x < VIEW_W; x++) {
    const ridge = Math.round(202 + Math.sin(x * 0.017) * 14 + Math.cos(x * 0.043 + 1.2) * 7);
    buf.vline(x, ridge, GROUND_Y, PAL.stone[1]!);
    buf.plot(x, ridge, PAL.violet[1]!);
  }
  // Distant bare gallows on the hill behind the market/apothecary
  buf.vline(236, 146, 200, PAL.stone[1]!);
  buf.hline(236, 248, 146, PAL.stone[1]!);
  buf.vline(246, 147, 160, PAL.stone[1]!);

  // 5. Cobblestone street (y = GROUND_Y .. VIEW_H)
  buf.fillRect(0, GROUND_Y, VIEW_W, VIEW_H - GROUND_Y, PAL.stone[1]!);
  let rowY = GROUND_Y;
  let rowH = 5;
  let rowIdx = 0;
  while (rowY < VIEW_H) {
    buf.hline(0, VIEW_W - 1, rowY, PAL.stone[2]!);
    const step = 16 + rowIdx * 4;
    const offset = (rowIdx % 2) * Math.floor(step / 2);
    for (let x = offset; x < VIEW_W; x += step) {
      buf.vline(x, rowY, Math.min(VIEW_H - 1, rowY + rowH - 1), PAL.stone[0]!);
      if (rng.chance(0.35)) {
        buf.fillRect(x + 2, rowY + 1, Math.min(step - 4, 8), Math.max(1, rowH - 2), PAL.stone[2]!);
      }
    }
    rowY += rowH;
    rowH += 2;
    rowIdx++;
  }

  // 6. Blit the 8 buildings onto the street
  for (const id of BUILDINGS) {
    const sp = sprites[id];
    buf.blit(sp.buf, sp.rect.x, sp.rect.y);
  }

  return buf;
}

export function createPlaceholderVillageArt(): VillageArtAdapter {
  const sprites = {} as Record<BuildingId, BuildingSprite>;
  for (const id of BUILDINGS) {
    sprites[id] = buildBuildingSprite(id, PLACEHOLDER_BUILDING_RECTS[id]);
  }
  const baseBuf = paintStaticSkyAndGround(sprites);
  const workBuf = new PixelBuffer(VIEW_W, VIEW_H);

  // Doorway torches & braziers (one per building, two on the Gate)
  const torches: TorchSpot[] = [
    { building: 'vault', x: 26, y: 242, seed: 11, radius: 22 },
    { building: 'smithy', x: 112, y: 252, seed: 23, radius: 28 },
    { building: 'market', x: 184, y: 244, seed: 37, radius: 20 },
    { building: 'apothecary', x: 264, y: 244, seed: 41, radius: 20 },
    { building: 'scriptorium', x: 334, y: 242, seed: 53, radius: 22 },
    { building: 'chapel', x: 412, y: 242, seed: 67, radius: 24 },
    { building: 'surgeon', x: 494, y: 244, seed: 79, radius: 20 },
    { building: 'gate', x: 563, y: 181, seed: 97, radius: 28 },
    { building: 'gate', x: 617, y: 181, seed: 103, radius: 28 },
  ];

  const emberRng = prng('gravenhold:embers:v1');
  const embers: EmberSeed[] = Array.from({ length: 28 }, () => ({
    x: emberRng.range(16, VIEW_W - 16),
    y: emberRng.range(180, GROUND_Y + 40),
    speed: emberRng.range(9, 22),
    drift: emberRng.range(-4, 4),
    phase: emberRng.range(0, 10),
    period: emberRng.range(3.5, 7.5),
  }));

  const fogBlobs = Array.from({ length: 10 }, (_, i) => ({
    x: (i * 71) % VIEW_W,
    y: GROUND_Y + 4 + (i % 4) * 14,
    rx: 38 + (i % 3) * 24,
    ry: 5 + (i % 2) * 4,
    speed: 3 + (i % 3) * 2,
  }));

  function compose(out: PixelBuffer, tMs: number, hovered: BuildingId | null): void {
    // Stepped 10 fps animation clock for pixel-crisp motion
    const tSec = Math.floor(tMs / 100) / 10;
    out.copyFrom(baseBuf);

    // Warm torch pools on street + doorway flame glow
    for (const torch of torches) {
      const flick = 0.82 + smoothNoise(tSec * 4.5, torch.seed) * 0.36;
      const boost = hovered === torch.building ? 1.35 : 1.0;
      drawFloorPool(out, torch.x, GROUND_Y + 10, Math.round(torch.radius * 1.15), 11, 0.72 * flick * boost);
      drawTorchGlow(out, torch.x, torch.y, Math.round(torch.radius * 0.65), 0.78 * flick * boost);
      // Flame sprite (unlit emissive)
      const fy = Math.round(torch.y - (flick > 1.02 ? 1 : 0));
      out.fillRect(torch.x - 1, fy - 2, 3, 4, PAL.gold[5]!);
      out.plot(torch.x, fy - 3, PAL.gold[4]!);
      out.fillRect(torch.x, fy - 1, 1, 2, PAL.gold[7]!);
    }

    // Drifting ground fog (blended softly in stone[7-8], clamped by quantize)
    for (const blob of fogBlobs) {
      const cx = Math.floor((blob.x + tSec * blob.speed) % (VIEW_W + blob.rx * 2)) - blob.rx;
      for (let dy = -blob.ry; dy <= blob.ry; dy++) {
        const py = blob.y + dy;
        if (py < GROUND_Y - 4 || py >= VIEW_H) continue;
        const half = Math.round(blob.rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (blob.ry * blob.ry + 1))));
        for (let dx = -half; dx <= half; dx++) {
          const px = cx + dx;
          if (px < 0 || px >= VIEW_W) continue;
          const edge = 1 - Math.hypot(dx / (blob.rx + 1), dy / (blob.ry + 1));
          if (edge > 0.15) out.blend(px, py, PAL.stone[8]!, edge * 0.24);
        }
      }
    }

    // Hover highlight: 1 px gold[4]/gold[6] silhouette rim around the hovered building
    if (hovered) {
      const sp = sprites[hovered];
      out.blit(sp.rimBuf, sp.rect.x - 1, sp.rect.y - 1);
    }

    // Rising embers from smithy & gate braziers
    for (const e of embers) {
      const age = ((tSec + e.phase) % e.period) / e.period;
      const ex = Math.round(e.x + Math.sin(tSec * 1.4 + e.phase) * 5 + e.drift * age);
      const ey = Math.round(e.y - age * e.speed * e.period);
      if (ey < 18 || ey >= VIEW_H) continue;
      if (age > 0.78 && Math.floor(tSec * 10 + e.x) % 2 === 0) continue;
      out.plot(ex, ey, age < 0.4 ? PAL.gold[6]! : PAL.gold[4]!);
    }

    quantize(out);
  }

  return {
    rects: PLACEHOLDER_BUILDING_RECTS,
    hit(x: number, y: number): BuildingId | null {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      // Prefer exact silhouette hits first, then bounding-rect fallback so clicking any part of the lot works
      for (const id of BUILDINGS) {
        const sp = sprites[id];
        const { rect } = sp;
        if (ix >= rect.x && ix < rect.x + rect.w && iy >= rect.y && iy < rect.y + rect.h) {
          if (alpha(sp.buf.get(ix - rect.x, iy - rect.y)) > 0) return id;
        }
      }
      for (const id of BUILDINGS) {
        const rect = PLACEHOLDER_BUILDING_RECTS[id];
        if (ix >= rect.x && ix < rect.x + rect.w && iy >= rect.y && iy < rect.y + rect.h) return id;
      }
      return null;
    },
    draw(target, tMs, hovered) {
      if (target instanceof PixelBuffer) {
        compose(target, tMs, hovered);
      } else {
        compose(workBuf, tMs, hovered);
        putBuffer(target, workBuf, 0, 0);
      }
    },
  };
}
