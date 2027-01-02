# Picking up Recall

Start with the [README](README.md) for current controls and setup. Check `package.json` for the version and keep the app UUID stable across upgrades. The [store listing](https://apps.repebble.com/5844d90a24b74bd59ef8c434) and this repository are public. Use synthetic examples for reports, tests and screenshots.

## Decisions worth preserving

- Use SDK 4.44 and manifest v2. The project format still uses sdkVersion 3. The 1.28 build was tested with `uvx --from pebble-tool==5.5.1 pebble build`. Keep the bundled config page and PKJS live bridge covered by tests/live.cjs.
- Full-library sync requires explicit confirmation. Retain card IDs and append new positions. Never reorder existing indexes because watch grades and hide flags follow those positions. The alternate bank and revision check protect unsent changes. Keep due-list reviews separate from local copies.

- Target Pebble Time 2 (`emery`), Round 2 (`gabbro`) and 2 Duo (`flint`). Check round edges, monochrome contrast and the launcher icon in both themes.
- Keep the watch focused on decks. Put reminders, session size, rating layout and imports in the phone settings. Auto-save practice preferences through configmessage. Stage imports and removals until **Save changes**. Generate config.html with decks.py before SDK configuration. The starter decks are removable. Only restore missing ones on request. The Flags deck was added once in 1.20. Its image index follows the stable order of `resources/flags.tsv`. See `generate-flags.py` to rebuild the bundled artwork.
- A short question can be revealed and passed with two taps of Up. Arrows indicate manual scrolling and thumbs indicate grading. Holding Select opens the menu. Keep the guide, button hints and both rating layouts in sync. The session limit controls unseen cards independently of FSRS.
- Import full decks that fit. Show the size in KB or MB and explain skipped cards with examples. Keep the distinction between an omitted image, an empty field and a rejected card. Check decomposed accents as well as precomposed text. Warn about missing glyphs.
- Use Repple for connected study. Repple owns due dates for linked cards. Keep Good and Again aligned with its API. Exchange ratings automatically, preserve unsent ratings and guard replacements by watch revision. The Repple Sync desktop add-on exchanges linked reviews when the user clicks Repple in Anki. Test this separately from the API. Never bundle an API key or use a real learner’s cards for tests.
- Direct Anki imports create separate review histories. No Anki login, server or grade sync is involved. Images are enabled by default. The watch displays one embedded raster per side. Test image-only cards on color and monochrome screens.
- Audio uses the SDK speaker capability. Keep the Round 2 path silent. Settings converts short recordings to 8 kHz mono IMA ADPCM. The audio marker precedes any image marker, and both use offsets into the same deck media. Test autoplay, replay, rapid flipping, mute, Quiet Time and long clips on speaker hardware before calling playback verified.

## Code and verification

- Edit `settings/` for the phone UI and `src/pkjs/index.js` for transfer and resume. `decks.py` generates the embedded page and starter data. Keep generated output out of commits.
- Review `src/c/main.c` for storage, controls and rendering, and `src/c/scheduler.c` for scheduling. Preserve saved reviews and interrupted transfers when changing formats.
- [Actions](https://github.com/fsargent/pebble-recall/actions/workflows/tests.yml) runs the host and Chrome suites. It does not build the Pebble binary, exercise a physical watch or publish releases.
- Before a release, follow the [build instructions](README.md#development). Check short and long questions and answers, swapped rating buttons, hide and restore, reminder cancellation, and deck changes across reconnects. Confirm a device install explicitly succeeds. A CloudPebble connection alone does not confirm installation.
- Use the separate screenshot app in `shots.sh`. Its flag deck comes from the color and monochrome fixtures in `media/`. Run `python3 media/pack-store.py` after building to validate dimensions and bundle the store files. Upload the compressed, map-free `build/Recall-<version>-store.pbw` through the dashboard or pass it to `pebble publish --pbw`. The store ZIP contains the same PBW. Keep `build/recall.pbw` for debugging. Update the README and store copy together. The store description is plain text and its public page can lag behind the dashboard.

## Scope

Keep the watch focused on review. Show read-only stats in the Repple account section. Leave editing and tagging to Repple. Right-side touch targets mirror button actions. Only deliberate taps on visible thumbs can grade a card by touch. Preserve the button-only path and keep grades deliberate. The watch streak uses local calendar days and persistence key 7.

## Repple sign-in and reviews

The public OAuth client uses S256 and the api scope. Only the static callback in oauth/index.html is served at https://recall.felixsargent.com/oauth/. Keep it free of analytics and external assets. Never log the callback URL, authorization code, verifier or tokens. API keys remain supported. Keep account changes separate from library-sync consent.

Remote review records store grade, three timing bytes and two undo generation bytes. Only undo the confirmed review ID for the exact schedule. Keep the local packed FSRS layout unchanged. Exercise tests/account.js and tests/account.cjs when changing login, stats or reviews.

## Phone backups

- `src/c/backup.h` serves bounded pages from current-format decks. Keep the existing AppMessage key order. Index -6 reads a page, -7 merges reviews and hidden bits, and -8 announces a changed revision. A review page holds two mask bytes followed by up to 16 packed FSRS records.
- `src/pkjs/backup.js` stores content and reviews separately in PebbleKit localStorage. The copies index lists completed backups. Preserve the installation check so a fresh watch cannot silently replace saved history. Starter cards use the bundled resources on recovery.
- For a recovery test, use an isolated emulator with a copy of the test phone storage and fresh watch data. Compare the packed reviews before and after recovery. Never uninstall the user's app as a test.

## Transfer performance

The last inventory message advertises the payload limit in Size. Keep the original encoding for older peers. State=1 on a card packet omits empty grades on the wire. Reserve the same seven bytes per card in watch storage. Media payloads align to three 256-byte keys except at the end. Repeating packet zero with the same token returns the live cursor while the watch app remains open. Settings reads progress without resending.

Run `node tests/backup.js` after changing the protocol. It reconstructs 1,000 UTF-8 pairs and 96 KB of media at each supported size. PebbleKit logs the number of messages and elapsed milliseconds per completed deck without logging card contents. Measure Bluetooth performance on hardware before making timing claims.

### Heatshrink transfers

- The final inventory message advertises Codec=1 when the larger buffers are available. Only compressed messages set Codec. A packet contains up to six independent frames. Each has three little-endian 16-bit fields for compressed length, original length and Fletcher-16 of the original bytes. Acknowledgements still use original card indexes and media offsets. A rejected frame discards staging and sends -4 to request one plain retry.
- The watch uses [Heatshrink](https://github.com/atomicobject/heatshrink/tree/7d419e1fa4830d0b919b9b6a91fe2fb786cf3280) in `src/c/heatshrink` with static allocation, a 64-byte input buffer, 10 window bits and 5 lookahead bits. The phone uses the encoder from [heatshrink-compression-ts 1.0.1](https://www.npmjs.com/package/heatshrink-compression-ts/v/1.0.1) with a first-byte index for faster matching. The notices in `resources/LICENSE_HEATSHRINK` ship with the app.
- `sh tests/run.sh` exercises the JavaScript encoder against the actual C decoder. Keep both plain and compressed paths covered, including restored grades, multi-frame media, corruption and partial final records. The storage format is independent of the wire format.
