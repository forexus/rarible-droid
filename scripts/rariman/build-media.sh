#!/bin/sh
# Encode captured frames into the promo videos and write the card images.
# Usage: build-media.sh <frames-dir> <assets-out-dir>
set -e
F="$1"; OUT="$2"
mkdir -p "$OUT"
ffmpeg -y -loglevel error -framerate 30 -i "$F/f%04d.jpg" -c:v libx264 -preset veryfast -crf 21 -pix_fmt yuv420p -movflags +faststart "$OUT/Rariman-promo.mp4"
ffmpeg -y -loglevel error -framerate 30 -i "$F/f%04d.jpg" -c:v libvpx-vp9 -b:v 0 -crf 36 -row-mt 1 -deadline good -cpu-used 4 -pix_fmt yuv420p "$OUT/Rariman-promo.webm"
ffmpeg -y -loglevel error -i "$F/game-card.jpg" -vf scale=1280:720 -q:v 3 "$OUT/game-card.jpg"
ffmpeg -y -loglevel error -i "$F/key-art-clean.jpg" -vf scale=1280:720 -q:v 3 "$OUT/key-art.jpg"
ffmpeg -y -loglevel error -i "$F/key-art-clean.jpg" -vf scale=1280:720 -c:v libwebp -quality 82 "$OUT/key-art.webp"
ls -la "$OUT"
