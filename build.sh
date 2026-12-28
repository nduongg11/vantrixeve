#!/bin/sh
set -eu
# Chỉ đưa tài nguyên của trình duyệt vào bản công khai.
mkdir -p dist/assets/js
cp index.html manifest.json service-worker.js _headers dist/
cp -R assets/css assets/icons assets/images assets/vantri.css dist/assets/
mkdir -p dist/assets/stickers
cp assets/stickers/*.webp assets/stickers/catalog.json dist/assets/stickers/
for file in assets/js/17-* assets/js/21-peakzone-* assets/js/2[2-9]-* assets/js/3[0-3]-* assets/js/peakzone-dupr-* assets/js/vantri-*; do
  cp "$file" dist/assets/js/
done
