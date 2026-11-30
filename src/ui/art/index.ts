/**
 * The UI skin (owner: art-ui): `installSkin(root)` turns the skin's pixel art (src/render/icons/skin, DOM-free,
 * master-palette) into PNG data URLs and sets them as CSS custom properties that theme.css and the screen CSS
 * consume (`:root[data-skin]` rules, foundation wires it at boot). Nothing else changes; every consumer keeps a
 * fallback, so the game looks as before until this runs.
 *
 * Variables (names agreed on the board, #206/#207):
 *  FRAMES  `--ds-skin-<frame>`      full `border-image` value: `url(..) t r b l [fill] / tpx rpx bpx lpx repeat`
 *          `--ds-skin-<frame>-w`    the matching `border-width` (e.g. `8px`, or `0 6px 6px 6px` for the header)
 *          `--ds-skin-<frame>-pad`  suggested content padding inside the border
 *          frames: panel (= panel-iron), panel-iron, panel-stone, panel-bone, panel-parchment, panel-blood,
 *          panel-dark, panel-plain, header, tooltip, tooltip-<rarity>, modal, btn, btn-hover, btn-pressed,
 *          btn-disabled, btn-primary, btn-primary-hover, btn-primary-pressed, btn-danger, btn-danger-hover,
 *          btn-selected, tab, tab-hover, tab-active, bar, slot, slot-hover, slot-valid, slot-invalid,
 *          slot-blocked, input, well
 *  IMAGES  `url(..)` values: cell, cell-hover, cell-valid, cell-invalid, cell-occupied (24×24 tiles);
 *          ghost-<EquipSlot>, ghost-scroll, ghost-prosthetic-arm|leg|eye, ghost-belt-slot (centre, no-repeat);
 *          bar-<kind>-fill|back (+ `-tall` 9 px, `-thin` 4 px; 8 px wide tiles, repeat-x) for
 *          hp|essence|stress|xp|light|atb; bar-notch; light-bands (100×7, `background-size: 100% 100%`);
 *          scroll-thumb, scroll-track; divider, divider-cap, divider-bone, divider-bone-cap; corner; seal,
 *          seal-<rarity>
 *  SIZES   `--ds-skin-<image>-size` = `Wpx Hpx` for every image (ghosts differ per slot)
 *  CURSORS `--ds-cursor-default|pointer|grab|grabbing|forbidden|text` = full `cursor` values, regenerated at the
 *          stage's scale (`data-scale` on `[data-testid="stage"]`, rounded, min 1) whenever it changes.
 *
 * Use with `image-rendering: pixelated` (the overlay is CSS-scaled).
 *
 * ASSETS V2 (ADR 0036): while the player's art set is `v2` and the skin atlas of the pack is decoded
 * (src/render/v2/icons.ts, `assets/v2/ui`), a frame or image the pack has takes the place of the procedural one —
 * a frame only when its slices are the procedural frame's (the box model is theme.css's, never the skin's), an
 * image only at the procedural image's size (ghosts excepted: they are centred, and say their size). Everything
 * else, and everything under `legacy`, is the procedural skin. `installSkin` sets the variables again when the
 * set is switched or the atlas arrives: no reload.
 */
import { EQUIP_SLOTS, RARITIES, type Rarity } from '../../data/ids';
import type { PixelBuffer } from '../../render/pixel/buffer';
import {
  BUTTON_STATES, CURSOR_IDS, GHOST_IDS, barFrame, barNotch, barStrip, button, cell, cornerOrnament, cursor, dividerCap,
  dividerTile, ghost, header, input, lightBands, modal, panelBlood, panelBone, panelDark, panelIron, panelParchment,
  panelPlain, panelStone, scrollThumb, scrollTrack, seal, slot, tab, tooltip, well, type BarKind, type SkinFrame,
} from '../../render/icons/skin/frames';
import { v2SkinFrame, v2SkinImage, v2SkinKey } from '../../render/v2/icons';
import { onArtChange } from '../../render/v2/store';
import { SKIN_PALETTE } from './palette';

export { SKIN_PALETTE };

type Encode = (buf: PixelBuffer) => string;

/** The pack's frame for `name` when it may stand in for the procedural `f` (same slices), else `f`. */
function frameOf(name: string, f: SkinFrame, v2: boolean): SkinFrame {
  const p = v2 ? v2SkinFrame(name) : undefined;
  return p && p.t === f.t && p.r === f.r && p.b === f.b && p.l === f.l ? p : f;
}

/** The pack's image for `name` when it may stand in for the procedural `buf` (same size; ghosts: any), else `buf`. */
function imageOf(name: string, buf: PixelBuffer, v2: boolean): PixelBuffer {
  if (!v2) return buf;
  return (name.startsWith('ghost-') ? v2SkinImage(name) : v2SkinImage(name, buf.w, buf.h)) ?? buf;
}

