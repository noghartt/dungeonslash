// Scrolls (1×2) and tomes (2×2), one per spell (GDD §6). The school shows at a glance in the seal, ribbon and
// tome cover colour; the spell in its sigil (sigils.ts) inked on the sheet / embossed on the cover.

import type { SpellId } from '../../../../data/ids';
import { spellOfBase } from '../../../../data/ids';
import { M, PixelBuffer, bn, cyl, cylH, finish, go, line, mask, orb, polyD, polyX, px, ramp, rect, ru, sl, st } from '../kit';
import { chain, rivet } from '../parts';
import { SCHOOL_LOOK, SIGILS, schoolOf, smallSigil } from '../sigils';
import type { Draw } from './weapons';

export const scrollArt: Draw = (w, h, _relic, baseId) => {
  const g = new PixelBuffer(w, h);
  const spell = (spellOfBase(baseId ?? '') ?? 'ember_volley') as SpellId;
  const look = SCHOOL_LOOK[schoolOf(spell)];
  // the sheet between two rolls, ragged bottom edge, faint script
  polyD(g, [[5, 7], [19, 7], [19, 37], [5, 37]], M.parchment, 0.25);
  for (let y = 26; y < 36; y += 2) line(g, 7, y, 7 + ((y * 7) % 9) + 6, y, bn(3));
  // the sigil, inked in the school colour, with a darker under-stroke
  mask(g, SIGILS[spell], 8, 12, ramp(look.ramp, Math.max(1, look.seal - 3)));
  mask(g, SIGILS[spell], 7, 11, look.ink);
  // rolls
  cylH(g, 3, 3, 18, 5, M.parchment);
  px(g, 2, 4, bn(4));
  px(g, 2, 5, bn(3));
  px(g, 21, 4, bn(3));
  px(g, 21, 5, bn(2));
  cylH(g, 3, 36, 18, 5, M.parchment);
  // ribbon in the school colour hanging from the lower roll, with the wax seal
  for (let y = 40; y < 46; y++) {
    px(g, 14 + (y > 42 ? 1 : 0), y, ramp(look.ramp, look.seal - 1));
    px(g, 17 - (y > 43 ? 1 : 0), y, ramp(look.ramp, look.seal - 2));
  }
  orb(g, 15, 39, 4, 4, { ramp: look.ramp, base: look.seal, shadow: 2, light: 1 });
  const school = schoolOf(spell);
  if (school === 'holy') {
    // a cross embossed in the pale gold wax
    for (let i = -2; i <= 2; i++) px(g, 15, 39 + i, go(4));
    for (let i = -1; i <= 1; i++) px(g, 15 + i, 38, go(4));
  } else {
    mask(g, smallSigil(spell), 13, 37, ramp(look.ramp, look.seal - 2));
  }
  if (school === 'flame') {
    px(g, 13, 37, go(7)); // an ember in the wax
    px(g, 18, 41, go(6));
  }
  return finish(g);
};

export const tomeArt: Draw = (w, h, _relic, baseId) => {
  const g = new PixelBuffer(w, h);
  const spell = (spellOfBase(baseId ?? '') ?? 'ember_volley') as SpellId;
  const look = SCHOOL_LOOK[schoolOf(spell)];
  const metal = look.metal === 'gold' ? M.brass : M.iron;
  const metalLit = look.metal === 'gold' ? go(6) : sl(7);
  // page block
  rect(g, 9, 6, 34, 38, bn(5));
  for (let y = 7; y < 43; y += 2) line(g, 40, y, 42, y, bn(3));
  for (let x = 10; x < 41; x += 2) px(g, x, 43, bn(3));
  // cover in the school's leather
  const cr = look.coverRamp;
  const cb = look.cover;
  polyD(g, [[4, 3], [39, 3], [39, 41], [4, 41]], { ramp: cr, base: cb + 1, shadow: 1, light: 1 }, 0.25);
  // spine with raised bands
  cyl(g, 4, 3, 5, 39, { ramp: cr, base: cb, shadow: 1, light: 1 });
  for (const y of [9, 20, 31]) line(g, 4, y, 8, y, ramp(cr, cb + 3));
  // tooled border
  for (let x = 11; x <= 36; x++) {
    px(g, x, 6, ramp(cr, cb + 3));
    px(g, x, 38, ramp(cr, Math.max(0, cb - 1)));
  }
  for (let y = 6; y <= 38; y++) {
    px(g, 11, y, ramp(cr, cb + 3));
    px(g, 36, y, ramp(cr, Math.max(0, cb - 1)));
  }
  // metal corners
  for (const [x, y] of [[33, 3], [33, 36]] as const) {
    polyD(g, [[x, y], [x + 6, y], [x + 6, y + 5]], metal);
    px(g, x + 4, y + (y < 10 ? 1 : 3), metalLit);
  }
  // sunken roundel with the sigil embossed at 2×, glowing in the school colour
  g.fillEllipse(13, 11, 23, 23, ramp(cr, Math.max(0, cb - 2)));
  g.strokeEllipse(13, 11, 23, 23, metalLit);
  g.strokeEllipse(14, 12, 21, 21, ramp(cr, Math.max(0, cb - 3)));
  const sig = SIGILS[spell];
  sig.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] !== '#') continue;
      const x = 15 + i * 2;
      const y = 13 + j * 2;
      rect(g, x, y, 2, 2, look.glow);
      px(g, x + 1, y + 1, ramp(look.ramp, look.seal - 1));
    }
  });
  // a chain and clasp
  chain(g, 39, 14, 46, 16, 'steel', 5);
  rect(g, 37, 18, 4, 8, ru(2));
  cyl(g, 38, 19, 3, 6, metal);
  rivet(g, 39, 21, metalLit, st(0));
  return finish(g);
};

export const isScrollBase = (id: string): boolean => id.startsWith('scroll_') && spellOfBase(id) !== null;
export const isTomeBase = (id: string): boolean => id.startsWith('tome_') && spellOfBase(id) !== null;

void polyX;
