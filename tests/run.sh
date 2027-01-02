#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build
python3 decks.py
python3 tests/flags.py
cc -std=c11 -Wall -Wextra -Werror -Isrc/c tests/scheduler.c src/c/scheduler.c -o build/test-scheduler
build/test-scheduler
node tests/import.js
cc -std=c11 -Wall -Wextra -Werror -Isrc/c tests/voice.c -o build/test-voice
node tests/voice.js
cc -std=c11 -Wall -Wextra -Werror -Isrc/c tests/wrap.c -o build/test-wrap
build/test-wrap
node tests/backup.js
cc -std=c11 -Wall -Wextra -Werror -Isrc/c tests/frames.c src/c/heatshrink/heatshrink_decoder.c -o build/test-frames
node tests/frames.js
node tests/repple.js
node tests/account.js
node tests/library.js
node tests/unified.js
cc -std=c11 -Wall -Wextra -Werror -Isrc/c tests/practice.c -o build/test-practice
build/test-practice
