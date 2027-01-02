function setupAccount() {
  function randomHex(n) {
    return Array.from(crypto.getRandomValues(new Uint8Array(n)), function (x) {
      return ("0" + x.toString(16)).slice(-2);
    }).join("");
  }
  el("rpSignIn").hidden = !live;
  el("rpUpgrade").onclick = el("rpSignIn").onclick = async function () {
    this.disabled = true;
    try {
      var verifier = randomHex(32),
        state = "s" + randomHex(24);
      var challenge = btoa(
        String.fromCharCode.apply(null, sha256.array(verifier))
      )
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      var login = await Pebble.sendMessage("pkjs", {
        type: "login",
        verifier,
        state,
        challenge
      });
      if (
        !login ||
        !login.url ||
        !login.url.startsWith("https://repple.sh/api/oauth/authorize?")
      )
        throw Error();
      el("rpFeedback").textContent = "";
      el("rpCode").value = "";
      el("rpReturn").hidden = false;
      el("rpLink").value = login.url;
      var opened = false;
      try {
        if (typeof Pebble.openUrl === "function")
          opened = await Pebble.openUrl(login.url);
      } catch (ignore) {}
      el("rpLinkBox").hidden = !!opened;
      this.disabled = false;
    } catch (e) {
      el(rp.connected ? "rpLoginResult" : "rpSetupStatus").textContent =
        "Couldn’t start sign-in. Try again or use an API key.";
      this.disabled = false;
    }
  };
  el("rpLink").onclick = function () {
    this.select();
  };
  el("rpFinish").onclick = async function () {
    var value = el("rpCode").value.trim(),
      feedback = el("rpFeedback");
    if (!/^s[a-f0-9]{48}\..+$/.test(value)) {
      feedback.textContent = "Paste the complete code from your browser.";
      return;
    }
    this.disabled = true;
    feedback.textContent = "Finishing sign-in…";
    try {
      var result = await Pebble.sendMessage("pkjs", {
        type: "finishLogin",
        oauth: { state: value.slice(0, 49), code: value.slice(50) }
      });
      if (!result.connected) {
        feedback.textContent = result.error || "Sign in again.";
        return;
      }
      el("rpCode").value = el("rpLink").value = "";
      el("rpReturn").hidden = true;
      feedback.textContent = "Connected to Repple.";
      exchange({ type: "status" });
    } catch (e) {
      feedback.textContent = "Check the connection and try signing in again.";
    } finally {
      this.disabled = false;
    }
  };
  var requestNumber = 0;
  el("rpTools").ontoggle = async function () {
    var ticket = ++requestNumber;
    if (!this.open || !rp.connected) return;
    var result = el("rpStatsResult");
    result.textContent = "Loading…";
    try {
      var s = await Pebble.sendMessage("pkjs", { type: "stats" });
      if (ticket !== requestNumber) return;
      result.textContent =
        s.error ||
        s.rejected ||
        s.streak +
          "-day streak · Best " +
          (s.longest || s.streak) +
          " days\nToday · " +
          s.reviewed +
          " reviews · " +
          Math.round(s.ms / 60000) +
          " min\n" +
          s.total +
          " cards" +
          (s.retention == null
            ? ""
            : " · " + Math.round(s.retention) + "% retention");
    } catch (e) {
      if (ticket === requestNumber)
        result.textContent = "Couldn’t load stats. Reopen to retry.";
    }
  };
  return function update() {
    if (!live) return;
    if (rp.loginPending) el("rpReturn").hidden = false;
    el("rpUpgrade").hidden = !rp.connected;
    el("rpUpgrade").textContent = rp.oauth
      ? "Sign in again"
      : "Switch to Repple sign-in";
    el("rpLoginResult").textContent = rp.loginError || "";
    el("rpTools").hidden = !rp.connected;
    if (!rp.connected) {
      requestNumber++;
      el("rpTools").open = false;
      el("rpStatsResult").textContent = "";
      el("rpSettings").open = false;
    }
  };
}
