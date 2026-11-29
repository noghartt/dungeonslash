// The DOM side of the window frame: one canvas behind the stage, covering the window in whole view pixels on the
// game's own pixel grid, scaled by the stage's factor with nearest-neighbour sampling. Repainted only when the
// grid or the frame spec changes; a resize that keeps both just moves it. While a window is being dragged to a new
// size (several changes in a burst) the last picture is stretched into place at once and repainted when the burst
// settles, so resizing never stalls on art.

import { putBuffer } from '../pixel/canvas';
import { backdropGrid, type StageLayout } from './layout';
import { backdropArt } from './wall';

export interface FrameLayer {
  readonly canvas: HTMLCanvasElement;
  /** Place (and if needed repaint) the backdrop for a stage layout. */
  update(layout: StageLayout): void;
  destroy(): void;
}

/** Changes closer together than this count as one burst (a window being dragged). */
const BURST_MS = 120;

export function createFrameLayer(parent: HTMLElement, before: Node | null = null): FrameLayer {
  const doc = parent.ownerDocument;
  const win = doc.defaultView ?? window;
  const canvas = doc.createElement('canvas');
  canvas.className = 'ds-stage__frame';
  canvas.dataset.testid = 'stage-frame';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = 1;
  canvas.height = 1;
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', display: 'block', imageRendering: 'pixelated', pointerEvents: 'none' });
  parent.insertBefore(canvas, before);
  const g = canvas.getContext('2d', { alpha: false });
  let painted = '';
  let lastChange = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: StageLayout | null = null;

  const paint = (layout: StageLayout, key: string): void => {
    if (!g) return;
    const grid = backdropGrid(layout);
    painted = key;
    if (canvas.width !== grid.cols) canvas.width = grid.cols;
    if (canvas.height !== grid.rows) canvas.height = grid.rows;
    putBuffer(g, backdropArt(grid, layout.frame));
  };
  const keyOf = (layout: StageLayout): string => {
    const grid = backdropGrid(layout);
    const f = layout.frame;
    return `${grid.cols}x${grid.rows}@${grid.gx},${grid.gy}|${f.band}${f.ornX ? 'x' : ''}${f.ornY ? 'y' : ''}`;
  };

  return {
    canvas,
    update(layout) {
      const grid = backdropGrid(layout);
      Object.assign(canvas.style, { left: `${grid.left}px`, top: `${grid.top}px`, width: `${grid.cssW}px`, height: `${grid.cssH}px` });
      canvas.dataset.band = String(layout.frame.band);
      const key = keyOf(layout);
      if (key === painted) return;
      const now = win.performance?.now() ?? Date.now();
      const burst = now - lastChange < BURST_MS;
      lastChange = now;
      if (!burst && timer === null) {
        paint(layout, key);
        return;
      }
      pending = layout;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const next = pending;
        pending = null;
        if (next && keyOf(next) !== painted) paint(next, keyOf(next));
      }, BURST_MS);
    },
    destroy() {
      if (timer !== null) clearTimeout(timer);
      canvas.remove();
    },
  };
}
