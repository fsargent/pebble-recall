#!/bin/bash
# Use a separate emulator identity so personal decks never appear in store art.
set -eu
cd "$(dirname "$0")"
platform=${1:?Choose flint, emery or gabbro}
case "$platform" in flint|emery|gabbro) ;; *) exit 2;; esac
out=store-assets/screens
mkdir -p "$out" build/gallery
if [ ! -f build/gallery/build/gallery.pbw ] || [ build/recall.pbw -nt build/gallery/build/gallery.pbw ]; then
  cp -R src settings resources package.json wscript decks.py build/gallery/
  (cd build/gallery
   sed -i.bak 's/86cbed96-adcf-43c8-a535-87dfdaebae13/d623fcb4-5826-4ef3-b627-6eedb672337c/' package.json
   pebble build)
fi
press() { pebble emu-button --emulator "$platform" click "$@"; }
capture() {
  sleep 0.7
  file="$out/${platform}_$1.png"
  pebble screenshot --no-open --emulator "$platform" "$file" ||
    pebble screenshot --no-open --emulator "$platform" "$file"
}
pebble install --emulator "$platform" build/gallery/build/gallery.pbw
sleep 3
capture 5_guide
press down
capture 4_decks
press select
capture 1_question
press select
capture 2_answer
press back
press up
press up
press select
capture 3_capitals
pebble install --emulator "$platform" build/recall.pbw
