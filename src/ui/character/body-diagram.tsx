/**
 * Large Tarkov-style body diagram: parts coloured by HP and condition, wound marks, eyes; each part is a button
 * (`body-part-<part>`) that filters the wound list. Drawn in code (placeholder until render/icons' diagram).
 */
import { useEffect, useRef } from 'preact/hooks';
import { BODY_PARTS } from '../../data/ids';
import type { BodyPartId } from '../../data/ids';
import { partMaxHp } from '../../sim/body';
import type { Hero } from '../../sim/types';
import { readPalette } from '../tree/draw';
import { PART_LABEL, titleCase } from './tactics-model';

export const DIAGRAM_W = 112;
export const DIAGRAM_H = 156;

/** Part rectangles in diagram pixels; the hero faces the viewer (right arm on the left). */
export const PART_RECT: Record<BodyPartId, { x: number; y: number; w: number; h: number }> = {
  head: { x: 44, y: 4, w: 24, h: 24 },
  torso: { x: 39, y: 31, w: 34, h: 52 },
  armR: { x: 23, y: 33, w: 14, h: 54 },
  armL: { x: 75, y: 33, w: 14, h: 54 },
  legR: { x: 39, y: 85, w: 16, h: 66 },
  legL: { x: 57, y: 85, w: 16, h: 66 },
};

export type PartTone = 'healthy' | 'hurt' | 'critical' | 'mangled' | 'severed' | 'zero';

export function partTone(hp: number, max: number, condition: string): PartTone {
  if (condition === 'severed') return 'severed';
  if (condition === 'mangled') return 'mangled';
  if (hp <= 0) return 'zero';
  const pct = max > 0 ? hp / max : 0;
  return pct > 0.66 ? 'healthy' : pct > 0.33 ? 'hurt' : 'critical';
}

