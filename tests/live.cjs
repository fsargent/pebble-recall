const assert = require("node:assert/strict"),
  vm = require("node:vm"),
  fs = require("node:fs");
const { chromium } = require("playwright-core");
const events = {},
  db = new Map(),
  sent = [];
let responding = false;
const phone = {
  require: (id) => require("../src/pkjs/" + id),
  setTimeout,
  clearTimeout,
  localStorage: {
    setItem: (k, v) => db.set(k, v),
    getItem: (k) => db.get(k),
    removeItem: (k) => db.delete(k)
  },
  Pebble: {
    openURL() {
      throw Error("Unwanted navigation");
    },
    addEventListener: (name, handler) => (events[name] = handler),
    sendAppMessage(msg) {
      sent.push(msg);
      if (responding) setTimeout(() => watch(msg), 20);
    }
  }
};
let session = 1,
  decks = [{ Token: 5, Title: "Original", Count: 1, Size: 120 }],
  closed = 0;
function watch(m) {
  let p = { Token: m.Token, Ack: -1 };
  if (m.Index === -1)
    p = decks[m.Token]
      ? { Index: m.Token + 1, ...decks[m.Token] }
      : {
          Index: 0,
          Session: session,
          Reminder: -1,
          Block: 16,
          Slots: 16,
          Free: 500000
        };
  else if (m.Index === -4) session = m.Session;
  else if (m.Index === -3) decks = decks.filter((d) => d.Token !== m.Token);
  else if (m.Index === 0)
    decks.push({ Token: m.Token, Title: m.Title, Count: m.Count, Size: 120 });
  events.appmessage({ payload: p });
}
vm.runInNewContext(fs.readFileSync("src/pkjs/index.js", "utf8"), phone);
events.ready();
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      offline: true,
      viewport: { width: 390, height: 844 }
    });
    page.setDefaultTimeout(5500);
    page.on("pageerror", (e) => console.log(e.message));
    await page.exposeFunction(
      "bridge",
      (data) =>
        new Promise((resolve) =>
          events.configmessage({ data, respond: resolve })
        )
    );
    await page.addInitScript(() => {
      window.Worker = undefined;
      window.Pebble = {
        addEventListener(name, cb) {
          if (name === "ready") setTimeout(() => cb({ target: "pkjs" }), 10);
        },
        sendMessage(target, data) {
          return window.bridge(data);
        }
      };
    });
    await page.goto("file://" + process.cwd() + "/config.html");
    const original = page.url();
    await page.waitForFunction(() => state.stale);
    assert.equal(await page.textContent("#connection"), "");
    assert.equal(await page.textContent("#space"), "Loading decks…");
    await page.waitForFunction(() => state.refreshFailed);
    assert.match(await page.textContent("#connection"), /Couldn’t refresh/);
    responding = true;
    watch(sent.at(-1));
    await page.waitForFunction(() => !state.stale);
    assert.equal(await page.textContent("#connection"), "");
    console.log("No warning during watch refresh, timeout warning and late recovery passed");
    await page.waitForSelector("#library article");
    await page.selectOption("#session", "2");
    await page.waitForFunction(
      () =>
        document.getElementById("practiceStatus").textContent ===
        "Saved on watch"
    );
    assert.equal(session, 2);
    assert.equal(sent.filter((x) => x.Index === -4).length, 1);
    await page.click("#library button");
    await page.click("#save");
    await page.waitForFunction(
      () =>
        !document.querySelector("#library article") &&
        !document.querySelector("#save").disabled
    );
    await page.click("#pasteMode");
    await page.fill("#source", "Hi|Hello");
    await page.fill("#name", "Greetings");
    await page.click("#send");
    await page.click("#save");
    await page.waitForFunction(
      () =>
        document.querySelector("#library").textContent.includes("Greetings") &&
        !document.querySelector("#save").disabled
    );
    assert.equal(page.url(), original);
    await page.click("#fileMode");
    await page.setInputFiles("#file", "build/modern.apkg");
    await page.waitForFunction(() => !document.querySelector("#file").disabled);
    console.log(
      "Worker-free import",
      await page.textContent("#loading"),
      await page.textContent("#status")
    );
    assert((await page.locator("#preview li").count()) > 0);
    console.log(
      "Bundled settings, live PKJS bridge, auto-save, delete, import and worker-free APKG passed"
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
