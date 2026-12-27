#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p store-icons store-assets
for entry in small_80 large_144; do
  rsvg-convert -w "${entry#*_}" -o "store-icons/icon_${entry}.png" media/store-icon.svg
done
for platform in emery flint gabbro; do
  rsvg-convert -o "store-assets/banner_${platform}_720x320.png" media/store-banner.svg
done
python3 media/post.py
