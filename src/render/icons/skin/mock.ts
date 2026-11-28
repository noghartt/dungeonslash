// Mock compositions of the skin for the gallery (`gallery.html#ui`): an inventory panel, a tooltip and a battle
// HUD strip built only from the skin assets and the icons, the way the DOM will assemble them.

import type { Rarity } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { drawText, textWidth } from '../../pixel/font';
import { drawNineSlice, type NineSlice } from '../../pixel/nine-slice';
import { healthyBody } from '../../../sim/defaults';
import { INK, bl, bn, go, ru, sl, st, te, vi } from '../art/kit';
import { bodyArt } from '../art/body';
import { itemArt } from '../art/items';
import { skillArt, spellArt } from '../art/skills';
import { mindIconArt, statusArt, uiIconArt, woundArt } from '../art/small';
import {
  barFrame, barNotch, barStrip, button, cell, cornerOrnament, cursor, dividerCap, dividerTile, ghost, header, lightBands,
  modal, panelBone, panelIron, panelParchment, seal, slot, tab, tooltip, type BarKind, type SkinFrame,
} from './frames';

void healthyBody;

export function asNine(f: SkinFrame): NineSlice {
  return { buf: f.buf, top: f.t, right: f.r, bottom: f.b, left: f.l, edges: f.repeat === 'stretch' ? 'stretch' : 'tile', center: f.fill ? 'tile' : 'none' };
}

/** Draw a skin frame like CSS border-image would at (x, y, w, h). */
export function drawFrame(g: PixelBuffer, f: SkinFrame, x: number, y: number, w: number, h: number): void {
  drawNineSlice(g, asNine(f), x, y, w, h);
}

const text = (g: PixelBuffer, s: string, x: number, y: number, c: number) => drawText(g, s, x, y, c, { shadow: INK });

/** A bar as the DOM shows it: frame, back strip, fill strip to `pct`, optional notches. */
export function drawBar(g: PixelBuffer, kind: BarKind, x: number, y: number, w: number, h: number, pct: number, notches: number[] = []): void {
  drawFrame(g, barFrame(), x - 2, y - 2, w + 4, h + 4);
  const back = barStrip(kind, 'back', h);
  const fill = barStrip(kind, 'fill', h);
  for (let i = 0; i < w; i++) g.blit(back.crop(i % 8, 0, 1, h), x + i, y);
  const fw = Math.round(w * pct);
  for (let i = 0; i < fw; i++) g.blit(fill.crop(i % 8, 0, 1, h), x + i, y);
  for (const n of notches) g.blit(barNotch(h), x + Math.round(w * n) - 1, y - 1);
}

function tileCells(g: PixelBuffer, x: number, y: number, cols: number, rows: number): void {
  const c = cell('cell');
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) g.blit(c, x + i * 24, y + j * 24);
}

function place(g: PixelBuffer, id: string, x: number, y: number, rarity: Rarity = 'common', count?: number): void {
  g.blit(itemArt(id, rarity), x, y);
  if (count !== undefined) {
    const s = String(count);
    text(g, s, x + itemArt(id).w - textWidth(s) - 2, x >= 0 ? y + itemArt(id).h - 7 : y, bn(7));
  }
}

