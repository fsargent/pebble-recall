# Picking up Recall

Start with the [README](README.md) for current controls and setup. Check `package.json` for the version and keep the app UUID stable across upgrades. The [store listing](https://apps.repebble.com/5844d90a24b74bd59ef8c434) and this repository are public. Use synthetic examples for reports, tests and screenshots.

## Decisions worth preserving

- Target Pebble Time 2 (`emery`), Round 2 (`gabbro`) and 2 Duo (`flint`). Check round edges, monochrome contrast and the launcher icon in both themes.
- Keep the watch focused on decks. Put reminders, session size, rating layout and imports in the phone settings. Stage edits until **Save changes**. The starter decks are removable. Only restore missing ones on request. The Flags deck was added once in 1.20. Its image index follows the stable order of `resources/flags.tsv`. See `generate-flags.py` to rebuild the bundled artwork.
- A short question can be revealed and passed with two taps of Up. Arrows indicate manual scrolling and thumbs indicate grading. Holding Select opens the menu. Keep the guide, button hints and both rating layouts in sync. The session limit controls unseen cards independently of FSRS.
- Import full decks that fit. Show the size in KB or MB and explain skipped cards with examples. Keep the distinction between an omitted image, an empty field and a rejected card. Check decomposed accents as well as precomposed text. Warn about missing glyphs.
- Anki imports create separate review histories. No Anki login, server or grade sync is involved. Images are enabled by default. The watch displays one embedded raster per side. Test image-only cards on color and monochrome screens.
- Audio uses the SDK speaker capability. Keep the Round 2 path silent. Settings converts short recordings to 8 kHz mono IMA ADPCM. The audio marker precedes any image marker, and both use offsets into the same deck media. Test autoplay, replay, rapid flipping, mute, Quiet Time and long clips on speaker hardware before calling playback verified.

## Code and verification

- Edit `settings/` for the phone UI and `src/pkjs/index.js` for transfer and resume. `decks.py` generates the embedded page and starter data. Keep generated output out of commits.
- Review `src/c/main.c` for storage, controls and rendering, and `src/c/scheduler.c` for scheduling. Preserve saved reviews and interrupted transfers when changing formats.
- [Actions](https://github.com/fsargent/pebble-recall/actions/workflows/tests.yml) runs the host and Chrome suites. It does not build the Pebble binary, exercise a physical watch or publish releases.
- Before a release, follow the [build instructions](README.md#development). Check short and long questions and answers, swapped rating buttons, hide and restore, reminder cancellation, and deck changes across reconnects. Confirm a device install explicitly succeeds. A CloudPebble connection alone does not confirm installation.
- Use the separate screenshot app in `shots.sh`. Its flag deck comes from the color and monochrome fixtures in `media/`. Run `python3 media/pack-store.py` after building to validate dimensions and bundle the store files. Update the README and store copy together. The store description is plain text and its public page can lag behind the dashboard.
