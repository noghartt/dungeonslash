// Toolkit demo entries for the gallery (`gallery.html#toolkit`): every primitive, shown the way it should be used.

import type { GalleryEntry } from './gallery-types';
import { PixelBuffer } from './buffer';
import { putBuffer } from './canvas';
import { bayer8, ditherRamp } from './dither';
import { drawText, textBuffer } from './font';
import { boneFrame, divider, ironFrame, parchmentPanel, waxSeal } from './frames';
import { AMBIENT, LIGHT, LightMap } from './light';
import { MAT, shader } from './materials';
import { nineSliceBuffer } from './nine-slice';
import { INK, PAL, rgba, shiftColor } from './palette';
import { outline, quantize, rim, shade, swapRamp } from './post';
import { fbm2, valueNoise2 } from './prng';
import { renderRig, sampleClip, solve, stepTime } from './rig';
import { parseSprite } from './sprite';
import { HERO_ATTACK, HERO_RIG, HERO_SIZE, HERO_SKELETON, heroIdlePose } from './styleframe/hero';
import { drawBurst, drawSmear, drawWallDrips, poolDecal, splatDecal } from './styleframe/gore';

const BG = PAL.stone[1]!;
const LABEL = PAL.bone[4]!;

const once = <T>(f: () => T): (() => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};

/** The DSL example used in ART_DIRECTION.md. */
export const DEMO_SKULL = once(() =>
  parseSprite(
    `
    ..bBBBBb..
    .bBwwBBBb.
    bBwBBBBBbm
    bBBBBBBbbm
    bxxxBBxxxm
    bxxxbbxxxd
    mbbbnnbbbd
    .mbbnnbbd.
    ..dmBmBd..
    ..d.d.d...
    `,
    { w: PAL.bone[7]!, B: PAL.bone[6]!, b: PAL.bone[5]!, m: PAL.bone[4]!, d: PAL.bone[3]!, x: INK, n: PAL.stone[1]! },
  ),
);

function spriteSheet(): PixelBuffer {
  const g = new PixelBuffer(232, 64).clear(BG);
  const base = DEMO_SKULL();
  const cell = (i: number, buf: PixelBuffer, label: string) => {
    const x = 6 + i * 28;
    const pad = new PixelBuffer(14, 14).blit(buf, 2, 2);
    g.blit(pad, x, 12);
    drawText(g, label, x, 32, LABEL);
  };
  drawText(g, 'SPRITE DSL + POST', 6, 3, PAL.bone[6]!);
  cell(0, base, 'RAW');
  cell(1, outline(base.clone()), 'INK');
  cell(2, outline(base.clone(), { color: 'selective' }), 'SEL');
  cell(3, new PixelBuffer(base.w, base.h).blit(base, 0, 0, { flipX: true }), 'FLIP');
  cell(4, shade(base.clone(), -2), '-2');
  cell(5, outline(rim(base.clone(), [-1, 0], (c) => shiftColor(c, 1))), 'RIM');
  cell(6, outline(swapRamp(base.clone(), 'bone', 'teal')), 'GHOST');
  cell(7, outline(swapRamp(base.clone(), 'bone', 'gold', -1)), 'RELIC');
  // second row: rarity/biome swaps
  const swaps: [string, 'sick' | 'violet' | 'blood' | 'steel'][] = [
    ['BLIGHT', 'sick'],
    ['VOID', 'violet'],
    ['BLOOD', 'blood'],
    ['IRON', 'steel'],
  ];
  swaps.forEach(([label, r], i) => {
    const x = 6 + i * 28;
    g.blit(outline(new PixelBuffer(14, 14).blit(swapRamp(base.clone(), 'bone', r), 2, 2)), x, 40);
    drawText(g, label, x + 15, 45, LABEL);
  });
  return g;
}

