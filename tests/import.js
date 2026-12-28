const assert = require("node:assert/strict");
const parse = require("../settings/import");
const pairs = (s) => parse(s, 0, 1, false).cards;
assert.deepEqual(
  pairs("\uFEFF#separator:tab\r\n#html:true\r\n<b>café</b>\tcoffee\ttag"),
  [["café", "coffee"]],
);
assert.deepEqual(pairs('"a,b","c""d"\n"new\nline",ok'), [
  ["a,b", 'c"d'],
  ["new\nline", "ok"],
]);
assert.deepEqual(pairs("hi | hello\n |empty\n{{c1::hi}}|cloze"), [
  ["hi", "hello"],
]);
assert.deepEqual(parse("a;b;c\n1;2;3", 2, 0, true).cards, [["3", "1"]]);
assert.throws(() => pairs('"unfinished,x'));
assert.equal(pairs("é".repeat(479) + "|ok").length, 1);
assert.equal(pairs("é".repeat(480) + "|ok").length, 0);
assert.equal(parse("a|b\n".repeat(1455), 0, 1).cards.length, 1455);
assert.deepEqual(pairs("Franc\u0327ais|French"), [
  ["Franc\u0327ais", "French"],
]);
console.log("Text, Unicode, column selection and exclusions passed");

// Exercise the embedded settings page and the phone bridge without a web server.
const vm = require("node:vm");
const fs = require("node:fs");
const handlers = {},
  sent = [],
  storage = new Map();
