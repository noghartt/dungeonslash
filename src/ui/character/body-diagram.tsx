/**
 * Large Tarkov-style body diagram: parts coloured by HP and condition, wound marks, eyes; each part is a button
 * (`body-part-<part>`) that filters the wound list. Drawn in code (placeholder until render/icons' diagram).
 */
import { useEffect, useRef } from 'preact/hooks';
import { BODY_PARTS } from '../../data/ids';
import type { BodyPartId } from '../../data/ids';
import { partMaxHp } from '../../sim/body';
import type { Hero } from '../../sim/types';
import { bodyDiagram } from '../../render/icons';
import { readPalette } from '../tree/draw';
import { PART_LABEL, titleCase } from './tactics-model';

export const DIAGRAM_W = 96;
export const DIAGRAM_H = 192;

/**
 * Part rectangles of `bodyDiagram`'s 48 × 96 layout (src/render/icons), scaled ×2 for the hit areas and the
 * overlays. TODO(art-ui): replace with an exported layout helper from the icon seam when it offers one.
 */
const LAYOUT_48: Record<BodyPartId, readonly [number, number, number, number]> = {
  head: [18, 4, 12, 14],
  torso: [14, 21, 20, 33],
  armR: [5, 22, 7, 32],
  armL: [36, 22, 7, 32],
  legR: [14, 57, 9, 35],
  legL: [25, 57, 9, 35],
};
const SX = DIAGRAM_W / 48;
const SY = DIAGRAM_H / 96;
export const PART_RECT: Record<BodyPartId, { x: number; y: number; w: number; h: number }> = Object.fromEntries(
  BODY_PARTS.map((p) => {
    const [x, y, w, h] = LAYOUT_48[p];
    return [p, { x: Math.round(x * SX), y: Math.round(y * SY), w: Math.round(w * SX), h: Math.round(h * SY) }];
  }),
) as Record<BodyPartId, { x: number; y: number; w: number; h: number }>;

/**
 * Body part alarm scale, least to most alarming (shared with the battle HUD; art-ui's `bodyPartLook` should match):
 *
 * | tone       | when                                         | colour (theme)                       |
 * |------------|----------------------------------------------|--------------------------------------|
 * | healthy    | HP > 66 % of the part's max                  | --ds-part-healthy                    |
 * | hurt       | 25 % < HP ≤ 66 %                             | --ds-part-hurt                       |
 * | critical   | 0 < HP ≤ 25 %                                | --ds-part-critical                   |
 * | mangled    | limb at 0 HP, `mangled`                      | --ds-part-mangled                    |
 * | severed    | limb cut off (prosthetic: its own look)      | --ds-part-severed, empty outline     |
 * | deathsdoor | head or torso at 0 HP (Death's Door)         | --ds-blood-bright, pulsing           |
 */
export type PartTone = 'healthy' | 'hurt' | 'critical' | 'mangled' | 'severed' | 'deathsdoor';

export function partTone(hp: number, max: number, condition: string, vital = false): PartTone {
  if (condition === 'severed') return 'severed';
  if (condition === 'mangled') return 'mangled';
  if (hp <= 0) return vital ? 'deathsdoor' : 'mangled';
  const pct = max > 0 ? Math.min(1, hp / max) : 0;
  return pct > 0.66 ? 'healthy' : pct > 0.25 ? 'hurt' : 'critical';
}

/** The seam's diagram, then this screen's overlays: selection frame, wound marks, Death's Door skull. */
function draw(g: CanvasRenderingContext2D, hero: Hero, maxHp: number, selected: BodyPartId | null): void {
  const p = readPalette();
  const r = (x: number, y: number, w: number, h: number, c: string): void => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, DIAGRAM_W, DIAGRAM_H);
  g.drawImage(bodyDiagram(hero.body, { w: DIAGRAM_W, h: DIAGRAM_H, maxHp }), 0, 0);
  for (const part of BODY_PARTS) {
    const { x, y, w, h } = PART_RECT[part];
    if (selected === part) {
      r(x - 2, y - 2, w + 4, 1, p.gold);
      r(x - 2, y + h + 1, w + 4, 1, p.gold);
      r(x - 2, y - 2, 1, h + 4, p.gold);
      r(x + w + 1, y - 2, 1, h + 4, p.gold);
    }
    // a bone-white stitch per persistent wound on the part
    const marks = hero.body.wounds.filter((wd) => wd.part === part).length;
    for (let k = 0; k < marks; k++) {
      const mx = x + w - 5 - k * 5;
      const my = y + (part === 'head' ? h - 7 : 3);
      r(mx, my + 1, 3, 1, '#000');
      r(mx + 1, my, 1, 3, '#000');
      r(mx + 1, my + 1, 1, 1, p.boneBright);
    }
  }
  if (hero.body.deathsDoor) {
    // a skull over the heart
    const t = PART_RECT.torso;
    const sx = t.x + Math.floor(t.w / 2) - 4;
    const sy = t.y + 10;
    r(sx - 1, sy - 1, 10, 11, '#000');
    r(sx, sy, 8, 6, p.boneBright);
    r(sx + 1, sy + 6, 6, 3, p.boneBright);
    r(sx + 1, sy + 2, 2, 2, '#000');
    r(sx + 5, sy + 2, 2, 2, '#000');
    r(sx + 3, sy + 7, 1, 2, '#000');
    r(sx + 5, sy + 7, 1, 2, '#000');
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
        const tone = partTone(part.hp, max, part.condition, p === 'head' || p === 'torso');
        return (
          <button
            key={p}
            type="button"
            class={`ds-diagram__part ds-diagram__part--${tone} ${selected === p ? 'ds-diagram__part--selected' : ''}`}
            data-testid={`body-part-${p}`}
            data-tone={tone}
            data-hp={part.hp}
            title={`${titleCase(PART_LABEL[p])}: ${Math.min(part.hp, max)}/${max}${part.condition !== 'ok' ? ` (${part.condition})` : ''}`}
            style={{ left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` }}
            onClick={() => onSelect(p)}
          />
        );
      })}
    </div>
  );
}