function primitivesSheet(): PixelBuffer {
  const g = new PixelBuffer(240, 112).clear(BG);
  drawText(g, 'PRIMITIVES', 6, 3, PAL.bone[6]!);
  // lines at many angles
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.line(30, 40, Math.round(30 + Math.cos(a) * 18), Math.round(40 + Math.sin(a) * 18), i % 2 ? PAL.steel[6]! : PAL.bone[5]!);
  }
  // ellipses
  g.fillEllipse(56, 22, 20, 14, PAL.blood[3]!);
  g.strokeEllipse(56, 22, 20, 14, PAL.blood[6]!);
  g.fillEllipse(80, 24, 9, 9, PAL.gold[4]!);
  g.strokeEllipse(92, 22, 13, 30, PAL.teal[5]!);
  // polygon: a gothic lancet window
  g.fillPolygon([[112, 52], [112, 34], [120, 18], [128, 34], [128, 52]], PAL.stone[5]!);
  g.fillPolygon([[115, 52], [115, 36], [120, 25], [125, 36], [125, 52]], PAL.violet[2]!);
  // capsules with materials
  const mats: [string, (typeof MAT)[keyof typeof MAT]][] = [
    ['BONE', MAT.bone],
    ['STEEL', MAT.steel],
    ['RUST', MAT.rustyIron],
    ['LEATH', MAT.leather],
    ['CLOTH', MAT.cloth],
    ['FLESH', MAT.flesh],
    ['GOLD', MAT.gold],
    ['BLOOD', MAT.blood],
  ];
  mats.forEach(([label, m], i) => {
    const x = 10 + i * 28;
    g.capsule(x + 4, 66, x + 12, 90, 4, 3, shader(m));
    drawText(g, label, x - 2, 98, LABEL);
  });
  outline(g, { where: (c) => c !== BG });
  return g;
}

function ditherSheet(): PixelBuffer {
  const g = new PixelBuffer(240, 100).clear(BG);
  drawText(g, 'ORDERED DITHER', 6, 3, PAL.bone[6]!);
  const ramps: (keyof typeof PAL)[] = ['stone', 'gold', 'blood', 'teal'];
  ramps.forEach((r, i) => {
    const y = 14 + i * 12;
    g.fillRect(6, y, 110, 9, (x) => PAL[r][Math.min(PAL[r].length - 1, Math.floor(((x - 6) / 110) * PAL[r].length))]!);
    g.fillRect(122, y, 110, 9, (x, yy) => ditherRamp(PAL[r], (x - 122) / 109, x, yy, 8));
  });
  drawText(g, 'BANDS', 6, 64, LABEL);
  drawText(g, 'BAYER 8X8', 122, 64, LABEL);
  // stipple transparency (fog) over a pattern
  g.fillRect(6, 74, 226, 20, (x, y) => ((x >> 3) + (y >> 3)) % 2 ? PAL.stone[4]! : PAL.stone[2]!);
  for (let y = 74; y < 94; y++) {
    for (let x = 6; x < 232; x++) {
      const a = ((x - 6) / 226) * (0.4 + fbm2(x / 14, y / 6, 3) * 0.8);
      if (a > bayer8(x, y)) g.set(x, y, PAL.stone[8]!);
    }
  }
  return g;
}

function framesSheet(): PixelBuffer {
  const g = new PixelBuffer(260, 128).clear(PAL.stone[0]!);
  const iron = nineSliceBuffer(ironFrame(), 92, 50);
  const bone = nineSliceBuffer(boneFrame(), 76, 50);
  const parch = nineSliceBuffer(parchmentPanel(), 70, 50);
  g.blit(iron, 4, 4);
  drawText(g, 'IRON', 14, 14, PAL.bone[5]!);
  g.blit(nineSliceBuffer(ironFrame(), 24, 24), 14, 22);
  g.blit(nineSliceBuffer(ironFrame(), 24, 24), 40, 22);
  g.blit(bone, 100, 4);
  drawText(g, 'BONE', 116, 16, PAL.bone[5]!);
  g.blit(parch, 182, 4);
  drawText(g, 'PARCHMENT', 190, 14, PAL.rust[2]!);
  drawText(g, 'SCROLL OF\nPYRE', 190, 24, PAL.blood[3]!);
  g.blit(waxSeal(), 236, 38);
  g.blit(nineSliceBuffer(ironFrame(), 160, 60), 4, 62);
  g.blit(divider(140, 'iron'), 14, 70);
  drawText(g, 'THE BONE WARDEN STIRS', 20, 80, PAL.bone[6]!, { shadow: INK });
  g.blit(divider(140, 'bone'), 14, 88);
  g.blit(waxSeal(), 146, 100);
  g.blit(nineSliceBuffer(boneFrame(), 84, 60), 170, 62);
  return g;
}

