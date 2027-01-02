const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const data = new Map();
const storage = {
  getItem: (k) => data.get(k),
  setItem: (k, v) => data.set(k, v),
  removeItem: (k) => data.delete(k)
};
let events, sent, url;
function launch() {
  events = {};
  sent = [];
  vm.runInNewContext(fs.readFileSync("src/pkjs/index.js", "utf8"), {
    require: (id) => require("../src/pkjs/" + id),
    localStorage: storage,
    setTimeout: () => 1,
    clearTimeout: () => {},
    Pebble: {
      addEventListener: (k, f) => (events[k] = f),
      openURL: (value) => (url = value),
      sendAppMessage: (m) => sent.push(JSON.parse(JSON.stringify(m)))
    }
  });
  events.ready();
}
const message = (payload) => events.appmessage({ payload });
function take(i) {
  const msg = sent.shift();
  assert.equal(msg?.Index, i, JSON.stringify(msg)?.slice(0, 100));
  return msg;
}
function inventory(install, revision) {
  take(-1);
  if (revision !== undefined) {
    message({
      Index: 1,
      Token: 11,
      Title: "Test",
      Count: 2,
      Size: 900,
      Revision: revision
    });
    take(-1);
  }
  message({
    Index: 0,
    Now: install,
    Slots: 16,
    Free: 900000,
    Block: 16,
    Color: 1,
    Session: 1,
    Reminder: -1
  });
}
function page(state, bytes, next, revision = 0) {
  assert.equal(take(-6).State, state);
  message({
    Index: -6,
    State: state,
    Token: 11,
    Ack: next,
    Block: Array.from(bytes),
    Revision: revision
  });
}
launch();
inventory(1, 0);
const text = Buffer.from("a".repeat(255) + "é\0answer\0Ω\0hi\0");
page(10000, text.subarray(0, 256), 10001);
page(10001, text.subarray(256), 100000);
const media = Buffer.from(Array.from({ length: 510 }, (_, i) => i % 256));
page(100000, media.subarray(0, 256), 100001);
page(100001, media.subarray(256), -1);
assert.equal(data.has("copies"), false);
const grades = [2, 0, 1, 2, 3, 4, 5, 6, 7, 0, 0, 0, 0, 0, 0, 0];
page(0, grades, -1);
assert.equal(
  JSON.parse(data.get("content.11")).media,
  media.toString("base64")
);
assert.equal(
  JSON.parse(data.get("content.11")).cards[0][0],
  "a".repeat(255) + "é"
);
message({ Index: -8, Token: 11, State: 0, Revision: 1 });
grades[3] = 34;
page(0, grades, -1, 1);
launch();
inventory(1, 1);
assert.equal(sent.length, 0);
launch();
events.showConfiguration();
inventory(2);
const html = decodeURIComponent(url.slice(url.indexOf(",") + 1));
assert.match(html, /Phone backups/);
assert.match(html, /Test/);
events.webviewclosed({
  response: encodeURIComponent(JSON.stringify({ recover: 11 }))
});
assert.deepEqual(take(0).Block.slice(0, 7), grades.slice(2, 9));
message({ Token: 11, Ack: 20000 });
assert.deepEqual(take(20000).Block, Array.from(media));
message({ Token: 11, Ack: -1 });
assert.deepEqual(take(-7).Hidden, grades);
launch(); // interrupted after the deck was written, before hidden cards were acknowledged
assert.deepEqual(take(-7).Hidden, grades);
message({ Token: 11, Ack: 1 });
inventory(2, 1);
page(0, grades, -1, 1);
assert.equal(JSON.parse(data.get("copies"))[11].install, 2);
events.webviewclosed({
  response: encodeURIComponent(JSON.stringify({ action: "remove", token: 11 }))
});
take(-3);
assert.ok(data.has("content.11"));
message({ Token: 11, Ack: -1 });
assert.ok(!data.has("content.11") && !data.has("reviews.11"));
assert.deepEqual(JSON.parse(data.get("copies")), {});
console.log(
  "Phone backup, UTF-8, media, reviews, recovery, reconnect and deletion passed"
);

// A long initial scan may span several short study sessions.
const copies = require("../src/pkjs/backup");
const lib = {
  install: 3,
  decks: [{ token: 2147483647, name: "French", count: 528, revision: 5 }]
};
function connect() {
  sent = [];
  const bridge = copies(
    storage,
    (m) => sent.push(m),
    () => 1,
    () => {}
  );
  bridge.start(lib);
  return bridge;
}
const initial = connect();
for (let i = 0; i < 32; i++) {
  assert.equal(take(-6).State, i);
  initial.message({
    Index: -6,
    Token: 2147483647,
    State: i,
    Revision: 5,
    Block: Array(114).fill(0),
    Ack: i + 1
  });
}
const resumed = connect();
assert.equal(take(-6).State, 32);
resumed.message({
  Index: -6,
  Token: 2147483647,
  State: 32,
  Revision: 6,
  Block: Array(114).fill(0),
  Ack: -1
});
assert.equal(take(-6).State, 0);
assert.equal(resumed.summary(lib).saved, 0);
console.log("Interrupted scans resume and reject mixed revisions");