let url;
const phone = {
  require: (id) => require("../src/pkjs/" + id),
  Pebble: {
    addEventListener: (name, fn) => (handlers[name] = fn),
    openURL: (value) => (url = value),
    sendAppMessage: (msg) => sent.push(msg),
  },
  localStorage: {
    getItem: (k) => storage.get(k),
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  },
  setTimeout: () => 1,
  clearTimeout: () => {},
};
vm.runInNewContext(fs.readFileSync("src/pkjs/index.js", "utf8"), phone);
handlers.showConfiguration();
assert.equal(sent.pop().Index, -1);
handlers.appmessage({
  payload: { Index: 1, Title: "Original", Token: 42, Count: 5, Size: 2048 },
});
assert.equal(sent.pop().Token, 1);
handlers.appmessage({ payload: { Index: 0, Hidden: 2, Free: 900, Slots: 12 } });
const page = decodeURIComponent(url.slice(url.indexOf(",") + 1));
const element = () => ({
  validity: { valid: true },
  children: [],
  value: "",
  setAttribute() {},
  scrollIntoView() {},
  set textContent(v) {
    this.text = v;
    this.children = [];
  },
  get textContent() {
    return this.text;
  },
  appendChild(child) {
    this.children.push(child);
  },
});
const fields = {};
const document = {
  createElement: element,
  getElementById: (id) => (fields[id] ||= element()),
};
vm.runInNewContext(page.match(/<script>([\s\S]+)<\/script>/)[1], {
  document,
});
assert.equal(
  fields.library.children[0].children[0].textContent,
  "Original · 5 cards · 2 KB",
);
assert.match(fields.space.textContent, /0.88 KB free/);
fields.library.children[0].children[1].onclick();
assert.equal(fields.library.children[0].children[1].textContent, "Undo");
assert(!document.location);
fields.library.children[0].children[1].onclick();
assert(fields.commit.hidden);
fields.pasteMode.onclick();
for (const [id, value] of Object.entries({
  source: "Luna|Moon\nSol|Sun",
  front: 1,
  back: 2,
  batch: 1,
  name: "Travel",
})) {
  document.getElementById(id).value = value;
}
document.oninput();
assert.equal(fields.send.disabled, false);
fields.name.value = "Original";
document.oninput();
assert.equal(fields.send.disabled, true);
fields.name.value = "Travel";
document.oninput();
fields.send.onclick();
assert(!document.location);
fields.save.onclick();
handlers.webviewclosed({ response: document.location.split("#")[1] });
assert.equal(sent[0].Front, "Luna");
handlers.appmessage({ payload: { Ack: 1, Token: sent[0].Token } });
assert.equal(sent[1].Back, "Sun");
handlers.ready();
assert.equal(sent[2].Token, sent[0].Token);
handlers.appmessage({ payload: { Ack: -1, Token: sent[0].Token } });
assert(!storage.has("pending"));
assert.equal(sent.pop().Index, -1);
handlers.webviewclosed({
  response: encodeURIComponent(
    JSON.stringify({ name: "Long", cards: Array(25).fill(["x", "y"]) }),
  ),
});
const token = sent.at(-1).Token;
for (let i = 1; i < 25; i++) {
  handlers.appmessage({ payload: { Ack: i, Token: token } });
  assert.equal(sent.at(-1).Index, i);
}
handlers.appmessage({ payload: { Ack: -1, Token: token } });
handlers.webviewclosed({
  response: encodeURIComponent(JSON.stringify({ action: "remove", token: 42 })),
});
assert.equal(sent.at(-1).Index, -3);
assert.equal(sent.at(-1).Token, 42);
console.log("Embedded settings, transfer, resume and completion passed");
handlers.appmessage({ payload: { Ack: -1, Token: 42 } });
const cards = Array(1455).fill(["Franc\u0327ais", "French"]);
handlers.webviewclosed({
  response: encodeURIComponent(
    JSON.stringify({ name: "French", cards, block: true }),
  ),
});
const Token = sent.at(-1).Token;
let seen = 0;
while (seen < cards.length) {
  const m = sent.at(-1);
  assert.equal(m.Index, seen);
  assert.equal(m.Count, 1455);
  const n = Math.min(16, 1455 - seen);
  assert.equal(
    Buffer.from(m.Block).toString(),
    ("\0".repeat(7) + "Franc\u0327ais\0French\0").repeat(n),
  );
  seen += n;
  handlers.appmessage({ payload: { Ack: seen < 1455 ? seen : -1, Token } });
}
assert(!storage.has("course." + Token));
assert(!storage.has("pending"));
storage.set(
  "course.42",
  JSON.stringify({ cards, grades: { 0: [3, 4, 5, 6, 7, 8, 9] } }),
);
handlers.appmessage({
  payload: { Index: 1, Title: "French", Token: 42, Count: 19, Total: 1455 },
});
handlers.appmessage({
  payload: { Index: 0, Free: 1000000, Block: 16, Slots: 12 },
});
assert.equal(sent.at(-1).Token, 42);
assert.equal(sent.at(-1).Count, 1455);
assert.deepEqual(
  Array.from(sent.at(-1).Block.slice(0, 7)),
  [3, 4, 5, 6, 7, 8, 9],
);
handlers.appmessage({ payload: { Ack: -3, Token: 42 } });
assert(storage.has("course.42"));
console.log("Full offline transfer and legacy upgrade passed");

handlers.webviewclosed({
  response: encodeURIComponent(
    JSON.stringify({
      changes: [
        { action: "remove", token: 12 },
        { action: "remove", token: 13 },
        { name: "Spanish", cards: [["hola", "hello"]], block: true },
      ],
    }),
  ),
});
assert.equal(sent.at(-1).Token, 12);
handlers.appmessage({ payload: { Token: 12, Ack: -1 } });
handlers.ready();
assert.equal(sent.at(-1).Token, 13);
handlers.appmessage({ payload: { Token: 13, Ack: -1 } });
assert.equal(sent.at(-1).Title, "Spanish");
handlers.appmessage({ payload: { Token: sent.at(-1).Token, Ack: -1 } });
assert(!storage.has("pending"));
console.log("Multiple changes saved in order across reconnect");

