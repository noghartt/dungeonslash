// HUD building blocks: framed panels, mini plaques, tiny icons (torch, ration, coin, statuses, intents, buttons),
// turn-order portrait chips, the mini body diagram, outlined text and slot wells. Palette colours only.

import { PixelBuffer } from '../../pixel/buffer';
import { cachedBuffer } from '../../pixel/cache';
import { bayer4 } from '../../pixel/dither';
import { drawText, textBuffer, textWidth } from '../../pixel/font';
import { boneFrame, ironFrame, parchmentPanel } from '../../pixel/frames';
import { drawNineSlice } from '../../pixel/nine-slice';
import { INK, PAL } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { parseSprite } from '../../pixel/sprite';
import type { FpLightBand } from '../types';
import { CELL, drawItemWell, itemIconBuffer, type HudItemId, type Rarity } from './items';
import { BL, BN, FL, GO, RU, S, SI, ST, TE, VI, clamp } from './paint';

// ---- panels and text --------------------------------------------------------------------------------------------

export type PanelKind = 'iron' | 'bone' | 'parchment';

export function panel(buf: PixelBuffer, kind: PanelKind, x: number, y: number, w: number, h: number): void {
  const ns = kind === 'iron' ? ironFrame() : kind === 'bone' ? boneFrame() : parchmentPanel();
  drawNineSlice(buf, ns, x, y, w, h);
}

/**
 * A small plaque for tight spots (enemy plates, chips): ink edge, steel bevel lit top-left, dark fill, rivet
 * corners. Lighter than the 9-px iron 9-slice.
 */
export function plaque(buf: PixelBuffer, x: number, y: number, w: number, h: number, opts: { fill?: number; rim?: number } = {}): void {
  buf.fillRect(x, y, w, h, INK);
  buf.fillRect(x + 1, y + 1, w - 2, h - 2, opts.fill ?? S[1]!);
  buf.hline(x + 1, x + w - 2, y + 1, opts.rim ?? ST[4]!);
  buf.vline(x + 1, y + 1, y + h - 2, opts.rim ?? ST[4]!);
  buf.hline(x + 2, x + w - 2, y + h - 2, ST[2]!);
  buf.vline(x + w - 2, y + 2, y + h - 2, ST[2]!);
  for (const [cx, cy] of [[x + 1, y + 1], [x + w - 2, y + 1], [x + 1, y + h - 2], [x + w - 2, y + h - 2]] as const) buf.set(cx, cy, ST[6]!);
}

/** Text with a 1 px ink outline (always legible over the view). Returns the drawn width. */
export function inkText(buf: PixelBuffer, text: string, x: number, y: number, color: number, opts: { scale?: number; align?: 'left' | 'center' | 'right' } = {}): number {
  const t = textBuffer(text, color, { scale: opts.scale ?? 1 });
  const w = t.w - 2;
  const dx = opts.align === 'center' ? Math.floor(w / 2) : opts.align === 'right' ? w : 0;
  buf.blit(t, x - 1 - dx, y - 1);
  return w;
}

/** Plain text (on panels): one-line, optional 1 px drop shadow in ink. */
export function text(buf: PixelBuffer, s: string, x: number, y: number, color: number, opts: { shadow?: boolean; align?: 'left' | 'center' | 'right' } = {}): number {
  return drawText(buf, s, x, y, color, { shadow: opts.shadow ? INK : undefined, align: opts.align });
}

export { textWidth };

/** A dithered dark backing band (behind floating text): tapers out at both ends. */
export function shadowBand(buf: PixelBuffer, x: number, y: number, w: number, h: number, density = 0.75): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const edge = Math.min(xx - x, x + w - 1 - xx) / 14;
      const t = Math.min(1, edge) * density;
      if (t > bayer4(xx, yy)) buf.set(xx, yy, (xx + yy) % 2 ? S[0]! : S[1]!);
    }
  }
}

// ---- tiny icons -------------------------------------------------------------------------------------------------

