# opus/ — measurement scripts and our own studies for `../opus-art-direction.md`

Only our own output lives here. Reference images (`local/design-ref/v3/`) are read in place and never copied,
cropped or committed; notans or crops of references stay in `/tmp`.

| File | What |
|---|---|
| `measure.py` | Value (CIE L\*), chroma, warm/cool, effective palette k (ΔE < 4), pixel-grid score, detail clustering, focal centroid. Input: a JSON list of `{path, crop?, down?, label}` |
| `grid.py` | Pixel-grid period / agreement / prominence by autocorrelation of the edge signal (192-px tiles) |
| `bands.py` | Shares of the 5 value bands (L\* < 10, 10–20, 20–35, 35–55, > 55), edge/centre and top/bottom ratios |
| `ramps.py` | Exact master-palette ramp and step usage of our frames: `ramps.py src/render/pixel/palette.ts <png…>` |
| `ramps_ref.py` | 12-colour median-cut ramps (L\*, C\*, hue) of any image |
| `notan.py` | 5-band notan sheet: `notan.py out.png <png…>` |
| `value_plans.py` | Draws `hero-value-plans.png`: value block-ins of six proposed hero views with master-palette colours |
| `hero-value-plans.png` | O1 charnel rotunda, O2 gallery of loculi, C1 nave, A1 flooded cloister, A3 cistern colonnade, V1 gate road |
| `sources.jsonl` | The 31 web claims the report relies on: URL, tier, verbatim quote (all verified against the fetched pages) |
| `ours-notan.png` | Our frames (`final-fight-templar`, `final-fight-hunter`, `shot-cathedral-cleaver`, `final-room-crimson_cathedral`) in 5 value bands |

Python with numpy and Pillow:

```sh
nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy p.pillow])' \
  -c python3 docs/explore/art-v3/opus/bands.py '[{"path":"local/integ-shots/final-fight-templar.png","down":2,"crop":[0,0.045,1,0.806],"label":"templar"}]'
```

Our 1280×720 screenshots are the 640×360 frame ×2: pass `"down": 2`. Battle stage crop `[0, 0.045, 1, 0.806]`
(y 16–290), room stage `[0, 0.065, 1, 0.84]`.