// Compare the same workload across negotiated inbox sizes. Decode every
// record so fewer messages cannot mask skipped cards or damaged media.
for (const [payload, expected] of [
  [0, 191],
  [1536, 81],
  [3072, 41]
]) {
  data.clear();
  launch();
  take(-1);
  message({ Index: 0, Size: payload, Now: 22, Block: 16, Color: 1, Slots: 16 });
  const cards = Array.from({ length: 1000 }, (_, i) => [
    "Français " + i,
    "English " + i
  ]);
  const sample = Buffer.alloc(98304);
  for (let i = 0; i < sample.length; i++) sample[i] = i % 251;
  events.webviewclosed({
    response: encodeURIComponent(
      JSON.stringify({
        block: true,
        name: "Benchmark",
        cards,
        media: sample.toString("base64"),
        mediaSize: sample.length
      })
    )
  });
  const token = sent[0].Token;
  let index = 0,
    rounds = 0;
  while (index >= 0) {
    const msg = take(index);
    rounds++;
    if (index < 20000) {
      const bytes = Buffer.from(msg.Block);
      assert(bytes.length <= (payload || 1000));
      let offset = 0;
      while (offset < bytes.length) {
        if (!msg.State) offset += 7;
        const pair = Buffer.from(cards[index++].join("\0") + "\0");
        assert.deepEqual(bytes.subarray(offset, offset + pair.length), pair);
        offset += pair.length;
      }
      if (index === cards.length) index = 20000;
    } else {
      const offset = index - 20000;
      assert.equal(
        msg.Block.length,
        Math.min(payload || 768, sample.length - offset)
      );
      assert.deepEqual(
        Buffer.from(msg.Block),
        sample.subarray(offset, offset + msg.Block.length)
      );
      index += msg.Block.length;
      if (index === 20000 + sample.length) index = -1;
    }
    message({ Token: token, Ack: index });
  }
  assert.equal(rounds, expected);
  take(-1);
  message({
    Index: 1,
    Token: token,
    Title: "Benchmark",
    Count: 1000,
    Revision: 0,
    Size: 130000
  });
  take(-1);
  message({ Index: 0, Size: payload, Now: 22, Block: 16, Color: 1, Slots: 16 });
  assert.equal(sent.length, 0);
  assert.deepEqual(JSON.parse(data.get("reviews." + token)), {});
}
console.log(
  "Transfer sizes, UTF-8 packing, media and fresh backup shortcut passed"
);

// A grouped progress reply can end with a partial page and hidden bits.
data.clear();
launch();
take(-1);
message({
  Index: 1,
  Token: 2147483647,
  Title: "French",
  Count: 17,
  Revision: 7,
  Size: 900
});
take(-1);
message({ Index: 0, Size: 1536, Now: 23, Block: 16, Slots: 16 });
assert.equal(take(-6).Size, 1024);
const firstPage = Array(114).fill(0),
  lastPage = [1, 0, 1, 2, 3, 4, 5, 6, 7];
firstPage[21] = 5;
message({
  Index: -6,
  Token: 2147483647,
  State: 0,
  Ack: -1,
  Revision: 7,
  Block: firstPage.concat(lastPage)
});
assert.deepEqual(JSON.parse(data.get("reviews.2147483647")), {
  0: firstPage,
  1: lastPage
});
console.log("Batched progress with partial page and hidden cards passed");

// A failed decompression must not commit a partial deck. The watch clears
// staging before sending -4. Restart the same token with compression disabled.
data.clear();
launch();
take(-1);
message({ Index: 0, Size: 3072, Codec: 1, Now: 24, Block: 16, Slots: 16 });
events.webviewclosed({
  response: encodeURIComponent(
    JSON.stringify({
      block: true,
      name: "Fallback",
      cards: Array(300).fill(["Bonjour", "Hello"])
    })
  )
});
const zipped = take(0);
assert.equal(zipped.Codec, 1);
message({ Token: zipped.Token, Ack: -4 });
const reset = take(0);
assert.equal(reset.Token, zipped.Token);
assert.equal(reset.Codec, undefined);
assert.equal(reset.State, 1);
message({ Token: zipped.Token, Ack: 128 });
assert.equal(take(128).Codec, undefined);
console.log("Negotiated compression and plain retry passed");
