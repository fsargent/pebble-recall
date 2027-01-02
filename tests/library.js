const assert = require("node:assert/strict");
const create = require("../src/pkjs/repple");
const db = new Map([["rp.key", "pk_test"]]);
const store = {
  getItem: (k) => db.get(k),
  setItem: (k, v) => db.set(k, v),
  removeItem: (k) => db.delete(k)
};
let requests = [];
function xhr() {
  return {
    open(method, url) {
      this.url = url.split("/api/v1/")[1];
      this.method = method;
    },
    setRequestHeader() {},
    send(body) {
      this.body = JSON.parse(body);
      requests.push(this);
    }
  };
}
const rp = create(store, xhr);
const lib = {
  block: true,
  slots: 16,
  free: 100000,
  install: 1,
  decks: [
    { token: 15, name: "Local", count: 2, revision: 3, size: 110 },
    { token: 2147483647, name: "French", count: 100 }
  ]
};
db.set(
  "content.15",
  JSON.stringify({
    cards: [
      ["A", "B"],
      ["C", "D"]
    ]
  })
);
function reply(url, data, code = 200) {
  const r = requests.shift();
  assert.equal(r.url, url);
  r.status = code;
  r.responseText = JSON.stringify(data);
  r.onload();
  return r.body;
}
let items;
function sync() {
  items = undefined;
  rp.command(
    { action: "library", confirm: true },
    lib,
    (result) => (items = result)
  );
}
function page(deck, n, rows, total = 1) {
  reply("decks/" + deck + "/cards?limit=100&page=" + n, {
    currentPage: n,
    totalPages: total,
    flashcards: rows.map(([id, Front, Back]) => ({
      id,
      deck_id: deck,
      field_values: { Front, Back }
    }))
  });
}
const remote = { id: "remote", name: "Other" },
  mine = { id: "mine", name: "Local" };
sync();
reply("decks", { decks: [remote] });
page("remote", 1, [["one", "One", "Un"]], 2);
page("remote", 2, [["two", "Two", "Deux"]], 2);
assert.deepEqual(reply("decks", mine), { name: "Local" });
assert.deepEqual(reply("cards", { id: "a", deck_id: "mine" }), {
  deck_id: "mine",
  field_values: { Front: "A", Back: "B" }
});
reply("cards", {}, 503);
assert.equal(items, null);
assert(!requests.length);
sync();
reply("decks", { decks: [remote, mine] });
page("remote", 1, [
  ["one", "One", "Un"],
  ["two", "Two", "Deux"]
]);
page("mine", 1, [
  ["a", "A", "B"],
  ["c", "C", "D"]
]);
assert.equal(requests.length, 0);
assert.equal(items.length, 1);
let deck = items[0];
assert.equal(deck.cards.length, 2);
rp.installed(deck);
lib.decks.push({
  name: deck.name,
  token: deck.token,
  revision: 7,
  count: 2,
  size: 110
});
db.set("content." + deck.token, JSON.stringify({ cards: deck.cards }));
sync();
reply("decks", { decks: [remote, mine] });
page("remote", 1, [
  ["two", "Two", "Deux!"],
  ["one", "One", "Un"],
  ["three", "Three", "Trois"]
]);
page("mine", 1, [
  ["a", "A", "B"],
  ["c", "C", "D"]
]);
assert.equal(items.length, 1);
assert.equal(items[0].replace, deck.token);
assert.equal(items[0].revision, 7);
assert.deepEqual(items[0].cards, [
  ["One", "Un"],
  ["Two", "Deux!"],
  ["Three", "Trois"]
]);
assert.equal(requests.length, 0);
lib.free = 1;
sync();
reply("decks", { decks: [remote, mine] });
page("remote", 1, [["one", "changed", "Un"]]);
page("mine", 1, [
  ["a", "A", "B"],
  ["c", "C", "D"]
]);
assert(!items);
assert.match(rp.status(lib).message, /KB free/);
console.log(
  "Library sync pagination, both directions, lost response, stable order, grade protection and space limits passed"
);
