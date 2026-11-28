// Battle HUD (STYLE.md §9, GDD §5 / §11): turn-order strip on top, enemy plates over each enemy scaled by rank,
// damage numbers (3×5 font ×2 with an ink outline), a 3-line combat log above the deck, and the bottom deck with
// the hero panel (HP / essence / stress, a 24×48 body diagram), belt, scrolls with charges and speed / pause / flee.

import { PixelBuffer } from '../../pixel/buffer';
import { cachedBuffer } from '../../pixel/cache';
import { bayer4 } from '../../pixel/dither';
import { textBuffer } from '../../pixel/font';
import { INK, type RampName } from '../../pixel/palette';
import { outline, swapRamp } from '../../pixel/post';
import { FP_W, lightBand } from '../types';
import { CELL, itemIconBuffer } from './items';
import { BL, BN, GO, S, SI, ST, TE, VI, bar, clamp } from './paint';
import {
  bodyDiagram,
  drawButton,
  drawSlot,
  inkText,
  intentIcon,
  lightMeter,
  panel,
  plaque,
  portraitChip,
  shadowBand,
  statusIcon,
  text,
  textWidth,
  type BodyParts,
  type EyeState,
  type Intent,
  type PartState,
  type SlotEntry,
} from './widgets';
import { DECK_Y } from './exploration';

export type DamageKind =
  | 'slash'
  | 'pierce'
  | 'blunt'
  | 'bleed'
  | 'crit'
  | 'blight'
  | 'fire'
  | 'frost'
  | 'shock'
  | 'holy'
  | 'occult'
  | 'stress'
  | 'heal'
  | 'miss';

export interface EnemyPlate {
  /** anchor: the plate's bottom centre, just above the enemy's head (screen px) */
  x: number;
  y: number;
  /** 0 (front, full plate) .. 3 (back, compact) */
  rank: number;
  name: string;
  hpFrac: number;
  parts: BodyParts;
  statuses: string[];
  intent?: Intent;
  /** the plate of the enemy currently acting / targeted gets a gold rim */
  focused?: boolean;
}

export interface DamageNumber {
  x: number;
  y: number;
  value: number | string;
  kind: DamageKind;
  /** ms since it popped (rises and fades over ~1 s) */
  ageMs: number;
}

export interface ScrollSlot {
  name: string;
  charges: number;
  maxCharges: number;
  element?: 'fire' | 'frost' | 'blood' | 'occult' | 'holy' | 'blight';
  /** 0..1 of a cooldown still running (darkens the slot from the top) */
  cooldown?: number;
}

export interface BattleHero {
  hp: number;
  maxHp: number;
  essence: number;
  maxEssence: number;
  /** 0..200 */
  stress: number;
  parts: BodyParts;
  eyes: readonly [EyeState, EyeState];
}

export interface BattleHud {
  turnOrder: { kind: 'hero' | string; hpFrac: number }[];
  plates: EnemyPlate[];
  damageNumbers: DamageNumber[];
  hero: BattleHero;
  belt: SlotEntry[];
  scrolls: ScrollSlot[];
  speed: 1 | 2 | 4;
  paused?: boolean;
  /** newest last; the last three are shown. `*word*` is drawn in blood. */
  log: string[];
  light: number;
  round?: number;
}

/** Damage number colour roles (ART_DIRECTION §3). */
export const DAMAGE_COLOR: Record<DamageKind, number> = {
  slash: BN[7]!,
  pierce: BN[7]!,
  blunt: BN[7]!,
  bleed: BL[6]!,
  crit: GO[6]!,
  blight: SI[6]!,
  fire: GO[5]!,
  frost: TE[7]!,
  shock: ST[8]!,
  holy: GO[7]!,
  occult: VI[6]!,
  stress: VI[5]!,
  heal: SI[5]!,
  miss: S[7]!,
};

// ---- turn order strip -------------------------------------------------------------------------------------------