const L = (o: Record<string, number>) => ({ o: INK, ...o });

/** The light meter's torch: flame size follows the band (no flame at pitch black, only a wisp of smoke). 9×16. */
export function torchIcon(band: FpLightBand): PixelBuffer {
  return cachedBuffer(`fp/hud/torch/${band}`, () => {
    const flames: Record<FpLightBand, string> = {
      radiant: `
        ....w....
        ...wyo...
        ..oyYyo..
        .oyYWYyo.
        .oyYWYyo.
        ..oyYyo..
        ..orrro..`,
      dim: `
        .........
        ....o....
        ...oyo...
        ..oyYyo..
        ..oyWyo..
        ..oyYyo..
        ..orrro..`,
      shadowy: `
        .........
        .........
        .........
        ....o....
        ...oyo...
        ..oyYyo..
        ..orrro..`,
      dark: `
        .........
        .........
        .........
        .........
        .........
        ...oro...
        ..orero..`,
      pitch_black: `
        ....s....
        ...s.....
        ....s....
        .....s...
        .........
        .........
        ..ooooo..`,
    };
    const stick = `
        ..obbbo..
        ..obdbo..
        ..oddbo..
        ...oko...
        ...oko...
        ...okn...
        ...okn...
        ...oko...
        ....o....`;
    const rows = flames[band].trim().split('\n').map((r) => r.trim()).concat(stick.trim().split('\n').map((r) => r.trim()));
    return parseSprite(rows.join('\n'), L({
      w: GO[4]!, y: GO[5]!, Y: GO[6]!, W: GO[7]!, r: GO[2]!, e: BL[5]!, s: S[5]!,
      b: RU[2]!, d: RU[1]!, k: RU[4]!, n: RU[2]!,
    }));
  });
}

export const ICON = {
  ration: () => cachedBuffer('fp/hud/i/ration', () => parseSprite(`
    ..oooo..
    .oHhhho.
    oHhmhmho
    ohhhhhdo
    ohmhdhdo
    .oddddo.
    ..oooo..`, L({ H: RU[6]!, h: RU[5]!, m: RU[3]!, d: RU[3]! }))),
  torches: () => cachedBuffer('fp/hud/i/torches', () => parseSprite(`
    ..oyo...
    .oyYyo..
    .orror..
    .obbo...
    ..oko...
    ..oko...
    ..oko...
    ...o....`, L({ y: GO[5]!, Y: GO[7]!, r: GO[3]!, b: RU[2]!, k: RU[4]! }))),
  coin: () => cachedBuffer('fp/hud/i/coin', () => parseSprite(`
    ..ooo..
    .oYyyo.
    oYyGydo
    oyGyydo
    oyyyddo
    .odddo.
    ..ooo..`, L({ Y: GO[7]!, y: GO[5]!, G: GO[6]!, d: GO[3]! }))),
  skull: () => cachedBuffer('fp/hud/i/skull', () => parseSprite(`
    .ooooo.
    oBBBBbo
    oxxBxxo
    oxxbxxo
    obbnbbo
    .ommmo.
    .omomo.
    ..ooo..`, L({ B: BN[6]!, b: BN[4]!, x: INK, n: S[2]!, m: BN[3]! }))),
  stairs: () => cachedBuffer('fp/hud/i/stairs', () => parseSprite(`
    ooooooo
    obbbbbo
    obooooo
    obbo...
    oooo...`, L({ b: ST[5]! }))),
};

