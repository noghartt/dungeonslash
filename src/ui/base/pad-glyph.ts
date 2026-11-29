/**
 * Gamepad glyphs drawn in code (ADR 0033), pixel style in the master palette: round face buttons in their usual
 * colours (A green, B red, X blue-teal, Y gold), shoulder and trigger plates, Start / View pills, a D-pad cross
 * with the pressed arm lit, and stick discs with an arrow. Cached canvases for `<Icon>`.
 */
import { RAMPS } from '../../render/pixel/palette';
import type { PadInput } from '../../app/input/actions';

/** 3×5 letters and digits for the glyph labels. */
const FONT: Record<string, string[]> = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  L: ['100', '100', '100', '100', '111'],
  R: ['110', '101', '110', '101', '101'],
  T: ['111', '010', '010', '010', '010'],
  '3': ['110', '001', '010', '001', '110'],
};

const FACE: Record<string, { letter: string; ramp: readonly string[] }> = {
  a: { letter: 'A', ramp: [RAMPS.sick[2], RAMPS.sick[4], RAMPS.sick[6]] },
  b: { letter: 'B', ramp: [RAMPS.blood[2], RAMPS.blood[5], RAMPS.blood[7]] },
  x: { letter: 'X', ramp: [RAMPS.teal[2], RAMPS.teal[4], RAMPS.teal[6]] },
  y: { letter: 'Y', ramp: [RAMPS.gold[2], RAMPS.gold[4], RAMPS.gold[6]] },
};

const INK = RAMPS.stone[0];
const BODY = RAMPS.stone[5];
const BODY_LIGHT = RAMPS.stone[7];
const BODY_DARK = RAMPS.stone[3];
const LABEL = RAMPS.bone[7];
const LIT = RAMPS.gold[6];

const cache = new Map<string, HTMLCanvasElement>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, colour: string): void {
  g.fillStyle = colour;
  let cx = x;
  for (const ch of s) {
    const rows = FONT[ch];
    if (rows) rows.forEach((row, ry) => [...row].forEach((bit, rx) => bit === '1' && g.fillRect(cx + rx, y + ry, 1, 1)));
    cx += 4;
  }
}

/** A filled pixel disc of radius r centred in a (2r+1) box at (ox, oy). */
function disc(g: CanvasRenderingContext2D, ox: number, oy: number, r: number, fill: (dx: number, dy: number) => string | null): void {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + r * 0.6) continue;
      const c = fill(dx, dy);
      if (!c) continue;
      g.fillStyle = c;
      g.fillRect(ox + r + dx, oy + r + dy, 1, 1);
    }
  }
}

function faceButton(id: string): HTMLCanvasElement {
  const f = FACE[id] as { letter: string; ramp: readonly string[] };
  const [c, g] = canvas(11, 11);
  disc(g, 0, 0, 5, () => INK);
  // lit from the upper left, as all the game's art (rim light up-left, shade down-right)
  disc(g, 1, 1, 4, (dx, dy) => (dx + dy <= -3 ? (f.ramp[2] as string) : dx + dy >= 3 ? (f.ramp[0] as string) : (f.ramp[1] as string)));
  g.fillStyle = INK;
  // a hard shadow under the letter keeps it readable on the light top
  for (const row of [0, 1, 2, 3, 4]) for (const col of [0, 1, 2]) {
    const bit = FONT[f.letter]?.[row]?.[col] === '1';
    const below = FONT[f.letter]?.[row + 1]?.[col] === '1';
    if (bit && !below) g.fillRect(4 + col, 3 + row + 1, 1, 1);
  }
  text(g, f.letter, 4, 3, LABEL);
  return c;
}

function plate(label: string, trigger: boolean): HTMLCanvasElement {
  const w = 4 * label.length + 5;
  const h = trigger ? 11 : 9;
  const [c, g] = canvas(w, h);
  g.fillStyle = INK;
  g.fillRect(1, 0, w - 2, h);
  g.fillRect(0, 1, w, h - 2);
  g.fillStyle = BODY;
  g.fillRect(1, 1, w - 2, h - 2);
  g.fillStyle = BODY_LIGHT;
  g.fillRect(1, 1, w - 2, 1);
  g.fillStyle = BODY_DARK;
  g.fillRect(1, h - 2, w - 2, 1);
  if (trigger) {
    // a trigger is rounded on top
    g.fillStyle = INK;
    g.fillRect(1, 1, 1, 1);
    g.fillRect(w - 2, 1, 1, 1);
  }
  text(g, label, 3, trigger ? 3 : 2, LABEL);
  return c;
}

