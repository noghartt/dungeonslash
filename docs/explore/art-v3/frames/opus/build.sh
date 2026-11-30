#!/bin/sh
# Regenerate the six frames, the contact sheet and the value thumbnails (run inside a python3 with numpy, pillow,
# scipy; see README.md). Each frame takes 10-40 s.
set -e
cd "$(dirname "$0")"
for f in f1_vista f2_hall f3_explore f4_battle f5_boss f6_respite; do
  echo "== $f"
  python3 "$f.py"
done
python3 metrics.py 01-vista-gibbet-road.png 02-hall-sunken-nave.png 03-explore-ossuary-gallery.png \
  05-boss-tidebound-abbess.png 06-respite-ex-voto-chapel.png
python3 metrics.py 04-battle-crimson-nave.png --stage