/** Status glyphs (5×5, drawn in the status colour role with an ink outline → 7×7). */
const STATUS_GLYPH: Record<string, [string, number]> = {
  bleed: ['..#../.###./.###./#####/.###.', BL[6]!],
  blight: ['.###./#.#.#/#####/.#.#./.###.', SI[6]!],
  burn: ['..#../.#.#./.###./#####/.###.', GO[5]!],
  frostbite: ['#.#.#/.###./##.##/.###./#.#.#', TE[7]!],
  shocked: ['..##./.##../####./..##./.##..', ST[8]!],
  stun: ['#...#/.#.#./..#../.#.#./#...#', BN[7]!],
  blind: ['...../.###./#.#.#/.###./.....', S[8]!],
  marked: ['.###./#...#/#.#.#/#...#/.###.', BL[7]!],
  guard: ['#####/#####/#####/.###./..#..', ST[6]!],
  riposte: ['#...#/.#.#./..#../.#.#./#...#', ST[6]!],
  regen: ['..#../..#../#####/..#../..#..', SI[5]!],
  hallowed: ['.###./#...#/.###./..#../.###.', GO[7]!],
  frenzy: ['#.#.#/#.#.#/#####/.###./..#..', BL[6]!],
  drowning: ['..#../.#.../...../#.#.#/.#.#.', TE[6]!],
  stress: ['#...#/.#.#./#####/.#.#./#...#', VI[5]!],
};

export function statusIcon(id: string): PixelBuffer {
  return cachedBuffer(`fp/hud/status/${id}`, () => {
    const [rows, col] = STATUS_GLYPH[id] ?? ['.###./#...#/..##./...../..#..', BN[6]!];
    const g = new PixelBuffer(7, 7);
    rows.split('/').forEach((r, y) => {
      for (let x = 0; x < r.length; x++) if (r[x] === '#') g.set(x + 1, y + 1, col);
    });
    // a darker lower-right half for a touch of volume
    for (let y = 4; y < 6; y++) for (let x = 1; x < 6; x++) if (g.get(x, y) === col && x + y > 7) g.set(x, y, shiftDown(col));
    return outline(g, { diagonal: true });
  });
}

const shiftDown = (c: number): number => {
  for (const r of Object.values(PAL)) {
    const i = r.indexOf(c);
    if (i > 0) return r[i - 1]!;
  }
  return c;
};

export type Intent = 'attack' | 'defend' | 'buff' | 'curse';

/** Intent marker: a 11×11 iron roundel with a glyph (sword / shield / rising arrow / eye). */
export function intentIcon(kind: Intent): PixelBuffer {
  return cachedBuffer(`fp/hud/intent/${kind}`, () => {
    const g = new PixelBuffer(11, 11);
    g.fillCircle(5.5, 5.5, 5.4, (x, y) => (x + y < 9 ? ST[3]! : ST[2]!));
    g.strokeEllipse(0, 0, 11, 11, INK);
    g.set(3, 2, ST[5]!);
    g.set(2, 3, ST[5]!);
    const glyph: Record<Intent, [string, Record<string, number>]> = {
      attack: [`
        ......W
        .....Wl
        ....Wl.
        .g.Wl..
        ..gl...
        .rgg...
        r......`, { W: BN[7]!, l: ST[6]!, g: GO[4]!, r: BL[5]! }],
      defend: [`
        .WWWWW.
        WlllllW
        WlrrrlW
        WlrrrlW
        .WlrlW.
        ..WlW..
        ...W...`, { W: ST[7]!, l: ST[5]!, r: BL[4]! }],
      buff: [`
        ...Y...
        ..YYY..
        .YYYYY.
        ...g...
        ..Yg...
        ...Y...
        ..g....`, { Y: GO[6]!, g: GO[4]! }],
      curse: [`
        .......
        ..vvv..
        .vWWWv.
        vWWkWWv
        .vWWWv.
        ..vvv..
        .......`, { v: VI[5]!, W: VI[6]!, k: INK }],
    };
    const [rows, leg] = glyph[kind];
    g.blit(parseSprite(rows, leg), 2, 2);
    return g;
  });
}

// ---- buttons -----------------------------------------------------------------------------------------------------

export type ButtonGlyph = 'speed1' | 'speed2' | 'speed4' | 'pause' | 'play' | 'flee' | 'tactics';

