const assert = require("node:assert/strict");
const create = require("../src/pkjs/repple");
const db = new Map(),
  requests = [];
const store = {
  getItem: (k) => db.get(k),
  setItem: (k, v) => db.set(k, v),
  removeItem: (k) => db.delete(k)
};
function xhr() {
  return {
    headers: {},
    open(method, url) {
      this.method = method;
      this.url = url;
    },
    setRequestHeader(k, v) {
      this.headers[k] = v;
    },
    send(body) {
      this.body = JSON.parse(body);
      requests.push(this);
    },
    reply(data, code = 200) {
      this.status = code;
      this.responseText = JSON.stringify(data);
      this.onload();
    }
  };
}
let rp = create(store, xhr),
  items;
const lib = { decks: [], block: true, slots: 16, install: 99, free: 100000 };
const command = (action, extra = {}) => {
  items = null;
  rp.command({ action, ...extra }, lib, (x) => (items = x));
};
rp.flush();
assert.equal(requests.length, 0);
command("connect", { key: "pk_test" });
requests.shift().reply({}, 401);
assert.equal(db.has("rp.key"), false);
command("connect", { key: "pk_test" });
let req = requests.shift();
assert.equal(req.headers.Authorization, "Bearer pk_test");
assert.equal(req.url, "https://repple.sh/api/v1/decks");
req.reply({ decks: [{ id: "a/b", name: "Français" }] });
assert(!JSON.stringify(rp.status(lib)).includes("pk_test"));
const load = () => command("load", { deck: "a/b" });
load();
req = requests.shift();
assert.match(req.url, /due\?limit=100&deck_id=a%2Fb$/);
const row = {
  id: "x",
  field_values: { Front: "<b>Merci</b>", Back: "Thank you" },
  scheduling: { 0: {} }
};
req.reply([
  row,
  row,
  { ...row, id: "y", scheduling: { 1: {} } },
  { ...row, id: "z", front: "Oui", back: "Yes" + " dictionary".repeat(100), field_values: { Question: "Oui", Answer: "Yes" } },
  { ...row, id: "mismatch", front: "Other", back: "Thank you" + "x".repeat(960) },
  { id: "w", field_values: { Front: "<img src=x>", Back: "No" } }
]);
let [item] = items;
assert.deepEqual(item.cards, [
  ["Merci", "Thank you"],
  ["Oui", "Yes"]
]);
assert(item.token < 0);
rp.installed(item);
const token = item.token;
lib.decks = [{ token, revision: 2, size: 150 }];
load();
assert.equal(requests.length, 0);
db.set("copies", JSON.stringify({ [token]: { install: 99, revision: 2 } }));
db.set(
  "reviews." + token,
  JSON.stringify({ 0: [0, 0, 3, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0] })
);
rp.flush();
rp.flush();
assert.equal(requests.length, 1);
req = requests.shift();
assert.match(req.url, /cards\/x\/review$/);
assert.deepEqual(req.body, { rating: "good", schedulingKey: "0" });
req.ontimeout();
rp = create(store, xhr);
assert(rp.status(lib).waiting);
rp.flush();
const replay = requests.shift();
assert.equal(req.headers["Idempotency-Key"], replay.headers["Idempotency-Key"]);
replay.reply({ review: { id: "1" } });
req = requests.shift();
assert.match(req.url, /cards\/z\/review$/);
assert.equal(req.body.rating, "again");
req.reply({ review: { id: "2" } });
rp.flush();
assert.equal(requests.length, 0);
assert.equal(rp.status(lib).synced, 2);
assert(!rp.status(lib).waiting);
load();
requests.shift().reply([]);
assert.equal(items[0].action, "remove");
assert(items[0].keepSelection);
load();
requests.shift().reply([row]);
assert.equal(items.length, 1);
assert.equal(items[0].replace, token);
assert.equal(items[0].revision, 2);
assert.notEqual(items[0].token, token);
command("load", { deck: "a/b", auto: false });
requests.shift().reply([row]);
assert.equal(rp.status(lib).auto, false);
rp.installed(items[0]);
const replacement = items[0];
lib.decks = [{ name: replacement.name, token: replacement.token, revision: 0 }];
db.set(
  "copies",
  JSON.stringify({ [replacement.token]: { install: 99, revision: 0 } })
);
db.set(
  "content." + replacement.token,
  JSON.stringify({ cards: replacement.cards })
);
command("load", { deck: "a/b", auto: true });
requests.shift().reply([row]);
assert(!items);
assert(rp.status(lib).auto);
command("load", { deck: "a/b", background: true });
lib.decks[0].revision++;
requests
  .shift()
  .reply([{ ...row, field_values: { Front: "Edited", Back: "Thank you" } }]);