function fontSheet(): PixelBuffer {
  const g = new PixelBuffer(200, 64).clear(BG);
  drawText(g, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 4, 4, PAL.bone[6]!);
  drawText(g, '0123456789 .,:;!?-+=_/()%\'"#<>*', 4, 12, PAL.bone[5]!);
  drawText(g, 'YOU DIED', 4, 22, PAL.blood[6]!, { scale: 2, shadow: INK });
  g.blit(textBuffer('-27', PAL.blood[6]!, { scale: 2 }), 80, 20);
  g.blit(textBuffer('CRIT 54!', PAL.gold[6]!), 112, 24);
  g.blit(textBuffer('+12', PAL.sick[6]!), 160, 24);
  drawText(g, 'THE GHOUL\'S CLAWS OPEN\nYOUR LEFT EYE.', 4, 42, PAL.bone[4]!);
  return g;
}

function rigDebug(t: number): PixelBuffer {
  const g = new PixelBuffer(320, 134).clear(BG);
  drawText(g, 'RIG: BONES / POSE / SEVER', 4, 3, PAL.bone[6]!);
  // skeleton debug view following the attack clip
  const pose = sampleClip(HERO_ATTACK, stepTime(t, 12) % 1600);
  const xf = solve(HERO_SKELETON, pose, 46, 126);
  for (const b of Object.values(xf)) {
    g.line(Math.round(b.x0), Math.round(b.y0), Math.round(b.x1), Math.round(b.y1), b.name.endsWith('B') ? PAL.teal[3]! : PAL.teal[6]!);
    g.set(Math.round(b.x0), Math.round(b.y0), PAL.gold[6]!);
  }
  const [ox, oy] = HERO_SIZE.origin;
  // the hunter with the same pose
  g.blit(renderRig(HERO_RIG, pose, { w: HERO_SIZE.w, h: HERO_SIZE.h, origin: [ox, oy], t }), 98 - ox, 126 - oy);
  // severed: forearm and shin missing -> stumps
  const sev = renderRig(HERO_RIG, heroIdlePose(t), { w: HERO_SIZE.w, h: HERO_SIZE.h, origin: [ox, oy], t, severed: new Set(['foreF', 'shinB']) });
  g.blit(sev, 236 - ox, 126 - oy);
  drawText(g, 'SEVERED: FOREF SHINB', 226, 10, LABEL);
  return g;
}

function lightDemo(t: number): PixelBuffer {
  const W = 240;
  const H = 110;
  const g = new PixelBuffer(W, H);
  // albedo: a stone wall over a floor
  g.fillRect(0, 0, W, H, (x, y) => {
    if (y > 78) return PAL.stone[(x + y) % 7 === 0 ? 3 : 5]!;
    const brick = (y % 10 === 0 || (x + (Math.floor(y / 10) % 2) * 9) % 18 === 0) ? 2 : 5 + Math.round(valueNoise2(x / 5, y / 4, 2) * 2 - 1);
    return PAL.stone[brick]!;
  });
  for (let i = 0; i < 9; i++) g.blit(DEMO_SKULL(), 20 + i * 24, 52);
  const lm = new LightMap(W, H, { ambient: AMBIENT.crypt, steps: 6, edge: 0.5 });
  lm.render(
    [
      { x: 50, y: 40, radius: 70, color: LIGHT.torch, flicker: 0.15, seed: 1 },
      { x: 130, y: 70, radius: 40, color: LIGHT.ghost, intensity: 0.9 },
      { x: 200, y: 40, radius: 55, color: LIGHT.eldritch, flicker: 0.1, seed: 2 },
    ],
    t,
  );
  lm.apply(g);
  quantize(g);
  drawText(g, 'TORCH', 38, 100, PAL.bone[5]!);
  drawText(g, 'GHOST', 118, 100, PAL.bone[5]!);
  drawText(g, 'ELDRITCH', 184, 100, PAL.bone[5]!);
  return g;
}

