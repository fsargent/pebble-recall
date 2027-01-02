const assert = require("node:assert/strict");
const create = require("../src/pkjs/repple");
const db = new Map(),
  requests = [];
const store = {
  getItem: (k) => db.get(k),
  setItem: (k, v) => db.set(k, v),
  removeItem: (k) => db.delete(k)
};
const xhr = () => ({
  headers: {},
  open(method, url) {
    this.method = method;
    this.url = new URL(url);
  },
  setRequestHeader(k, v) {
    this.headers[k] = v;
  },
  send(body) {
    this.body = body;
    requests.push(this);
  },
  reply(data, status = 200) {
    this.status = status;
    this.responseText = JSON.stringify(data);
    this.onload();
  }
});
function req(method, path) {
  const r = requests.shift();
  assert(r, path);
  assert.equal(r.method, method);
  assert.equal(r.url.pathname, path);
  return r;
}
const rp = create(store, xhr),
  lib = { decks: [], block: true, install: 4, free: 14000, slots: 16 };
let setup = {
  state: "s" + "a".repeat(48),
  verifier: "b".repeat(64),
  challenge: "c".repeat(43)
};
let auth = new URL(rp.beginLogin(setup).url);
assert(rp.status(lib).loginPending);
assert.equal(auth.searchParams.get("scope"), "api");
assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
assert(!auth.href.includes(setup.verifier));
rp.completeLogin({ state: "bad", code: "x" }, lib);
assert(!requests.length);
rp.completeLogin({ state: setup.state, code: "test+code" }, lib);
let exchange = req("POST", "/api/oauth/token");
const body = new URLSearchParams(exchange.body);
assert.equal(body.get("code_verifier"), setup.verifier);
assert.equal(body.get("code"), "test+code");
assert.equal(body.get("redirect_uri"), auth.searchParams.get("redirect_uri"));
exchange.reply({
  access_token: "accessA",
  refresh_token: "refreshA",
  expires_in: 300
});
const list = { decks: [{ id: "d", name: "Verbs" }] };
req("GET", "/api/v1/decks").reply(list);
req("GET", "/api/v1/decks").reply(list);
assert(rp.status(lib).oauth);
assert(!rp.status(lib).loginPending);
assert(!JSON.stringify(rp.status(lib)).includes("accessA"));
let result;
rp.stats((r) => (result = r));
req("GET", "/api/v1/stats/overview").reply({}, 401);
exchange = req("POST", "/api/oauth/token");
assert.equal(
  new URLSearchParams(exchange.body).get("refresh_token"),
  "refreshA"
);
exchange.reply({ access_token: "accessB", refresh_token: "refreshB" });
let stats = req("GET", "/api/v1/stats/overview");
assert.equal(stats.headers.Authorization, "Bearer accessB");
stats.reply({ streak: 5, today: { reviewed: 7, studyTimeMs: 300 } });
assert.equal(result.reviewed, 7);
const card = {
  id: "x",
  deck_id: "d",
  field_values: { Verb: "partir", Meaning: "to leave" },
  front: "partir",
  back: "to leave",
  scheduling: { 0: {}, 1: {} },
  active_scheduling_key: "0",
  updated_at: "a"
};
let item;
rp.command({ action: "load", deck: "d" }, lib, (items) => (item = items[0]));
req("GET", "/api/v1/cards/due").reply([
  card,
  { ...card, front: card.back, back: card.front, active_scheduling_key: "1" }
]);
assert.deepEqual(item.cards, [
  ["partir", "to leave"],
  ["to leave", "partir"]
]);
rp.installed(item);
rp.preview(item.token, 1, (good, again) => (result = [good, again]));
const preview = req("GET", "/api/v1/cards/x/preview");
assert.equal(preview.url.searchParams.get("schedulingKey"), "1");
preview.reply([
  { card: { scheduled_days: 1 / 1440 }, log: { rating: 1 } },
  { card: { scheduled_days: 2 }, log: { rating: 3 } }
]);
assert.deepEqual(result, [172800, 60]);
function grade(g, generation) {
  db.set(
    "reviews." + item.token,
    JSON.stringify({
      0: [0, 0, 0, 0, 0, 0, 0, 0, 0, g, 0x90, 0x5f, 1, generation, 0, 0]
    })
  );
  rp.flush();
}
grade(3, 0);
const first = req("POST", "/api/v1/cards/x/review");
assert.deepEqual(JSON.parse(first.body), {
  rating: "good",
  schedulingKey: "1",
  answerTimeMs: 90000
});
grade(1, 1);
first.reply({ review: { id: "r1" } });
const undo = req("POST", "/api/v1/cards/x/undo");
assert.deepEqual(JSON.parse(undo.body), { reviewId: "r1", schedulingKey: "1" });
undo.reply({ flashcard: { id: "x" } });
const second = req("POST", "/api/v1/cards/x/review");
assert.notEqual(
  first.headers["Idempotency-Key"],
  second.headers["Idempotency-Key"]
);
second.reply({ review: { id: "r2" } });
grade(0, 2);
req("POST", "/api/v1/cards/x/undo").reply({ flashcard: { id: "x" } });
assert.equal(requests.length, 0);
rp.command({ action: "disconnect" }, lib, () => {});
assert(!db.has("rp.oauth"));
console.log(
  "OAuth exchange and rotation, stats, templates, interval previews, timed reviews and guarded undo passed"
);