function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function draw(g: CanvasRenderingContext2D, hero: Hero, maxHp: number, selected: BodyPartId | null): void {
  const p = readPalette();
  const tone: Record<PartTone, string> = {
    healthy: cssVar('--ds-part-healthy', '#6f9a52'),
    hurt: cssVar('--ds-part-hurt', '#c8a149'),
    critical: cssVar('--ds-part-critical', '#c2562f'),
    mangled: cssVar('--ds-part-mangled', '#7a1218'),
    zero: cssVar('--ds-part-mangled', '#7a1218'),
    severed: cssVar('--ds-part-severed', '#2a2530'),
  };
  const r = (x: number, y: number, w: number, h: number, c: string): void => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  g.clearRect(0, 0, DIAGRAM_W, DIAGRAM_H);
  // engraved backdrop: a vitruvian ring
  g.fillStyle = p.stone800;
  for (let k = 0; k < 220; k++) {
    if (k % 2) continue;
    const a = (k / 220) * Math.PI * 2;
    g.fillRect(56 + Math.round(Math.cos(a) * 52), 80 + Math.round(Math.sin(a) * 74), 1, 1);
  }
  for (const part of BODY_PARTS) {
    const rect = PART_RECT[part];
    const bp = hero.body.parts[part];
    const t = partTone(bp.hp, partMaxHp(maxHp, part), bp.condition);
    const { x, y, w, h } = rect;
    const round = part === 'head' ? 6 : 3;
    // silhouette with chamfered corners
    const shape = (ox: number, oy: number, c: string, inset = 0): void => {
      for (let yy = inset; yy < h - inset; yy++) {
        const top = yy - inset;
        const bottom = h - inset - 1 - yy;
        const cut = Math.max(0, round - Math.min(top, bottom));
        r(x + ox + inset + cut, y + oy + yy, w - inset * 2 - cut * 2, 1, c);
      }
    };
    if (t === 'severed') {
      // only a dashed ghost of the limb and a bloody stump
      for (let yy = 0; yy < h; yy += 3) {
        r(x, y + yy, 1, 1, p.stone500);
        r(x + w - 1, y + yy, 1, 1, p.stone500);
      }
      for (let xx = 0; xx < w; xx += 3) r(x + xx, y + h - 1, 1, 1, p.stone500);
      const stumpY = part.startsWith('arm') ? y : y;
      r(x + 1, stumpY, w - 2, 4, p.blood);
      r(x + 2, stumpY + 4, w - 4, 1, p.bloodBright);
      continue;
    }
    shape(0, 1, '#000');
    shape(0, 0, '#000');
    shape(0, 0, tone[t], 1);
    // shading: left light, right shadow
    r(x + 2, y + round, 1, Math.max(0, h - round * 2), 'rgba(255,255,255,0.25)');
    r(x + w - 3, y + round, 1, Math.max(0, h - round * 2), 'rgba(0,0,0,0.3)');
    if (t === 'mangled' || t === 'zero') {
      for (let k = 0; k < h; k += 4) r(x + 2 + ((k / 4) % 2) * 3, y + k + 2, Math.min(5, w - 4), 1, p.bloodBright);
    }
    if (selected === part) {
      shape(0, 0, 'rgba(0,0,0,0)');
      r(x - 1, y - 1, w + 2, 1, p.gold);
      r(x - 1, y + h, w + 2, 1, p.gold);
      r(x - 1, y - 1, 1, h + 2, p.gold);
      r(x + w, y - 1, 1, h + 2, p.gold);
    }
    // wound marks: a small blood cross per structural wound on the part
    const marks = hero.body.wounds.filter((wd) => wd.part === part).length;
    for (let k = 0; k < marks; k++) {
      const mx = x + w - 5 - k * 5;
      const my = y + (part === 'head' ? 18 : 4);
      r(mx + 1, my, 1, 3, p.boneBright);
      r(mx, my + 1, 3, 1, p.boneBright);
    }
  }
  // eyes
  const eye = (ex: number, state: string): void => {
    const ey = 14;
    if (state === 'lost') {
      r(ex - 1, ey - 1, 1, 1, '#000');
      r(ex + 1, ey - 1, 1, 1, '#000');
      r(ex, ey, 1, 1, '#000');
      r(ex - 1, ey + 1, 1, 1, '#000');
      r(ex + 1, ey + 1, 1, 1, '#000');
    } else {
      r(ex - 1, ey, 3, 2, '#000');
      r(ex, ey, 1, 1, state === 'injured' ? p.bloodBright : p.boneBright);
    }
  };
  if (hero.body.parts.head.condition !== 'severed') {
    // the hero's right eye is on the viewer's left
    eye(51, hero.body.prosthetics.eyeR ? 'intact' : hero.body.eyes.eyeR);
    eye(60, hero.body.prosthetics.eyeL ? 'intact' : hero.body.eyes.eyeL);
  }
  if (hero.body.deathsDoor) {
    // a skull mark over the heart
    const sx = 52;
    const sy = 44;
    r(sx, sy, 8, 6, p.boneBright);
    r(sx + 1, sy + 6, 6, 2, p.boneBright);
    r(sx + 1, sy + 2, 2, 2, '#000');
    r(sx + 5, sy + 2, 2, 2, '#000');
    r(sx + 3, sy + 6, 1, 2, '#000');
    r(sx + 5, sy + 6, 1, 2, '#000');
  }
}

export function BodyDiagram({ hero, maxHp, selected, onSelect }: { hero: Hero; maxHp: number; selected: BodyPartId | null; onSelect: (p: BodyPartId) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (g) draw(g, hero, maxHp, selected);
  }, [hero, maxHp, selected]);
  return (
    <div class="ds-diagram" style={{ width: `${DIAGRAM_W}px`, height: `${DIAGRAM_H}px` }} data-testid="body-diagram">
      <canvas ref={ref} class="ds-diagram__canvas" width={DIAGRAM_W} height={DIAGRAM_H} />
      {BODY_PARTS.map((p) => {
        const rect = PART_RECT[p];
        const part = hero.body.parts[p];
        const max = partMaxHp(maxHp, p);
        return (
          <button
            key={p}
            type="button"
            class={`ds-diagram__part ${selected === p ? 'ds-diagram__part--selected' : ''}`}
            data-testid={`body-part-${p}`}
            data-tone={partTone(part.hp, max, part.condition)}
            data-hp={part.hp}
            title={`${titleCase(PART_LABEL[p])}: ${part.hp}/${max}${part.condition !== 'ok' ? ` (${part.condition})` : ''}`}
            style={{ left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` }}
            onClick={() => onSelect(p)}
          />
        );
      })}
    </div>
  );
}
