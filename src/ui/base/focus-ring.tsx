/**
 * The focus ring of the keyboard and the gamepad (ADR 0033): one pixel-style frame (gilt line, void outline, iron
 * corner studs) drawn over the focused element in view coordinates, above everything but tooltips. It shows only
 * in pad modality, or in keyboard modality where the browser itself says `:focus-visible`; never for the mouse or a
 * finger. A cell under an item rings the item (the pad walks cells, the eye sees things); while the pad carries an
 * item the ring stays on the cell it aims at.
 */
import { useEffect, useState } from 'preact/hooks';
import { modality } from '../../app/input/modality';
import { viewRect } from './tooltip';

interface Ring {
  x: number;
  y: number;
  w: number;
  h: number;
}

function ringTarget(el: HTMLElement): Element {
  if (!el.classList.contains('inv-cell') || document.documentElement.classList.contains('inv-dragging')) return el;
  const r = el.getBoundingClientRect();
  for (const hit of document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)) {
    const tile = (hit as HTMLElement).closest?.('.inv-item');
    if (tile) return tile;
  }
  return el;
}

function measure(): Ring | null {
  const m = modality.peek();
  if (m === 'pointer') return null;
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body || !el.closest('.ds-stage__ui, [data-testid="shell-rotate"]')) return null;
  if (m === 'keyboard' && !el.matches(':focus-visible')) return null;
  const r = viewRect(ringTarget(el));
  if (r.w < 1 || r.h < 1) return null;
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
}

const same = (a: Ring | null, b: Ring | null): boolean => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

export function FocusRing() {
  const [ring, setRing] = useState<Ring | null>(null);
  const mode = modality.value;
  useEffect(() => {
    if (mode === 'pointer') {
      setRing(null);
      return;
    }
    // follow the element while it moves (the tree pans, lists scroll, windows open): one measurement per frame
    let raf = 0;
    let last: Ring | null = null;
    const tick = (): void => {
      const next = measure();
      if (!same(next, last)) {
        last = next;
        setRing(next);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [mode]);
  if (!ring) return null;
  return (
    <div class="ds-focus-ring" data-testid="focus-ring" aria-hidden="true" style={{ left: `${ring.x - 2}px`, top: `${ring.y - 2}px`, width: `${ring.w + 4}px`, height: `${ring.h + 4}px` }}>
      <span class="ds-focus-ring__stud ds-focus-ring__stud--tl" />
      <span class="ds-focus-ring__stud ds-focus-ring__stud--tr" />
      <span class="ds-focus-ring__stud ds-focus-ring__stud--bl" />
      <span class="ds-focus-ring__stud ds-focus-ring__stud--br" />
    </div>
  );
}
