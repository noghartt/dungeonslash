import type { CSSProperties } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

export interface IconProps {
  /** A cached icon canvas from src/render/icons (or any canvas / image source with a size). It is only read. */
  source: HTMLCanvasElement;
  /** Whole-number magnification in view pixels; default 1 (one source pixel = one UI pixel). */
  scale?: number;
  /** Draw it rotated 90° clockwise (a rotated item in a grid): width and height swap. */
  rotated?: boolean;
  /** Native tooltip; for rich ones wrap it in `<Tooltip>`. */
  title?: string;
  testid?: string;
  class?: string;
  style?: CSSProperties;
}

/**
 * Shows an icon canvas in the DOM: the shared, cached source is BLITTED into this component's own canvas (a DOM
 * node can only be in one place, an icon is shown many times), nearest-neighbour, and re-blitted whenever
 * the source, the rotation or the scale changes.
 */
export function Icon({ source, scale = 1, rotated = false, title, testid, class: cls, style }: IconProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = rotated ? source.height : source.width;
  const h = rotated ? source.width : source.height;
  const factor = Math.max(1, Math.round(scale));

  useLayoutEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    // setting the size also clears the canvas
    canvas.width = w;
    canvas.height = h;
    g.imageSmoothingEnabled = false;
    if (rotated) {
      g.translate(w, 0);
      g.rotate(Math.PI / 2);
    }
    g.drawImage(source, 0, 0);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }, [source, rotated, w, h]);

  return (
    <canvas
      ref={ref}
      class={`ds-icon ${cls ?? ''}`}
      width={w}
      height={h}
      title={title}
      role={title ? 'img' : 'presentation'}
      aria-label={title}
      data-testid={testid}
      data-rotated={rotated ? 'true' : undefined}
      style={{ width: `${w * factor}px`, height: `${h * factor}px`, imageRendering: 'pixelated', display: 'block', ...style }}
    />
  );
}