function quantizeDemo(): PixelBuffer {
  const g = new PixelBuffer(240, 50).clear(BG);
  drawText(g, 'TRUE COLOUR', 4, 3, LABEL);
  drawText(g, 'PALETTE CLAMP', 4, 27, LABEL);
  const hue = (x: number, y: number) => {
    const h = x / 240;
    const v = 0.2 + (1 - (y % 14) / 14) * 0.8;
    const k = (n: number) => (n + h * 6) % 6;
    const f = (n: number) => v - v * 0.7 * Math.max(0, Math.min(k(n), 4 - k(n), 1));
    return rgba(f(5) * 255, f(3) * 255, f(1) * 255);
  };
  g.fillRect(0, 10, 240, 14, (x, y) => hue(x, y - 10));
  const q = new PixelBuffer(240, 14);
  q.fillRect(0, 0, 240, 14, hue);
  quantize(q);
  g.blit(q, 0, 34);
  return g;
}

function goreSheet(t: number): PixelBuffer {
  const g = new PixelBuffer(240, 110);
  g.fillRect(0, 0, 240, 110, (x, y) => (y < 50 ? PAL.stone[(Math.floor(x / 12) + Math.floor(y / 8)) % 2 ? 4 : 5]! : PAL.stone[y % 9 === 0 ? 2 : 4]!));
  drawWallDrips(g, 30, 14, 1);
  drawWallDrips(g, 60, 20, 2, 'undead');
  g.blit(splatDecal(3, 6), 90, 60);
  g.blit(splatDecal(4, 5, { kind: 'undead', dir: Math.PI }), 130, 74);
  g.blit(poolDecal(5, 60, 12), 10, 84);
  drawSmear(g, [[160, 64], [190, 70], [230, 66]], 3, 9);
  const burst = { x: 200, y: 30, floorY: 92, dir: -Math.PI / 2 - 0.4, spread: 0.8, speed: 0.2, count: 50, chips: 8, kind: 'fresh' as const, seed: 3 };
  drawBurst(g, burst, stepTime(t, 30) % 1400, g);
  drawText(g, 'DECALS + BURST', 4, 3, PAL.bone[6]!);
  return g;
}


// ---- reference icons (the bar for art-ui) -------------------------------------------------------------------

const ICON_VIAL = once(() =>
  parseSprite(
    `
    ......oooo......
    .....orRRro.....
    .....orrrro.....
    ......oggo......
    ......ogwo......
    .....oggggo.....
    ....ogwggggo....
    ...ogwgggggdo...
    ..ogwbbbbbbbdo..
    ..ogbBbbbbbbdo..
    ..owBHbbbbbbdo..
    ..ogbBbbbbbmdo..
    ..ogbbbbbbbmdo..
    ..ogbbbbbbmmdo..
    ..odbbbbbmmmdo..
    ...odmmmmmmdo...
    ....oddddddo....
    .....oooooo.....
    `,
    {
      o: INK, r: PAL.rust[3]!, R: PAL.rust[5]!, g: PAL.steel[4]!, w: PAL.steel[7]!, d: PAL.steel[2]!,
      b: PAL.blood[4]!, B: PAL.blood[6]!, H: PAL.blood[7]!, m: PAL.blood[2]!,
    },
  ),
);

const ICON_BLEED = once(() =>
  parseSprite(
    `
    ....oo......
    ...orro.....
    ...orRro....
    ..orRRro....
    ..orRwro.o..
    .orRRRrrooo.
    .orRRRrro.oo
    .orrRrrro...
    ..orrrro....
    ...oooo.....
    `,
    { o: INK, r: PAL.blood[4]!, R: PAL.blood[6]!, w: PAL.blood[7]! },
  ),
);