assert(!items);
assert.match(rp.status(lib).message, /New ratings/);
lib.decks[0].revision = 0;
const legacy = JSON.parse(db.get("rp.queues"))[0];
db.set("rp.queue", JSON.stringify(legacy));
db.delete("rp.queues");
db.set("rp.selected", JSON.stringify(legacy.deck));
assert.deepEqual(rp.status(lib).selected, ["a/b"]);
command("list");
requests.shift().reply({
  decks: [
    { id: "a/b", name: "Français" },
    { id: "child", name: "Basics" }
  ]
});
const child = {
  id: "new",
  deck_id: "child",
  field_values: { Front: "Salut", Back: "Hi" }
};
command("load", { decks: ["a/b", "child"], auto: true });
requests.shift().reply([row, child]);
requests.shift().reply([child]);
assert.equal(items.length, 1);
assert.deepEqual(items[0].repple.ids, ["new"]);
const second = items[0];
rp.installed(second);
lib.decks.push({
  name: second.name,
  token: second.token,
  revision: 0,
  size: 120
});
db.set(
  "copies",
  JSON.stringify({
    [replacement.token]: { install: 99, revision: 0 },
    [second.token]: { install: 99, revision: 0 }
  })
);
db.set(
  "reviews." + second.token,
  JSON.stringify({ 0: [0, 0, 1, 0, 0, 0, 0, 0, 0] })
);
db.set(
  "reviews." + replacement.token,
  JSON.stringify({ 0: [0, 0, 3, 0, 0, 0, 0, 0, 0] })
);
rp = create(store, xhr);
rp.flush();
req = requests.shift();
assert.match(req.url, /cards\/x\/review$/);
assert.equal(req.body.rating, "good");
req.reply({ review: { id: "3" } });
req = requests.shift();
assert.match(req.url, /cards\/new\/review$/);
assert.equal(req.body.rating, "again");
req.reply({ review: { id: "4" } });
assert.equal(rp.status(lib).synced, 2);
command("load", { decks: ["child"] });
requests.shift().reply([child]);
assert.equal(items[0].token, replacement.token);
assert.equal(items[0].action, "remove");
assert.equal(items[1].replace, second.token);
rp.forget(items[0].token, true);
rp.installed(items[1]);
assert.deepEqual(rp.status(lib).selected, ["child"]);
assert.equal(JSON.parse(db.get("rp.queues")).length, 1);
command("disconnect");
assert(!db.has("rp.key") && !db.has("rp.queue"));
rp.flush();
assert.equal(requests.length, 0);
console.log(
  "Repple due cards, single-use ratings, retry after restart, refresh and disconnect passed"
);