function turnStrip(buf: PixelBuffer, h: BattleHud): void {
  // a dark dithered band the width of the screen (the art keeps running under it)
  for (let y = 0; y < 19; y++) {
    const t = y < 15 ? 0.6 : (19 - y) / 4 * 0.6;
    for (let x = 0; x < FP_W; x++) if (t > bayer4(x, y)) buf.set(x, y, (x + y) % 2 ? S[0]! : S[1]!);
  }
  const band = lightBand(h.light);
  lightMeter(buf, 4, 0, h.light, band, { compact: true });
  const n = h.turnOrder.length;
  const step = 17;
  const total = n * step + 6;
  let x = Math.round(FP_W / 2 - total / 2);
  // iron cradle under the chips
  plaque(buf, x - 5, 0, total + 8, 18, { fill: S[1]! });
  h.turnOrder.forEach((t, i) => {
    const chip = portraitChip(t.kind, t.hpFrac, i === 0);
    buf.blit(chip, x, 2);
    if (i === 0) {
      // the one acting now: a gold notch under it and a gap after it
      buf.hline(x + 4, x + 9, 17, GO[5]!);
      buf.hline(x + 5, x + 8, 18, GO[3]!);
      x += 6;
      buf.set(x + 11, 8, GO[3]!);
      buf.set(x + 12, 8, GO[3]!);
    }
    x += step;
  });
  if (h.round !== undefined) inkText(buf, `ROUND ${h.round}`, FP_W - 4, 5, BN[4]!, { align: 'right' });
}

// ---- enemy plates -----------------------------------------------------------------------------------------------

const PIP: Record<PartState, number> = { ok: BN[4]!, hurt: GO[5]!, mangled: BL[6]!, severed: INK };

/** Tiny body glyph for a plate (rank 0–1: 7×11, rank 2–3: 5×8). */
function microBody(buf: PixelBuffer, x: number, y: number, parts: BodyParts, small: boolean): void {
  const s = (p: keyof BodyParts) => PIP[parts[p]];
  if (!small) {
    buf.fillRect(x + 2, y, 3, 3, s('head'));
    buf.fillRect(x + 2, y + 3, 3, 4, s('torso'));
    buf.fillRect(x, y + 3, 1, 4, s('armR'));
    buf.fillRect(x + 6, y + 3, 1, 4, s('armL'));
    buf.fillRect(x + 2, y + 7, 1, 4, s('legR'));
    buf.fillRect(x + 4, y + 7, 1, 4, s('legL'));
    for (const p of ['armR', 'armL', 'legR', 'legL'] as const) {
      if (parts[p] !== 'severed') continue;
      const [px, py] = { armR: [x, y + 3], armL: [x + 6, y + 3], legR: [x + 2, y + 7], legL: [x + 4, y + 7] }[p];
      buf.set(px!, py!, BL[6]!);
    }
  } else {
    buf.fillRect(x + 2, y, 1, 2, s('head'));
    buf.fillRect(x + 1, y + 2, 3, 3, s('torso'));
    buf.set(x, y + 2, s('armR'));
    buf.set(x, y + 3, s('armR'));
    buf.set(x + 4, y + 2, s('armL'));
    buf.set(x + 4, y + 3, s('armL'));
    buf.fillRect(x + 1, y + 5, 1, 3, s('legR'));
    buf.fillRect(x + 3, y + 5, 1, 3, s('legL'));
  }
}

const PLATE_W = [74, 60, 46, 38] as const;