function pill(kind: 'start' | 'select' | 'home'): HTMLCanvasElement {
  const [c, g] = canvas(11, 9);
  g.fillStyle = INK;
  g.fillRect(2, 0, 7, 9);
  g.fillRect(1, 1, 9, 7);
  g.fillRect(0, 2, 11, 5);
  g.fillStyle = BODY;
  g.fillRect(2, 1, 7, 7);
  g.fillRect(1, 2, 9, 5);
  g.fillStyle = LABEL;
  if (kind === 'start') {
    // three bars: the menu button
    g.fillRect(3, 2, 5, 1);
    g.fillRect(3, 4, 5, 1);
    g.fillRect(3, 6, 5, 1);
  } else if (kind === 'select') {
    // two overlapping windows: the view button
    g.fillRect(3, 2, 4, 1);
    g.fillRect(3, 2, 1, 3);
    g.fillRect(5, 4, 3, 1);
    g.fillRect(5, 4, 1, 3);
    g.fillRect(7, 4, 1, 3);
    g.fillRect(5, 6, 3, 1);
  } else {
    disc(g, 3, 2, 2, () => LIT);
  }
  return c;
}

function dpad(lit: 'up' | 'down' | 'left' | 'right' | null): HTMLCanvasElement {
  const [c, g] = canvas(11, 11);
  g.fillStyle = INK;
  g.fillRect(3, 0, 5, 11);
  g.fillRect(0, 3, 11, 5);
  g.fillStyle = BODY;
  g.fillRect(4, 1, 3, 9);
  g.fillRect(1, 4, 9, 3);
  g.fillStyle = LIT;
  if (lit === 'up') g.fillRect(4, 1, 3, 3);
  if (lit === 'down') g.fillRect(4, 7, 3, 3);
  if (lit === 'left') g.fillRect(1, 4, 3, 3);
  if (lit === 'right') g.fillRect(7, 4, 3, 3);
  g.fillStyle = BODY_DARK;
  g.fillRect(5, 5, 1, 1);
  return c;
}

function stick(side: 'L' | 'R', dir: 'up' | 'down' | 'left' | 'right' | null): HTMLCanvasElement {
  const [c, g] = canvas(11, 11);
  disc(g, 0, 0, 5, () => INK);
  disc(g, 1, 1, 4, (dx, dy) => (dx + dy <= -3 ? BODY_LIGHT : BODY));
  disc(g, 3, 3, 2, () => BODY_DARK);
  g.fillStyle = dir ? LIT : LABEL;
  // a 3-pixel arrowhead on the rim, pointing out
  if (dir === 'up') (g.fillRect(5, 1, 1, 1), g.fillRect(4, 2, 3, 1));
  else if (dir === 'down') (g.fillRect(4, 8, 3, 1), g.fillRect(5, 9, 1, 1));
  else if (dir === 'left') (g.fillRect(1, 5, 1, 1), g.fillRect(2, 4, 1, 3));
  else if (dir === 'right') (g.fillRect(8, 4, 1, 3), g.fillRect(9, 5, 1, 1));
  else {
    // the click: the stick's letter in the middle
    text(g, side, 4, 3, LABEL);
  }
  return c;
}

/** The glyph of a pad input (cached). */
export function padGlyph(input: PadInput): HTMLCanvasElement {
  let c = cache.get(input);
  if (c) return c;
  if (input in FACE) c = faceButton(input);
  else if (input === 'lb' || input === 'rb') c = plate(input === 'lb' ? 'LB' : 'RB', false);
  else if (input === 'lt' || input === 'rt') c = plate(input === 'lt' ? 'LT' : 'RT', true);
  else if (input === 'start' || input === 'select' || input === 'home') c = pill(input);
  else if (input === 'up' || input === 'down' || input === 'left' || input === 'right') c = dpad(input);
  else if (input === 'ls' || input === 'rs') c = stick(input === 'ls' ? 'L' : 'R', null);
  else {
    const side = input.startsWith('ls') ? 'L' : 'R';
    const dir = input.slice(2).toLowerCase() as 'up' | 'down' | 'left' | 'right';
    c = stick(side, dir);
  }
  cache.set(input, c);
  return c;
}
