// Review sheets for the Ossuary creatures (DOM-free: PixelBuffers only). gallery.ts turns each sheet into a gallery
// entry; they are also what the artist looks at between rounds: film strips of every animation, the dismemberment
// states with their gibs, the variants, the forms of the bosses and the line-up on the battle staging.

import type { CreaturePartId } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { drawText, textWidth } from '../../pixel/font';
import { PAL } from '../../pixel/palette';
import { animOf, frameState, renderFrame, renderGib, rootIn, type CreatureModel, type FrameState } from './kit/model';
import { MODELS } from './models';

export interface Sheet {
  id: string;
  w: number;
  h: number;
  label: string;
  scale?: number;
  animated?: boolean;
  render(t: number): PixelBuffer;
}

const S = PAL.stone;

/** The gallery backdrop of the style frame: near-black with a floor strip. */
export function backdrop(w: number, h: number, floor = h - 6): PixelBuffer {
  const g = new PixelBuffer(w, h);
  g.fillRect(0, 0, w, h, (x, y) => (y > floor ? S[3]! : (x + y) % 2 === 0 && y > floor - 4 ? S[2]! : S[1]!));
  return g;
}

/** Blit a frame so that the actor's root lands on (x, y). */
export function place(g: PixelBuffer, m: CreatureModel, s: FrameState, x: number, y: number): void {
  const [rx, ry] = rootIn(m, s.facing);
  g.blit(renderFrame(m, s), Math.round(x - rx), Math.round(y - ry));
}

/** Tight cell size of a model: its frame trimmed to what the sheets need. */
function cellOf(m: CreatureModel): { cw: number; ch: number } {
  return { cw: m.w, ch: m.h };
}
/** Horizontal step between frames of a strip: frames overlap their empty margins. */
const stepOf = (m: CreatureModel): number => m.sheetStep ?? Math.round(m.w * 0.66);

/** A film strip: `times` (ms) of one animation side by side, each labelled with its time (and mark names). */
export function strip(m: CreatureModel, anim: string, times: readonly number[], over: Partial<FrameState> = {}, step?: number): PixelBuffer {
  const { cw, ch } = cellOf(m);
  const dx = step ?? stepOf(m);
  const W = dx * (times.length - 1) + cw;
  const g = backdrop(W, ch + 8, ch + 1);
  const a = animOf(m, anim);
  times.forEach((t, i) => {
    const s = frameState(anim, t, { clock: t, ...over });
    const [rx, ry] = rootIn(m, s.facing);
    g.blit(renderFrame(m, s), i * dx, ch + 1 - ry - 1);
    void rx;
    const mark = Object.entries(a.marks ?? {}).find(([, ms]) => Math.abs(ms - t) < 1)?.[0];
    const label = mark ? `${Math.round(t)} ${mark.toUpperCase()}` : `${Math.round(t)}`;
    drawText(g, label, i * dx + Math.floor((cw - textWidth(label)) / 2), ch + 2, mark ? PAL.gold[5]! : S[7]!);
  });
  return g;
}

/** Evenly spaced times through an animation, always including its marks. */
export function timesOf(m: CreatureModel, anim: string, n: number): number[] {
  const a = animOf(m, anim);
  const out = new Set<number>();
  for (let i = 0; i < n; i++) out.add(Math.round((a.duration * i) / (a.loop ? n : n - 1)));
  const marks = Object.values(a.marks ?? {});
  const list = [...out].sort((x, y) => x - y);
  // snap the nearest sample to each mark so the impact frame is on the sheet
  for (const mk of marks) {
    let best = 0;
    for (let i = 1; i < list.length; i++) if (Math.abs(list[i]! - mk) < Math.abs(list[best]! - mk)) best = i;
    list[best] = Math.round(mk);
  }
  return list.sort((x, y) => x - y);
}

function animStrip(m: CreatureModel, anim: string, n: number, over: Partial<FrameState> = {}, step?: number): PixelBuffer {
  return strip(m, anim, timesOf(m, anim, n), over, step);
}

/** Stack buffers vertically with a caption above each. */
export function stack(rows: readonly (readonly [string, PixelBuffer])[]): PixelBuffer {
  const W = Math.max(...rows.map(([, b]) => b.w));
  const H = rows.reduce((h, [, b]) => h + b.h + 8, 0);
  const g = new PixelBuffer(W, H).clear(S[1]!);
  let y = 0;
  for (const [label, b] of rows) {
    drawText(g, label.toUpperCase(), 2, y + 1, PAL.bone[4]!);
    g.blit(b, 0, y + 8);
    y += b.h + 8;
  }
  return g;
}