const ICON_BLIGHT = once(() =>
  parseSprite(
    `
    ....oooo....
    ..oossssoo..
    .osSSsssso..
    .osSwsoosso.
    osSsoxxoxsso
    ossoxxoxxso.
    .osssoossso.
    .ossmsmsmso.
    ..osmomomso.
    ...oooooo...
    `,
    { o: INK, s: PAL.sick[4]!, S: PAL.sick[6]!, w: PAL.sick[7]!, x: PAL.sick[1]!, m: PAL.sick[2]! },
  ),
);

/** A longsword for a 1x3 cell (24x72): blade with fuller and bright edges, steel crossguard, wrapped grip. */
function swordIcon(): PixelBuffer {
  const g = new PixelBuffer(24, 72);
  const cx = 12;
  for (let y = 4; y < 52; y++) {
    const hw = y < 10 ? Math.max(0, Math.floor((y - 3) / 2)) : 3;
    for (let x = cx - hw; x <= cx + hw; x++) {
      const u = x - cx;
      g.set(x, y, u === -hw ? PAL.steel[7]! : u === hw ? PAL.steel[3]! : u === 0 && y > 12 ? PAL.steel[2]! : u < 0 ? PAL.steel[6]! : PAL.steel[5]!);
    }
  }
  g.set(cx - 1, 30, PAL.steel[8]!);
  g.fillRect(cx - 8, 52, 17, 3, (x) => (x < cx ? PAL.steel[6]! : PAL.steel[4]!));
  g.hline(cx - 8, cx + 8, 54, PAL.steel[2]!);
  g.set(cx - 8, 52, PAL.gold[4]!);
  g.set(cx + 8, 52, PAL.gold[3]!);
  for (let y = 55; y < 66; y++) g.hline(cx - 1, cx + 1, y, y % 2 ? PAL.rust[2]! : PAL.rust[4]!);
  g.fillRect(cx - 2, 66, 5, 4, (x, y) => (x < cx && y < 68 ? PAL.gold[5]! : PAL.gold[3]!));
  // a smear of old blood near the tip
  g.set(cx + 1, 12, PAL.blood[3]!);
  g.set(cx + 2, 14, PAL.blood[2]!);
  g.set(cx + 1, 15, PAL.blood[4]!);
  return outline(g);
}

/** A plate cuirass for a 2x2 cell (48x48): gothic ridge, fluting, rivets, leather straps, rust. */
function cuirassIcon(): PixelBuffer {
  const g = new PixelBuffer(48, 48);
  const body: [number, number][] = [[10, 8], [18, 6], [24, 9], [30, 6], [38, 8], [41, 18], [37, 34], [34, 42], [14, 42], [11, 34], [7, 18]];
  g.fillPolygon(body, (x, y) => {
    const u = (x - 24) / 16;
    const fl = (Math.abs(x - 24) % 6 === 3 && y > 14) ? -1 : 0;
    const v = 6 - Math.abs(u + 0.25) * 3 - (y - 8) / 22 + fl + (bayer8(x, y) - 0.5) * 0.6;
    return PAL.steel[Math.max(1, Math.min(8, Math.round(v)))]!;
  });
  // central ridge, lit on the left
  g.vline(24, 10, 41, PAL.steel[7]!);
  g.vline(25, 10, 41, PAL.steel[3]!);
  // neck and arm openings, faulds
  g.fillEllipse(17, 4, 15, 8, 0);
  g.hline(14, 34, 36, PAL.steel[2]!);
  g.hline(14, 34, 39, PAL.steel[2]!);
  for (const [x, y] of [[13, 12], [35, 12], [15, 37], [33, 37], [18, 40], [30, 40]] as const) {
    g.set(x, y, PAL.steel[8]!);
    g.set(x + 1, y + 1, PAL.steel[2]!);
  }
  // shoulder straps and rust bloom
  g.fillRect(12, 6, 4, 5, PAL.rust[3]!);
  g.fillRect(32, 6, 4, 5, PAL.rust[2]!);
  for (const [x, y] of [[30, 28], [31, 29], [29, 30], [16, 22], [36, 20]] as const) g.set(x, y, PAL.rust[4]!);
  return outline(g);
}