/** An 18×18 iron button; `active` = gold inner glow, `pressed` = 1 px down. */
export function drawButton(buf: PixelBuffer, x: number, y: number, glyph: ButtonGlyph, state: { active?: boolean; danger?: boolean } = {}): void {
  const w = 18;
  const h = 18;
  buf.fillRect(x, y, w, h, INK);
  buf.fillRect(x + 1, y + 1, w - 2, h - 2, (px, py) => (py < y + 8 ? ST[3]! : ST[2]!));
  buf.hline(x + 1, x + w - 2, y + 1, ST[6]!);
  buf.vline(x + 1, y + 1, y + h - 2, ST[5]!);
  buf.hline(x + 1, x + w - 2, y + h - 2, ST[1]!);
  buf.vline(x + w - 2, y + 2, y + h - 2, ST[1]!);
  if (state.active) {
    buf.strokeRect(x + 2, y + 2, w - 4, h - 4, GO[3]!);
  }
  const c = state.danger ? BL[6]! : state.active ? GO[6]! : BN[6]!;
  const d = state.danger ? BL[3]! : state.active ? GO[3]! : BN[3]!;
  const cx = x + 9;
  const cy = y + 9;
  switch (glyph) {
    case 'pause':
      buf.fillRect(cx - 4, cy - 4, 3, 8, c);
      buf.fillRect(cx + 1, cy - 4, 3, 8, c);
      buf.vline(cx - 2, cy - 4, cy + 3, d);
      buf.vline(cx + 3, cy - 4, cy + 3, d);
      break;
    case 'play':
      buf.fillPolygon([[cx - 3, cy - 5], [cx + 4, cy], [cx - 3, cy + 5]], c);
      break;
    case 'flee': {
      // an open door with a running arrow
      buf.fillRect(cx - 5, cy - 6, 7, 12, RU[2]!);
      buf.fillRect(cx - 4, cy - 5, 5, 11, S[0]!);
      buf.fillPolygon([[cx - 4, cy - 5], [cx - 1, cy - 4], [cx - 1, cy + 6], [cx - 4, cy + 6]], RU[4]!);
      buf.hline(cx + 1, cx + 5, cy, c);
      buf.line(cx + 3, cy - 2, cx + 5, cy, c);
      buf.line(cx + 3, cy + 2, cx + 5, cy, c);
      break;
    }
    case 'tactics':
      for (let i = 0; i < 3; i++) {
        buf.hline(cx - 4, cx + 4, cy - 4 + i * 4, c);
        buf.set(cx - 5, cy - 4 + i * 4, d);
      }
      break;
    default: {
      const n = glyph === 'speed1' ? 1 : glyph === 'speed2' ? 2 : 3;
      const tw = n * 4 - 1;
      for (let i = 0; i < n; i++) buf.fillPolygon([[cx - Math.ceil(tw / 2) + i * 4, cy - 4], [cx - Math.ceil(tw / 2) + i * 4 + 3, cy], [cx - Math.ceil(tw / 2) + i * 4, cy + 4]], c);
    }
  }
}

// ---- portrait chips ---------------------------------------------------------------------------------------------

type ChipFace = 'hero' | 'skull' | 'ghoul' | 'rat' | 'hood' | 'helm' | 'hound' | 'thrall' | 'fish' | 'priest';

function faceOf(kind: string): ChipFace {
  if (kind === 'hero') return 'hero';
  if (/skeleton/.test(kind)) return 'skull';
  if (/ghoul/.test(kind)) return 'ghoul';
  if (/rat/.test(kind)) return 'rat';
  if (/knight|executioner/.test(kind)) return 'helm';
  if (/hound|beast|wolf/.test(kind)) return 'hound';
  if (/thrall|vampire/.test(kind)) return 'thrall';
  if (/fish|eel|drowned|abyssal/.test(kind)) return 'fish';
  if (/priest|vicar|zealot|flagellant/.test(kind)) return 'priest';
  return 'hood';
}

