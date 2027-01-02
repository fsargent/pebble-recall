var repple = require("./repple")(localStorage, function () {
  return new XMLHttpRequest();
});
var backup = require("./backup")(
  localStorage,
  function (msg) {
    Pebble.sendAppMessage(msg);
  },
  setTimeout,
  clearTimeout,
  repple.flush
);
var migrationFailed = false;

var page = require("./page.json");
var pending, timer, attempts, listing, opening, fallback;
var transferIndex = 0,
  stalled = false;
var limit = 0,
  started,
  packets,
  confirmed;
function openSettings() {
  if (!opening) return;
  opening = false;
  clearTimeout(fallback);
  if (live) return;
  var state = snapshot();
  var safe = encodeURIComponent(JSON.stringify(state)).replace(/'/g, "%27");
  Pebble.openURL(
    "data:text/html;charset=utf-8," +
      encodeURIComponent(page.html.replace("__STATE__", safe))
  );
}
function snapshot() {
  var info = JSON.parse(localStorage.getItem("library") || "null");
  if (info) {
    var copies = JSON.parse(localStorage.getItem("copies") || "{}");
    info.decks.forEach(function (d) {
      d.media = !!(copies[d.token] && copies[d.token].media);
    });
  }
  return {
    error: localStorage.getItem("error"),
    library: info,
    repple: repple.status(info),
    backup: backup.summary(info),
    stale: !!listing,
    refreshFailed: !!listing && refreshFailed,
    busy: !!pending,
    transfer: pending && {
      token: pending.token,
      name: pending.name || "",
      count: pending.cards ? pending.cards.length : 0,
      index: pending.block ? confirmed : transferIndex,
      mediaSize: pending.mediaSize || 0,
      stalled: stalled,
      queued: (pending.remaining || []).length
    }
  };
}
var retryQuery,
  cursorNow,
  refreshFailed = false;
function query(cursor, retry) {
  clearTimeout(retryQuery);
  if (!cursor && !retry) {
    backup.stop();
    listing = [];
  }
  refreshFailed = false;
  cursorNow = cursor;
  // Timeout measures inactivity, not total time to read up to 16 decks.
  if (opening && !retry) {
    clearTimeout(fallback);
    fallback = setTimeout(openSettings, 4500);
  }
  // Give the final request the same response window as the earlier ones.
  retryQuery = setTimeout(function () {
    retryQuery = null;
    if (!listing || pending || cursorNow !== cursor) return;
    if (retry >= 3) refreshFailed = true;
    else query(cursor, (retry || 0) + 1);
  }, 1000);
  Pebble.sendAppMessage({ Index: -1, Token: cursor });
}
var packet = require("./packet");
var compression;
function send(index) {
  clearTimeout(timer);
  if (!pending) return;
  if (index === 0 && ++attempts > 3) {
    stalled = true;
    return;
  }
  stalled = false;
  transferIndex = index;
  // A smaller first packet doubles as a probe for the watch's cursor.
  // Keep the larger size if the original packet was already saved.
  var probing = attempts > 1 && index === 0;
  var batch = probing ? 0 : limit;
  var msg = { Token: pending.token };
  if (!index && pending.background) msg.Now = 1;
  if (!index && pending.replace) {
    msg.Total = pending.replace;
    msg.Revision = pending.revision;
  }
  if (pending.action === "progress") {
    if (pending.position >= pending.keys.length) {
      complete({ Ack: -1 });
      return;
    }
    var page = pending.keys[pending.position];
    msg.Index = -7;
    msg.State = +page;
    msg.Hidden = pending.pages[page];
  } else if (pending.action === "restore") {
    msg.Index = -5;
  } else if (pending.action === "remove") {
    msg.Index = -3;
    if (pending.keepSelection) msg.Count = 0;
    if (pending.revision !== undefined) msg.Revision = pending.revision;
  } else if (pending.action === "practice") {
    msg.Index = -4;
    msg.Session = pending.session;
    if (typeof pending.swapRating === "boolean")
      msg.SwapRating = pending.swapRating ? 1 : 0;
    msg.Reminder = pending.reminder;
  } else if (pending.block || (index >= 20000 && pending.media)) {
    msg.Index = index;
    if (index < 20000) {
      msg.Count = pending.cards.length;
      if (!index) {
        msg.Title = pending.name;
        msg.Media = pending.mediaSize || 0;
      }
    }
    packet(msg, pending, batch, compression);
  } else {
    var pair = pending.cards[index];
    if (!pair) return;
    msg.Index = index;
    msg.Title = pending.name;
    msg.Count = pending.cards.length;

    msg.Front = pair[0];
    msg.Back = pair[1];
  }
  timer = setTimeout(
    function () {
      send(0);
    },
    pending.block && limit && attempts === 1 ? 2500 : 5000
  );
  if (pending.block) packets++;
  Pebble.sendAppMessage(msg);
}
function resume() {
  backup.stop();
  pending = JSON.parse(localStorage.getItem("pending") || "null");
  attempts = 0;
  confirmed = 0;
  started = Date.now();
  packets = 0;
  var lib = JSON.parse(localStorage.getItem("library") || "null");
  compression = !!lib && lib.codec === 1;
  limit =
    lib && (lib.payload === 1536 || lib.payload === 3072) ? lib.payload : 0;
  if (
    pending &&
    (pending.action === "progress" || pending.action === "reload")
  ) {
    try {
      backup.prepare(pending);
      pending.position = 0;
    } catch (err) {
      complete({ Ack: -2 });
      return;
    }
  }
  if (pending) send(0);
  else query(0);
}
// A refresh is requested only at launch or on returning to the deck menu.
// Let watch progress catch up first. A new inventory invalidates old callbacks.
var refreshRequested = false,
  generation = 0;
function autoRefresh(lib, epoch, tries) {
  if (epoch !== generation || opening || pending || listing) return;
  var state = repple.status(lib);
  if (
    !state.connected ||
    (!state.unified && (!state.auto || !state.selected.length))
  )
    return;
  // A newly imported deck may still be waiting for its first backup.
  // Give the backup time to finish before starting a network pass.
  var snapshotStatus = state.unified && backup.summary(lib);
  var copying = snapshotStatus && snapshotStatus.saved < lib.decks.length;
  if (state.busy || state.waiting || (copying && tries < 20)) {
    if (tries < 60 && !state.sync)
      setTimeout(function () {
        autoRefresh(lib, epoch, tries + 1);
      }, 500);
    return;
  }
  repple.command(
    {
      action: state.unified ? "sync" : "load",
      decks: state.selected,
      background: true
    },
    lib,
    function (items) {
      if (items && epoch === generation && !opening && !pending && !listing)
        begin(items);
    }
  );
}
Pebble.addEventListener("ready", function () {
  refreshRequested = true;
  resume();
  repple.flush();
});
function showSettings() {
  generation++;
  refreshRequested = false;
  opening = true;
  fallback = setTimeout(openSettings, 4500);
  if (!pending) {
    // Reuse the startup request. Two concurrent walks can lose outbox messages.
    if (!listing || !retryQuery) query(0);
  } else {
    // Inspect the active transfer without generating another request.
    openSettings();
  }
}
var live = false;
Pebble.addEventListener("showConfiguration", function () {
  live = false;
  repple.clearMessage();
  showSettings();
});
Pebble.addEventListener("configmessage", function (e) {
  live = true;
  var m = e.data || {};
  try {
    if (m.type === "login") return e.respond(repple.beginLogin(m));
    if (m.type === "finishLogin") {
      if (
        !m.oauth ||
        typeof m.oauth.code !== "string" ||
        !/^s[a-f0-9]{48}$/.test(m.oauth.state)
      )
        return e.respond({ error: "Paste the complete sign-in code." });
      return repple.completeLogin(
        m.oauth,
        JSON.parse(localStorage.getItem("library") || "null"),
        function (result) {
          e.respond(result);
        }
      );
    }
    if (m.type === "stats")
      return repple.stats(function (result) {
        e.respond(result);
      });
    if (m.type === "open") {
      if (!m.refresh) {
        repple.clearMessage();
        if (typeof console !== "undefined")
          console.log(
            "Recall: Repple auth " +
              (localStorage.getItem("rp.oauth")
                ? "OAuth"
                : localStorage.getItem("rp.key")
                  ? "API key"
                  : "disconnected")
          );
      }
      generation++;
      refreshRequested = false;
      if (!pending && (!listing || !retryQuery)) query(0);
    } else if (m.type === "apply") {
      if (
        !m.data ||
        (pending && !m.data.transferControl) ||
        (listing && !pending) ||
        repple.running()
      )
        return e.respond({ rejected: "Wait for the current sync to finish." });
      generation++;
      applyChanges(m.data);
    }
    e.respond(snapshot());
  } catch (err) {
    e.respond({
      rejected: "Couldn’t save. Check phone storage and try again."
    });
  }
});
Pebble.addEventListener("webviewclosed", function (e) {
  if (!e || !e.response || e.response === "CANCELLED") return;
  var data;
  try {
    data = JSON.parse(decodeURIComponent(e.response));
  } catch (err) {
    return;
  }
  if (data && data.oauth) {
    live = false;
    repple.completeLogin(
      data.oauth,
      JSON.parse(localStorage.getItem("library") || "null")
    );
    return;
  }
  applyChanges(data);
});
function applyChanges(data) {
  if (!data) return;
  if (data.transferControl) {
    // A delayed page must never interrupt a new transfer or a recovered one.
    if (pending && stalled && pending.token === data.token) {
      if (data.transferControl === "retry") {
        attempts = 0;
        send(0);
      } else if (data.transferControl === "cancel") {
        clearTimeout(timer);
        localStorage.removeItem("pending");
        pending = null;
        stalled = false;
      }
    }
    showSettings();
    return;
  }
  if (pending) return;
  var changes = data.changes || [data];
  var library = JSON.parse(localStorage.getItem("library") || "null");
  if (data.repple) {
    repple.command(data.repple, library, function (items) {
      if (!items || pending) {
        if (!live) showSettings();
        return;
      }
      begin(items);
    });
    return;
  }
  var recovery = data.recover && backup.recover(data.recover, library);
  if (data.recover) {
    if (!recovery) return;
    changes = recovery;
  }
  if (!Array.isArray(changes) || !changes.length) return;
  for (var i = 0; i < changes.length; i++) {
    var item = changes[i];
    if (recovery) continue;
    if (
      item.action &&
      ["remove", "restore", "practice"].indexOf(item.action) < 0
    )
      return;
    if (item.action === "remove" || item.action === "restore") {
      if (!item.token) return;
      if (item.token < 0) {
        var rp = repple.status(library);
        if (rp.waiting || rp.tokens.indexOf(item.token) < 0)
          return showSettings();
        item.revision = library.decks.filter(function (d) {
          return d.token === item.token;
        })[0].revision;
      }
    } else {
      if (
        item.action !== "practice" &&
        (!item.cards || !item.cards.length || item.cards.length > 20000)
      )
        return;
      item.token = 1 + Math.floor(Math.random() * 2147483641);
    }
  }
  begin(changes);
}
function begin(changes) {
  var data = changes.shift();
  data.remaining = changes;
  try {
    localStorage.removeItem("error");
    localStorage.setItem("pending", JSON.stringify(data));
  } catch (err) {
    localStorage.setItem("error", "Phone storage full. Choose a smaller deck.");
    return;
  }
  resume();
}
Pebble.addEventListener("appmessage", function (e) {
  var p = e.payload;
  if (p.Index === -10) {
    if (!pending)
      repple.preview(p.Token, p.State, function (good, again) {
        if (!pending)
          Pebble.sendAppMessage({
            Index: -10,
            Token: p.Token,
            State: p.State,
            Front: good,
            Back: again
          });
      });
    return;
  }
  if (p.Index === -9) {
    if (
      !pending &&
      !listing &&
      !opening &&
      !repple.running() &&
      (localStorage.getItem("rp.key") || localStorage.getItem("rp.oauth"))
    ) {
      refreshRequested = true;
      repple.flush();
      query(0);
    }
    return;
  }
  if (p.Index === -6 || p.Index === -8) {
    if (!pending) backup.message(p);
    return;
  }
  if (!pending && listing && typeof p.Index === "number") {
    if (p.Index > 0) {
      if (p.Index <= cursorNow) return;
      if (
        !listing.some(function (d) {
          return d.token === p.Token;
        })
      ) {
        listing.push({
          name: p.Title,
          count: p.Count,
          size: p.Size,
          total: p.Total,
          revision: p.Revision,
          token: p.Token
        });
      }
      query(p.Index);
    } else {
      localStorage.setItem(
        "library",
        JSON.stringify({
          decks: listing,
          install: p.Now,
          payload: p.Size,
          codec: p.Codec,

          color: !!p.Color,
          speaker: !!p.Speaker,
          session: p.Session,
          swapRating: !!p.SwapRating,
          reminder: p.Reminder,
          free: p.Free,
          block: p.Block === 16,
          slots: p.Slots
        })
      );
      clearTimeout(retryQuery);
      var decks = listing;
      listing = null;
      // Upgrade saved 1.4 courses once, preserving both phone and watch grades.
      if (!opening && p.Block === 16 && !migrationFailed) {
        for (var i = 0; i < decks.length; i++) {
          var d = decks[i];
          if (!d.total) continue;
          var course = JSON.parse(
            localStorage.getItem("course." + d.token) || "null"
          );
          if (!course || course.cards.length !== d.total) continue;
          var size = course.cards.reduce(function (n, c) {
            return n + 9 + unescape(encodeURIComponent(c.join(""))).length;
          }, 80);
          if (size > p.Free) {
            localStorage.setItem(
              "error",
              "Not enough space for all of " + d.name + "."
            );
            continue;
          }
          course.token = d.token;
          course.name = d.name;
          course.block = true;
          course.upgrade = true;
          try {
            localStorage.setItem("pending", JSON.stringify(course));
          } catch (err) {
            continue;
          }
          resume();
          return;
        }
      }
      var lib = JSON.parse(localStorage.getItem("library"));
      backup.start(lib);
      generation++;
      if (refreshRequested && !opening) autoRefresh(lib, generation, 0);
      refreshRequested = false;
      openSettings();
    }
    return;
  }
  if (!pending || p.Token !== pending.token || typeof p.Ack !== "number")
    return;
  if (p.Ack === -4 && pending.block && compression) {
    // Watch rejected a frame and discarded staging. Retry once as plain data.
    compression = false;
    confirmed = attempts = 0;
    send(0);
    return;
  }
  if (pending.action === "progress" && p.Ack > 0) {
    if (p.Ack !== Number(pending.keys[pending.position]) + 1) return;
    pending.position++;
    attempts = 0;
    send(0);
    return;
  }
  if (pending.block && p.Ack >= 0) {
    if (p.Ack <= transferIndex) return;
    if (attempts > 1 && (p.Ack <= confirmed || (!confirmed && p.Ack <= 16)))
      limit = 0;
    if (p.Ack > confirmed) {
      confirmed = p.Ack;
      attempts = 1;
    }
  }
  complete(p);
});
function complete(p) {
  clearTimeout(timer);
  if (p.Ack < 0) {
    if (p.Ack === -1) {
      if (pending.block && typeof console !== "undefined")
        console.log(
          "Recall transfer: " +
            packets +
            " messages, " +
            (Date.now() - started) +
            " ms"
        );
      if (pending.action === "remove" || pending.upgrade)
        localStorage.removeItem("course." + pending.token);
      if (pending.action === "remove") {
        if (!pending.archive) backup.forget(pending.token);
        repple.forget(pending.token, pending.keepSelection);
      }
      if (pending.repple || pending.mirror) {
        if (pending.replace) backup.forget(pending.replace);
        repple.installed(pending);
      }
      if (pending.action === "progress") {
        try {
          backup.restored(pending.token);
        } catch (err) {
          localStorage.removeItem("pending");
          pending = null;
          query(0);
          return;
        }
      }
      if (
        !pending.action &&
        !pending.mirror &&
        !pending.repple &&
        pending.token > 0 &&
        localStorage.getItem("rp.unified") === "true"
      )
        refreshRequested = true;
      if (
        pending.action === "restore" &&
        localStorage.getItem("rp.unified") === "true"
      )
        refreshRequested = true;
      localStorage.removeItem("error");
      if (pending.remaining && pending.remaining.length) {
        var next = pending.remaining.shift();
        next.remaining = pending.remaining;
        localStorage.setItem("pending", JSON.stringify(next));
        backup.remember(pending);
        resume();
        return;
      }
    } else if (!(pending.background && p.Ack === -5)) {
      if (pending.upgrade) migrationFailed = true;
      localStorage.setItem(
        "error",
        pending.action === "remove"
          ? "Could not remove deck. Reopen Recall and retry."
          : pending.action === "practice"
            ? "Could not save practice settings. Reopen Recall and retry."
            : p.Ack === -3
              ? "Not enough space on the watch."
              : "Could not save deck."
      );
    }
    localStorage.removeItem("pending");
    if (p.Ack === -1) backup.remember(pending);
    pending = null;
    query(0);
  } else {
    send(p.Ack);
  }
}
