# UI skin (art-ui)

`installSkin(root = document.documentElement)` (src/ui/art/index.ts) generates the skin's pixel art once
(src/render/icons/skin/frames.ts, DOM-free, master palette) and sets it as CSS custom properties. Theme and screen
CSS consume them under `:root[data-skin]`, always with a fallback. Gallery: `gallery.html#ui`.

| Variable | Value | Use |
|---|---|---|
| `--ds-skin-<frame>` | `url(…) t r b l [fill] / tpx rpx bpx lpx repeat` | `border-image` |
| `--ds-skin-<frame>-w` | `8px` or `0 6px 6px 6px` | `border-width` (the band is drawn inside it: it doubles as padding) |
| `--ds-skin-<frame>-pad` | `1px` … | suggested content padding inside the border |
| `--ds-skin-<image>` | `url(…)` | backgrounds (tiles, strips, ghosts, ornaments) |
| `--ds-skin-<image>-size` | `Wpx Hpx` | its native size |
| `--ds-cursor-<id>` | `url(…) x y, fallback` | `cursor`, regenerated at the stage scale |

Frames: `panel` (= `panel-iron`), `panel-stone`, `panel-bone`, `panel-parchment`, `panel-blood`, `panel-dark`,
`panel-plain`, `header`, `tooltip`, `tooltip-<rarity>`, `modal`, `btn`, `btn-hover`, `btn-pressed`, `btn-disabled`,
`btn-primary`, `btn-primary-hover`, `btn-primary-pressed`, `btn-danger`, `btn-danger-hover`, `btn-selected`, `tab`,
`tab-hover`, `tab-active` (open bottom), `bar` (no fill), `slot`, `slot-hover`, `slot-valid`, `slot-invalid`,
`slot-blocked`, `input`, `well`.

Images: `cell`, `cell-hover`, `cell-valid`, `cell-invalid`, `cell-occupied` (24×24 tiles), `ghost-<EquipSlot>`,
`ghost-scroll`, `ghost-prosthetic-arm|leg|eye`, `ghost-belt-slot`, `bar-<hp|essence|stress|xp|light|atb>-<fill|back>`
(+ `-tall` 9 px, `-thin` 4 px; 8 px tiles), `bar-notch`, `light-bands` (100×7), `scroll-thumb`, `scroll-track`,
`divider`, `divider-cap`, `divider-bone`, `divider-bone-cap`, `corner`, `seal`, `seal-<rarity>`.

Cursors: `default`, `pointer`, `grab`, `grabbing`, `forbidden`, `text`.

## How it is wired

foundation calls `installSkin()` at boot and sets `<html data-skin>`; theme.css paints the frames with
`border-image` over the existing border/padding and `border-image-outset`, so the box model of every screen stays
as it was (the `-w` / `-pad` variables are available but not needed). ui-inventory skins cells, plates and ghosts
the same way.

## Reference rules (an alternative that gives the frames their own border width; checked in the real app)

```css
:root[data-skin] .ds-panel { border: var(--ds-skin-panel-w) solid transparent; border-image: var(--ds-skin-panel);
  box-shadow: none; background: none; padding: var(--ds-skin-panel-pad); image-rendering: pixelated; }
:root[data-skin] .ds-panel::before, :root[data-skin] .ds-panel::after { display: none; }
:root[data-skin] .ds-panel--dark { border-width: var(--ds-skin-panel-dark-w); border-image: var(--ds-skin-panel-dark); }
:root[data-skin] .ds-panel__title { border-style: solid; border-color: transparent; border-width: var(--ds-skin-header-w);
  border-image: var(--ds-skin-header); box-shadow: none; image-rendering: pixelated; }
:root[data-skin] .ds-btn { border: var(--ds-skin-btn-w) solid transparent; border-image: var(--ds-skin-btn);
  background: none; box-shadow: none; padding: 0 4px 1px; image-rendering: pixelated; }
:root[data-skin] .ds-btn:hover:not(:disabled) { border-image: var(--ds-skin-btn-hover); }
:root[data-skin] .ds-btn:active:not(:disabled) { border-image: var(--ds-skin-btn-pressed); padding: 1px 4px 0; }
:root[data-skin] .ds-btn:disabled { border-image: var(--ds-skin-btn-disabled); }
:root[data-skin] .ds-tab { border-style: solid; border-color: transparent; border-width: var(--ds-skin-tab-w);
  border-image: var(--ds-skin-tab); background: none; box-shadow: none; }
:root[data-skin] .ds-tab--active { border-image: var(--ds-skin-tab-active); }
:root[data-skin] .ds-tooltip { border: var(--ds-skin-tooltip-w) solid transparent; border-image: var(--ds-skin-tooltip);
  background: none; box-shadow: none; padding: 1px 2px; }
:root[data-skin] .ds-bar { border: var(--ds-skin-bar-w) solid transparent; border-image: var(--ds-skin-bar); background: none; }
:root[data-skin] .ds-bar--hp .ds-bar__back { background: var(--ds-skin-bar-hp-back) repeat-x; }
:root[data-skin] .ds-bar--hp .ds-bar__fill { background: var(--ds-skin-bar-hp-fill) repeat-x; box-shadow: none; }
:root[data-skin] .ds-stage__ui { cursor: var(--ds-cursor-default); }
:root[data-skin] .ds-btn, :root[data-skin] .ds-tab { cursor: var(--ds-cursor-pointer); }
```

Colour roles as master-palette hex: `SKIN_PALETTE` (src/ui/art/palette.ts).
