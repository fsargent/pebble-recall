// Full-library copies keep their local FSRS history. Only the separate due
// list submits grades. Never delete a card, patch Anki content or send media.
module.exports = function (
  store,
  request,
  pair,
  lib,
  examples,
  report,
  finish,
  unified
) {
  var links = JSON.parse(store.getItem("rp.links") || "{}"),
    decks = [],
    changes = [],
    locals = [],
    free = lib.free,
    slots = lib.slots - lib.decks.length,
    names = Object.create(null),
    uploaded = 0,
    downloaded = 0,
    skipped = 0,
    blocked = [],
    ended = false,
    copies = JSON.parse(store.getItem("copies") || "{}");
  var firstStarter = 2147483642;
  function save() {
    store.setItem("rp.links", JSON.stringify(links));
  }
  function end(error) {
    if (ended) return;
    ended = true;
    var msg =
      uploaded +
      " uploaded · " +
      downloaded +
      " queued for watch · " +
      skipped +
      " skipped.";
    if (unified)
      msg =
        (uploaded ? uploaded + " uploaded. " : "") +
        (skipped ? skipped + " kept on watch. " : "");
    if (blocked.length) msg += " " + blocked.join(" ") + " ";
    finish(
      error ? error + " Run sync again to resume." : msg,
      error ? null : changes,
      decks
    );
  }
  function call(path, body, callback, reconcile) {
    request(path, body, function (err, data, transient) {
      if (err && transient === "uncertain" && reconcile) return reconcile(err);
      if (err) return end(err);
      try {
        callback(data);
      } catch (e) {
        end("Couldn’t read the response or save progress on this phone.");
      }
    });
  }
  function content(d) {
    if (d.token >= firstStarter)
      return { cards: require("./starter-text.json")[2147483647 - d.token] };
    return JSON.parse(store.getItem("content." + d.token) || "null");
  }
  lib.decks.forEach(function (d) {
    names[d.name] = true;
    if (d.token <= 0 || (!examples && d.token >= firstStarter)) return;
    if (unified) {
      // Flags depend on bundled images. The guide explains Recall itself.
      if (d.token === firstStarter || d.token === firstStarter + 1) return;
      var copy = copies[d.token];
      if (
        !copy ||
        copy.install !== lib.install ||
        copy.revision !== d.revision ||
        copy.count !== d.count ||
        !store.getItem("reviews." + d.token)
      ) {
        blocked.push("Waiting for the phone backup of " + d.name + ".");
        return;
      }
    }
    var c = content(d);
    if (!c || !c.cards || c.cards.length !== d.count) {
      blocked.push("Finish the phone backup for " + d.name + ".");
      return;
    }
    if (unified && (c.mediaSize || c.media || !c.cards.every(eligible))) {
      blocked.push(
        d.name +
          " stays on the watch because it includes unsupported cards or media."
      );
      return;
    }
    locals.push({ d: d, content: c });
  });
  function title(name) {
    var root =
      (name || "Repple").replace(/[\x00-\x1f]/g, " ").trim() || "Repple";
    while (
      /[\uD800-\uDBFF]$/.test(root) ||
      unescape(encodeURIComponent(root)).length > 52
    )
      root = root.slice(0, -1);
    var n = 1,
      s = root;
    while (names[s]) s = root + " (" + ++n + ")";
    names[s] = true;
    return s;
  }
  function eligible(c) {
    return c && c[0] && c[1] && !/[\x00-\x08]/.test(c.join(""));
  }
  function list(d, page, rows, done) {
    report("Reading " + d.name + " · page " + page);
    call(
      "decks/" + encodeURIComponent(d.id) + "/cards?limit=100&page=" + page,
      null,
      function (data) {
        if (
          !Array.isArray(data.flashcards) ||
          !isFinite(data.totalPages) ||
          +data.currentPage !== page
        )
          return end("Unexpected Repple page.");
        data.flashcards.forEach(function (r) {
          if (r.deck_id !== d.id) return;
          var p = pair(r);
          if (p) rows.push({ id: r.id, p: p });
          else skipped++;
        });
        if (page < data.totalPages) return list(d, page + 1, rows, done);
        done(rows);
      }
    );
  }
  function install(remote, local, rows, ids) {
    var d = local && local.d,
      original = local ? local.content.cards : [],
      cards = original.slice(),
      changed = 0;
    var at = Object.create(null);
    ids.forEach(function (id, i) {
      if (id) at[id] = i;
    });
    rows.forEach(function (row) {
      var i = at[row.id];
      if (i === undefined) {
        i = cards.length;
        at[row.id] = i;
        ids[i] = row.id;
      }
      if (JSON.stringify(cards[i]) !== JSON.stringify(row.p)) {
        cards[i] = row.p;
        changed++;
      }
    });
    if (!changed) return;
    if (d && d.token >= firstStarter) {
      skipped += changed;
      return;
    }
    var size =
      80 +
      cards.reduce(function (n, c) {
        return n + 9 + unescape(encodeURIComponent(c.join(""))).length;
      }, 0) +
      (local ? local.content.mediaSize || 0 : 0);
    if (cards.length > 20000 || size > free || (!d && slots <= 0)) {
      blocked.push(
        remote.name +
          " needs " +
          (cards.length > 20000
            ? "a smaller deck"
            : !d && slots <= 0
              ? "a free deck slot"
              : Math.ceil(size / 1024) + " KB free") +
          "."
      );
      skipped += changed;
      return;
    }
    var item = {
      token: 1 + Math.floor(Math.random() * 2147483640),
      block: true,
      name: d ? d.name : title(remote.name),
      cards: cards,
      mirror: { id: remote.id, ids: ids }
    };
    if (d) {
      if (typeof d.revision !== "number") {
        skipped += changed;
        return;
      }
      item.replace = d.token;
      item.revision = d.revision;
      item.media = local.content.media;
      item.mediaSize = local.content.mediaSize;
    } else slots--;
    changes.push(item);
    free += (d ? d.size : 0) - size;
    downloaded += changed;
  }
  function syncDeck(remote, local, rows, done) {
    if (!local) {
      install(remote, null, rows, []);
      return done();
    }
    var token = local.d.token,
      cards = local.content.cards;
    var link = links[token] || { id: remote.id, ids: [] },
      known = Object.create(null),
      matches = Object.create(null);
    links[token] = link;
    link.ids.forEach(function (id) {
      if (id) known[id] = true;
    });
    rows.forEach(function (row) {
      if (known[row.id]) return;
      var k = JSON.stringify(row.p);
      (matches[k] || (matches[k] = [])).push(row.id);
    });
    var pending = [];
    cards.forEach(function (c, i) {
      if (link.ids[i]) return;
      if (!eligible(c)) {
        skipped++;
        return;
      }
      var same = matches[JSON.stringify(c)];
      if (same && same.length) link.ids[i] = same.pop();
      else pending.push(i);
    });
    save();
    function upload(n) {
      if (n === pending.length) {
        if (unified) {
          // Only retire the watch copy once every card exists remotely.
          // The phone retains the original content and local FSRS state.
          if (
            cards.every(function (_, i) {
              return !!link.ids[i];
            })
          )
            changes.push({
              action: "remove",
              archive: true,
              token: token,
              revision: local.d.revision
            });
        } else install(remote, local, rows, link.ids.slice());
        return done();
      }
      var i = pending[n],
        c = cards[i];
      report(
        "Uploading " +
          local.d.name +
          " · " +
          (cards.length - pending.length + n + 1) +
          " of " +
          cards.length
      );
      function confirmed(row) {
        if (!row.id || row.deck_id !== remote.id)
          return end("Card upload was not confirmed.");
        link.ids[i] = row.id;
        save();
        if (unified && typeof remote.count === "number") remote.count++;
        uploaded++;
        upload(n + 1);
      }
      call(
        "cards",
        { deck_id: remote.id, field_values: { Front: c[0], Back: c[1] } },
        confirmed,
        function (error) {
          // The phone lost the response. Look for the exact new card before
          // continuing, ignoring duplicates that existed before this request.
          var existing = Object.create(null);
          rows.forEach(function (r) {
            existing[r.id] = true;
          });
          link.ids.forEach(function (id) {
            if (id) existing[id] = true;
          });
          list(remote, 1, [], function (current) {
            var matches = current.filter(function (r) {
              return !existing[r.id] && r.p[0] === c[0] && r.p[1] === c[1];
            });
            if (matches.length !== 1) return end(error);
            confirmed({ id: matches[0].id, deck_id: remote.id });
          });
        }
      );
    }
    upload(0);
  }
  function start(data) {
    if (!Array.isArray(data.decks)) return end("Couldn’t read Repple decks.");
    decks = data.decks.map(require("./deck-info"));
    var remaining = locals.slice(),
      queue = decks.slice();
    function next() {
      if (!queue.length) return create();
      var d = queue.shift(),
        local = remaining.filter(function (l) {
          return links[l.d.token] && links[l.d.token].id === d.id;
        })[0];
      if (local) remaining.splice(remaining.indexOf(local), 1);
      if (
        !local &&
        lib.decks.some(function (x) {
          return links[x.token] && links[x.token].id === d.id;
        })
      )
        return next();
      if (
        unified &&
        !local &&
        !remaining.some(function (l) {
          return !links[l.d.token] && l.d.name === d.name;
        })
      )
        return next();
      list(d, 1, [], function (rows) {
        // Relink identical copies without adding to an unrelated same-name deck.
        if (!local && rows.length) {
          var keys = rows
            .map(function (r) {
              return JSON.stringify(r.p);
            })
            .sort();
          local = remaining.filter(function (l) {
            return (
              !links[l.d.token] &&
              l.d.name === d.name &&
              JSON.stringify(
                l.content.cards
                  .map(function (p) {
                    return JSON.stringify(p);
                  })
                  .sort()
              ) === JSON.stringify(keys)
            );
          })[0];
          if (local) remaining.splice(remaining.indexOf(local), 1);
        }
        if (unified && !local) return next();
        var present = Object.create(null);
        if (unified)
          rows.forEach(function (row) {
            present[row.id] = true;
          });
        if (
          unified &&
          links[local.d.token] &&
          links[local.d.token].ids.some(function (id) {
            return id && !present[id];
          })
        ) {
          blocked.push(
            "Check missing cards in " + d.name + ". Watch copy kept."
          );
          return next();
        }
        syncDeck(d, local, rows, next);
      });
    }
    function create() {
      if (!remaining.length) return end();
      var local = remaining.shift(),
        d = local.d;
      if (links[d.token]) {
        blocked.push("Missing linked deck " + d.name + ".");
        return create();
      }
      if (!local.content.cards.some(eligible)) {
        skipped += d.count;
        return create();
      }
      var name = d.name.replace(/::/g, " – "),
        base = name,
        n = 1;
      while (
        decks.some(function (x) {
          return x.name === name;
        })
      )
        name = base + " (Recall " + ++n + ")";
      report("Creating " + name + "…");
      call("decks", { name: name }, function (remote) {
        if (!remote.id) return end("Deck creation was not confirmed.");
        if (unified) {
          remote = require("./deck-info")(remote, 0, []);
          remote.count = 0;
        }
        decks.push(unified ? remote : { name: remote.name, id: remote.id });
        syncDeck(remote, local, [], create);
      });
    }
    next();
  }
  call("decks", null, start);
};