export function drawEnemyPlate(buf: PixelBuffer, p: EnemyPlate): void {
  const r = clamp(Math.round(p.rank), 0, 3);
  const w = PLATE_W[r]!;
  const big = r <= 1;
  const h = big ? 23 : 13;
  const x = Math.round(p.x - w / 2);
  const y = Math.round(p.y - h);
  plaque(buf, x, y, w, h, { fill: S[1]!, rim: p.focused ? GO[4]! : ST[4]! });
  if (p.focused) {
    buf.strokeRect(x, y, w, h, GO[3]!);
    buf.set(x, y, INK);
    buf.set(x + w - 1, y, INK);
    buf.set(x, y + h - 1, INK);
    buf.set(x + w - 1, y + h - 1, INK);
  }
  microBody(buf, x + 3, y + (big ? 9 : 3), p.parts, !big);
  const bx = x + (big ? 12 : 9);
  const bw = w - (big ? 15 : 12) - (p.intent ? 4 : 0);
  if (big) {
    let name = p.name.toUpperCase();
    while (textWidth(name) > w - 8 && name.length > 3) name = name.slice(0, -1);
    text(buf, name, x + 3, y + 3, p.focused ? GO[6]! : BN[6]!);
    bar(buf, bx, y + 11, bw, 6, p.hpFrac, 'blood', 5);
    // HP percent ticks every quarter
    for (const q of [0.25, 0.5, 0.75]) buf.set(bx + 1 + Math.round(q * (bw - 2)), y + 16, S[3]!);
    // statuses inside the plate, under the bar
    let sx = bx;
    for (const st of p.statuses.slice(0, Math.floor(bw / 8))) {
      buf.blit(statusIcon(st), sx, y + 17 - 1);
      sx += 8;
    }
  } else {
    bar(buf, bx, y + 3, bw, 4, p.hpFrac, 'blood', 5);
    // statuses as coloured pips under the bar
    p.statuses.slice(0, Math.floor(bw / 4)).forEach((st, i) => {
      const ic = statusIcon(st);
      const c = ic.get(3, 3) || ic.get(2, 2) || BN[5]!;
      buf.fillRect(bx + i * 4, y + 8, 3, 2, c);
    });
  }
  if (p.intent) {
    const ic = intentIcon(p.intent);
    buf.blit(ic, x + w - 7, y - 5);
  }
  // a little hanging chain from the plate down toward the head (ties plate to its enemy)
  buf.set(Math.round(p.x), y + h, ST[3]!);
  buf.set(Math.round(p.x), y + h + 1, ST[2]!);
}

// ---- damage numbers ---------------------------------------------------------------------------------------------

function damageBuffer(value: string, kind: DamageKind): PixelBuffer {
  return cachedBuffer(`fp/hud/dmg/${kind}/${value}`, () => {
    const scale = kind === 'crit' ? 3 : 2;
    const col = DAMAGE_COLOR[kind];
    const t = textBuffer(value, col, { scale });
    if (kind !== 'miss') {
      // lower half one ramp step darker: a little volume on the big digits
      const dark = kind === 'crit' ? GO[4]! : kind === 'bleed' ? BL[4]! : kind === 'heal' ? SI[3]! : kind === 'blight' ? SI[4]! : col === BN[7]! ? BN[5]! : col;
      for (let y = Math.floor(t.h / 2) + 1; y < t.h; y++) for (let x = 0; x < t.w; x++) if (t.get(x, y) === col) t.set(x, y, dark);
    }
    if (kind === 'crit') {
      // a second ink rim and blood-spatter ticks around a crit
      const g = new PixelBuffer(t.w + 8, t.h + 6);
      g.blit(t, 4, 3);
      outline(g, { diagonal: false });
      for (const [x, y] of [[1, 2], [2, 1], [g.w - 2, 2], [g.w - 3, 1], [0, g.h - 3], [g.w - 1, g.h - 4]] as const) g.set(x, y, BL[6]!);
      return g;
    }
    return t;
  });
}

export function drawDamageNumber(buf: PixelBuffer, d: DamageNumber): void {
  const life = 1100;
  if (d.ageMs < 0 || d.ageMs > life) return;
  const v = typeof d.value === 'number' ? (d.kind === 'heal' ? `+${d.value}` : String(d.value)) : d.value;
  const label = d.kind === 'miss' ? 'MISS' : v;
  const img = damageBuffer(label, d.kind);
  // pop: up fast, then drift; frame-stepped at 12 fps so it never crawls sub-pixel
  const t = Math.floor(d.ageMs / 83) * 83;
  const rise = Math.round(t < 160 ? (t / 160) * 10 : 10 + (t - 160) * 0.012);
  const x = Math.round(d.x - img.w / 2);
  const y = Math.round(d.y - img.h / 2 - rise);
  const fade = t > 700 ? 1 - (t - 700) / (life - 700) : 1;
  if (fade >= 1) buf.blit(img, x, y);
  else buf.blitDithered(img, x, y, fade);
}

