# Welcome to Recall

If you’ve tried a deck on your Pebble, you already have something useful to contribute. Tell us where you hesitated, what you expected a button to do, or which card was hard to read. A couple of sentences are enough.

[Share feedback or request a feature](https://github.com/fsargent/pebble-recall/issues/new?template=feedback.md) · [Report a bug](https://github.com/fsargent/pebble-recall/issues/new?template=bug.md)

## Help without writing code

- Spot a translation that sounds odd? Tell us the deck, the phrase and how you’d say it.
- If a card looks wrong, include the watch model and an example you made up. Issues are public. Leave out personal notes, private decks and anything you don’t have permission to share.
- Try the guide with one hand. Which parts make sense without opening the instructions?

## Your first change

1. Fork the repository and make a branch for your change. Small fixes are welcome without an issue first. For a bigger idea, opening an issue early gives us a chance to discuss the experience together.
2. Edit the source files. Starter decks live in `resources/*.tsv`, watch controls in `src/c/main.c`, and the phone importer in `settings/`.
3. Run `sh tests/run.sh` with Python 3, Node.js and a C compiler. This works without a watch or the Pebble SDK. For import changes, see [the browser tests](README.md#development).
4. Open a pull request explaining what changed and how you checked it. For visual changes, a screenshot helps. If you only have one watch model, tell us which one you tried.

GitHub Actions runs the scheduler, transfer and browser tests on pull requests. If a check fails and you’re stuck, ask in the pull request. We can work through it together.

## Credits and license

Thanks to everyone who reports a problem, tests a deck or [contributes code](https://github.com/fsargent/pebble-recall/graphs/contributors). Recall builds on the [Morse scheduler](https://github.com/fsargent/pebble-morse), DejaVu Sans and the [import libraries](settings/vendor/README.md).

Contributions to Recall are welcome under the [GNU Affero General Public License v3.0](LICENSE). Please keep third-party license notices with their files.
