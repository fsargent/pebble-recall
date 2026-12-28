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