/**
 * Every skin variable as a plain `name → value` map (pure apart from `encode`, which makes the data URLs).
 * `opts.v2: false` asks for the procedural skin whatever the art set is (tools, the legacy dump).
 */
export function skinVariables(encode: Encode, scale = 1, opts: { v2?: boolean } = {}): Record<string, string> {
  const v2 = opts.v2 !== false;
  const vars: Record<string, string> = {};
  const url = (buf: PixelBuffer) => `url("${encode(buf)}")`;
  const setFrame = (name: string, legacy: SkinFrame) => {
    const f = frameOf(name, legacy, v2);
    const slices = f.t === f.r && f.r === f.b && f.b === f.l ? `${f.t}` : `${f.t} ${f.r} ${f.b} ${f.l}`;
    const widths = f.t === f.r && f.r === f.b && f.b === f.l ? `${f.t}px` : `${px(f.t)} ${px(f.r)} ${px(f.b)} ${px(f.l)}`;
    vars[`--ds-skin-${name}`] = `${url(f.buf)} ${slices}${f.fill ? ' fill' : ''} / ${widths} ${f.repeat}`;
    vars[`--ds-skin-${name}-w`] = widths;
    vars[`--ds-skin-${name}-pad`] = `${f.pad}px`;
  };
  const setImage = (name: string, legacy: PixelBuffer) => {
    const buf = imageOf(name, legacy, v2);
    vars[`--ds-skin-${name}`] = url(buf);
    vars[`--ds-skin-${name}-size`] = `${buf.w}px ${buf.h}px`;
  };

  const iron = panelIron();
  setFrame('panel', iron);
  setFrame('panel-iron', iron);
  setFrame('panel-stone', panelStone());
  setFrame('panel-bone', panelBone());
  setFrame('panel-parchment', panelParchment());
  setFrame('panel-blood', panelBlood());
  setFrame('panel-dark', panelDark());
  setFrame('panel-plain', panelPlain());
  setFrame('header', header());
  setFrame('tooltip', tooltip());
  for (const r of RARITIES) setFrame(`tooltip-${r}`, tooltip(r));
  setFrame('modal', modal());
  for (const b of BUTTON_STATES) setFrame(b, button(b));
  for (const t of ['tab', 'tab-hover', 'tab-active'] as const) setFrame(t, tab(t));
  setFrame('bar', barFrame());
  for (const s of ['slot', 'slot-hover', 'slot-valid', 'slot-invalid', 'slot-blocked'] as const) setFrame(s, slot(s));
  setFrame('input', input());
  setFrame('well', well());

  for (const c of ['cell', 'cell-hover', 'cell-valid', 'cell-invalid', 'cell-occupied'] as const) setImage(c, cell(c));
  for (const id of GHOST_IDS) setImage(`ghost-${id}`, ghost(id));
  for (const kind of ['hp', 'essence', 'stress', 'xp', 'light', 'atb'] as BarKind[]) {
    for (const [suffix, h] of [['', 7], ['-tall', 9], ['-thin', 4]] as const) {
      setImage(`bar-${kind}-fill${suffix}`, barStrip(kind, 'fill', h));
      setImage(`bar-${kind}-back${suffix}`, barStrip(kind, 'back', h));
    }
  }
  setImage('bar-notch', barNotch(7));
  setImage('light-bands', lightBands());
  setImage('scroll-thumb', scrollThumb());
  setImage('scroll-track', scrollTrack());
  setImage('divider', dividerTile('iron'));
  setImage('divider-cap', dividerCap('iron'));
  setImage('divider-bone', dividerTile('bone'));
  setImage('divider-bone-cap', dividerCap('bone'));
  setImage('corner', cornerOrnament());
  setImage('seal', seal());
  for (const r of RARITIES) setImage(`seal-${r}`, seal(r as Rarity));
  Object.assign(vars, cursorVariables(encode, scale));
  return vars;
}

/** The cursor variables at a stage scale (CSS cursors are not scaled with the overlay). */
export function cursorVariables(encode: Encode, scale: number): Record<string, string> {
  const vars: Record<string, string> = {};
  const k = Math.max(1, Math.round(Number.isFinite(scale) ? scale : 1));
  const fallback: Record<string, string> = { default: 'default', pointer: 'pointer', grab: 'grab', grabbing: 'grabbing', forbidden: 'not-allowed', text: 'text' };
  for (const id of CURSOR_IDS) {
    const { buf, hot } = cursor(id, k);
    vars[`--ds-cursor-${id}`] = `url("${encode(buf)}") ${hot[0]} ${hot[1]}, ${fallback[id] ?? 'auto'}`;
  }
  return vars;
}