/** Icons sitting in iron 24 px grid slots, the way the inventory shows them. */
function iconsSheet(): PixelBuffer {
  const g = new PixelBuffer(220, 100).clear(PAL.stone[1]!);
  drawText(g, 'ICONS IN 24 PX SLOTS', 4, 3, PAL.bone[6]!);
  const slot = (x: number, y: number, w: number, h: number) => g.blit(nineSliceBuffer(ironFrame(), w * 24, h * 24), x, y);
  slot(4, 12, 1, 1);
  g.blit(ICON_VIAL(), 4 + 4, 12 + 3);
  drawText(g, '1X1', 6, 40, LABEL);
  slot(36, 12, 1, 3);
  g.blit(swordIcon(), 36, 12);
  drawText(g, '1X3', 38, 88, LABEL);
  slot(68, 12, 2, 2);
  g.blit(cuirassIcon(), 68, 12);
  drawText(g, '2X2', 70, 64, LABEL);
  // status icons at 12x12 and the rarity text colours
  g.blit(new PixelBuffer(12, 12).blit(ICON_BLEED(), 0, 1), 126, 14);
  drawText(g, 'BLEED', 142, 17, PAL.blood[6]!);
  g.blit(new PixelBuffer(12, 12).blit(ICON_BLIGHT(), 0, 1), 126, 30);
  drawText(g, 'BLIGHT', 142, 33, PAL.sick[6]!);
  const rarities: [string, number][] = [
    ['COMMON', PAL.bone[5]!],
    ['MAGIC', PAL.teal[6]!],
    ['RARE', PAL.gold[6]!],
    ['CURSED', PAL.violet[6]!],
    ['RELIC', PAL.rust[7]!],
    ['DANGER', PAL.blood[6]!],
  ];
  rarities.forEach(([label, c], i) => drawText(g, label, 126 + (i % 2) * 44, 52 + Math.floor(i / 2) * 9, c));
  return g;
}

const staticEntry = (id: string, w: number, h: number, label: string, build: () => PixelBuffer, scale = 3): GalleryEntry => {
  const get = once(build);
  return { id, group: 'toolkit', w, h, scale, label, draw: (ctx) => putBuffer(ctx, get()) };
};

const animEntry = (id: string, w: number, h: number, label: string, render: (t: number) => PixelBuffer, scale = 3): GalleryEntry => ({
  id,
  group: 'toolkit',
  w,
  h,
  scale,
  label,
  animated: true,
  draw: (ctx, t) => putBuffer(ctx, render(t)),
});

export const toolkitEntries: GalleryEntry[] = [
  staticEntry('sprite_dsl', 232, 64, 'parseSprite, outline, flip, shade, rim, swapRamp', spriteSheet),
  staticEntry('primitives', 240, 112, 'line, ellipse, polygon, capsule x materials', primitivesSheet),
  staticEntry('dither', 240, 100, 'bands vs Bayer ramps, stipple transparency', ditherSheet),
  staticEntry('frames', 260, 128, 'nine-slice iron/bone/parchment, wax seal, dividers', framesSheet),
  staticEntry('icons', 220, 100, 'reference icons: 1x1 vial, 1x3 longsword, 2x2 cuirass in 24 px slots; 12 px status icons; rarity colours', iconsSheet),
  staticEntry('font', 200, 64, '3x5 pixel font, textBuffer', fontSheet),
  animEntry('rig', 320, 134, 'skeleton debug, posed rig, severed limbs', rigDebug),
  animEntry('light_map', 240, 110, 'LightMap: stepped + dithered, multiply, clamp', lightDemo),
  staticEntry('quantize', 240, 50, 'palette clamp (LUT)', quantizeDemo),
  animEntry('gore', 240, 110, 'splat/pool/smear/drips + burst', goreSheet),
];