export function mockInventory(): PixelBuffer {
  const W = 360;
  const H = 230;
  const g = new PixelBuffer(W, H).clear(st(0));
  // the window
  drawFrame(g, panelIron(), 0, 0, W, H);
  drawFrame(g, header(), 8, 8, W - 16, 16);
  text(g, 'THE VAULT', 16, 13, bn(6));
  text(g, '1250', W - 44, 13, go(6));
  g.blit(uiIconArt('gold'), W - 26, 10);
  // tabs
  const tabs = ['STASH', 'GEAR', 'SCROLLS'];
  tabs.forEach((t, i) => {
    const x = 10 + i * 48;
    drawFrame(g, tab(i === 0 ? 'tab-active' : i === 1 ? 'tab-hover' : 'tab'), x, 28, 46, 12);
    text(g, t, x + 6, 32, i === 0 ? bn(7) : bn(4));
  });
  // stash grid with items
  const gx = 10;
  const gy = 42;
  tileCells(g, gx, gy, 8, 6);
  // a valid footprint (rotated drag preview) and a hover cell
  for (const [cx, cy] of [[5, 0], [6, 0], [7, 0]] as const) g.blit(cell('cell-valid'), gx + cx * 24, gy + cy * 24);
  for (const [cx, cy] of [[6, 4], [7, 4], [6, 5], [7, 5]] as const) g.blit(cell(cx === 7 && cy === 5 ? 'cell-invalid' : 'cell-invalid'), gx + cx * 24, gy + cy * 24);
  g.blit(cell('cell-hover'), gx + 4 * 24, gy + 5 * 24);
  for (const [cx, cy] of [[0, 0], [0, 1], [0, 2], [0, 3]] as const) g.blit(cell('cell-occupied'), gx + cx * 24, gy + cy * 24);
  place(g, 'longsword', gx, gy, 'rare');
  place(g, 'kite_shield', gx + 24, gy, 'magic');
  place(g, 'blood_vial', gx + 72, gy, 'common', 3);
  place(g, 'ruby', gx + 96, gy);
  place(g, 'scroll_pyre', gx + 72, gy + 24);
  place(g, 'tome_eldritch_gaze', gx + 96, gy + 24, 'rare');
  place(g, 'satchel', gx + 24, gy + 72);
  place(g, 'rune_frost', gx + 72, gy + 72, 'magic');
  place(g, 'cursed_idol', gx + 96, gy + 72, 'cursed');
  place(g, 'serrated_cleaver', gx + 120, gy + 48, 'relic');
  place(g, 'bandage', gx + 72, gy + 96, 'common', 4);
  place(g, 'gold_coins', gx + 96, gy + 120, 'common', 88);
  // ghost of the dragged item over the valid footprint
  g.blit(itemArt('torch_bundle'), gx + 5 * 24 + 12, gy - 12, { map: (c, x, y) => ((x + y) % 2 === 0 ? c : 0) });
  // equipment column: slot plates with ghosts
  const ex = 218;
  const slots: [string, number, number, number, number, string | null][] = [
    ['head', ex, 42, 44, 40, null],
    ['neck', ex + 50, 42, 18, 18, null],
    ['ring1', ex + 50, 64, 18, 18, 'silver_ring'],
    ['chest', ex, 86, 44, 56, 'hunter_coat'],
    ['mainHand', ex + 50, 86, 40, 84, null],
    ['offHand', ex + 96, 86, 40, 84, null],
    ['belt', ex, 146, 44, 24, null],
    ['legs', ex, 174, 44, 44, null],
    ['pouch', ex + 96, 42, 40, 40, null],
  ];
  for (const [id, x, y, w, h, item] of slots) {
    drawFrame(g, slot(id === 'offHand' ? 'slot-blocked' : id === 'mainHand' ? 'slot-valid' : 'slot'), x, y, w, h);
    if (item) {
      const a = itemArt(item, id === 'ring1' ? 'magic' : 'common');
      const scaleDown = a.w > w || a.h > h;
      if (!scaleDown) g.blit(a, x + Math.floor((w - a.w) / 2), y + Math.floor((h - a.h) / 2));
      else g.blit(ghost('chest'), x + 6, y + 6);
    } else {
      const gh = ghost(id as never);
      g.blit(gh, x + Math.floor((w - gh.w) / 2), y + Math.floor((h - gh.h) / 2));
    }
  }
  // buttons
  const btns: [string, Parameters<typeof button>[0]][] = [['SORT', 'btn'], ['TAKE ALL', 'btn-primary'], ['DISCARD', 'btn-danger'], ['BANK', 'btn-disabled']];
  let bx = 10;
  for (const [label, state] of btns) {
    const w = textWidth(label) + 14;
    drawFrame(g, button(state), bx, 196, w, 16);
    text(g, label, bx + 7, 201, state === 'btn-disabled' ? st(6) : bn(6));
    bx += w + 4;
  }
  g.blit(dividerCap(), 8, 186);
  for (let x = 15; x < 200; x += 16) g.blit(dividerTile(), x, 187);
  g.blit(seal('relic'), W - 30, H - 28);
  // the cursor, grabbing
  g.blit(cursor('grabbing').buf, gx + 5 * 24 + 28, gy + 2);
  return g;
}

export function mockTooltip(rarity: Rarity = 'rare'): PixelBuffer {
  const W = 168;
  const H = 120;
  const g = new PixelBuffer(W, H);
  drawFrame(g, tooltip(rarity), 0, 0, W, H);
  const name = { common: bn(5), magic: te(6), rare: go(6), cursed: vi(6), relic: ru(7) }[rarity];
  text(g, 'GRAVE-KISSED LONGSWORD', 8, 7, name);
  text(g, 'OF THE LEECH', 8, 15, name);
  g.blit(itemArt('longsword', rarity), 6, 22, { map: (c, x, y) => (y < 22 + 72 ? c : 0) });
  text(g, 'SWORD  1H  6-10 SLASH', 34, 26, bn(6));
  text(g, '+12% PHYS DAMAGE', 34, 36, te(6));
  text(g, '+4 LIFESTEAL', 34, 44, te(6));
  text(g, '+18 ACCURACY', 34, 52, te(6));
  text(g, 'REQUIRES STR 14', 34, 62, bl(6));
  for (let x = 34; x < W - 10; x += 16) g.blit(dividerTile('bone'), x, 70);
  text(g, 'IRON  SILVER', 34, 80, bn(4));
  text(g, '1X4   VALUE 140', 34, 90, bn(4));
  g.blit(seal(rarity), W - 22, H - 22);
  g.blit(uiIconArt('scroll'), 34, 100);
  text(g, 'SOCKETS: RUNE OF FROST', 48, 102, bn(5));
  return g;
}