// ---- combat log -------------------------------------------------------------------------------------------------

/** Draw one log line; `*words*` in blood. */
function logLine(buf: PixelBuffer, line: string, x: number, y: number, base: number, accent: number): void {
  const parts = line.split('*');
  let cx = x;
  parts.forEach((s, i) => {
    if (!s) return;
    const w = text(buf, s.toUpperCase(), cx, y, i % 2 ? accent : base, { shadow: true });
    cx += w + 1;
  });
}

function combatLog(buf: PixelBuffer, log: string[]): void {
  const lines = log.slice(-3);
  if (!lines.length) return;
  const widest = Math.max(...lines.map((l) => textWidth(l.replace(/\*/g, ''))));
  const w = Math.min(FP_W - 40, widest + 36);
  const x = Math.round(FP_W / 2 - w / 2);
  const y0 = DECK_Y - 8 - lines.length * 8;
  shadowBand(buf, x, y0 - 3, w, lines.length * 8 + 4, 0.8);
  const tones: [number, number][] = [
    [S[7]!, BL[4]!],
    [BN[4]!, BL[5]!],
    [BN[6]!, BL[6]!],
  ];
  lines.forEach((l, i) => {
    const [base, accent] = tones[3 - lines.length + i]!;
    logLine(buf, l, x + 18, y0 + i * 8, base, accent);
  });
}

// ---- deck -------------------------------------------------------------------------------------------------------

const ELEMENT_RAMP: Record<NonNullable<ScrollSlot['element']>, RampName> = {
  fire: 'gold',
  frost: 'teal',
  blood: 'blood',
  occult: 'violet',
  holy: 'gold',
  blight: 'sick',
};

function scrollIcon(element: ScrollSlot['element']): PixelBuffer {
  return cachedBuffer(`fp/hud/scroll/${element ?? 'blood'}`, () => {
    const icon = itemIconBuffer('scroll_pyre').clone();
    const to = ELEMENT_RAMP[element ?? 'blood'];
    return to === 'blood' ? icon : swapRamp(icon, 'blood', to);
  });
}

function engrave(buf: PixelBuffer, s: string, x: number, y: number): void {
  text(buf, s, x, y + 1, INK, { align: 'center' });
  text(buf, s, x, y, ST[5]!, { align: 'center' });
}

function heroPanel(buf: PixelBuffer, hero: BattleHero, x: number): number {
  // the body diagram on a bone plaque rising above the deck
  panel(buf, 'bone', x, DECK_Y - 12, 38, 66);
  buf.fillRect(x + 7, DECK_Y - 5, 24, 52, S[1]!);
  buf.blit(bodyDiagram(hero.parts, hero.eyes), x + 7, DECK_Y - 3);
  const bx = x + 42;
  const bw = 74;
  let y = DECK_Y + 7;
  // HP
  text(buf, 'HP', bx, y + 1, BN[4]!);
  bar(buf, bx + 12, y, bw - 12, 8, hero.hp / hero.maxHp, 'blood', 5);
  inkText(buf, `${hero.hp}/${hero.maxHp}`, bx + 12 + (bw - 12) / 2, y + 2, BN[7]!, { align: 'center' });
  y += 11;
  text(buf, 'ES', bx, y, BN[4]!);
  bar(buf, bx + 12, y, bw - 12, 6, hero.essence / hero.maxEssence, 'teal', 5);
  inkText(buf, String(hero.essence), bx + bw + 3, y, TE[6]!);
  y += 9;
  text(buf, 'ST', bx, y, BN[4]!);
  bar(buf, bx + 12, y, bw - 12, 6, hero.stress / 200, 'violet', 5);
  // the resolve threshold at 100
  const tx = bx + 12 + 1 + Math.round(0.5 * (bw - 14));
  buf.vline(tx, y - 1, y + 6, hero.stress >= 100 ? BL[6]! : BN[5]!);
  inkText(buf, String(hero.stress), bx + bw + 3, y, hero.stress >= 100 ? BL[6]! : VI[6]!);
  return bx + bw + 22;
}

