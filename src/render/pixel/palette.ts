// Master palette for DungeonSlash (ADR 0002, docs/ART_DIRECTION.md).
//
// Every generator draws with these ramps. Each ramp runs dark -> light and is hue-shifted: shadows lean cold
// (blue/violet), lights lean warm (yellow). Index 0 of `stone` is the ink/outline colour.
//
// Colours are handled as packed 32-bit ints in ImageData byte order (little-endian ABGR: 0xAABBGGRR), so a
// Uint32Array over ImageData bytes can be written directly. Use `rgba()` / `hexToU32()` to build them.

export const RAMPS = {
  /** Blacks and cold stone. stone[0] is ink (outlines, voids); 1-3 are the darkness the dungeon lives in. */
  stone: [
    '#050408', '#0b0a10', '#13111a', '#1c1a25', '#272432', '#353141',
    '#46414f', '#5a5462', '#736c78', '#8f8892', '#aea7aa',
  ],
  /** Bone, teeth, parchment, wax. Shadows sink to brown-violet, lights to warm ivory. */
  bone: ['#2e2620', '#4a3e31', '#6b5c47', '#8d7c60', '#ae9e7c', '#cbbd98', '#e4d9b8', '#f5efda'],
  /** Blood: 0-2 clotted/dried and undead ichor, 3-5 pooled, 6-7 fresh arterial highlight. */
  blood: ['#140306', '#260509', '#3e080f', '#5c0c14', '#7e121a', '#a11b1f', '#c42f27', '#e2543c'],
  /** Rust, leather, wood, dried earth; also what torch-lit stone resolves to. */
  rust: ['#150d0a', '#24160f', '#382216', '#4f301d', '#6a4126', '#875531', '#a66c3d', '#c38a52'],
  /** Skin: pale, bloodless, a little grey-violet in shadow. */
  flesh: ['#2c1c1d', '#4d3230', '#74504a', '#9a7262', '#bd9680', '#dbbca2'],
  /** Candle and torch fire, gold, brass. 0-2 embers/brass shadow, 5-7 flame core. */
  gold: ['#2a1406', '#4f240a', '#7a3a0e', '#a65514', '#cf7a1c', '#eba52e', '#f8cf58', '#fff0a8'],
  /** Sickly greens: blight, bile, moss, rot, poison. */
  sick: ['#0b130c', '#142116', '#22331d', '#374a25', '#52652c', '#748235', '#9da347', '#c9c867'],
  /** Eldritch violet: occult magic, bruises, the void. */
  violet: ['#120a1a', '#21122e', '#341b45', '#4b275e', '#663879', '#874f96', '#ab72b4'],
  /** Eldritch teal: ghost light, frost, moonlight, spectral eyes. */
  teal: ['#08141a', '#0f2429', '#17373a', '#22504f', '#337066', '#4e967f', '#7cbfa0', '#b8e6cc'],
  /** Steel and silver: blades, armour, chains, quicksilver. */
  steel: ['#0e1014', '#191c23', '#272b34', '#3a3f4a', '#535965', '#727985', '#9aa0a9', '#c6cacf', '#eef0f0'],
  /**
   * Night (style rules v2): cold indigo-slate for moonlit stone, night sky, cold fog and the cold side of every
   * form. 0-2 indigo shadow (the cold dark between torches), 3-6 moonlit stone and slate, 7-9 pale moon haze.
   */
  night: ['#06070f', '#0c1020', '#141b31', '#1e2943', '#2a3a57', '#3a4d6b', '#506682', '#6d849b', '#93a8b8', '#c4d3d8'],
  // --- assets v2 (ADR 0036): the palette extension of scripts/assets/palette-v2.hex (its last 9 lines) ---
  // Three short accent ramps for what light itself looks like in the v2 set: cold glass and frost, live embers,
  // wet crimson. They are HIGHLIGHT steps: each continues an older ramp upward (frost over night, ember over gold,
  // crimson over blood), which is where the relight takes them when the light falls (relight.ts `RELIGHT_CHAIN`).
  // The procedural (legacy) art never draws with them and the nearest-colour search never lands on them
  // (`MASTER_COUNT`), so a legacy frame is the same picture as before the extension.
  /** v2: frost, cold glass, moonlit steel edges, spectral rims. Continues `night`. */
  frost: ['#5d8fc0', '#9cc4e4', '#e6f4ff'],
  /** v2: live fire — embers, flame bodies, hot metal. Continues `gold`. */
  ember: ['#e8462a', '#ff7a36', '#ffb35c'],
  /** v2: saturated crimson — glass, banners, lit wet blood, baleful eyes. Continues `blood`. */
  crimson: ['#9e0f24', '#d4182e', '#ff3a44'],
} as const;