export function mockHud(): PixelBuffer {
  const W = 640;
  const H = 120;
  const g = new PixelBuffer(W, H).clear(st(1));
  // the stage floor running under the deck
  g.fillRect(0, 0, W, 50, (x, y) => (y > 40 ? st(3) : (x + y) % 7 === 0 ? st(2) : st(1)));
  // bottom deck: 70 px, iron
  const dy = 50;
  drawFrame(g, panelIron(), 0, dy, W, 70);
  // hero panel: body diagram rising above the deck, framed in bone
  drawFrame(g, panelBone(), 4, 4, 76, 114);
  const body = bodyArt({
    w: 48,
    h: 96,
    looks: { head: 'ok', torso: 'hurt', armL: 'critical', armR: 'ok', legL: 'mangled', legR: 'ok' },
    eyes: ['intact', 'injured'],
    wounds: [{ type: 'fracture', part: 'armL' }],
  });
  g.blit(body, 18, 12);
  // name + bars
  text(g, 'EDMUND THE HUNTER', 88, dy + 8, bn(6));
  text(g, 'LV 7', 172, dy + 8, go(6));
  const bars: [BarKind, number, string, number[]][] = [['hp', 0.62, 'HP 48/77', []], ['essence', 0.4, 'ES 12/30', []], ['stress', 0.58, 'ST 116', [0.5]], ['xp', 0.3, '', []]];
  bars.forEach(([kind, pct, label, notches], i) => {
    const y = dy + 18 + i * 11;
    drawBar(g, kind, 88, y, 96, kind === 'xp' ? 4 : 7, pct, notches);
    if (label) text(g, label, 190, y + 1, bn(5));
  });
  // statuses and wounds
  const icons = [statusArt('bleed'), statusArt('frenzy'), statusArt('guard'), woundArt('fracture'), mindIconArt('paranoid')];
  icons.forEach((ic, i) => g.blit(ic, 228 + i * 14, dy + 18));
  // belt quick slots
  text(g, 'BELT', 230, dy + 36, bn(4));
  const belt: [string, number][] = [['blood_vial', 2], ['bandage', 3], ['fire_bomb', 1], ['tourniquet', 1]];
  belt.forEach(([id, n], i) => {
    const x = 228 + i * 26;
    g.blit(cell(i === 1 ? 'cell-hover' : 'cell'), x, dy + 43);
    g.blit(itemArt(id), x, dy + 43);
    text(g, String(n), x + 18, dy + 59, bn(7));
  });
  // prepared scrolls and skills
  text(g, 'SCROLLS', 342, dy + 8, bn(4));
  ['pyre', 'rite_of_mending', 'sanguine_lance'].forEach((id, i) => g.blit(spellArt(id as never), 342 + i * 27, dy + 16));
  ['slash', 'saw', 'shoot', 'point_blank'].forEach((id, i) => g.blit(skillArt(id), 342 + i * 27, dy + 42));
  // light meter with bands
  text(g, 'LIGHT', 460, dy + 8, bn(4));
  drawFrame(g, barFrame(), 458, dy + 16, 104, 11);
  g.blit(lightBands(), 460, dy + 18);
  const lit = Math.round(100 * 0.44);
  const flame = barStrip('light', 'fill', 7);
  for (let i = 0; i < lit; i++) g.blit(flame.crop(i % 8, 0, 1, 7), 460 + i, dy + 18);
  text(g, 'SHADOWY 44', 470, dy + 31, bn(5));
  g.blit(uiIconArt('torch'), 540, dy + 29);
  // speed / pause / flee buttons
  const ctl: [string, Parameters<typeof button>[0]][] = [['1X', 'btn'], ['2X', 'btn-selected'], ['4X', 'btn'], ['FLEE', 'btn-danger']];
  let bx = 460;
  for (const [label, state] of ctl) {
    const w = textWidth(label) + 12;
    drawFrame(g, button(state), bx, dy + 44, w, 16);
    text(g, label, bx + 6, dy + 49, bn(6));
    bx += w + 3;
  }
  drawFrame(g, button('btn'), bx, dy + 44, 18, 16);
  g.blit(uiIconArt('pause'), bx + 3, dy + 46);
  return g;
}

