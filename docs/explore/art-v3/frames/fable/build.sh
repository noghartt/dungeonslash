#!/usr/bin/env bash
# Rebuild the six frames, the thumbnails and the measurements. From this folder:
#   nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy p.scipy p.pillow])' -c ./build.sh
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p thumbs
python3 thumbs.py
for f in f1_vista f2_hall f3_explore f4_battle f5_boss f6_respite; do python3 "$f.py"; done
python3 check.py
