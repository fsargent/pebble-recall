# Recall for Pebble

[![Tests](https://github.com/fsargent/pebble-recall/actions/workflows/tests.yml/badge.svg)](https://github.com/fsargent/pebble-recall/actions/workflows/tests.yml)

[Get Recall on the Pebble Appstore](https://apps.repebble.com/5844d90a24b74bd59ef8c434) · [Share feedback or request a feature](https://github.com/fsargent/pebble-recall/issues/new/choose) · [Contribute](CONTRIBUTORS.md)

> **Compatibility** — Use Recall only on **Pebble Time 2, Pebble Round 2 or Pebble 2 Duo**. Older Pebbles are unsupported and may lack storage for decks or display colors incorrectly. The 2 Duo uses monochrome images.

**Review Anki flashcards on Pebble in two taps.** Tap Up to reveal a short answer, then Up for Good or Down for Again. Connect [Repple](https://repple.sh/) to work through due cards and send your ratings back. You can also import a deck directly and study without an account.

## Already use Anki?

**For ongoing study, link Anki Desktop to Repple.** Without sync, file imports use a separate watch schedule. Repple lets your Pebble reviews count toward the same cards you study at your desk.

1. In Anki Desktop, open **Tools → Add-ons → Get Add-ons**, enter `1077852873` and restart Anki. Click **Repple** and approve the connection. The [Repple Sync add-on](https://repple.sh/learn/anki-sync/) links the **entire open collection** to your Repple account. Importing the same deck separately can create duplicates.
2. [Connect Recall to Repple](#repple-sync-beta) and enable sync for your library. Recall checks for due cards at launch and when you return to the deck menu. Good and Again ratings upload automatically while connected.
3. After studying, **click Repple in Anki Desktop** to exchange reviews. Anki applies the returned schedule if it has no newer review for that card. To continue on your phone, sync Anki Desktop with AnkiWeb, then sync Anki on your phone. Recall never signs into AnkiWeb.

Keep editing linked cards and organizing their decks in Anki. If you only want to move one deck, [import an Anki package into Repple](https://repple.sh/learn/import-anki/) with scheduling information and review history enabled. You can [export an .apkg with progress](https://repple.sh/learn/export-cards/) to move back later. File transfers are one-time copies.

For pictures, short audio clips or independent watch practice, [import directly into Recall](#bring-your-own). Local decks use FSRS-7 on the watch and start with a fresh schedule.

| French question | Answer and rating controls | Imported Anki image |
| :---: | :---: | :---: |
| ![Bonjour on Pebble Round 2](store-assets/screens/gabbro_1_question.png) | ![Hello with pass and retry controls](store-assets/screens/gabbro_2_answer.png) | ![French flag above the question “Which country?”](store-assets/screens/gabbro_3_image.png) |

## Which Pebble flashcard app fits?

| Feature | [Recall](https://apps.repebble.com/5844d90a24b74bd59ef8c434) | [Flashcards by Toaster](https://apps.repebble.com/09dce092397844bda88e4905) | [Koishi](https://apps.repebble.com/64177b1e419fd9053e31a7b5) |
| --- | --- | --- | --- |
| Getting started | Connect Repple, import a deck or try 500 starter cards | Create and edit cards on your phone | Choose a Japanese kana preset |
| Import formats | Anki `.apkg` (beta), CSV, TSV and pasted text | Anki text exports, CSV and TSV | Customizable sets of 208 hiragana and katakana characters |
| Review controls | Again and Good. Repple schedules linked cards, FSRS-7 schedules local cards | Four grades, Again through Easy, with SM-2 scheduling | Optional taps and swipes on touch models |
| Media | An image per side and optional recorded audio on Time 2 and 2 Duo | Read cards aloud on supported watches with a Google Cloud key | Image-based kana, no language pack required |
| Away from your phone | Full local decks or a Repple due list with queued ratings | A subset of cards, with grades synced on reconnect | Built-in kana deck |
| Daily practice | One reminder and a limit on unseen cards per session | Up to three reminders, goals and streaks | No reminder listed |

The column headings link to each app’s store listing.

## Practice

On Pebble Round 2 and Time 2, swipe up or down to browse decks and tap to open one. Tap a question to flip it. Drag to scroll or tap the arrows. On a long answer, tap the text or footer to show the thumbs. Tap a thumb to rate or tap the answer again to return to the question. Swipe right to return to Decks. The icons follow your button layout.

**Undo** your last rating before leaving a deck. Hold Select, press Up to wrap to **Undo last rating**, then press Select. On the session summary, press Down instead. For a synced rating, Recall requests undo only for its own review ID.

The rating screen shows how long until **Good** and **Again** bring the card back. Local estimates use the watch scheduler. Repple intervals appear when the phone receives a preview. Repple reviews include time to first reveal (or rating without revealing), capped at 90 seconds.

The session summary shows your watch streak. Grade at least one card each day to keep it going. Good and Again both count, across local and Repple decks. The streak starts with your first review on this version and counts watch activity only.

Use Up and Down to choose a deck. Select opens it. Tap Select to reveal an answer. On short questions, Up and Down also reveal it. Back leaves practice.

- **Arrows** mean Up and Down scroll. Select reveals the answer on a question and enters rating on a long answer.
- **Thumbs** mean Up passes by default and Down retries. Select returns to the question without grading. Each side remembers its reading position.

Hold **Select** on either side to open the card menu. Choose **Rate** to grade without revealing the answer. **Skip for now** lasts until you leave the deck. **Hide forever** keeps the card out of future sessions until you use **Restore hidden** for that deck. Both actions preserve grades and session allowance. If all cards are hidden, press Up on the summary to restore them.

![French deck with 100 cards on Pebble Time 2](store-assets/screens/emery_4_decks.png) ![Card menu with Rate, Skip for now and Hide forever on Pebble Time 2](store-assets/screens/emery_5_menu.png)

For local decks, due reviews come first. Again brings the card back in one minute. The first Good schedules ten minutes, then Morse's FSRS-7 scheduler adapts the interval. On the caught-up screen, wait for a review or press Select for another session. Grades save immediately. The compact format rounds saved due times up to the next minute and approximates model values, so intervals can vary slightly after reopening.

Each language has 100 everyday words and phrases with English answers. They are grouped by topic, not frequency. Capitals and Flags cover the same 100 countries. Flags shows a picture first. Flip it to reveal the country. The editable source tables are in resources/.

## Practice settings

Enable **Swap Up and Select when rating** to pass with Select and return to the question with Up. The thumbs and flip icon move to match. Down still retries. Scrolling, flipping and holding Select for the menu stay the same.

Keep Recall open on the watch. In the Pebble phone app, open Recall’s settings and find **Practice**. Choose **5**, **10** (default), **20** or **Unlimited** for the number of unseen cards per session. Due reviews come first and do not count toward the limit.

Turn on **Daily reminder** and choose a time on the watch clock. The watch vibrates and opens Recall at that time each day. Turn the reminder off to cancel it. Practice changes save automatically. Wait for **Saved on watch**. Reopen Recall after changing time zones so it can reschedule.

## Manage decks

Open Recall on the watch, then open its settings in the Pebble phone app. **Decks** lists every deck with its card count and size. The examples load once and work just like decks you add. Use **Add starter decks** to restore individual missing decks with a fresh review history. Tap **Remove** to mark a deck and its reviews for deletion. **Undo** restores it before you save. Tap **Save changes** to apply the list. Settings stays open and shows transfer progress. Removing a local copy leaves its Repple deck intact. Recall targets Pebble Time 2, Pebble Round 2 and Pebble 2 Duo.

Use **Import a deck** for files or pasted cards. Without Repple, cards and reviews stay on your watch and in your phone backup.

## Repple sync (beta)

1. Open Recall on the watch. In Pebble settings, go to **Repple account → Sign in with Repple**. Allow access to repple.sh and approve the connection.
2. Copy the one-time code from your browser, paste it into Recall settings in Pebble and tap **Finish sign-in**. Already connected by key? Choose **Repple account → Manage connection → Switch to Repple sign-in** for the same account. A dedicated [API key](https://repple.sh/settings) still works as a fallback. The OAuth callback at recall.felixsargent.com relays a one-time code. The verifier and tokens stay in the Pebble app on your phone.
3. In **Decks**, tap **Review and enable sync**. Check the upload list before you confirm. This includes future text imports, hidden cards and starter vocabulary and capitals decks. Existing connections also need this one-time confirmation.
4. Keep Recall open during the first sync. Recall backs up each original deck and its progress before replacing the full watch copy with due cards. Repple schedules new reviews. Previous watch grades stay in the phone backup. Decks with media, Flags and the guide remain on the watch with their own schedules.

**Decks** shows your whole library. Recall checks all Repple decks at launch, when returning to the deck menu and after imports. **Sync now** runs the same check. A watch entry appears when there are supported cards due. Recall loads up to 100 due text cards per deck, including rendered custom templates and reverse directions with their own scheduling keys, within the watch’s 16 slots and free storage. Overlapping parent and child decks share each due card once. Edit linked or read-only cards at their source.

Open **Repple account → Study stats** to see your streak, retention and study time. Manage your cards and tags in Repple.

Pass sends Good and retry sends Again. Keep Recall open near your phone to send saved ratings. Use **Retry sync** if a review is waiting. Avoid grading the same card elsewhere until it syncs.

**Hide from watch** keeps a followed or protected deck out of future watch syncs without changing your subscription. Choose **Show on watch** to bring it back. Manage follows in Repple itself.

**Delete** on an owned Repple deck permanently removes the remote deck, its cards and linked watch copies after confirmation. Move or delete subdecks first. **Remove** on a watch-only deck deletes its local copy and backup.

To return to local study, disconnect under **Repple account**. This clears downloaded due cards. Restore original imports and their earlier grades under **Phone backups**. Repple keeps its library.

## Phone backups

Keep Recall open with your phone connected. Recall automatically copies decks, imported media, hidden cards and FSRS review progress into the Pebble app’s local storage. The first backup of a large deck may take several minutes. Check the live count in **Settings → Phone backups**. Wait for every deck to finish before resetting the watch.

With the same phone data available, choose **Restore** for a missing deck or **Merge progress** for a starter deck after reinstalling. Merging keeps existing grades and combines hidden cards. Removing a deck in Settings deletes its phone copy too. Clearing Pebble app data or switching phones can lose backups. Keep your original files. Backups do not sync to Anki or a cloud service.

## Bring your own

1. In Anki Desktop choose File → Export → Anki Deck Package (.apkg) or Notes in Plain Text. Include media when exporting pictures or recordings. For other apps use UTF-8 CSV or TSV. You can also paste lines like `Luna | Moon`.
2. Leave Recall open on the watch. Open Recall's settings in the Pebble phone app. Select **Choose file** for an .apkg up to 64 MB (24 MB expanded collection) or a text file up to 2 MB. Select **Paste text** to enter pairs directly.
3. Keep all chapters together or pick one subdeck, then review the preview. Use **Change fields** only if the question and answer are mapped incorrectly. For text, skip the header if needed. Tap **Add to list**. You can add more decks or discard a pending addition. Tap **Save changes** once and keep Recall open while the decks transfer. Removals run first to free space.
4. Keep Recall open on the watch. Settings shows how many cards the watch has confirmed and how much media has transferred. Recall adjusts the packet size to the watch and uses [Heatshrink](resources/LICENSE_HEATSHRINK) when it reduces transfer size. The watch decompresses each packet before saving it. The space estimate still reflects the full deck.
5. If a reply goes missing, Recall checks how much the watch saved and continues from there while the watch app stays open. Closing the watch app can restart the current deck. If the transfer stalls, reopen Recall and tap **Retry transfer**. To abandon the stalled transfer and any queued changes, choose **Cancel pending changes…** and confirm. Changes already saved on the watch remain. Keep your source file.

Search the preview or use **Next** to review all cards. Tap **Ignore** to leave a card out of this import, **Include** to put it back, or **Include all** to undo all exclusions. The size estimate updates as you go. These changes leave the source file intact.

Recall uses [PblKit](resources/LICENSE_PBLKIT) to draw [Lato Bold](resources/LICENSE_LATO) for short words and wrapped passages, including accented Latin, Greek and Cyrillic. When a character is outside the bundled Lato subset, the whole side uses DejaVu Sans. If characters are missing from that font, **Show affected cards** filters the preview so you can inspect them. You can still import those cards. Font coverage cannot guarantee correct shaping or layout for every script. The font license is in resources/LICENSE_DEJAVU. After replacing the font, run `uv run --with fonttools generate-coverage.py` before rebuilding.

You can keep up to 16 decks, including examples. The preview shows the space needed for the selected cards and prevents imports that exceed the watch’s available space. Each deck stays on the watch with its reviews. When upgrading from 1.4, leave Recall open with the phone connected to copy previously saved courses in full if they fit. Keep the original files as a backup. Long questions and answers have a scroll bar. Opening and closing the card menu preserves your reading position. Each pair can contain up to 0.94 KB of UTF-8 text on newer watches. Expand the skipped card count to see up to two examples per reason, with the source row or Anki chapter and suggestions for fixing the card. 

**Import images** is enabled by default for packages with pictures. Recall shows the first embedded raster image per side, including image-only answers, and converts it to the watch palette. Identical image references share one copy per deck. Turn images off before adding a deck to keep just the text. The preview updates card counts, skipped reasons and storage estimates. Remote images and SVG are unsupported. The importer limits extraction to 8 MB per file and 32 MB total, and prepares up to about 2 MB of thumbnails.

**Import audio** is optional on Pebble Time 2 and Pebble 2 Duo. Round 2 has no speaker. With a compatible watch connected, choose an Anki package and enable **Import audio**. Recall takes the first embedded recording on each side of a card, including audio-only sides. The phone must be able to decode the recording. Clips longer than five seconds are skipped. Reimport a deck to add recordings omitted from an earlier import.

A recording plays when its side appears. Hold Select and choose **Replay audio** to hear it again. Leaving the side stops playback. Watch mute and Quiet Time apply. Allow about 4 KB per second of speech. The preview shows the total size before you save. This feature is experimental and has not been verified on a physical speaker.

The package reader uses SQLite in WebAssembly on your phone, with a worker where supported. It reads legacy and current Anki templates to identify questions, answers, reversed cards and simple cloze deletions. Unseen cards follow the positions stored in the package. Other cards follow creation order. Manual field selection overrides automatic mapping. Formatting retains line breaks, list items and indentation. The preview flags omitted interactive features and extra fields. Recall does not execute deck scripts or reproduce nested clozes or image occlusion. The importer caps a collection at 20,000 cards and 12 million field characters. It creates independent study cards without transferring Anki scheduling, syncing reviews or backing up to the cloud. Uninstalling can remove progress.

## Help improve Recall

Tell us what you’re studying and what would make practice easier. [Open a GitHub issue](https://github.com/fsargent/pebble-recall/issues/new/choose) for feedback, feature ideas or bugs. A made-up example is perfect for an import problem.

Read the [contributor guide](CONTRIBUTORS.md) for ways to help and the [project notes](MAINTAINERS.md) for design decisions and release checks.

## Development

The compiled card font is included. To regenerate it, run `npm ci --ignore-scripts` and `sh generate-font.sh`.

With Pebble SDK 4.44 active, run `npm ci --ignore-scripts`, `sh tests/run.sh` (Python 3, Node and a C compiler), then `pebble build` and `pebble install --emulator gabbro`. The build runs decks.py to pack the TSVs and embed the settings page. Run `bash shots.sh emery`, `bash shots.sh gabbro` and `bash shots.sh flint` to capture the five store screenshots for each platform. The capture script uses a separate emulator app ID to keep personal decks out of the gallery, then reinstalls the release build on the emulator. Run `bash media/store.sh` with rsvg-convert installed to generate the two store icons, platform banners and social graphic. Upload the numbered screenshots in order. Store previews come from the listing. CloudPebble installs use the phone's generic app tile.

For the package integration test, generate fixtures with `uv run --no-project --python 3.13 --with anki==26.11 python tests/anki-fixtures.py`. With Google Chrome installed, run `npm install --prefix build/browser-test --ignore-scripts playwright-core@1.66.1` and `NODE_PATH="$PWD/build/browser-test/node_modules" node tests/apkg.cjs`. See settings/vendor for dependencies and licenses.

The storage estimate includes each card’s review history and the deck name. A deck is listed only after every card arrives. The original single-deck format is read in place. The phone retains a pending transfer locally until the watch acknowledges it. Optional network access is restricted to repple.sh. Local decks and backups stay on your devices.

## License

Recall is open source under the [GNU Affero General Public License v3.0](LICENSE). The scheduler is adapted from [Morse](https://github.com/fsargent/pebble-morse). [DejaVu Sans](resources/LICENSE_DEJAVU), [flag-icons](resources/LICENSE_FLAG_ICONS) and the [bundled libraries](settings/vendor/README.md) retain their own licenses.