const FACES: Record<ChipFace, [string, Record<string, number>]> = {
  hero: [`
    ............
    ...kkkkkk...
    .kkKKKKKKkk.
    kHHHHHHHHHHk
    ...kkkkkk...
    ...fFFFFf...
    ...fxFFxf...
    ...fFFFFf...
    ....fFFf....
    ..rrrrrrrr..
    .rrRRRRRRrr.
    .rrRRRRRRrr.`, { k: S[1]!, K: S[2]!, H: BN[3]!, f: FL[3]!, F: FL[4]!, x: S[0]!, r: BL[2]!, R: BL[4]! }],
  skull: [`
    ............
    ...bBBBBb...
    ..bBWBBBBb..
    ..bBBBBBBb..
    ..bxxBbxxb..
    ..bxtbbxtb..
    ..bbbnnbbb..
    ...bmbbmb...
    ...mbmbmb...
    ....mmmm....
    ............
    ............`, { b: BN[4]!, B: BN[5]!, W: BN[7]!, x: INK, t: TE[7]!, n: S[1]!, m: BN[2]! }],
  ghoul: [`
    ............
    ....gggg....
    ..ggGGGGgg..
    .gGGGGGGGGg.
    .gGxGGGGxGg.
    .gGyGGGGyGg.
    ..gGGnnGGg..
    ..gmmmmmmg..
    ..gmWmWmWg..
    ...gmmmmg...
    ....gggg....
    ............`, { g: SI[2]!, G: SI[3]!, x: INK, y: GO[6]!, n: S[1]!, m: BL[1]!, W: BN[5]! }],
  rat: [`
    ............
    .ee......ee.
    .eEe....eEe.
    ..ebbbbbbe..
    ..bBBBBBBb..
    .bBrBBBBrBb.
    .bBBBBBBBBb.
    ..bBBBBBBb..
    ...bBBBBb...
    ....bppb....
    .....pp.....
    ............`, { e: RU[2]!, E: FL[3]!, b: RU[1]!, B: RU[3]!, r: BL[6]!, p: FL[3]! }],
  hood: [`
    ....hhhh....
    ...hHHHHh...
    ..hHHhhHHh..
    ..hHhkkhHh..
    .hHhkkkkhHh.
    .hHkekkekHh.
    .hHkkkkkkHh.
    .hHhkkkkhHh.
    hHHhhkkhhHHh
    hHHHhhhhHHHh
    hHHHHHHHHHHh
    hhHHHHHHHHhh`, { h: VI[1]!, H: VI[3]!, k: INK, e: BL[6]! }],
  helm: [`
    ....ssss....
    ..sSSSSSSs..
    .sSWSSSSSSs.
    .sSSSSSSSSs.
    .sSSSSSSSSs.
    .ssxxxxxxss.
    .sSSSSSSSSs.
    .sSSsSSsSSs.
    .sSSsSSsSSs.
    ..sSSSSSSs..
    ...ssssss...
    ............`, { s: ST[2]!, S: ST[4]!, W: ST[7]!, x: INK }],
  hound: [`
    ............
    .ee.....ee..
    .eEe...eEe..
    ..eRRRRRe...
    .RRRRRRRRR..
    .RyRRRRyRR..
    .RRRRRRRRRR.
    ..RRRRnnnnn.
    ..RRRRnmmmn.
    ...RRRRWmW..
    ....RRRR....
    ............`, { e: RU[2]!, E: BL[3]!, R: RU[3]!, y: GO[6]!, n: RU[1]!, m: BL[2]!, W: BN[6]! }],
  thrall: [`
    ....dddd....
    ..ddddddddd.
    .ddFFFFFFdd.
    .dFFFFFFFFd.
    .dFFFFFFFFd.
    .dFrFFFFrFd.
    ..FFFFFFFF..
    ..FFFFnFFF..
    ...FbWWbF...
    ....FbbF....
    ..ccccccccc.
    .cccCCCCcccc`, { d: S[1]!, F: FL[4]!, r: BL[7]!, n: FL[2]!, b: BL[3]!, W: BN[7]!, c: BL[1]!, C: BL[3]! }],
  fish: [`
    ............
    ...tttttt...
    ..tTTTTTTt..
    .tTTTTTTTTt.
    .tTWTTTTWTt.
    .tTkTTTTkTt.
    .tTTTTTTTTt.
    ..tmmmmmmt..
    ..tmWmWmmt..
    ...tmmmmt...
    ....tttt....
    ............`, { t: TE[2]!, T: TE[4]!, W: TE[7]!, k: INK, m: TE[1]! }],
  priest: [`
    .....gg.....
    ....gGGg....
    ...rrrrrr...
    ..rRRRRRRr..
    ..rRFFFFRr..
    ..rFkFFkFr..
    ..rFFFFFFr..
    ..rRFbbFRr..
    .rRRRRRRRRr.
    .rRRRgGRRRr.
    rRRRRgGRRRRr
    rRRRRgGRRRRr`, { g: GO[3]!, G: GO[5]!, r: BL[2]!, R: BL[4]!, F: FL[4]!, k: INK, b: BL[5]! }],
};

