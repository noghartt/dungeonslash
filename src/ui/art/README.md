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

foundation calls `installSkin()` at boot (src/app/bootstrap.ts) and sets `<html data-skin>`. The rules live in the
SKIN section of src/ui/theme.css: they paint the frames with `border-image` plus `border-image-outset` over the
existing border and padding, so **the skin never changes the box model** (src/ui/theme.test.ts enforces it).
Copy those rules, not your own border widths, when skinning an existing component. `-w` / `-pad` are only for NEW
layouts that want the frame's band to be their border and padding. ui-inventory skins cells, plates and ghosts the
same way (src/ui/inventory/inventory.css, `:root[data-skin]`).

Colour roles as master-palette hex: `SKIN_PALETTE` (src/ui/art/palette.ts).
