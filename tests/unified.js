const assert = require("node:assert/strict");
const create = require("../src/pkjs/repple");
const db = new Map([["rp.key", "pk_test"]]);
const store = {
  getItem: (k) => db.get(k),
  setItem: (k, v) => db.set(k, v),
  removeItem: (k) => db.delete(k)
};
const save = (key, value) => db.set(key, JSON.stringify(value));
let requests = [],
  changes,
  finished;
const rp = create(
  store,
  () => ({
    open(method, url) {
      this.path = url.split("/api/v1/")[1];
      this.method = method;
    },
    setRequestHeader() {},
    send(body) {
      this.body = JSON.parse(body);
      requests.push(this);
    }
  }),
  (fn) => fn()
);
const lib = {
  block: true,
  slots: 5,
  install: 9,
  free: 13000,
  decks: [
    { token: 10, name: "Words", count: 1, revision: 2, size: 95 },
    { token: 11, name: "Media", count: 1, revision: 0, size: 120 },
    { token: 2147483643, name: "Recall guide", count: 8, revision: 1 },
    { token: 2147483642, name: "Flags", count: 100, revision: 0 }
  ]
};
const row = {
  id: "card",
  deck_id: "r",
  field_values: { Front: "one", Back: "uno" }
};
const remote = { id: "r", name: "Words", flashcard_count: 1 };
const extra = { id: "s", name: "New", flashcard_count: 1 };
save("content.10", { cards: [["one", "uno"]] });
save("content.11", { cards: [["image", "photo"]], mediaSize: 4 });
const copies = {
  10: { count: 1, install: 9, revision: 2 },
  11: { count: 1, install: 9, revision: 0 }
};
save("copies", copies);
save("reviews.11", {});
function run(opts) {
  finished = false;
  changes = null;
  rp.command({ action: "sync", ...opts }, lib, (items) => {
    changes = items;
    finished = true;
  });
}
function answer(path, data, status = 200) {
  const req = requests.shift();
  assert.equal(req?.path, path);
  req.status = status;
  req.responseText = JSON.stringify(data);
  req.onload();
  return req;
}
run();
assert(finished && !changes && !requests.length && !rp.status(lib).unified);
run({ confirm: true });
answer("decks", { decks: [] });
assert(finished && !changes && !requests.length && rp.status(lib).unified);
save("reviews.10", { 0: [1, 2, 3] });
run();
answer("decks", { decks: [] });
assert.equal(answer("decks", { id: "r", name: "Words" }).body.name, "Words");
const interrupted = requests.shift();
assert.equal(interrupted.path, "cards");
assert.deepEqual(interrupted.body.field_values, row.field_values);
interrupted.ontimeout();
answer("decks/r/cards?limit=100&page=1", {
  flashcards: [row],
  totalPages: 1,
  currentPage: 1
});
for (let attempt = 0; attempt < 3; attempt++)
  answer("cards/due?limit=100&deck_id=r", {}, 503);
assert(finished && !changes);
run({ background: true });
answer("decks", { decks: [remote, extra] });
answer("decks/r/cards?limit=100&page=1", {
  flashcards: [row],
  totalPages: 1,
  currentPage: 1
});
answer("cards/due?limit=100&deck_id=r", [row]);
answer("cards/due?limit=100&deck_id=s", [
  { ...row, id: "other", deck_id: "s" }
]);
assert(finished);
assert.deepEqual(
  changes.map((x) => x.name || x.action),
  ["remove", "Words", "New"]
);
assert.deepEqual(changes[0], {
  action: "remove",
  archive: true,
  revision: 2,
  token: 10,
  background: true
});
assert.equal(changes[1].repple.deck, "r");
assert.equal(changes[2].repple.deck, "s");
assert.equal(requests.length, 0);
rp.forget(10);
lib.decks.shift();
for (const item of changes.slice(1)) {
  rp.installed(item);
  lib.decks.push({
    token: item.token,
    name: item.name,
    size: 100,
    revision: 0,
    count: 1
  });
  copies[item.token] = { revision: 0, install: 9 };
  save("content." + item.token, { cards: item.cards });
}
save("copies", copies);
run();
answer("decks", { decks: [remote] });
answer("cards/due?limit=100&deck_id=r", [row]);
assert.deepEqual(
  changes.map((x) => x.token),
  [lib.decks.at(-1).token]
);
assert.equal(db.get("reviews.10"), '{"0":[1,2,3]}');
console.log(
  "All-deck consent, backup guard, media exceptions, interrupted sync, new and removed decks passed"
);