/**
 * A 14×14 turn-order chip: ink frame, bevel, the portrait, a 1 px HP sliver along the bottom. `acting` gets a
 * gold frame; heroes a bone frame; enemies iron.
 */
export function portraitChip(kind: string, hpFrac: number, acting: boolean): PixelBuffer {
  const g = new PixelBuffer(14, 15);
  const face = faceOf(kind);
  const frame = acting ? GO[5]! : face === 'hero' ? BN[5]! : ST[4]!;
  const frameD = acting ? GO[3]! : face === 'hero' ? BN[3]! : ST[2]!;
  g.fillRect(0, 0, 14, 14, INK);
  g.hline(1, 12, 1, frame);
  g.vline(1, 1, 12, frame);
  g.hline(1, 12, 12, frameD);
  g.vline(12, 1, 12, frameD);
  g.fillRect(2, 2, 10, 10, face === 'hero' ? RU[2]! : S[2]!);
  const [rows, leg] = FACES[face];
  const p = parseSprite(rows, { ...leg });
  // the 12×12 face cropped into the 10×10 window
  g.blit(p.crop(1, 1, 10, 10), 2, 2, { clipToDest: true });
  // HP sliver
  g.fillRect(0, 13, 14, 2, INK);
  const fw = Math.round(clamp(hpFrac, 0, 1) * 12);
  if (fw > 0) g.hline(1, fw, 13, hpFrac < 0.3 ? BL[6]! : BL[4]!);
  if (hpFrac <= 0) {
    g.line(2, 2, 11, 11, BL[5]!);
    g.line(11, 2, 2, 11, BL[5]!);
  }
  return g;
}

// ---- body diagram -----------------------------------------------------------------------------------------------

export type PartState = 'ok' | 'hurt' | 'mangled' | 'severed';
export type BodyParts = { head: PartState; torso: PartState; armL: PartState; armR: PartState; legL: PartState; legR: PartState };
export type EyeState = 'intact' | 'injured' | 'lost';

const PART_FILL: Record<PartState, [number, number, number]> = {
  ok: [BN[5]!, BN[4]!, BN[3]!],
  hurt: [GO[5]!, GO[4]!, GO[3]!],
  mangled: [BL[6]!, BL[5]!, BL[3]!],
  severed: [S[3]!, S[2]!, S[2]!],
};

/**
 * The mini body diagram (front view, the hero's RIGHT side on the LEFT of the picture), 24×48. Parts are filled by
 * state (ok bone, hurt amber, mangled blood, severed: a ghost outline and a bleeding stump), eyes on the head.
 */
