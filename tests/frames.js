const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const packet = require("../src/pkjs/packet");
function decode(msg) {
  const input = Buffer.from(msg.Block);
  if (!msg.Codec) return input;
  const result = spawnSync("build/test-frames", { input });
  assert.equal(result.status, 0);
  return result.stdout;
}
function measure(deck, limit, compress) {
  let packets = 0,
    sent = 0;
  for (const media of [false, true]) {
    const records = media
      ? []
      : deck.cards.map((pair, i) =>
          Buffer.concat([
            Buffer.from(deck.grades ? deck.grades[i] || Array(7).fill(0) : []),
            Buffer.from(pair.join("\0") + "\0")
          ])
        );
    const source = media
      ? Buffer.from(deck.media || "", "base64")
      : Buffer.concat(records);
    let pos = 0,
      index = 0;
    while (pos < source.length) {
      const msg = { Index: media ? 20000 + pos : index };
      packet(msg, deck, limit, compress);
      assert(msg.Block.length > 0 && msg.Block.length <= limit);
      assert.equal(!!msg.State, !media && !deck.grades);
      const raw = decode(msg);
      if (msg.Codec) assert(msg.Block.length < raw.length);
      assert.deepEqual(raw, source.subarray(pos, pos + raw.length));
      pos += raw.length;
      if (!media) {
        let size = 0;
        while (size < raw.length) size += records[index++].length;
        assert.equal(size, raw.length);
      } else if (pos < source.length) assert.equal(pos % 768, 0);
      packets++;
      sent += msg.Block.length;
    }
  }
  return { packets, sent };
}
module.exports = measure;
if (require.main === module) {
  const cards = Array.from({ length: 1000 }, (_, i) => [
    "Français " + i,
    "English " + i
  ]);
  const media = Buffer.concat([Buffer.alloc(10001, 17), Buffer.from("fin")]);
  const deck = {
    cards,
    media: media.toString("base64"),
    mediaSize: media.length
  };
  for (const limit of [1536, 3072]) {
    for (const grades of [
      null,
      cards.map((_, i) => (i % 2 ? [2, 0, 3, 4, 0, 0, 7] : null))
    ]) {
      const item = { ...deck, grades };
      const before = measure(item, limit, false),
        after = measure(item, limit, true);
      assert(after.packets < before.packets);
      assert(after.sent < before.sent);
    }
  }
  const msg = { Index: 0 };
  packet(msg, deck, 3072, true);
  assert.equal(msg.Codec, 1);
  const raw = Buffer.from(msg.Block);
  const broken = Buffer.from(raw);
  broken[4] ^= 1;
  for (const input of [
    broken,
    raw.subarray(0, raw.length - 1),
    Buffer.from([1, 0, 255, 255, 0, 0, 0])
  ]) {
    assert.equal(spawnSync("build/test-frames", { input }).status, 1);
  }
  const random = require("node:crypto").randomBytes(1536);
  const plain = { Index: 20000 };
  packet(
    plain,
    { media: random.toString("base64"), mediaSize: random.length },
    1536,
    true
  );
  assert(!plain.Codec);
  assert.deepEqual(Buffer.from(plain.Block), random);
  console.log(
    "Heatshrink JS to watch C, grades, UTF-8, media, raw fallback and frame validation passed"
  );
}
