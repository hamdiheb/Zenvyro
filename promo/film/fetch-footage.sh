#!/usr/bin/env bash
# Downloads the Mixkit stock clips the film uses (720p, free Mixkit licence).
# The clips are not stored in git: run this once before check, preview or render.
set -euo pipefail
cd "$(dirname "$0")/composition/assets/footage"
for id in 24063 17450 14669 8843 5601 24055 21400 23064 46635 32833; do
  f="mixkit-$id.mp4"
  [ -s "$f" ] || curl -fsSL -o "$f" "https://assets.mixkit.co/videos/$id/$id-720.mp4"
done
echo "Footage ready in $(pwd)"
