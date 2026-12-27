#!/bin/bash
# Use a separate emulator identity so personal decks never appear in store art.
set -eu
cd "$(dirname "$0")"
platform=${1:?Choose flint, emery or gabbro}
case "$platform" in flint|emery|gabbro) ;; *) exit 2;; esac
out=store-assets/screens
mkdir -p "$out" build/gallery-$platform
if [ "$0" -nt build/gallery-$platform/build/gallery-$platform.pbw ] || [ ! -f build/gallery-$platform/build/gallery-$platform.pbw ] || [ build/recall.pbw -nt build/gallery-$platform/build/gallery-$platform.pbw ]; then
  cp -R src settings resources package.json wscript decks.py build/gallery-$platform/
  (cd build/gallery-$platform
   sed -i.bak 's/86cbed96-adcf-43c8-a535-87dfdaebae13/d623fcb6-5826-4ef3-b627-6eedb672337c/' package.json
   mode=color
   if [ "$platform" = flint ]; then mode=mono; fi
   cp ../../media/flags-$mode.json src/pkjs/fixture.json
   cat >>src/pkjs/index.js <<'JS'
Pebble.addEventListener("ready",function(){
  setTimeout(function(){
    localStorage.setItem("pending", JSON.stringify(require("./fixture.json")));
    resume();
  },1100);
});
JS
   pebble build)
fi
press() { pebble emu-button --emulator "$platform" click "$@"; }
capture() {
  sleep 0.7
  file="$out/${platform}_$1.png"
  pebble screenshot --no-open --emulator "$platform" "$file" ||
    pebble screenshot --no-open --emulator "$platform" "$file"
}
pebble install --emulator "$platform" build/gallery-$platform/build/gallery-$platform.pbw
sleep 6
press select
capture 3_image
press back
press down
press down
capture 4_decks
press select
capture 1_question
press select
capture 2_answer
press select --duration 750
capture 5_menu
pebble install --emulator "$platform" build/recall.pbw
