"""Audit deliverables; emit README-ready metrics, band ratios and palette proposals."""

import sys, subprocess, json, re
from pathlib import Path
import numpy as np
from PIL import Image

D = Path(__file__).resolve().parent
opus = D.parent.parent / "opus"
sys.path.insert(0, str(opus))
from measure import measure, srgb_to_lab

jobs = []
seen = set()
proposals = []
master = {
    tuple(bytes.fromhex(c))
    for c in re.findall(
        r"'#([\da-f]{6})'", (D.parents[4] / "src/render/pixel/palette.ts").read_text().split("} as const")[0]
    )
}
for p in sorted(D.glob("0[1-6]-*.png")):
    if "@" in p.name:
        continue
    im = Image.open(p)
    assert im.size == (640, 360) and im.mode == "RGB"
    rgb = np.asarray(im)
    big = np.asarray(Image.open(D / (p.stem + "@2x.png")))
    assert np.array_equal(big, rgb.repeat(2, axis=0).repeat(2, axis=1))
    L, _, _ = srgb_to_lab(rgb)
    sw = {tuple(c) for c in np.unique(rgb.reshape(-1, 3), axis=0)}
    i = p.name[:2]
    assert i not in seen
    seen.add(i)
    if i in ("03", "04"):
        assert sw <= master
    else:
        assert len(sw) <= 64
        proposals.append(
            i
            + " ("
            + str(len(sw))
            + "): "
            + " ".join(
                bytes(map(int, c)).hex() for c in sorted(sw, key=lambda c: np.dot(c, [0.213, 0.715, 0.072]))
            )
        )
    stats = measure(str(p))
    jobs.append({"path": str(p), "label": i})
    print(i, stats["L_p5_p50_p95"], round((L < 4).mean() * 100, 2), len(sw), stats["detail_top25_share"])
    same_x = (rgb[:, 1:] == rgb[:, :-1]).all(axis=2).mean()
    print("  same horizontal neighbour:", f"{100 * same_x:.1f}%")
    assert np.median(L) >= 12 and (L < 4).mean() <= 0.15, (i, np.median(L), (L < 4).mean())
assert seen == {"01", "02", "03", "04", "05", "06"}
subprocess.run([sys.executable, str(opus / "bands.py"), json.dumps(jobs)], check=True)
print("\n".join(proposals))
