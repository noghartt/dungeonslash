import type { CSSProperties } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { iconsVersion, onIconsChange } from '../../render/icons';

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
 * The version of the icon art (src/render/icons `iconsVersion`), as state: the component renders again when the
 * art set is switched or the v2 icon atlas arrives. Cached icon canvases keep their identity and are repainted
 * in place, so whatever copies their pixels lists this in its effect's dependencies.
 */
export function useIconsVersion(): number {
  const [version, setVersion] = useState(iconsVersion);
  useEffect(() => {
    const sync = (): void => setVersion(iconsVersion());
    const off = onIconsChange(sync);
    sync(); // a change between the render and this subscription
    return off;
  }, []);
  return version;
}

/**
 * Shows an icon canvas in the DOM: the shared, cached source is BLITTED into this component's own canvas (a DOM
 * node can only be in one place, an icon is shown many times), nearest-neighbour, and re-blitted whenever
 * the source, the rotation or the scale changes — or the source was repainted in place (`useIconsVersion`).
 */
export function Icon({ source, scale = 1, rotated = false, title, testid, class: cls, style }: IconProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = rotated ? source.height : source.width;
  const h = rotated ? source.width : source.height;
  const factor = Math.max(1, Math.round(scale));
  const art = useIconsVersion();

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
  }, [source, rotated, w, h, art]);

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