// Only a confirmed server deletion may enqueue watch removals.
db.clear();
const leaf = { id: "a/b", name: "French", parent_id: "p", flashcard_count: 2 };
const decks = [
  { id: "p", name: "Study" },
  leaf,
  { id: "other", name: "French" }
];
command("connect", { key: "pk_test" });
requests.shift().reply({ decks });
const choice = {
  deck: leaf.id,
  path: "Study / French",
  count: 2,
  confirm: true
};
command("delete", { ...choice, confirm: false });
command("delete", { deck: "p", path: "Study", confirm: true });
assert.equal(requests.length, 0);
command("delete", choice);
requests.shift().reply({ decks: [decks[0], { ...leaf, synced: true }] });
assert.equal(requests.length, 0);
command("list");
requests.shift().reply({ decks });
lib.decks = [
  { token: 31, revision: 5 },
  { token: 32, revision: 6 },
  { token: -9, revision: 3 }
];
db.set(
  "rp.links",
  JSON.stringify({ 31: { id: leaf.id }, 32: { id: "other" } })
);
db.set(
  "rp.queues",
  JSON.stringify([{ token: -9, deck: leaf.id, ids: ["x"], done: {} }])
);
db.set("rp.selected", JSON.stringify([leaf.id, "other"]));
command("delete", choice);
assert.equal(requests.length, 0);
db.set(
  "copies",
  JSON.stringify({ "-9": { install: lib.install, revision: 3 } })
);
for (const success of [false, true]) {
  command("delete", choice);
  requests.shift().reply({ decks });
  const del = requests.shift();
  assert.equal(del.method, "DELETE");
  assert.match(del.url, /decks\/a%2Fb$/);
  assert.equal(del.body, null);
  del.reply({ success });
  if (!success) {
    assert(!items);
    assert.deepEqual(rp.status(lib).selected, [leaf.id, "other"]);
  }
}
assert.deepEqual(items, [
  { action: "remove", token: 31, revision: 5 },
  { action: "remove", token: -9, revision: 3 }
]);
assert.deepEqual(rp.status(lib).selected, ["other"]);
assert.deepEqual(
  rp.status(lib).decks.map((d) => d.id),
  ["p", "other"]
);
assert(!rp.status(lib).decks[0].protectedReason);
console.log(
  "Confirmed Repple deletion, protected decks and scoped local cleanup passed"
);

db.clear();
db.set("rp.key", "pk_test");
db.set("rp.message", JSON.stringify("Old error"));
const delays = [];
rp = create(store, xhr, (fn, ms) => delays.push({ fn, ms }));
lib.decks = [];
assert.equal(rp.status(lib).message, "");
command("list");
const slow = requests.shift();
slow.ontimeout();
slow.onerror();
assert.equal(delays.length, 1);
assert.equal(delays[0].ms, 1000);
delays.shift().fn();
requests.shift().reply({ decks: [{ id: "a", name: "A" }] });
assert.match(rp.status(lib).message, /Connected/);
command("list");
for (let i = 0; i < 3; i++) {
  requests.shift().ontimeout();
  if (i < 2) delays.shift().fn();
}
assert.match(rp.status(lib).message, /30 seconds/);
rp.clearMessage();
assert.equal(rp.status(lib).message, "");
command("list");
requests.shift().reply({}, 401);
assert.match(rp.status(lib).message, /401/);
assert.equal(delays.length, 0);
console.log(
  "Repple stale errors, interrupted reads, retry limits and access errors passed"
);

db.clear();
db.set("rp.key", "pk_test");
rp = create(store, xhr);
command("list");
requests.shift().reply({
  decks: [
    { id: "a", name: "Root" },
    { id: "child", name: "Basics", share_role: "follower" }
  ]
});
assert.equal(rp.status(lib).decks[1].role, "follower");
command("delete", { deck: "child", path: "Basics", confirm: true });
assert.equal(requests.length, 0);
command("load", { decks: ["a", "child"] });
requests.shift().reply([child]);
requests.shift().reply([child]);
const followed = items[0];
rp.installed(followed);
lib.decks = [
  { name: followed.name, token: followed.token, revision: 1, size: 120 }
];
db.set(
  "copies",
  JSON.stringify({ [followed.token]: { install: 99, revision: 1 } })
);
command("visibility", { deck: "child", hide: true });
assert.equal(requests.length, 0);
assert.deepEqual(items, [
  { token: followed.token, revision: 1, action: "remove", keepSelection: true }
]);
rp.forget(followed.token, true);
lib.decks = [];
rp = create(store, xhr);
assert.deepEqual(rp.status(lib).excluded, ["child"]);
command("load", { decks: rp.status(lib).selected });
requests.shift().reply([child]);
assert.equal(requests.length, 0);
assert(!items);
command("visibility", { deck: "child", hide: false });
requests.shift().reply([child]);
requests.shift().reply([child]);
assert.equal(items[0].repple.deck, "child");
assert.deepEqual(rp.status(lib).excluded, []);
console.log(
  "Followed deck visibility survives restart and nested sync without remote deletion"
);