// Large pairs span storage segments and force variable-length transfers.
const paragraphs = Array.from({ length: 34 }, (_, i) => [
  "É".repeat(i % 3 === 0 ? 475 : 30),
  "card " + i,
]);
handlers.webviewclosed({
  response: encodeURIComponent(
    JSON.stringify({
      name: "Long cards",
      cards: paragraphs,
      block: true,
    }),
  ),
});
let cursor = 0;
while (cursor < paragraphs.length) {
  const packet = sent.at(-1);
  assert.equal(packet.Index, cursor);
  assert(packet.Block.length > 0 && packet.Block.length <= 1000);
  const bytes = Buffer.from(packet.Block);
  let offset = 0;
  while (offset < bytes.length) {
    const pair = Buffer.from(paragraphs[cursor++].join("\0") + "\0");
    offset += 7;
    assert.deepEqual(bytes.subarray(offset, offset + pair.length), pair);
    offset += pair.length;
  }
  handlers.appmessage({
    payload: {
      Token: packet.Token,
      Ack: cursor === paragraphs.length ? -1 : cursor,
    },
  });
}
assert(!storage.has("pending"));
console.log("Long UTF-8 cards in variable-size transfers passed");
handlers.webviewclosed({
  response: encodeURIComponent(
    JSON.stringify({
      changes: [{ action: "practice", session: 0, reminder: 517, swapRating: true }],
    }),
  ),
});
assert.equal(sent.at(-1).Index, -4);
assert.equal(sent.at(-1).Session, 0);
assert.equal(sent.at(-1).SwapRating, 1);
assert.equal(sent.at(-1).Reminder, 517);
handlers.appmessage({ payload: { Ack: -1, Token: sent.at(-1).Token } });
assert.equal(sent.at(-1).Index, -1);
console.log("Practice preferences sent and acknowledged");
const report = parse(
  "front|back\none|\ntwo|\nthree|\nmissing\n[sound:test.wav]|listen\n" +
    "x".repeat(970) +
    "|long\nok|yes",
  0,
  1,
  true,
);
assert.equal(report.skipped, 6);
assert.equal(report.issues.length, 4);
assert.equal(report.issues[0].count, 3);
assert.equal(report.issues[0].examples.length, 2);
assert.equal(report.issues[0].examples[0].source, "Row 2");
assert.match(report.issues[1].reason, /missing/);
assert.match(report.issues[2].reason, /audio/);
assert.match(report.issues[3].reason, /0.94 KB/);
assert.deepEqual(report.cards, [["ok", "yes"]]);
console.log("Skipped examples grouped by cause with source rows passed");
const image = Buffer.from(Array.from({ length: 1697 }, (_, i) => i % 256));
handlers.webviewclosed({
  response: encodeURIComponent(
    JSON.stringify({
      name: "Chart",
      cards: [["Big O", "\x010;"]],
      media: image.toString("base64"),
      mediaSize: image.length,
      block: true,
    }),
  ),
});
const photo = sent.at(-1);
assert.equal(photo.Media, 1697);
for (let pos = 0; pos < image.length; pos += 768) {
  handlers.appmessage({ payload: { Token: photo.Token, Ack: 20000 + pos } });
  assert.deepEqual(
    Buffer.from(sent.at(-1).Block),
    image.subarray(pos, pos + 768),
  );
}
handlers.appmessage({ payload: { Token: photo.Token, Ack: -1 } });
assert(!storage.has("pending"));
console.log("Image chunks and final acknowledgment passed");
const testContext = {
  fflate: { strFromU8: (bytes) => Buffer.from(bytes).toString() },
  self: {},
};
for (const file of ["image-name", "import", "apkg"])
  vm.runInNewContext(
    fs.readFileSync("settings/" + file + ".js", "utf8"),
    testContext,
  );
const map = testContext.mapping(
  ["UUID", "Prompt", "Details"],
  [
    "{{cloze:Prompt}}",
    "{{cloze:Prompt}}<a href='url'>More</a>{{Details}}<script>ignored()</script>",
  ],
);
assert.equal(map.front, 1);
assert(
  map.flags.includes("links") &&
    map.flags.includes("interactive controls") &&
    map.flags.includes("extra fields"),
);
const matched = testContext.prepareCards(
  [{ fields: ["unused", "Il {{c1::dort::dormir}}", "extra"], ord: 0, map }],
  0,
  1,
);
assert.equal(matched.cards[0].join("|"), "Il [dormir]|dort");
assert.deepEqual(
  pairs("Q|<pre>if x:<br>    run()</pre><script>bad()</script>"),
  [["Q", "if x:\n    run()"]],
);
assert.deepEqual(pairs("Q|<ul><li>One</li><li>Two</li></ul>"), [
  ["Q", "• One\n• Two"],
]);
console.log(
  "Cloze field detection, template warnings, lists and code indentation passed",
);