function deck(buf: PixelBuffer, h: BattleHud): void {
  panel(buf, 'iron', -2, DECK_Y, FP_W + 4, 54 + 4);
  let x = heroPanel(buf, h.hero, 3);
  const slot = CELL + 2;
  const sy = DECK_Y + 9;
  // belt
  buf.vline(x - 6, DECK_Y + 7, DECK_Y + 46, ST[1]!);
  buf.vline(x - 5, DECK_Y + 7, DECK_Y + 46, ST[4]!);
  const beltX = x;
  h.belt.forEach((e, i) => {
    drawSlot(buf, x, sy, e, { hotkey: String(i + 1) });
    x += slot + 3;
  });
  engrave(buf, 'BELT', Math.round((beltX + x - 3) / 2), sy + slot + 4);
  x += 8;
  buf.vline(x - 6, DECK_Y + 7, DECK_Y + 46, ST[1]!);
  buf.vline(x - 5, DECK_Y + 7, DECK_Y + 46, ST[4]!);
  // scrolls with charge pips
  const scrX = x;
  for (const s of h.scrolls) {
    buf.fillRect(x - 1, sy - 1, slot + 2, slot + 2, INK);
    buf.fillRect(x, sy, slot, slot, S[2]!);
    const icon = scrollIcon(s.element);
    buf.blit(icon.crop(0, 12, 24, 24), x + 1, sy + 1);
    if (s.cooldown && s.cooldown > 0) {
      const ch = Math.round(s.cooldown * slot);
      for (let yy = 0; yy < ch; yy++) for (let xx = 0; xx < slot; xx++) if ((xx + yy) % 2 === 0) buf.set(x + xx, sy + yy, S[0]!);
    }
    const spent = s.charges <= 0;
    if (spent) for (let yy = 0; yy < slot; yy++) for (let xx = 0; xx < slot; xx++) if (bayer4(xx, yy) < 0.5) buf.set(x + xx, sy + yy, S[1]!);
    // charges as wax drops under the slot
    for (let i = 0; i < s.maxCharges; i++) {
      const px = x + 2 + i * 5;
      const on = i < s.charges;
      buf.fillRect(px, sy + slot + 2, 4, 3, INK);
      buf.fillRect(px + 1, sy + slot + 2, 2, 2, on ? BL[5]! : S[3]!);
      if (on) buf.set(px + 1, sy + slot + 2, BL[7]!);
    }
    x += slot + 3;
  }
  if (h.scrolls.length) {
    const label = 'SCROLLS';
    text(buf, label, Math.round((scrX + x - 3) / 2), sy + slot + 7, ST[5]!, { align: 'center' });
  }
  // controls on the right (the tactics editor shortcut a little apart)
  const cx = FP_W - 3 - 3 * 18 - 2 * 2 - 6;
  drawButton(buf, cx - 30, DECK_Y + 10, 'tactics');
  engrave(buf, 'TACTICS', cx - 21, DECK_Y + 31);
  const cy = DECK_Y + 10;
  drawButton(buf, cx, cy, h.speed === 1 ? 'speed1' : h.speed === 2 ? 'speed2' : 'speed4', { active: true });
  drawButton(buf, cx + 20, cy, h.paused ? 'play' : 'pause', { active: !!h.paused });
  drawButton(buf, cx + 40, cy, 'flee', { danger: true });
  inkText(buf, `${h.speed}X`, cx + 9, cy + 21, GO[5]!, { align: 'center' });
  engrave(buf, h.paused ? 'PAUSED' : 'PAUSE', cx + 29, cy + 21);
  engrave(buf, 'FLEE', cx + 49, cy + 21);
}

/** Draw the battle HUD over a 480×270 frame. */
export function drawBattleHud(buf: PixelBuffer, h: BattleHud): void {
  // plates back to front so the near enemy's plate wins overlaps
  [...h.plates].sort((a, b) => b.rank - a.rank).forEach((p) => drawEnemyPlate(buf, p));
  combatLog(buf, h.log);
  deck(buf, h);
  for (const d of h.damageNumbers) drawDamageNumber(buf, d);
  turnStrip(buf, h);
}
