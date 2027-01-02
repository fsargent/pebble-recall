const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const crypto = require("node:crypto");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      offline: true
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => {
      window.Pebble = {
        addEventListener() {},
        async openUrl(url) {
          window.opened = url;
          return true;
        },
        async sendMessage(target, m) {
          if (m.type === "login") {
            window.login = m;
            return {
              url: "https://repple.sh/api/oauth/authorize?state=" + m.state
            };
          }
          if (m.type === "finishLogin") {
            window.received = m.oauth;
            return { error: "Simulated cancellation" };
          }
          if (m.type === "stats")
            return {
              streak: 4,
              longest: 8,
              total: 10,
              reviewed: 3,
              retention: 91,
              ms: 120000
            };
        }
      };
    });
    await page.goto("file://" + process.cwd() + "/config.html");
    assert.equal(await page.textContent("#reppleAccount h2"), "Repple account");
    await page.click("#rpSignIn");
    const login = await page.evaluate(() => window.login);
    assert.equal(
      login.challenge,
      crypto.createHash("sha256").update(login.verifier).digest("base64url")
    );
    await page.evaluate(() => {
      rp = {
        connected: true,
        oauth: true,
        decks: [{ id: "d", name: "French" }]
      };
      showRepple();
    });
    await page.click("#rpTools summary");
    await page.waitForFunction(() =>
      document
        .querySelector("#rpStatsResult")
        .textContent.includes("4-day streak")
    );
    assert.match(await page.textContent("#rpAuth"), /OAuth/);
    assert.equal(
      await page.locator("#rpEditor,#rpBrowse,#rpFields").count(),
      0
    );
    assert.deepEqual(errors, []);
    const callback = await browser.newPage();
    await callback.route("https://recall.felixsargent.com/**", (route) =>
      route.fulfill({ contentType: "text/html", path: "oauth/index.html" })
    );
    await callback.goto(
      "https://recall.felixsargent.com/oauth/?state=" +
        login.state +
        "&code=sample%2Ba.b"
    );
    assert.equal(callback.url(), "https://recall.felixsargent.com/oauth/");
    const code = await callback.inputValue("input");
    assert.equal(code, login.state + ".sample+a.b");
    assert.equal(
      await page.evaluate(() => window.opened),
      "https://repple.sh/api/oauth/authorize?state=" + login.state
    );
    await page.fill("#rpCode", code);
    await page.click("#rpFinish");
    assert.deepEqual(await page.evaluate(() => window.received), {
      state: login.state,
      code: "sample+a.b"
    });
    await page.evaluate(() => {
      Pebble.openUrl = undefined;
    });
    await page.click("#rpSettings summary");
    await page.click("#rpUpgrade");
    assert(await page.isVisible("#rpLink"));
    await callback.close();
    console.log(
      "Mobile settings PKCE, callback cleanup, sign-in status and read-only stats passed"
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