/** PNG data URL of a buffer (browser). */
export function bufferDataUrl(buf: PixelBuffer): string {
  const c = document.createElement('canvas');
  c.width = buf.w;
  c.height = buf.h;
  const g = c.getContext('2d');
  if (!g) throw new Error('skin: Canvas2D is not available');
  const bytes = new Uint8ClampedArray(buf.w * buf.h * 4);
  bytes.set(new Uint8Array(buf.data.buffer, buf.data.byteOffset, buf.w * buf.h * 4));
  g.putImageData(new ImageData(bytes, buf.w, buf.h), 0, 0);
  return c.toDataURL('image/png');
}

/** Cursor images per encoder and `id@scale` (a handful: six cursors × the scales actually used). */
const cursorUrls = new WeakMap<Encode, Map<string, { url: string; hot: readonly [number, number] }>>();

function cursorUrl(id: (typeof CURSOR_IDS)[number], k: number, encode: Encode): { url: string; hot: readonly [number, number] } {
  let byKey = cursorUrls.get(encode);
  if (!byKey) {
    byKey = new Map();
    cursorUrls.set(encode, byKey);
  }
  const key = `${id}@${k}`;
  let hit = byKey.get(key);
  if (!hit) {
    const c = cursor(id, k);
    hit = { url: encode(c.buf), hot: c.hot };
    byKey.set(key, hit);
  }
  return hit;
}

/** The live install per root: a newer install owns the variables; an older dispose leaves them alone. */
const installs = new WeakMap<HTMLElement, { token: symbol; observer: MutationObserver | null }>();

/**
 * Generate the skin and set every `--ds-skin-*` / `--ds-cursor-*` variable on `root` (default
 * `document.documentElement`). Cursors follow the stage scale. Installing again on the same root replaces the
 * previous install. Returns a dispose function that removes the variables and stops watching the scale (a no-op
 * once a newer install owns the root).
 */
export function installSkin(root: HTMLElement = document.documentElement, opts: { encode?: Encode } = {}): () => void {
  const toUrl = opts.encode ?? bufferDataUrl;
  const urls = new Map<PixelBuffer, string>();
  const encode: Encode = (buf) => {
    let u = urls.get(buf);
    if (!u) {
      u = toUrl(buf);
      urls.set(buf, u);
    }
    return u;
  };
  const stage = (): HTMLElement | null => (typeof document !== 'undefined' ? document.querySelector<HTMLElement>('[data-testid="stage"]') : null);
  const scaleOf = (): number => Math.max(1, Math.round(Number(stage()?.dataset.scale ?? root.dataset.scale ?? 1) || 1));
  // what the v2 skin is made of now ('' = the procedural skin): the variables follow it (see `onArt` below)
  let shown = v2SkinKey();
  const vars = skinVariables(encode, 1);
  const applyCursors = (k: number) => {
    const fallback: Record<string, string> = { default: 'default', pointer: 'pointer', grab: 'grab', grabbing: 'grabbing', forbidden: 'not-allowed', text: 'text' };
    for (const id of CURSOR_IDS) {
      const { url, hot } = cursorUrl(id, k, toUrl);
      const value = `url("${url}") ${hot[0]} ${hot[1]}, ${fallback[id] ?? 'auto'}`;
      vars[`--ds-cursor-${id}`] = value;
      root.style.setProperty(`--ds-cursor-${id}`, value);
    }
  };
  urls.clear(); // the static images are encoded into `vars`; nothing keeps their buffers alive
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  let lastScale = scaleOf();
  applyCursors(lastScale);

  installs.get(root)?.observer?.disconnect();
  const token = Symbol('skin');
  const target = stage();
  const observer =
    typeof MutationObserver !== 'undefined' && target
      ? new MutationObserver(() => {
          const k = scaleOf();
          if (k === lastScale) return;
          lastScale = k;
          applyCursors(k);
        })
      : null;
  if (observer && target) observer.observe(target, { attributes: true, attributeFilter: ['data-scale'] });
  installs.set(root, { token, observer });
  // assets v2: the art set was switched or the skin atlas arrived — the frames and images are set again (the
  // cursors are procedural under both sets and stay as they are)
  const offArt = onArtChange(() => {
    if (installs.get(root)?.token !== token) return;
    const next = v2SkinKey();
    if (next === shown) return;
    shown = next;
    try {
      const fresh = skinVariables(encode, 1);
      urls.clear();
      for (const [k, v] of Object.entries(fresh)) {
        if (k.startsWith('--ds-cursor-') || vars[k] === v) continue;
        vars[k] = v;
        root.style.setProperty(k, v);
      }
    } catch {
      /* the skin that is up stays up */
    }
  });
  return () => {
    offArt();
    const live = installs.get(root);
    if (!live || live.token !== token) return;
    observer?.disconnect();
    for (const k of Object.keys(vars)) root.style.removeProperty(k);
    installs.delete(root);
  };
}

/** Names of every variable installSkin sets (for theme tests and docs). */
export function skinVariableNames(): string[] {
  return Object.keys(skinVariables(() => 'data:,'));
}

const px = (n: number): string => (n === 0 ? '0' : `${n}px`);

void EQUIP_SLOTS;