// The startup inventory can still be in flight when Settings opens.
storage.clear();
sent.length = 0;
phone.pending = null;
phone.setTimeout = (fn, ms) => ({fn, ms});
phone.clearTimeout = (job) => { if (job) job.cancelled = true; };
handlers.ready();
handlers.appmessage({payload:{Index:1, Title:"Recall guide", Count:8, Token:2147483643}});
const requestCount = sent.length;
handlers.showConfiguration();
assert.equal(sent.length, requestCount);
assert.equal(sent.at(-1).Token, 1);
const deadline = phone.fallback;
phone.retryQuery.fn();
assert.equal(sent.at(-1).Token, 1);
for (const [i, name] of ["French","Spanish","Italian","Capitals","Flags","Travel"].entries()) {
  const msg = {Index:i+2, Title:name, Count:100, Token:i===5?34:2147483647-(i===4?5:i)};
  handlers.appmessage({payload:msg});
  handlers.appmessage({payload:msg});
}
assert.ok(deadline.cancelled);
handlers.appmessage({payload:{Index:0, Slots:16, Free:50000, Block:16}});
assert.deepEqual(JSON.parse(storage.get("library")).decks.map(d=>d.name),
  ["Recall guide","French","Spanish","Italian","Capitals","Flags","Travel"]);
handlers.webviewclosed({response:encodeURIComponent(JSON.stringify({changes:[{action:"restore",token:2147483642}]}))});
assert.equal(sent.at(-1).Index, -5);
assert.equal(sent.at(-1).Token, 2147483642);
console.log("Delayed inventory, duplicate replies and starter restore passed");

// Opening Settings or refreshing the snapshot must not restart a large deck.
{
handlers.appmessage({payload:{Token:2147483642,Ack:-1}});
handlers.appmessage({payload:{Index:0,Slots:16,Free:1048576,Block:16}});
const closePage = data => handlers.webviewclosed({response:encodeURIComponent(JSON.stringify(data))});
closePage({name:"French",block:true,cards:Array(40).fill(["question","answer"])});
const token=sent.at(-1).Token;
handlers.appmessage({payload:{Token:token,Ack:16}});
const activeCount=sent.length;
handlers.showConfiguration();
function renderTransfer() {
  const html=decodeURIComponent(url.slice(url.indexOf(",")+1));
  vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{document});
}
renderTransfer();
assert(fields.importControls.hidden);
assert.match(fields.transferInfo.textContent,/16 of 40/);
assert(fields.cancelOptions.hidden);
fields.refreshTransfer.onclick();
handlers.webviewclosed({response:document.location.split("#")[1]});
assert.equal(sent.length,activeCount);
assert.equal(sent.at(-1).Index,16);
for(let i=0;i<3;i++) phone.timer.fn();
handlers.showConfiguration();
renderTransfer();
assert.match(fields.transferTitle.textContent,/stalled/);
assert(!fields.retryTransfer.hidden);
closePage({transferControl:"cancel",token:token+1});
assert(storage.has("pending"));
fields.retryTransfer.onclick();
handlers.webviewclosed({response:document.location.split("#")[1]});
assert.equal(sent.at(-1).Index,0);
assert.equal(sent.at(-1).Token,token);
closePage({transferControl:"cancel",token});
assert(storage.has("pending"));
for(let i=0;i<3;i++) phone.timer.fn();
fields.cancelTransfer.onclick();
handlers.webviewclosed({response:document.location.split("#")[1]});
assert(!storage.has("pending"));
assert.equal(sent.at(-1).Index,-1);
handlers.appmessage({payload:{Index:0,Slots:16,Free:1048576,Block:16}});
closePage({name:"New",cards:[["a","b"]]});
assert.equal(sent.at(-1).Front,"a");
console.log("Transfer status, retry, guarded cancellation and subsequent save passed");
}