export type RampName = keyof typeof RAMPS;
export const RAMP_NAMES = Object.keys(RAMPS) as RampName[];
/** The ramps of the v2 palette extension (ADR 0036), in palette order; every other ramp is a master ramp. */
export const V2_RAMP_NAMES: readonly RampName[] = ['frost', 'ember', 'crimson'];

/** The master palette as `#rrggbb` strings, ramp by ramp (dark -> light). */
export const PALETTE_HEX: readonly string[] = RAMP_NAMES.flatMap((n) => RAMPS[n] as readonly string[]);

export const TRANSPARENT = 0;

export function rgba(r: number, g: number, b: number, a = 255): number {
  return ((a & 255) << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
}
export const red = (c: number): number => c & 255;
export const green = (c: number): number => (c >>> 8) & 255;
export const blue = (c: number): number => (c >>> 16) & 255;
export const alpha = (c: number): number => (c >>> 24) & 255;

export function hexToU32(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`bad hex colour: ${hex}`);
  const v = parseInt(m[1]!, 16);
  return rgba((v >> 16) & 255, (v >> 8) & 255, v & 255);
}

export function u32ToHex(c: number): string {
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return `#${h(red(c))}${h(green(c))}${h(blue(c))}`;
}

/** Packed colours per ramp: `PAL.bone[5]`. */
export const PAL: { readonly [K in RampName]: readonly number[] } = Object.fromEntries(
  RAMP_NAMES.map((n) => [n, (RAMPS[n] as readonly string[]).map(hexToU32)]),
) as never;

/** The master palette as packed colours (same order as PALETTE_HEX). */
export const PALETTE_U32: readonly number[] = PALETTE_HEX.map(hexToU32);
/**
 * How many of the palette's colours are the master ramps (the v2 extension follows them, last). Nearest-colour
 * searches stop here: a blend, a fog step or a generator's mix never resolves to a v2 accent — those are on screen
 * only where v2 art put them, exactly.
 */
export const MASTER_COUNT: number = PALETTE_U32.length - V2_RAMP_NAMES.reduce((n, r) => n + PAL[r].length, 0);

/** Frequently used named colours. */
export const INK = PAL.stone[0]!;
export const OUTLINE = INK;

export interface RampRef {
  ramp: RampName;
  index: number;
}

const rampIndex = new Map<number, RampRef>();
RAMP_NAMES.forEach((ramp) => PAL[ramp].forEach((c, index) => rampIndex.set(c, { ramp, index })));

/** Which ramp (and position) a packed opaque palette colour belongs to, or undefined if off-palette. */
export function rampOf(c: number): RampRef | undefined {
  return rampIndex.get((c | 0xff000000) >>> 0);
}

/** Colour reference parser for the sprite DSL and generators: `'bone.5'`, `'bone5'`, `'#aabbcc'` or `'clear'`. */
export function color(ref: string): number {
  if (ref === 'clear' || ref === 'transparent') return TRANSPARENT;
  if (ref.startsWith('#')) return hexToU32(ref);
  const m = /^([a-z]+)\.?(\d+)$/.exec(ref);
  if (!m) throw new Error(`bad colour ref: ${ref}`);
  const ramp = PAL[m[1] as RampName];
  if (!ramp) throw new Error(`unknown ramp: ${m[1]}`);
  const c = ramp[Number(m[2])];
  if (c === undefined) throw new Error(`ramp ${m[1]} has no index ${m[2]}`);
  return c;
}

/** Clamped ramp lookup: `ramp('blood', 9)` returns the brightest blood. */
export function ramp(name: RampName, i: number): number {
  const r = PAL[name];
  return r[Math.max(0, Math.min(r.length - 1, Math.round(i)))]!;
}

/** Move a palette colour `delta` steps along its own ramp (negative = darker). Off-palette colours pass through. */
export function shiftColor(c: number, delta: number): number {
  if (alpha(c) === 0) return c;
  const ref = rampOf(c);
  if (!ref) return c;
  return ramp(ref.ramp, ref.index + delta);
}

