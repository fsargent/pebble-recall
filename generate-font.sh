#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build
curl -fsSL https://raw.githubusercontent.com/google/fonts/main/ofl/lato/Lato-Bold.ttf -o build/Lato-Bold.ttf
echo '8a0aace75d33794eece4b28187bfc1df0bbd2888b5d8a56e01788c8d65d16be1  build/Lato-Bold.ttf' | shasum -a 256 -c -
# Keep advances additive for wrapping and the streamed glyph table small.
node_modules/.bin/fctx-compiler build/Lato-Bold.ttf -r '[ -~\u00a0-\u017f\u0370-\u045f\u0490\u0491\u1e9e\u2010-\u2027\u2030-\u203a\u20ac\u2190-\u2199]' --no-kerning -n Card -o resources