export function bodyDiagram(parts: BodyParts, eyes: readonly [EyeState, EyeState] = ['intact', 'intact']): PixelBuffer {
  const key = `fp/hud/body/${Object.values(parts).join(',')}/${eyes.join(',')}`;
  return cachedBuffer(key, () => {
    const g = new PixelBuffer(24, 48);
    const shapes: Record<keyof BodyParts, (x: number, y: number) => boolean> = {
      head: (x, y) => ((x - 11.5) / 4.2) ** 2 + ((y - 5) / 4.6) ** 2 <= 1,
      torso: (x, y) => y >= 11 && y <= 25 && x >= 7 + (y > 20 ? 1 : 0) && x <= 16 - (y > 20 ? 1 : 0),
      armR: (x, y) => y >= 11 && y <= 28 && x >= 3 + Math.floor((y - 11) / 9) && x <= 5 + Math.floor((y - 11) / 9),
      armL: (x, y) => y >= 11 && y <= 28 && x >= 18 - Math.floor((y - 11) / 9) && x <= 20 - Math.floor((y - 11) / 9),
      legR: (x, y) => y >= 27 && y <= 45 && x >= 7 && x <= 10,
      legL: (x, y) => y >= 27 && y <= 45 && x >= 13 && x <= 16,
    };
    const neck = (x: number, y: number) => y >= 9 && y <= 10 && x >= 10 && x <= 13;
    const order: (keyof BodyParts)[] = ['torso', 'armR', 'armL', 'legR', 'legL', 'head'];
    for (const p of order) {
      const st = parts[p];
      const [hi, mid, lo] = PART_FILL[st];
      for (let y = 0; y < 48; y++) {
        for (let x = 0; x < 24; x++) {
          if (!shapes[p](x, y)) continue;
          if (st === 'severed') {
            // ghost: dotted outline only
            const edge = !shapes[p](x - 1, y) || !shapes[p](x + 1, y) || !shapes[p](x, y - 1) || !shapes[p](x, y + 1);
            if (edge && (x + y) % 2 === 0) g.set(x, y, S[4]!);
            continue;
          }
          const left = !shapes[p](x - 1, y) || !shapes[p](x, y - 1);
          const right = !shapes[p](x + 1, y) || !shapes[p](x, y + 1);
          g.set(x, y, left ? hi : right ? lo : mid);
        }
      }
    }
    for (let y = 9; y <= 10; y++) for (let x = 10; x <= 13; x++) if (neck(x, y)) g.set(x, y, PART_FILL[parts.torso === 'severed' ? 'ok' : parts.torso][2]);
    // stumps: a blood ring where a severed limb joined
    const stump: Partial<Record<keyof BodyParts, readonly [number, number, number]>> = {
      armR: [3, 11, 3],
      armL: [18, 11, 3],
      legR: [7, 27, 4],
      legL: [13, 27, 4],
    };
    for (const [p, s] of Object.entries(stump) as [keyof BodyParts, readonly [number, number, number]][]) {
      if (parts[p] !== 'severed') continue;
      g.hline(s[0], s[0] + s[2] - 1, s[1], BL[6]!);
      g.set(s[0] + 1, s[1] + 1, BL[5]!);
      g.set(s[0] + 1, s[1] + 3, BL[4]!);
    }
    // internal seams (shoulders, belt) in the ramp darks
    if (parts.torso !== 'severed') g.hline(8, 15, 20, PART_FILL[parts.torso][2]);
    // eyes
    const eyeC = (e: EyeState): number => (e === 'intact' ? TE[7]! : e === 'injured' ? GO[6]! : INK);
    if (parts.head !== 'severed') {
      g.set(10, 5, eyeC(eyes[0]));
      g.set(13, 5, eyeC(eyes[1]));
      if (eyes[0] === 'lost') g.set(10, 6, BL[5]!);
      if (eyes[1] === 'lost') g.set(13, 6, BL[5]!);
    }
    return outline(g);
  });
}

// ---- slots ----------------------------------------------------------------------------------------------------

export interface SlotItem {
  id: HudItemId;
  rarity?: Rarity;
  count?: number;
}
export type SlotEntry = HudItemId | SlotItem | null | undefined;

export function slotItem(e: SlotEntry): SlotItem | undefined {
  if (!e) return undefined;
  return typeof e === 'string' ? { id: e } : e;
}