// ---- nearest-colour quantization ------------------------------------------------------------------------------

/** Perceptual-ish distance ("redmean" weighted RGB), cheap and good enough for dark palettes. */
export function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

/**
 * Index into PALETTE_U32 of the master colour nearest to (r,g,b). Exact master colours map to themselves; the v2
 * extension is not searched (see MASTER_COUNT) unless a palette is passed.
 */
export function nearestIndex(r: number, g: number, b: number, palette?: readonly number[]): number {
  let best = 0;
  let bestD = Infinity;
  const n = palette ? palette.length : MASTER_COUNT;
  palette ??= PALETTE_U32;
  for (let i = 0; i < n; i++) {
    const c = palette[i]!;
    const d = colorDistance(r, g, b, red(c), green(c), blue(c));
    if (d < bestD) {
      bestD = d;
      best = i;
      if (d === 0) break;
    }
  }
  return best;
}

export function nearestColor(r: number, g: number, b: number): number {
  return PALETTE_U32[nearestIndex(r, g, b)]!;
}

const LUT_BITS = 6;
const LUT_SHIFT = 8 - LUT_BITS;
let lut: Uint32Array | undefined;

/**
 * 6-bit-per-channel lookup table (262144 entries) from colour to nearest palette colour. Built lazily once
 * (~30 ms); after that quantizing a 640x360 frame is a table lookup per pixel.
 */
export function quantizeLut(): Uint32Array {
  if (lut) return lut;
  const size = 1 << LUT_BITS;
  const table = new Uint32Array(size * size * size);
  const half = 1 << (LUT_SHIFT - 1);
  for (let r = 0; r < size; r++) {
    for (let g = 0; g < size; g++) {
      for (let b = 0; b < size; b++) {
        const rr = (r << LUT_SHIFT) + half;
        const gg = (g << LUT_SHIFT) + half;
        const bb = (b << LUT_SHIFT) + half;
        table[(r << (2 * LUT_BITS)) | (g << LUT_BITS) | b] = PALETTE_U32[nearestIndex(rr, gg, bb)]!;
      }
    }
  }
  // Master colours own their cell, so exact colours survive quantization (no two share a cell; tested). The v2
  // accents do NOT: this table is the master palette's alone — a blend that happens to fall into an accent's
  // cell (#5c8ec1 beside frost[0] #5d8fc0) still resolves to a master colour, as it did before the extension.
  // An accent survives quantization only as the exact colour v2 art painted (`quantizeColor`, post.ts `quantize`,
  // the fp compose pass: all test for the exact colour first).
  for (let i = 0; i < MASTER_COUNT; i++) table[lutKey(PALETTE_U32[i]!)] = PALETTE_U32[i]!;
  lut = table;
  return table;
}

const accents: ReadonlySet<number> = new Set(PALETTE_U32.slice(MASTER_COUNT));

/** Is this (opaque) colour exactly one of the v2 accents (frost / ember / crimson)? */
export function isV2Accent(c: number): boolean {
  return accents.has((c | 0xff000000) >>> 0);
}

function lutKey(c: number): number {
  return ((red(c) >> LUT_SHIFT) << (2 * LUT_BITS)) | ((green(c) >> LUT_SHIFT) << LUT_BITS) | (blue(c) >> LUT_SHIFT);
}

/**
 * Fast nearest palette colour via the LUT (exact palette colours are preserved — the v2 accents only as exact
 * colours; alpha is kept).
 */
export function quantizeColor(c: number): number {
  if (accents.has((c | 0xff000000) >>> 0)) return c;
  const q = quantizeLut()[lutKey(c)]!;
  return ((q & 0x00ffffff) | (c & 0xff000000)) >>> 0;
}

/** LUT cell key of a colour; exported for hot loops that hold the table themselves. */
export { lutKey as quantizeKey };

export function isOnPalette(c: number): boolean {
  return alpha(c) === 0 || rampIndex.has((c | 0xff000000) >>> 0);
}

/** Linear mix of two colours (t=0 -> a). Result is off-palette; quantize afterwards if it must stay on it. */
export function mix(a: number, b: number, t: number): number {
  const u = 1 - t;
  return rgba(
    Math.round(red(a) * u + red(b) * t),
    Math.round(green(a) * u + green(b) * t),
    Math.round(blue(a) * u + blue(b) * t),
    Math.round(alpha(a) * u + alpha(b) * t),
  );
}