/** Every frame, button, tab, bar, cell, plate and ghost on one sheet. */
export function skinSheet(): PixelBuffer {
  const W = 640;
  const H = 400;
  const g = new PixelBuffer(W, H).clear(st(1));
  const lab = (s: string, x: number, y: number) => drawText(g, s, x, y, bn(4));
  // panels
  const panels: [string, SkinFrame][] = [['IRON', panelIron()], ['BONE', panelBone()], ['PARCHMENT', panelParchment()], ['MODAL', modal()]];
  panels.forEach(([name, f], i) => {
    const x = 6 + i * 104;
    drawFrame(g, f, x, 6, 96, 60);
    lab(name, x + 14, 30);
  });
  // tooltips per rarity
  (['common', 'magic', 'rare', 'cursed', 'relic'] as Rarity[]).forEach((r, i) => {
    const x = 6 + i * 74;
    drawFrame(g, tooltip(r), x, 72, 68, 26);
    lab(r.toUpperCase(), x + 8, 82);
  });
  // buttons
  const states: Parameters<typeof button>[0][] = ['btn', 'btn-hover', 'btn-pressed', 'btn-disabled', 'btn-primary', 'btn-primary-hover', 'btn-primary-pressed', 'btn-danger', 'btn-danger-hover', 'btn-selected'];
  states.forEach((s, i) => {
    const x = 6 + (i % 5) * 76;
    const y = 106 + Math.floor(i / 5) * 22;
    drawFrame(g, button(s), x, y, 70, 18);
    lab(s.replace('btn-', '').replace('btn', 'normal').toUpperCase().slice(0, 13), x + 6, y + 7);
  });
  // tabs + header
  (['tab', 'tab-hover', 'tab-active'] as const).forEach((s, i) => {
    drawFrame(g, tab(s), 6 + i * 50, 156, 46, 13);
    lab(s.replace('tab-', '').replace('tab', 'tab').toUpperCase(), 12 + i * 50, 160);
  });
  drawFrame(g, header(), 160, 156, 200, 16);
  lab('HEADER WITH TRACERY', 170, 161);
  // bars
  (['hp', 'essence', 'stress', 'xp', 'light', 'atb'] as BarKind[]).forEach((k, i) => {
    const y = 184 + i * 14;
    drawBar(g, k, 8, y, 120, 7, 0.65, k === 'stress' ? [0.5, 1] : []);
    drawBar(g, k, 140, y + 1, 60, 4, 0.4);
    drawBar(g, k, 212, y - 1, 60, 9, 0.8);
    lab(k.toUpperCase(), 280, y + 1);
  });
  g.blit(lightBands(), 8, 272);
  lab('LIGHT BANDS', 112, 273);
  // cells
  (['cell', 'cell-hover', 'cell-valid', 'cell-invalid', 'cell-occupied'] as const).forEach((c, i) => g.blit(cell(c), 400 + i * 26, 6));
  // slot plates
  (['slot', 'slot-hover', 'slot-valid', 'slot-invalid', 'slot-blocked'] as const).forEach((s, i) => {
    drawFrame(g, slot(s), 400 + i * 46, 36, 42, 42);
    const gh = ghost('head');
    g.blit(gh, 400 + i * 46 + Math.floor((42 - gh.w) / 2), 36 + Math.floor((42 - gh.h) / 2));
  });
  // ghosts
  const ghosts = ['head', 'chest', 'hands', 'legs', 'feet', 'neck', 'medallion', 'ring1', 'ring2', 'mainHand', 'offHand', 'belt', 'backpack', 'pouch', 'scroll', 'prosthetic-arm', 'prosthetic-leg', 'prosthetic-eye', 'belt-slot'] as const;
  let gx = 400;
  let gy = 86;
  let rowH = 0;
  for (const id of ghosts) {
    const gh = ghost(id);
    if (gx + gh.w + 4 > W) {
      gx = 400;
      gy += rowH + 4;
      rowH = 0;
    }
    g.fillRect(gx - 1, gy - 1, gh.w + 2, gh.h + 2, st(1));
    g.blit(gh, gx, gy);
    gx += gh.w + 4;
    rowH = Math.max(rowH, gh.h);
  }
  // dividers, corner, seals, cursors
  g.blit(dividerCap(), 300, 186);
  for (let x = 307; x < 380; x += 16) g.blit(dividerTile(), x, 187);
  g.blit(dividerCap('bone'), 300, 200);
  for (let x = 307; x < 380; x += 16) g.blit(dividerTile('bone'), x, 201);
  g.blit(cornerOrnament(), 300, 216);
  [undefined, 'common', 'magic', 'rare', 'cursed', 'relic'].forEach((r, i) => g.blit(seal(r as Rarity | undefined), 312 + i * 15, 230));
  (['default', 'pointer', 'grab', 'grabbing', 'forbidden', 'text'] as const).forEach((c, i) => {
    g.blit(cursor(c, 1).buf, 300 + i * 14, 250);
    g.blit(cursor(c, 2).buf, 300 + i * 28, 266);
  });
  return g;
}

void [bl, sl, uiIconArt];
