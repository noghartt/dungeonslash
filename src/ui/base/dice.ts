/** A pixel die for the "random name" button (drawn in code, master palette; 9×9, five pips showing). */
import { RAMPS } from '../../render/pixel/palette';

let cached: HTMLCanvasElement | null = null;

export function diceIcon(): HTMLCanvasElement {
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 9;
  c.height = 9;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  // outline with clipped corners, a bone face lit from the upper left, a shaded lower-right rim
  g.fillStyle = RAMPS.stone[0];
  g.fillRect(1, 0, 7, 9);
  g.fillRect(0, 1, 9, 7);
  g.fillStyle = RAMPS.bone[4];
  g.fillRect(1, 1, 7, 7);
  g.fillStyle = RAMPS.bone[6];
  g.fillRect(1, 1, 6, 6);
  g.fillStyle = RAMPS.bone[7];
  g.fillRect(1, 1, 5, 1);
  g.fillRect(1, 1, 1, 5);
  g.fillStyle = RAMPS.blood[4];
  for (const [x, y] of [[2, 2], [6, 2], [4, 4], [2, 6], [6, 6]] as const) g.fillRect(x, y, 1, 1);
  cached = c;
  return c;
}
