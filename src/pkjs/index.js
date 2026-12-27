var migrationFailed = false;

var page = require("./page.json");
var pending, timer, attempts, listing, opening, fallback;
function openSettings() {
  if (!opening) return;
  opening = false;
  clearTimeout(fallback);
  var info = JSON.parse(localStorage.getItem("library") || "null");
  var state = {
    error: localStorage.getItem("error"),
    library: info,
    stale: !!listing,
    busy: !!pending
  };
  // The embedded page treats imported titles as data, never as HTML.
  var safe = encodeURIComponent(JSON.stringify(state)).replace(/'/g, "%27");
  Pebble.openURL(
    "data:text/html;charset=utf-8," +
      encodeURIComponent(page.html.replace("__STATE__", safe))
  );
}
var retryQuery, cursorNow;
function query(cursor, retry) {
  clearTimeout(retryQuery);
  if (!cursor && !retry) listing = [];
  cursorNow = cursor;
  // Timeout measures inactivity, not total time to read up to 16 decks.
  if (opening && !retry) {
    clearTimeout(fallback);
    fallback = setTimeout(openSettings, 4500);
  }
  retryQuery = null;
  if (!retry || retry < 3) {
    retryQuery = setTimeout(function () {
      retryQuery = null;
      if (listing && !pending && cursorNow === cursor)
        query(cursor, (retry || 0) + 1);
    }, 1000);
  }
  Pebble.sendAppMessage({ Index: -1, Token: cursor });
}
// 1024 base64 symbols decode to three 256-byte watch storage segments.
function mediaChunk(encoded, offset) {
  var alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var start = (offset / 3) * 4,
    raw = [],
    bits = 0,
    value = 0;
  for (var i = start; i < Math.min(start + 1024, encoded.length); i++) {
    var x = alphabet.indexOf(encoded[i]);
    if (x < 0) break;
    value = (value << 6) | x;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      raw.push((value >> bits) & 255);
    }
  }
  return raw;
}
function send(index) {
  clearTimeout(timer);
  if (!pending || (index === 0 && ++attempts > 3)) return;
  var msg = { Token: pending.token };
  if (pending.action === "restore") {
    msg.Index = -5;
  } else if (pending.action === "remove") {
    msg.Index = -3;
  } else if (pending.action === "practice") {
    msg.Index = -4;
    msg.Session = pending.session;
    if (typeof pending.swapRating === "boolean")
      msg.SwapRating = pending.swapRating ? 1 : 0;
    msg.Reminder = pending.reminder;
  } else if (index >= 20000 && pending.media) {
    msg.Index = index;
    msg.Block = mediaChunk(pending.media, index - 20000);
  } else if (pending.block) {
    msg.Index = index;
    msg.Count = pending.cards.length;
    if (!index) {
      msg.Title = pending.name;
      msg.Media = pending.mediaSize || 0;
    }
    var bytes = [];
    for (var j = index; j < Math.min(index + 16, msg.Count); j++) {
      var raw = unescape(
        encodeURIComponent(pending.cards[j].join("\0") + "\0")
      );
      if (bytes.length + 7 + raw.length > 1000) break;
      bytes = bytes.concat(
        (pending.grades && pending.grades[j]) || [0, 0, 0, 0, 0, 0, 0]
      );
      for (var k = 0; k < raw.length; k++) bytes.push(raw.charCodeAt(k));
    }
    msg.Block = bytes;
  } else {
    var pair = pending.cards[index];
    if (!pair) return;
    msg.Index = index;
    msg.Title = pending.name;
    msg.Count = pending.cards.length;

    msg.Front = pair[0];
    msg.Back = pair[1];
  }
  timer = setTimeout(function () {
    send(0);
  }, 5000);
  Pebble.sendAppMessage(msg);
}
function resume() {
  pending = JSON.parse(localStorage.getItem("pending") || "null");
  attempts = 0;
  if (pending) send(0);
  else query(0);
}
Pebble.addEventListener("ready", resume);
Pebble.addEventListener("showConfiguration", function () {
  opening = true;
  fallback = setTimeout(openSettings, 4500);
  if (!pending) {
    // Reuse the startup request. Two concurrent walks can lose outbox messages.
    if (!listing || !retryQuery) query(0);
  } else {
    attempts = 0;
    send(0);
  }
});
Pebble.addEventListener("webviewclosed", function (e) {
  if (!e || !e.response || e.response === "CANCELLED" || pending) return;
  var data;
  try {
    data = JSON.parse(decodeURIComponent(e.response));
  } catch (err) {
    return;
  }
  if (!data) return;
  var changes = data.changes || [data];
  if (!Array.isArray(changes) || !changes.length) return;
  for (var i = 0; i < changes.length; i++) {
    var item = changes[i];
    if (item.action === "remove" || item.action === "restore") {
      if (!item.token) return;
    } else {
      if (
        item.action !== "practice" &&
        (!item.cards || !item.cards.length || item.cards.length > 20000)
      )
        return;
      item.token = 1 + Math.floor(Math.random() * 2147483641);
    }
  }
  data = changes.shift();
  data.remaining = changes;
  try {
    localStorage.removeItem("error");
    localStorage.setItem("pending", JSON.stringify(data));
  } catch (err) {
    localStorage.setItem("error", "Phone storage full. Choose a smaller deck.");
    return;
  }
  resume();
});
Pebble.addEventListener("appmessage", function (e) {
  var p = e.payload;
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
          token: p.Token
        });
      }
      query(p.Index);
    } else {
      localStorage.setItem(
        "library",
        JSON.stringify({
          decks: listing,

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
      openSettings();
    }
    return;
  }
  if (!pending || p.Token !== pending.token || typeof p.Ack !== "number")
    return;
  clearTimeout(timer);
  if (p.Ack < 0) {
    if (p.Ack === -1) {
      if (pending.action === "remove" || pending.upgrade)
        localStorage.removeItem("course." + pending.token);
      localStorage.removeItem("error");
      if (pending.remaining && pending.remaining.length) {
        var next = pending.remaining.shift();
        next.remaining = pending.remaining;
        localStorage.setItem("pending", JSON.stringify(next));
        resume();
        return;
      }
    } else {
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
    pending = null;
    query(0);
  } else {
    send(p.Ack);
  }
});
