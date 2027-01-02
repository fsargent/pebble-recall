// Run against the actual built HTML with no server and network access disabled.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { html } = require("../src/pkjs/page.json");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      offline: true,
      viewport: { width: 390, height: 844 },
    });
    page.on("pageerror", (err) => console.error(err.message));
    const state = {
      backup: { saved: 0, list: [
        { token: 2147483647, name: "French", count: 100, size: 2458, updated: 1700000000000 },
        { token: 77, name: "Reading", count: 3, size: 319, updated: 1700000000000 },
      ] },
      library: {
        decks: [{ name: "French", count: 100, size: 2458, token: 2147483647 }],
        free: 1048576,
        block: true,
        slots: 16,
        session: 2,
        reminder: 517,
      },
    };
    await page.goto(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(
          html.replace("__STATE__", encodeURIComponent(JSON.stringify(state))),
        ),
    );
    assert.match(await page.textContent("#space"), /1 MB free/);
    assert.match(
      await page.textContent("#library"),
      /French · 100 cards · 2.4 KB/,
    );
    await page.evaluate(() => {
      window.closeWith = (data) => {
        window.sent = data;
      };
    });
    const contrast = await page.evaluate(async () => {
      const results = [];
      for (const color of [true, false]) {
        for (const ink of ["white", "black"]) {
          const input = document.createElement("canvas");
          input.width = 9;
          input.height = 6;
          const ctx = input.getContext("2d");
          ctx.fillStyle = ink;
          ctx.fillRect(3, 1, 3, 4);
          const png = await new Promise(resolve => input.toBlob(resolve));
          const output = await thumbnail(new Uint8Array(await png.arrayBuffer()), color);
          const img = new Image();
          img.src = output.preview;
          await img.decode();
          input.width = img.width;
          input.height = img.height;
          ctx.drawImage(img, 0, 0);
          results.push([img.width, img.height, ctx.getImageData(0, 0, 1, 1).data[0],
            ctx.getImageData(img.width/2, img.height/2, 1, 1).data[0]]);
        }
      }
      return results;
    });
    assert.deepEqual(contrast, [[144,96,0,255],[144,96,255,0],[102,68,0,255],[102,68,255,0]]);
    console.log("Small images fill available space with contrasting backgrounds on both display types");
    assert(await page.isVisible("#localImport"));
    assert(await page.isHidden("#rpKey"));
    await page.click("#pasteMode");
    await page.fill("#source", "Paris | France");
    await page.click("#rpManual summary");
    assert(await page.isVisible("#localImport"));
    assert.equal(await page.locator("#rpKey").isVisible(), true);
    await page.fill("#rpKey", "pk_example");
    await page.click("#rpConnect");
    assert.deepEqual(await page.evaluate(() => window.sent), {
      repple: { action: "connect", key: "pk_example" },
    });
    assert.equal(await page.inputValue("#rpKey"), "");
    await page.click("#rpManual summary");
    assert.equal(await page.inputValue("#source"), "Paris | France");
    await page.fill("#source", "");
    await page.click("#fileMode");
    assert.match(await page.innerText("#backupStatus"), /0 of 1 decks/);
    await page.locator("#recovery").getByText("Restore", {exact:true}).click();
    assert.deepEqual(await page.evaluate(() => window.sent), {recover:77});
    await page.locator("#recovery").getByText("Merge progress").click();
    assert.deepEqual(await page.evaluate(() => window.sent), {recover:2147483647});
    assert.equal(await page.inputValue("#session"), "2");
    assert.equal(await page.inputValue("#clock"), "08:37");
    assert.equal(await page.isVisible("#commit"), false);
    assert.deepEqual(
      await page.locator("#practice input, #practice select")
        .evaluateAll(nodes => nodes.map(node => node.id)),
      ["session", "swapRating", "reminder", "clock"],
    );
    await page.click("#guide summary");
    assert.match(await page.innerText("#guide"), /revisit the question without grading/);
    const swap = page.getByLabel("Swap Up and Select when rating");
    assert.equal(await swap.isChecked(), false);
    await swap.check();
    assert.equal(await page.innerText("#guidePass"), "Select");
    assert.equal(await page.innerText("#guideReturn"), "Up");
    assert.match(await page.innerText("#ratingHint"), /Select passes. Up returns/);
    await page.click("#save");
    assert.deepEqual(await page.evaluate(() => window.sent.changes), [
      { action: "practice", session: 2, reminder: 517, swapRating: true },
    ]);
    await swap.uncheck();
    assert.equal(await page.innerText("#guidePass"), "Up");
    assert.equal(await page.isVisible("#commit"), false);
    await page.click("#guide summary");
    assert.equal(await page.isVisible("#guide dl"), false);
    await page.selectOption("#session", "3");
    await page.uncheck("#reminder");
    assert.equal(await page.isVisible("#clock"), false);
    await page.click("#save");
    assert.deepEqual(await page.evaluate(() => window.sent.changes), [
      { action: "practice", session: 3, reminder: -1, swapRating: false },
    ]);
    await page.check("#reminder");
    await page.fill("#clock", "19:42");
    await page.click("#save");
    assert.deepEqual(await page.evaluate(() => window.sent.changes), [
      { action: "practice", session: 3, reminder: 1182, swapRating: false },
    ]);
    await page.fill("#clock", "08:37");
    await page.selectOption("#session", "2");
    assert.equal(await page.isVisible("#commit"), false);
    await page.evaluate(() => {
      delete window.sent;
    });
    console.log("Practice settings, reminder time, disable and revert passed");
    await page.click("#starters summary");
    const choices = page.locator("#availableDecks article");
    assert.equal(await choices.count(), 5);
    assert.equal(await choices.filter({hasText:"French"}).count(), 0);
    await choices.filter({hasText:"Flags"}).locator("button").click();
    assert.match(await page.innerText("#library"), /Flags · 100 cards/);
    await page.click("#save");
    const restored = await page.evaluate(() => window.sent.changes[0]);
    assert.equal(restored.token, 2147483642);
    assert.equal(restored.action, "restore");
    await page.getByText("Discard", {exact:true}).click();
    await page.click("#starters summary");
    await page.evaluate(() => { delete window.sent; });
    console.log("Missing starter decks can be staged, saved or discarded");
    await page.getByText("Remove", { exact: true }).click();
    assert.equal(await page.isVisible("#commit"), true);
    await page.getByText("Undo", { exact: true }).click();
    assert.equal(await page.isVisible("#commit"), false);
    assert.equal(await page.isVisible("#source"), false);
    assert.equal(await page.isVisible("#details"), false);
    await page.click("#pasteMode");
    assert.equal(await page.isVisible("#file"), false);
    await page.evaluate(() => {
      lib.free = 1024;
    });
    await page.fill("#source", "bonjour|hello\n".repeat(100));
    assert.equal(await page.isEnabled("#send"), false);
    assert.match(
      await page.textContent("#cost"),
      /Not enough space.*KB.*1 KB free/,
    );
    await page.evaluate(() => {
      lib.free = 1048576;
    });
    console.log("Deck removal, size display and storage limit passed");
    await page.fill(
      "#source",
      "FIX THISSSS → source text|\nHash table|" +
        "a".repeat(971) +
        "\nreal|answer",
    );
    await page.locator("#why").click();
    assert.equal(await page.locator("#examples .issue").count(), 2);
    assert.match(
      await page.locator("#examples h3").first().innerText(),
      /Answer is empty/,
    );
    assert.deepEqual(
      await page
        .locator("#examples .cardSample")
        .first()
        .locator("dd")
        .allTextContents(),
      ["FIX THISSSS → source text", "Empty"],
    );
    assert.deepEqual(await page.locator("#preview dt").allTextContents(), [
      "Question",
      "Answer",
    ]);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.locator("#why").click();
    await page.fill("#source", Array.from({length:10}, (_,i)=> "item"+i+"|answer"+i).join("\n"));
    await page.click("#next");
    await page.locator("#preview button").nth(2).click();
    assert.match(await page.textContent("#status"),/9 cards ready. 1 ignored/);
    await page.fill("#findCards","answer8");
    assert.equal(await page.textContent("#preview button"),"Include");
    assert.equal(await page.evaluate(()=>cards.some(c=>c[0]==="item8")),false);
    await page.click("#preview button");
    assert.equal(await page.evaluate(()=>cards.length),10);
    await page.click("#preview button");
    await page.click("#restore");
    assert.equal(await page.evaluate(()=>cards.length),10);
    await page.fill("#source", "⊙ ← ↧ → ↫ ⇠|À é ∞ Я Σ\n東京|Tokyo");
    assert.match(await page.textContent("#missingText"), /1 card uses.*U\+6771/);
    await page.click("#affected");
    assert.equal(await page.locator("#preview li").count(),1);
    await page.click("#preview button");
    assert.equal(await page.isVisible("#unicode"),false);
    assert.equal(await page.evaluate(()=>cards.length),1);
    await page.click("#restore");
    assert.equal(await page.isVisible("#unicode"),true);
    await page.fill("#source", "salut|hello");
    await page.click("#preview button");
    assert.equal(await page.isEnabled("#send"),false);
    await page.click("#preview button");
    await page.fill("#name", "Draft");
    await page.click("#fileMode");
    await page.setInputFiles("#file", {
      name: "Travel.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("front,back\nmerci,thanks"),
    });
    await page.waitForSelector("#headerLabel");
    await page.check("#header");
    assert.deepEqual(await page.locator("#preview dd").allTextContents(), [
      "merci",
      "thanks",
    ]);
    await page.click("#pasteMode");
    assert.equal(await page.inputValue("#name"), "Draft");
    assert.equal(await page.inputValue("#source"), "salut|hello");
    assert.equal(await page.isChecked("#header"), false);
    await page.click("#fileMode");
    assert.equal(await page.inputValue("#name"), "Travel");
    assert.equal(await page.isChecked("#header"), true);
    await page.click("#send");
    assert.equal(await page.isVisible("#details"), false);
    await page.getByText("Remove", { exact: true }).click();
    assert.equal(await page.evaluate(() => window.sent), undefined);
    await page.click("#save");
    assert.deepEqual(
      await page.evaluate(() =>
        window.sent.changes.map((c) => c.action || c.name),
      ),
      ["remove", "Travel"],
    );
    await page.getByText("Undo", { exact: true }).click();
    await page.getByText("Discard", { exact: true }).click();
    console.log(
      "Separate drafts, CSV headers, undo, discard and combined save passed",
    );
    for (const variant of ["legacy", "modern"]) {
      await page.setInputFiles("#file", "build/" + variant + ".apkg");
      await page.waitForFunction(
        () => !document.querySelector("#file").disabled,
      );
      const problem = await page.textContent("#loading");
      assert.equal(problem, "");
      assert.equal(await page.isVisible("#headerLabel"), false);
      assert.equal(await page.isVisible("#source"), false);
      const results = await page.locator("#group option").allTextContents();
      assert.deepEqual(results, [
        "All 2 decks together",
        "Travel (3)",
        "Travel::Food (3)",
      ]);
      assert.equal(await page.isVisible("#columns"), false);
      assert.equal(
        await page.evaluate(() => groups[1].rows.some((r) => r.map?.cloze)),
        true,
      );
      assert.equal(
        await page.evaluate(() =>
          groups[1].rows.some((r) => r.map?.front === 1 && r.map.back === 0),
        ),
        true,
      );
      assert.equal(await page.isVisible("#audioPanel"), false);
      assert.equal(await page.isChecked("#images"), true);
      console.log(
        variant,
        await page.textContent("#status"),
        await page.textContent("#examples"),
      );
      assert.equal(await page.textContent("#send"), "Add 6 cards to list");
      assert.equal(await page.locator("#preview img").count(), 1);
      const photo=page.locator("#preview li").filter({has:page.locator("img")});
      await photo.locator("button").click();
      assert.equal(await page.evaluate(()=>payload.length),0);
      assert.equal(await page.evaluate(()=>cards.length),5);
      await page.click("#restore");
      assert.ok(await page.evaluate(()=>payload.length)>0);
      await page.click("#changeFields");
      assert.equal(await page.isVisible("#front"), true);
      await page.click("#changeFields");
      await page.uncheck("#images");
      assert.equal(await page.textContent("#send"), "Add 5 cards to list");
      assert.equal(await page.textContent("#why"), "Why 1 card was skipped");
      await page.locator("#why").click();
      assert.match(
        await page.innerText("#examples"),
        /Question contains only an image/,
      );
      assert.match(await page.innerText("#examples"), /Travel · Card 2/);
      assert.deepEqual(await page.locator("#examples dt").allTextContents(), [
        "Question",
        "Answer",
      ]);
      assert.deepEqual(await page.locator("#examples dd").allTextContents(), [
        "[image]",
        "Image only",
      ]);
      assert.equal(await page.locator("#examples .cardSample h3").count(), 0);
      await page.locator("#why").click();
      await page.selectOption("#group", "0");
      assert.deepEqual(await page.locator("#preview dd").allTextContents(), [
        "Luna",
        "Moon",
        "Perro",
        "Dog",
      ]);
      assert.match(await page.textContent("#status"), /Sound is skipped/);
      assert.equal(await page.isEnabled("#send"), true);
      await page.selectOption("#group", "1");
      assert.equal(await page.isVisible("#skipped"), false);
      assert.deepEqual(await page.locator("#preview dd").allTextContents(), [
        "Pan",
        "Bread",
        "Bread",
        "Pan",
        "I eat [...].",
        "rice",
      ]);
      console.log(
        variant,
        "package, deck selection, text, media warnings, reverse and cloze passed",
      );
    }
    await page.evaluate(() => { lib.speaker = true; });
    for (const variant of ["legacy", "modern"]) {
      await page.setInputFiles("#file", "build/" + variant + ".apkg");
      await page.waitForFunction(() => !document.querySelector("#file").disabled);
      assert.equal(await page.isVisible("#audioPanel"), true);
      assert.equal(await page.isChecked("#audio"), false);
      const before = await page.evaluate(() => payload.length);
      await page.check("#audio");
      await page.waitForFunction(() => !document.querySelector("#audio").disabled);
      assert.match(await page.textContent("#status"), /1 audio clip/);
      const deck = await page.evaluate(() => ({cards, size:payload.length}));
      assert.match(deck.cards[2][0], /^\x02[0-9]+;Perro$/);
      assert.equal(deck.size, before + 42);
      await page.uncheck("#audio");
      assert.equal(await page.evaluate(() => payload.length), before);
      assert.equal(await page.evaluate(() => cards[2][0]), "Perro");
    }
    const mixed = await page.evaluate(() => {
      const fields = ['[sound:a.wav]', '<img src="dog.png">[sound:a.wav]Dog'];
      const result = prepareCards([{fields}, {fields,reverse:true}], 0, 1,
        new Map([["dog.png",{bytes:"pic",preview:"data:"}]]), false, null,
        new Map([["a.wav",{bytes:"clip"}]]));
      return {cards:result.cards, payload:result.binary, clips:result.audioCount};
    });
    const sound = "\x020;", picture = "\x014;Dog";
    assert.deepEqual(mixed, {
      cards: [[sound,sound+picture],[sound+picture,sound]],
      payload:"clippic", clips:1
    });
    console.log("Speaker capability, WAV conversion, audio-only and mixed media passed");
    await page.setInputFiles("#file", {
      name: "bad.apkg",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("bad"),
    });
    await page.waitForFunction(() => !document.querySelector("#file").disabled);
    assert.ok(await page.textContent("#loading"));
    assert.equal(await page.isEnabled("#send"), false);
    console.log("Invalid file cleared prior selection");
    state.repple = {
      connected: true, auto: true, message: "Choose a deck.", selected: ["b"],
      decks: [{ id: "a", name: "Spanish" }, { id: "b", name: "French <Basics>", path:"French <Basics>",count:14 }],
    };
    await page.goto("data:text/html;charset=utf-8," +
      encodeURIComponent(html.replace("__STATE__", encodeURIComponent(JSON.stringify(state)))));
    await page.evaluate(() => { window.closeWith = data => { window.sent = data; }; });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({width: 320, height: 740});
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({width, height:740});
      const gap = await page.evaluate(() => el("space").getBoundingClientRect().top -
        el("rpLoad").getBoundingClientRect().bottom);
      assert(gap >= 14, "Sync and storage overlap at width " + width);
    }
    await page.setViewportSize({width:320, height:740});
    assert.equal(await page.isVisible("#rpBadge"), true);
    assert.equal(await page.isVisible("#rpKey"), false);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(await page.locator(".panel h2").allTextContents(),
      ["Decks", "Practice", "Import a deck", "Repple account"]);
    assert(await page.isVisible("#localImport"));
    assert(await page.isVisible("#file"));
    assert.equal(await page.locator("#rpDeck").count(),0);
    assert.equal(await page.locator("#library article").filter({hasText:"French <Basics>"}).count(),1);
    await page.click("#rpLoad");
    assert(await page.isVisible("#rpConsent"));
    await page.click("#rpCancel");
    assert.equal(await page.evaluate(()=>window.sent),undefined);
    await page.click("#rpLoad");
    await page.click("#rpApprove");
    assert.deepEqual(await page.evaluate(()=>window.sent),{repple:{action:"sync",confirm:true}});
    await page.evaluate(()=>{
      window.sent=undefined;rp.unified=true;
      rp.bindings=[{deck:"b",token:-7,remaining:3}];
      lib.decks.push({name:"Repple · French",token:-7,count:4});
      showRepple();renderLibrary();
    });
    assert.equal(await page.locator("#library article").filter({hasText:"French <Basics>"}).count(),1);
    assert.match(await page.innerText("#library"),/3 on watch/);
    await page.evaluate(()=>{
      lib.decks.push({name:"Photo deck",token:42,count:8,mediaSize:1200},{name:"Text deck",token:43,count:3});
      renderLibrary();
    });
    const photoRow=page.locator("#library article").filter({hasText:"Photo deck"});
    assert(await photoRow.getByRole("img",{name:"Watch only"}).isVisible());
    assert.doesNotMatch(await photoRow.innerText(),/Watch only/);
    assert.match(await page.locator("#library article").filter({hasText:"Text deck"}).innerText(),/Pending sync/);
    assert.equal(await page.locator("#library article").filter({hasText:"French <Basics>"}).locator("svg").count(),0);
    await page.evaluate(()=>{lib.decks.splice(-2);renderLibrary();});
    assert(!((await page.innerText("#library")).includes("Repple · French")));
    const removeFrench=page.locator("#library article").filter({hasText:"French <Basics>"}).getByText("Delete");
    await removeFrench.click();
    assert.match(await page.innerText("#rpWarning"),/French <Basics>.*14 cards/);
    await page.click("#rpKeep");
    assert.equal(await page.evaluate(()=>window.sent),undefined);
    await removeFrench.click();
    await page.click("#rpDelete");
    assert.deepEqual(await page.evaluate(()=>window.sent),{repple:{
      action:"delete",deck:"b",path:"French <Basics>",count:14,confirm:true
    }});
    await page.click("#rpLoad");
    assert.deepEqual(await page.evaluate(()=>window.sent),{repple:{action:"sync"}});
    await page.evaluate(()=>{
      rp.decks[0].role="follower";rp.decks[0].protectedReason="Only the deck owner can delete this deck.";
      showRepple();renderLibrary();
    });
    const followed=page.locator("#library article").filter({hasText:"Spanish"});
    assert.match(await followed.innerText(),/Following/);
    assert.equal(await followed.getByText("Delete").count(),0);
    await followed.getByText("Hide from watch").click();
    assert.deepEqual(await page.evaluate(()=>window.sent),{repple:{action:"visibility",deck:"a",hide:true}});
    await page.evaluate(()=>{rp.excluded=["a"];renderLibrary();});
    await followed.getByText("Show on watch").click();
    assert.deepEqual(await page.evaluate(()=>window.sent),{repple:{action:"visibility",deck:"a",hide:false}});
    console.log("Unified deck list, sync consent, followed decks and scoped deletion passed");
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