/** Every severable part lost in turn (stump, changed stance), with its gib lying beside the body. */
export function partsSheet(m: CreatureModel, parts: readonly CreaturePartId[], t: number, over: Partial<FrameState> = {}, step?: number): PixelBuffer {
  const { cw, ch } = cellOf(m);
  const dx = step ?? stepOf(m);
  const g = backdrop(dx * (parts.length - 1) + cw, ch + 8, ch + 1);
  parts.forEach((p, i) => {
    const s = frameState('idle', t, { lost: new Set([p]), ...over });
    const [rx, ry] = rootIn(m, s.facing);
    const x0 = i * dx;
    const gib = renderGib(m, p, over);
    if (gib) {
      // lie the gib on the floor in front of the body (toward the hero)
      // limbs lie along the floor, heads and lumps as they fell
      const limbPart = /^(arm|leg|fore|hind|tail|tentacle|extraArm)/.test(p);
      const b = limbPart ? turn(gib.buf) : gib.buf;
      const gx = s.facing === 'left' ? x0 + rx - Math.round(m.height * 0.42) - b.w : x0 + rx + Math.round(m.height * 0.42);
      g.blit(b, Math.max(x0, Math.min(x0 + cw - b.w, gx)), ch - b.h);
    }
    g.blit(renderFrame(m, s), x0, ch - ry);
    const label = `-${p}`.toUpperCase();
    drawText(g, label, x0 + Math.floor((cw - textWidth(label)) / 2), ch + 2, PAL.blood[6]!);
  });
  return g;
}

/** A gib turned a quarter (limbs at rest on the floor). */
function turn(b: PixelBuffer): PixelBuffer {
  const n = Math.max(b.w, b.h) + 2;
  const out = new PixelBuffer(n * 2, n * 2).blitRotated(b, b.w / 2, b.h / 2, n, n, Math.PI / 2);
  const bb = out.bounds();
  return bb ? out.crop(bb.x, bb.y, bb.w, bb.h) : b;
}

function creatureSheets(m: CreatureModel): Sheet[] {
  const out: Sheet[] = [];
  const facing = m.id === 'summoned_bone_thrall' ? 'right' : 'left';
  const over: Partial<FrameState> = { facing };
  const idle = (form: string, suffix: string, label: string): Sheet => ({
    id: `${m.id}_idle${suffix}`,
    w: m.w,
    h: m.h + 6,
    label,
    scale: m.w > 200 ? 2 : 3,
    animated: true,
    render: (t) => {
      const g = backdrop(m.w, m.h + 6, m.origin[1]);
      place(g, m, frameState('idle', t, { ...over, form }), rootIn(m, facing)[0], m.origin[1]);
      return g;
    },
  });
  out.push(idle('', '', `${m.id} idle`));
  for (const f of (m.forms ?? []).slice(1)) out.push(idle(f, `_${f}`, `${m.id} idle, form ${f}`));
  const names = Object.keys(m.anims).filter((n) => n !== 'idle' && n !== 'dead' && n !== 'advance' && n !== 'retreat');
  for (const name of names) {
    const a = animOf(m, name);
    const n = Math.max(5, Math.min(m.w > 200 ? 6 : 8, Math.round(a.duration / 130) + 1));
    // t = 0 of the animated preview is the frame after the main mark (the strike, the recoil)
    out.push({
      id: `${m.id}_${name}`,
      w: m.w + (n - 1) * stepOf(m),
      h: m.h + 8,
      label: `${m.id} ${name}: ${Math.round(a.duration)} ms${a.marks ? ', marks ' + Object.entries(a.marks).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') : ''}`,
      scale: 2,
      render: () => animStrip(m, name, n, over),
    });
  }
  if (m.severable.length || m.parts.length) {
    const list = m.parts.filter((p) => m.severable.includes(p) || m.partBone[p] === undefined);
    const shown = list.length ? list : m.parts;
    out.push({
      id: `${m.id}_parts`,
      w: m.w + (shown.length - 1) * stepOf(m),
      h: m.h + 8,
      label: `${m.id}: each part lost (stump, stance) and its gib`,
      scale: 2,
      animated: true,
      render: (t) => partsSheet(m, shown, t, over),
    });
  }
  return out;
}

export const sheets: Sheet[] = MODELS.flatMap(creatureSheets);