/**
 * A one-item slot (belt / pocket / off hand): an iron-rimmed well `size` px square holding the item's icon; a
 * multi-cell icon is cropped around its most telling part (the flame of a torch, the glass of a lantern).
 */
export function drawSlot(buf: PixelBuffer, x: number, y: number, entry: SlotEntry, opts: { size?: number; hotkey?: string; empty?: string } = {}): void {
  const size = opts.size ?? CELL + 2;
  const it = slotItem(entry);
  buf.fillRect(x - 1, y - 1, size + 2, size + 2, INK);
  drawItemWell(buf, x, y, size, size, it?.rarity);
  if (it) {
    const icon = itemIconBuffer(it.id);
    const anchorTop = it.id === 'torch' || it.id === 'torch_bundle' || it.id === 'silver_chalice' || it.id === 'cursed_idol';
    const sw = Math.min(icon.w, size);
    const sh = Math.min(icon.h, size);
    const sx = Math.floor((icon.w - sw) / 2);
    const sy = anchorTop ? 0 : Math.floor((icon.h - sh) / 2);
    buf.blit(icon.crop(sx, sy, sw, sh), x + Math.floor((size - sw) / 2), y + Math.floor((size - sh) / 2));
    if (it.count !== undefined && it.count > 1) inkText(buf, String(it.count), x + size - 2, y + size - 6, BN[6]!, { align: 'right' });
  } else if (opts.empty) {
    text(buf, opts.empty, x + size / 2, y + size / 2 - 2, S[5]!, { align: 'center' });
  }
  if (opts.hotkey) inkText(buf, opts.hotkey, x + 2, y + 2, GO[5]!);
}

/** Colour for a light band name. */
export function bandColor(band: FpLightBand): number {
  return { radiant: GO[6]!, dim: GO[4]!, shadowy: BN[4]!, dark: S[7]!, pitch_black: VI[5]! }[band];
}

/** The light meter: torch icon, 10-segment bar (flame ramp), band name under it. Draws at (x, y), ~ 96×20. */
export function lightMeter(buf: PixelBuffer, x: number, y: number, light: number, band: FpLightBand, opts: { compact?: boolean } = {}): void {
  buf.blit(torchIcon(band), x, y);
  const bx = x + 11;
  const segW = opts.compact ? 5 : 7;
  const segs = 10;
  const bw = segs * segW + 1;
  buf.fillRect(bx, y + 2, bw + 1, 7, INK);
  const lit = Math.round((clamp(light, 0, 100) / 100) * segs * 2) / 2; // half segments
  for (let i = 0; i < segs; i++) {
    const sx = bx + 1 + i * segW;
    const on = i + 1 <= lit ? 1 : i + 0.5 <= lit ? 0.5 : 0;
    const t = i / (segs - 1);
    const hot = t > 0.75 ? 7 : t > 0.5 ? 6 : t > 0.25 ? 5 : 4;
    for (let yy = 0; yy < 5; yy++) {
      for (let xx = 0; xx < segW - 1; xx++) {
        let c: number;
        if (on === 0 || (on === 0.5 && xx >= (segW - 1) / 2)) c = yy === 0 ? S[3]! : S[2]!;
        else c = yy === 0 ? GO[Math.min(7, hot)]! : yy === 4 ? GO[hot - 3]! : GO[hot - 1]!;
        buf.set(sx + xx, y + 3 + yy, c);
      }
    }
  }
  // band thresholds as notches (25 / 50 / 75)
  for (const p of [2.5, 5, 7.5]) buf.set(bx + 1 + Math.round(p * segW) - 1, y + 9, BN[3]!);
  if (!opts.compact) {
    const name = band.replace('_', ' ');
    inkText(buf, name, bx, y + 11, bandColor(band));
    inkText(buf, String(Math.round(light)), bx + bw + 4, y + 3, BN[6]!);
  } else {
    inkText(buf, String(Math.round(light)), bx + bw + 3, y + 3, bandColor(band));
  }
}

