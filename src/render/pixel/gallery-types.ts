// Gallery contract (consumed by src/dev/gallery.ts, the art:check tooling and every art area).
//
// Any module matching `src/render/**/gallery.ts` that exports `galleryEntries: GalleryEntry[]` is picked up by
// /gallery.html automatically: add your own `gallery.ts` next to your art, never edit src/dev/gallery.ts.

export interface GalleryEntry {
  /** unique within its group, snake_case (e.g. `skeleton_soldier_idle`) */
  id: string;
  /** gallery group (`gallery.html#<group>` shows only it): e.g. `palette`, `toolkit`, `styleframe`, `actors` */
  group: string;
  /** native canvas size in game pixels */
  w: number;
  h: number;
  /** CSS upscale factor for review (integer, default 3; big scenes use 2) */
  scale?: number;
  /** redrawn every frame with the current time (else drawn once) */
  animated?: boolean;
  /** optional caption shown under the canvas */
  label?: string;
  /**
   * Draw the asset at time `tMs` (ms since the gallery started, or the frozen `?t=` value). The context is
   * w x h with image smoothing off; it is cleared before each call.
   */
  draw(ctx: CanvasRenderingContext2D, tMs: number): void;
  /**
   * Optional: fetch / decode what `draw` needs (assets v2: the pack's sheets — gigabytes decoded all together, so
   * they are loaded per entry shown, never at import). The page awaits it before the first draw (a few at a time)
   * and pairs every call with one `release()`.
   */
  prepare?(): Promise<void>;
  /** Optional: the page no longer shows the entry (scrolled away, another group, drawn once and static). */
  release?(): void;
}

/**
 * Optional export of a gallery module besides `galleryEntries`: `galleryEvict()` drops whatever its entries keep
 * decoded (the page calls it when it navigates to another group or view).
 */
export type GalleryEvict = () => void;

/** Shape of `window.__gallery` (read by tooling). */
export interface GalleryState {
  /** true once every shown entry has been drawn at least once */
  ready: boolean;
  /** every registered group, in display order */
  groups: string[];
  /** the assets currently shown (one canvas each: `canvas[data-asset="<group>/<id>"]`) */
  assets: { id: string; group: string; w: number; h: number }[];
  /** the master palette, `#rrggbb` */
  palette: string[];
  /** frozen time from `?t=`, or null when animating live */
  t: number | null;
  /** draw errors (`<group>/<id>: message`) */
  errors: string[];
}
