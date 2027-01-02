// Watch storage is authoritative. Only a completed snapshot is restorable.
// The phone keeps immutable content separate from frequently changed grades.
module.exports = function (store, send, later, cancel, onCommit) {
  var index = JSON.parse(store.getItem("copies") || "{}"),
    queue = [],
    job,
    retry,
    info;
  var fresh = {};
  var flags = 2147483642,
    TEXT = 10000,
    MEDIA = 100000;
  function get(k) {
    return JSON.parse(store.getItem(k) || "null");
  }
  function put(k, v) {
    store.setItem(k, JSON.stringify(v));
  }
  function stop() {
    cancel(retry);
    job = null;
    queue = [];
    info = null;
  }
  function failure() {
    stop();
    try {
      store.setItem(
        "backupError",
        "Phone backup paused. Check free space on your phone and reopen Recall."
      );
    } catch (ignore) {}
  }
  function forget(t) {
    delete fresh[t];
    delete index[t];
    store.removeItem("content." + t);
    store.removeItem("partial." + t);
    store.removeItem("scan." + t);
    store.removeItem("reviews." + t);
    put("copies", index);
  }
  function remember(item) {
    if (item.action || !item.block || !item.cards) return;
    try {
      put("content." + item.token, {
        cards: item.cards,
        media: item.media,
        mediaSize: item.mediaSize
      });
      if (!item.grades && !item.upgrade) fresh[item.token] = true;
    } catch (err) {
      failure();
    }
  }
  function ask(cursor, attempt) {
    cancel(retry);
    job.cursor = cursor;
    var current = job;
    retry = later(function () {
      if (job !== current || job.cursor !== cursor) return;
      if (attempt >= 3) {
        stop();
        return;
      }
      ask(cursor, attempt + 1);
    }, 3500);
    var request = { Index: -6, Token: job.d.token, State: cursor };
    if (info.payload >= 1536 && !job.single && !attempt) request.Size = 1024;
    send(request);
  }
  function next() {
    if (job || !queue.length) return;
    var d = queue.shift(),
      t = d.token,
      old = index[t];
    if (old && old.install === info.install && old.revision === d.revision)
      return next();
    // Preserve progress from a previous installation until the user merges it.
    if (
      old &&
      old.install !== info.install &&
      (t < flags || Object.keys(get("reviews." + t) || {}).length)
    )
      return next();
    // The phone just supplied every card and the watch confirms revision
    // zero. A missed review notification changes that revision on reconnect.
    if (fresh[t] && !old && d.revision === 0) {
      delete fresh[t];
      try {
        commit(d, {});
      } catch (err) {
        failure();
        return;
      }
      return next();
    }
    var single = old && old.revision + 1 === d.revision && d.page >= 0;
    job = {
      d: d,
      pages: single ? get("reviews." + t) || {} : {},
      single: single
    };
    if (t < flags && !old && !store.getItem("content." + t)) {
      job.part = get("partial." + t) || {
        steps: 0,
        cursor: TEXT,
        cards: [],
        text: "",
        media: "",
        tail: [],
        mediaSize: 0
      };
      ask(job.part.cursor, 0);
    } else {
      var scan = get("scan." + t);
      if (
        !single &&
        scan &&
        scan.install === info.install &&
        scan.rev === d.revision
      ) {
        job.pages = scan.pages;
        job.rev = scan.rev;
        ask(scan.cursor, 0);
      } else ask(single ? d.page : 0, 0);
    }
  }
  function enqueue(d) {
    if (typeof d.revision !== "number") return;
    if (queue.indexOf(d) < 0 && (!job || job.d !== d)) queue.push(d);
  }
  function start(lib) {
    stop();
    info = lib;
    if (!lib.install) return;
    lib.decks.forEach(enqueue);
    next();
  }
  function summary(lib) {
    if (!lib || !lib.install) return null;
    var list = [],
      saved = 0,
      unsupported = 0;
    lib.decks.forEach(function (d) {
      var old = index[d.token];
      if (typeof d.revision !== "number") unsupported++;
      else if (
        old &&
        old.install === lib.install &&
        old.revision === d.revision
      )
        saved++;
    });
    Object.keys(index).forEach(function (k) {
      var old = index[k],
        same = lib.decks.some(function (d) {
          return d.token === old.token;
        });
      if (old.token > 0 && (!same || old.install !== lib.install)) list.push(old);
    });
    return {
      saved: saved,
      unsupported: unsupported,
      list: list,
      error: store.getItem("backupError")
    };
  }
  function append(part, bytes, cursor, nextCursor) {
    if (cursor < MEDIA) {
      part.text += String.fromCharCode.apply(null, bytes);
      if (nextCursor === MEDIA || (nextCursor - TEXT) % 16 === 0) {
        var fields = decodeURIComponent(escape(part.text)).split("\0");
        if (fields.pop() !== "" || fields.length % 2)
          throw Error("Invalid text");
        for (var i = 0; i < fields.length; i += 2)
          part.cards.push([fields[i], fields[i + 1]]);
        part.text = "";
      }
    } else {
      part.mediaSize += bytes.length;
      bytes = part.tail.concat(bytes);
      var abc =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
      var end =
        nextCursor < 0 ? bytes.length : bytes.length - (bytes.length % 3);
      for (var j = 0; j < end; j += 3) {
        var x = (bytes[j] << 16) | (bytes[j + 1] << 8) | bytes[j + 2];
        part.media +=
          abc[x >> 18] +
          abc[(x >> 12) & 63] +
          (j + 1 < end ? abc[(x >> 6) & 63] : "=") +
          (j + 2 < end ? abc[x & 63] : "=");
      }
      part.tail = bytes.slice(end);
    }
    part.cursor = nextCursor;
  }
  function message(p) {
    if (p.Index === -8) {
      if (info && info.install)
        info.decks.forEach(function (d) {
          if (d.token !== p.Token || d.revision >= p.Revision) return;
          d.revision = p.Revision;
          d.page = p.State;
          enqueue(d);
        });
      next();
      return;
    }
    if (!job || p.Token !== job.d.token || p.State !== job.cursor) return;
    cancel(retry);
    var d = job.d,
      t = d.token,
      bytes = Array.prototype.slice.call(p.Block || []),
      n = p.Ack;
    try {
      if (job.part) {
        append(job.part, bytes, p.State, n);
        if (n >= 0) {
          if (!(++job.part.steps % 32)) put("partial." + t, job.part);
          ask(n, 0);
          return;
        }
        if (job.part.cards.length !== d.count) throw Error("Incomplete deck");
        store.removeItem("partial." + t);
        put("content." + t, job.part);
        job.part = null;
        ask(0, 0);
        return;
      }
      // A review during a full scan invalidates the pages already read.
      if (job.rev === undefined) job.rev = p.Revision;
      if (
        job.rev !== p.Revision ||
        p.Revision < d.revision ||
        (job.single && p.Revision !== index[t].revision + 1)
      ) {
        store.removeItem("scan." + t);
        job = null;
        d.revision = Math.max(d.revision, p.Revision);
        d.page = -1;
        enqueue(d);
        next();
        return;
      }
      var end = n < 0 ? Math.ceil(d.count / 16) : n,
        offset = 0;
      if (end <= p.State || end - p.State > 8)
        throw Error("Invalid progress range");
      for (var i = p.State; i < end; i++) {
        var length = 2 + 7 * Math.min(16, d.count - i * 16);
        var page = bytes.slice(offset, offset + length);
        if (page.length !== length) throw Error("Incomplete progress");
        if (
          page.some(function (x) {
            return x !== 0;
          })
        )
          job.pages[i] = page;
        else delete job.pages[i];
        offset += length;
      }
      if (offset !== bytes.length) throw Error("Extra progress");
      if (n >= 0 && !job.single) {
        if (n % 32 === 0)
          put("scan." + t, {
            cursor: n,
            rev: job.rev,
            install: info.install,
            pages: job.pages
          });
        ask(n, 0);
        return;
      }
      store.removeItem("scan." + t);
      d.revision = p.Revision;
      commit(d, job.pages);
      job = null;
      next();
    } catch (err) {
      failure();
    }
  }
  function commit(d, pages) {
    var t = d.token;
    put("reviews." + t, pages);
    var entry = {
      token: t,
      name: d.name,
      count: d.count,
      size: d.size,
      install: info.install,
      revision: d.revision,
      updated: Date.now(),
      color: info.color,
      media: !!(!index[t]
        ? t < flags && get("content." + t).mediaSize
        : index[t].media)
    };
    var previous = index[t];
    index[t] = entry;
    try {
      put("copies", index);
    } catch (err) {
      if (previous) index[t] = previous;
      else delete index[t];
      throw err;
    }
    store.removeItem("backupError");
    if (t < 0 && onCommit) onCommit();
  }
  function recover(t, lib) {
    var old = index[t];
    if (!old || !lib || !lib.install || (old.media && old.color !== lib.color))
      return null;
    var exists = lib.decks.some(function (d) {
      return d.token === t;
    });
    if (exists && old.install === lib.install) return null;
    if (
      lib.decks.some(function (d) {
        return d.token === t && d.count !== old.count;
      })
    )
      return null;
    var pages = get("reviews." + t);
    if (!pages) return null;
    var steps = [];
    if (!exists) {
      if (t >= flags) steps.push({ action: "restore", token: t });
      else {
        var content = get("content." + t);
        if (!content || content.cards.length !== old.count) return null;
        steps.push({ action: "reload", token: t });
      }
    }
    steps.push({ action: "progress", token: t, exists: exists });
    return steps;
  }
  function prepare(item) {
    var t = item.token,
      pages = get("reviews." + t),
      old = index[t];
    if (!old || !pages) throw Error("Missing backup");
    if (item.action === "reload") {
      var deck = get("content." + t);
      item.name = old.name;
      item.block = true;
      item.cards = deck.cards;
      item.media = deck.media;
      item.mediaSize = deck.mediaSize;
      item.grades = [];
      Object.keys(pages).forEach(function (k) {
        for (var j = 2; j < pages[k].length; j += 7)
          item.grades[k * 16 + (j - 2) / 7] = pages[k].slice(j, j + 7);
      });
    } else {
      item.pages = pages;
      item.keys = Object.keys(pages).filter(function (k) {
        return t >= flags || item.exists || pages[k][0] || pages[k][1];
      });
    }
  }
  function restored(t) {
    index[t].install = get("library").install;
    index[t].revision = -1;
    put("copies", index);
  }
  return {
    start: start,
    stop: stop,
    summary: summary,
    message: message,
    forget: forget,
    remember: remember,
    recover: recover,
    prepare: prepare,
    restored: restored
  };
};
