// One immutable due list per transfer. Negative watch tokens distinguish
// these single-use ratings from local FSRS state. Never send keys to the watch.
function pair(row) {
  var fields = row.field_values || {},
    schedules = Object.keys(row.scheduling || {});
  if (
    !row.id ||
    typeof row.id !== "string" ||
    (schedules.length &&
      (schedules.length !== 1 || schedules[0] !== "0") &&
      row.active_scheduling_key == null)
  )
    return;
  function plain(s) {
    if (
      typeof s !== "string" ||
      /<(?:img|audio|video|script|style|svg)\b|\[sound:|{{c\d+::|[\x00-\x08]/i.test(
        s
      )
    )
      return "";
    return s
      .replace(/<br\s*\/?>|<\/p>/gi, "\n")
      .replace(/<\/?[a-z][^>]*>/gi, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&")
      .trim();
  }
  // Repple renders the template, including custom fields, for the active direction.
  var rendered = typeof row.front === "string" && typeof row.back === "string";
  var a = plain(rendered ? row.front : fields.Front || fields.Question),
    b = plain(rendered ? row.back : fields.Back || fields.Answer);
  if (!rendered && String(row.active_scheduling_key) === "1")
    return a && b && unescape(encodeURIComponent(a + b)).length <= 960
      ? [b, a]
      : undefined;
  if (a && b && unescape(encodeURIComponent(a + b)).length <= 960)
    return [a, b];
  // Oversized templates may append dictionaries and pronunciation links.
  // Keep the active direction and never substitute an unrelated field.
  if (rendered && a && b) {
    var front = plain(fields.Front || fields.Question),
      back = plain(fields.Back || fields.Answer);
    if (!front || !back) return;
    if (a === back && b.indexOf(front) === 0) back = front;
    else if (a !== front || b.indexOf(back) !== 0) return;
    if (unescape(encodeURIComponent(a + back)).length <= 960)
      return [a, back];
  }
}

module.exports = function (store, makeRequest, later) {
  later = later || setTimeout;
  // A result belongs to this run. Only outstanding ratings survive a restart.
  var oauth = require("./oauth")(store, makeRequest);
  var message = "";
  store.removeItem("rp.message");
  var progress = "",
    busy = false,
    sending = false;
  function read(k, fallback) {
    return JSON.parse(store.getItem("rp." + k) || "null") || fallback;
  }
  function put(k, v) {
    store.setItem("rp." + k, JSON.stringify(v));
  }
  function key() {
    var o = oauth.read();
    return o ? o.access : store.getItem("rp.key");
  }
  function api(secret, path, event, done, quiet, candidate) {
    var method = event ? event.method || "POST" : "GET";
    var phase =
      progress ||
      (event && event.id ? "Sending rating" : "Reading Repple decks");
    var retries = 0,
      refreshed = false;
    function authorize(force) {
      if (candidate || !oauth.read()) return attempt();
      oauth.access(force, function (err, value) {
        if (err) return done(err);
        secret = value;
        attempt();
      });
    }
    function attempt() {
      var xhr,
        finished = false;
      function finish(error, data, transient, wait) {
        if (finished) return;
        finished = true;
        // A create may already have committed. Never replay it blindly.
        if (
          !quiet &&
          transient &&
          method === "GET" &&
          retries < 2 &&
          !(wait > 30000)
        ) {
          var delay = Math.max(wait || 0, retries ? 3000 : 1000);
          retries++;
          progress = phase + " · retry " + retries + " of 2";
          later(attempt, delay);
          return;
        }
        if (retries) progress = phase;
        done(
          error ? phase.replace(/…$/, "") + ". " + error : null,
          data,
          transient
        );
      }
      function interrupted() {
        finish("The connection to Repple was interrupted.", null, "uncertain");
      }
      try {
        xhr = makeRequest();
        xhr.open(method, "https://repple.sh/api/v1/" + path, true);
        xhr.timeout = 30000;
        xhr.setRequestHeader("Authorization", "Bearer " + secret);
        if (event) {
          xhr.setRequestHeader("Content-Type", "application/json");
          if (event.id) xhr.setRequestHeader("Idempotency-Key", event.id);
        }
        xhr.onerror = xhr.onabort = interrupted;
        xhr.ontimeout = function () {
          finish(
            "Repple did not respond within 30 seconds.",
            null,
            "uncertain"
          );
        };
        xhr.onload = function () {
          if (finished) return;
          var status = xhr.status;
          if (!status) return interrupted();
          if (!candidate && status === 401 && oauth.read() && !refreshed) {
            finished = true;
            refreshed = true;
            return authorize(oauth.read().access === secret);
          }
          if (status === 401 || status === 403)
            return finish(
              "Repple denied access (" +
                status +
                "). Check your key and deck permissions."
            );
          if (status < 200 || status >= 300) {
            var wait = 0;
            try {
              wait = Number(xhr.getResponseHeader("Retry-After")) * 1000;
            } catch (ignore) {}
            return finish(
              status === 429
                ? "Repple is rate limiting requests."
                : "Repple returned HTTP " + status + ".",
              null,
              status === 429 || status === 408 || status >= 500,
              wait
            );
          }
          var data;
          try {
            data = JSON.parse(xhr.responseText);
          } catch (e) {
            return finish(
              "Repple returned an unreadable response.",
              null,
              "uncertain"
            );
          }
          finish(null, data);
        };
        xhr.send(
          event && method !== "DELETE"
            ? JSON.stringify(
                event.body || {
                  rating: event.rating,
                  schedulingKey: event.schedule || "0",
                  answerTimeMs: event.ms || undefined
                }
              )
            : null
        );
      } catch (e) {
        if (finished) throw e;
        finish(
          "Pebble could not start the request. Check internet access for repple.sh."
        );
      }
    }
    authorize(false);
  }
  // The backed-up watch pages are the durable outbox. Persist each attempt
  // before POST, including the idempotency key, until Repple confirms it.
  function next(q) {
    if (!q) return;
    var pages = JSON.parse(store.getItem("reviews." + q.token) || "{}");
    for (var i = 0; i < q.ids.length; i++) {
      var page = pages[Math.floor(i / 16)],
        offset = 2 + 7 * (i % 16);
      if (!page) continue;
      var grade = page[offset],
        generation = (page[offset + 4] || 0) + 256 * (page[offset + 5] || 0);
      var prev = q.done[i];
      if (prev && generation > (prev.generation || 0) && prev.reviewId)
        return { i: i, undo: prev.reviewId, generation: generation };
      if (!prev && (grade === 1 || grade === 3))
        return {
          i: i,
          rating: grade === 3 ? "good" : "again",
          generation: generation,
          ms: Math.min(
            90000,
            (page[offset + 1] || 0) +
              256 * (page[offset + 2] || 0) +
              65536 * (page[offset + 3] || 0)
          )
        };
    }
  }
  // Keep existing review attempts (including retry IDs) across the upgrade.
  function queues() {
    var prev = read("queue");
    return read("queues", prev ? [prev] : []);
  }
  function saveQueues(all) {
    put("queues", all);
    store.removeItem("rp.queue");
  }
  function saveQueue(q) {
    saveQueues(
      queues().map(function (old) {
        return old.token === q.token ? q : old;
      })
    );
  }
  function selection() {
    var ids = read("selected", null);
    if (ids === null)
      return queues().map(function (q) {
        return q.deck;
      });
    return Array.isArray(ids) ? ids : [ids];
  }
  function flush() {
    if (sending) return;
    var q = queues().filter(function (x) {
        return x.attempt || next(x);
      })[0],
      event = q && (q.attempt || next(q));
    if (!key() || !event) return;
    if (!q.attempt) {
      q.attempt = {
        i: event.i,
        rating: event.rating,
        id:
          q.prefix +
          "-" +
          event.i +
          (event.generation ? "-" + event.generation : ""),
        generation: event.generation,
        undo: event.undo,
        ms: event.ms,
        schedule: (q.keys && q.keys[event.i]) || "0",
        time: Date.now()
      };
      saveQueue(q);
    }
    event = q.attempt;
    if (Date.now() - event.time >= 86400000) {
      put(
        "sync",
        "Confirmation expired. Check Repple before discarding unsent ratings."
      );
      return;
    }
    sending = true;
    api(
      key(),
      "cards/" +
        encodeURIComponent(q.ids[event.i]) +
        (event.undo ? "/undo" : "/review"),
      event.undo
        ? { body: { reviewId: event.undo, schedulingKey: event.schedule } }
        : event,
      function (err, data) {
        sending = false;
        var current = queues().filter(function (x) {
          return x.token === q.token;
        })[0];
        if (!current || current.prefix !== q.prefix) return;
        if (
          err ||
          !data ||
          (event.undo
            ? !data.flashcard || data.flashcard.id !== q.ids[event.i]
            : !data.review)
        ) {
          put("sync", err || "Review not confirmed. Retry sync.");
          return;
        }
        if (event.undo) delete current.done[event.i];
        else
          current.done[event.i] = {
            reviewId: data.review.id,
            generation: event.generation || 0
          };
        delete current.attempt;
        saveQueue(current);
        put("sync", "");
        flush();
      }
    );
  }
  function status(lib) {
    var all = queues(),
      copies = JSON.parse(store.getItem("copies") || "{}");
    var linked = lib
      ? lib.decks.filter(function (d) {
          return d.token < 0;
        })
      : [];
    var synced = 0,
      total = 0,
      waiting = false;
    all.forEach(function (q) {
      var d = linked.filter(function (d) {
          return d.token === q.token;
        })[0],
        copy = copies[q.token];
      if (
        next(q) ||
        q.attempt ||
        (d &&
          (!copy ||
            copy.install !== lib.install ||
            copy.revision !== d.revision))
      )
        waiting = true;
      synced += Object.keys(q.done).length;
      total += q.ids.length;
    });
    return {
      connected: !!key(),
      oauth: !!oauth.read(),
      loginPending: oauth.pending(),
      loginError: store.getItem("rp.loginError") || "",
      unified: !!key() && read("unified", false),
      bindings: all.map(function (q) {
        return {
          token: q.token,
          deck: q.deck,
          remaining: q.ids.length - Object.keys(q.done).length
        };
      }),
      decks: read("decks", []),
      excluded: read("excluded", []),
      selected: selection(),
      auto: read("mode", "auto") === "auto",
      message: progress || message || store.getItem("rp.loginError") || "",
      sync: waiting && !sending ? read("sync", "") : "",
      waiting: waiting,
      tokens: linked.map(function (d) {
        return d.token;
      }),
      synced: synced,
      total: total,
      busy: busy || sending
    };
  }
  function forget(t, keepSelection) {
    if (t > 0) {
      var links = read("links", {});
      delete links[t];
      put("links", links);
      return;
    }
    var all = queues(),
      q = all.filter(function (q) {
        return q.token === t;
      })[0];
    if (!q) return;
    if (!keepSelection)
      put(
        "selected",
        selection().filter(function (id) {
          return id !== q.deck;
        })
      );
    saveQueues(
      all.filter(function (q) {
        return q.token !== t;
      })
    );
  }
  function command(request, lib, finish) {
    if (busy) return finish();
    message = "";
    store.removeItem("rp.loginError");
    var action = request.action,
      state = status(lib);
    function end(msg, items) {
      busy = false;
      progress = "";
      message = msg;
      finish(items);
    }
    if (action === "disconnect") {
      if (sending || state.waiting)
        return end("Wait for ratings to sync first.");
      var clear = lib
        ? lib.decks
            .filter(function (d) {
              return state.bindings.some(function (b) {
                return b.token === d.token;
              });
            })
            .map(function (d) {
              return { action: "remove", token: d.token, revision: d.revision };
            })
        : [];
      [
        "key",
        "oauth",
        "login",
        "loginError",
        "queue",
        "queues",
        "sync",
        "decks",
        "message",
        "selected",
        "excluded",
        "mode",
        "links",
        "unified"
      ].forEach(function (k) {
        store.removeItem("rp." + k);
      });
      return finish(clear.length ? clear : undefined);
    }
    if (action === "retry") {
      flush();
      return end("");
    }
    var secret = key() || request.key;
    if (
      typeof secret !== "string" ||
      (!oauth.read() && !/^pk_\S+$/.test(secret))
    )
      return end("Enter an API key starting with pk_.");
    busy = true;
    if (action === "visibility") {
      var item = state.decks.filter(function (d) {
        return d.id === request.deck;
      })[0];
      if (
        !key() ||
        !lib ||
        !lib.block ||
        !lib.install ||
        !item ||
        typeof request.hide !== "boolean"
      )
        return end("Open Recall and refresh your decks.");
      if (sending || state.waiting)
        return end("Wait for ratings to sync first.");
      var excluded = state.excluded.filter(function (id) {
        return id !== item.id;
      });
      if (request.hide) excluded.push(item.id);
      put("excluded", excluded);
      if (!request.hide) {
        if (!state.unified && state.selected.indexOf(item.id) < 0)
          return end("Deck available when you enable sync.");
        return load(
          state.unified
            ? state.decks.map(function (d) {
                return d.id;
              })
            : state.selected,
          state.decks,
          [],
          ""
        );
      }
      // Retain the subscription and the source deck. Only unload due queues.
      var removalsForWatch = lib.decks
        .filter(function (d) {
          return (
            d.token < 0 &&
            state.bindings.some(function (b) {
              return b.deck === item.id && b.token === d.token;
            })
          );
        })
        .map(function (d) {
          return {
            action: "remove",
            token: d.token,
            revision: d.revision,
            keepSelection: true
          };
        });
      return end(
        "Hidden on this watch. Repple is unchanged.",
        removalsForWatch.length ? removalsForWatch : null
      );
    }
    if (action === "delete") {
      progress = "Checking deck before deletion…";
      if (
        !key() ||
        !lib ||
        !lib.install ||
        !lib.block ||
        request.confirm !== true
      )
        return end("Open Recall and confirm which deck to delete.");
      if (state.waiting || sending)
        return end("Wait for ratings to sync first.");
      var target = state.decks.filter(function (d) {
        return d.id === request.deck;
      })[0];
      if (
        !target ||
        !target.id ||
        target.path !== request.path ||
        !target.path ||
        target.count !== request.count
      )
        return end("Refresh the deck list before deleting.");
      if (target.protectedReason) return end(target.protectedReason);
      return api(secret, "decks", null, function (err, data) {
        if (err || !data || !Array.isArray(data.decks))
          return end(err || "Couldn’t verify the deck.");
        var fresh = data.decks.map(require("./deck-info"));
        put("decks", fresh);
        var current = fresh.filter(function (d) {
          return d.id === target.id;
        })[0];
        if (
          !current ||
          current.path !== target.path ||
          current.count !== target.count
        )
          return end(
            "The deck changed. Check the updated list before deleting."
          );
        if (current.protectedReason) return end(current.protectedReason);
        if (sending || status(lib).waiting)
          return end("Wait for ratings to sync first.");
        var links = read("links", {}),
          all = queues();
        var removals = lib.decks
          .filter(function (d) {
            return d.token > 0
              ? links[d.token] && links[d.token].id === target.id
              : all.some(function (q) {
                  return q.token === d.token && q.deck === target.id;
                });
          })
          .map(function (d) {
            return { action: "remove", token: d.token, revision: d.revision };
          });
        api(
          secret,
          "decks/" + encodeURIComponent(target.id),
          { method: "DELETE" },
          function (error, result) {
            if (error || !result || result.success !== true)
              return end(
                "Deletion unconfirmed. Refresh the deck list. Watch copies kept."
              );
            put(
              "decks",
              data.decks
                .filter(function (d) {
                  return d.id !== target.id;
                })
                .map(require("./deck-info"))
            );
            put(
              "selected",
              selection().filter(function (id) {
                return id !== target.id;
              })
            );
            end(
              "Deleted “" + target.path + "” from Repple.",
              removals.length ? removals : null
            );
          }
        );
      });
    }
    var unified = action === "sync";
    if (action === "library" || unified) {
      if (
        !key() ||
        !lib ||
        !lib.install ||
        !lib.block ||
        (!state.unified && request.confirm !== true)
      )
        return end("Connect Repple and open Recall first.");
      if (sending || state.waiting)
        return end("Wait for ratings to sync first.");
      if (unified && !state.unified) {
        put("unified", true);
        put("mode", "auto");
      }
      progress = "Reading Repple decks…";
      try {
        require("./library")(
          store,
          function (path, body, cb) {
            api(secret, path, body ? { body: body } : null, cb);
          },
          pair,
          lib,
          unified || request.examples === true,
          function (text) {
            progress = text;
          },
          function (msg, items, decks) {
            progress = "";
            if (unified && items) {
              put("decks", decks);
              // Plan uploads and due lists together, before changing the watch.
              return load(
                decks.map(function (d) {
                  return d.id;
                }),
                decks,
                items,
                msg
              );
            }
            if (decks.length) put("decks", decks);
            end(msg, items && items.length ? items : null);
          },
          unified
        );
      } catch (e) {
        progress = "";
        end("Couldn’t read local decks. Check your phone backup.");
      }
      return;
    }
    if (action === "connect" || action === "list") {
      return api(secret, "decks", null, function (err, data) {
        if (err || !data || !Array.isArray(data.decks))
          return end(err || "Couldn’t read the deck list.");
        var decks = data.decks
          .filter(function (d) {
            return d && typeof d.id === "string" && typeof d.name === "string";
          })
          .map(require("./deck-info"));
        put("decks", decks);
        if (!oauth.read()) store.setItem("rp.key", secret);
        store.removeItem("rp.login");
        end(
          decks.length
            ? "Connected to Repple."
            : "No decks yet. Import a text deck to get started."
        );
      });
    }
    var wanted = request.decks || [request.deck];
    if (action !== "load" || !lib || !lib.block || !Array.isArray(wanted))
      return end("Reconnect the watch and select decks.");
    return load(wanted, state.decks, [], "");
    function load(wanted, available, archives, summary) {
      var excluded = read("excluded", []);
      var selectedBeforeFilter = wanted.slice();
      wanted = wanted.filter(function (id) {
        return excluded.indexOf(id) < 0;
      });
      var decks = available.filter(function (d) {
        return wanted.indexOf(d.id) >= 0;
      });
      if (decks.length !== wanted.length)
        return end("Refresh the deck list and check your selections.");
      if (state.waiting || sending)
        return end("Wait for ratings to sync first.");
      var all = queues(),
        oldByDeck = Object.create(null),
        names = Object.create(null);
      var changes = archives.slice(),
        free = lib.free,
        slots = lib.slots - lib.decks.length,
        results = [],
        seen = Object.create(null);
      lib.decks.forEach(function (d) {
        var archive = archives.filter(function (x) {
          return x.token === d.token;
        })[0];
        if (archive) {
          archive.background = !!request.background;
          slots++;
          if (d.token < 2147483642) free += d.size || 0;
          return;
        }
        names[d.name] = d.token;
        var q = all.filter(function (q) {
          return q.token === d.token;
        })[0];
        if (q)
          oldByDeck[q.deck] = {
            q: q,
            name: d.name,
            size: d.size || 0,
            token: d.token,
            revision: d.revision
          };
      });
      function remove(old) {
        changes.push({
          action: "remove",
          token: old.token,
          revision: old.revision,
          keepSelection: true,
          background: !!request.background
        });
        slots++;
        free += old.size;
      }
      Object.keys(oldByDeck).forEach(function (id) {
        if (wanted.indexOf(id) < 0) remove(oldByDeck[id]);
      });
      function fetchDeck(i) {
        if (i === decks.length) return plan();
        var d = decks[i];
        progress =
          "Checking " + d.name + " · " + (i + 1) + " of " + decks.length;
        api(
          secret,
          "cards/due?limit=100&deck_id=" + encodeURIComponent(d.id),
          null,
          function (err, rows) {
            if (err || !Array.isArray(rows)) {
              progress = "";
              return end(err || "Couldn’t read due cards.");
            }
            results.push({
              deck: d,
              rows: rows,
              old: oldByDeck[d.id],
              cards: [],
              ids: [],
              keys: [],
              size: 80
            });
            fetchDeck(i + 1);
          }
        );
      }
      function plan() {
        progress = "";
        if (sending || status(lib).waiting)
          return end("New ratings arrived. Sync again after they finish.");
        var skipped = 0,
          count = 0;
        // Prefer the actual subdeck for overlapping selections. Only show each card once.
        [true, false].forEach(function (direct) {
          results.forEach(function (r) {
            r.rows.forEach(function (row) {
              if (
                !row ||
                excluded.indexOf(row.deck_id) >= 0 ||
                seen[
                  JSON.stringify([
                    row.id,
                    String(
                      row.active_scheduling_key == null
                        ? "0"
                        : row.active_scheduling_key
                    )
                  ])
                ] ||
                (row.deck_id === r.deck.id) !== direct
              )
                return;
              var p;
              try {
                p = pair(row);
              } catch (ignore) {}
              if (!p) {
                skipped++;
                return;
              }
              var schedule = String(
                row.active_scheduling_key == null
                  ? "0"
                  : row.active_scheduling_key
              );
              seen[JSON.stringify([row.id, schedule])] = true;
              r.keys.push(schedule);
              r.cards.push(p);
              r.ids.push(row.id);
              r.size += 9 + unescape(encodeURIComponent(p.join(""))).length;
              count++;
            });
          });
        });
        results.forEach(function (r) {
          if (!r.cards.length && r.old) remove(r.old);
        });
        results.sort(function (a, b) {
          return Number(!!b.old) - Number(!!a.old);
        });
        for (var i = 0; i < results.length; i++) {
          var r = results[i],
            old = r.old;
          if (!r.cards.length) continue;
          var root =
            (unified ? "" : "Repple · ") +
            r.deck.name.replace(/[\x00-\x1f]/g, " ").slice(0, 50);
          while (
            /[\uD800-\uDBFF]$/.test(root) ||
            unescape(encodeURIComponent(root)).length > 56
          )
            root = root.slice(0, -1);
          var name = root,
            n = 1;
          while (names[name] && (!old || names[name] !== old.token))
            name = root + " (" + ++n + ")";
          if (
            old &&
            old.name === name &&
            !Object.keys(old.q.done).length &&
            JSON.stringify(old.q.ids) === JSON.stringify(r.ids) &&
            JSON.stringify(
              old.q.keys ||
                old.q.ids.map(function () {
                  return "0";
                })
            ) === JSON.stringify(r.keys)
          ) {
            var cached = JSON.parse(
              store.getItem("content." + old.token) || "null"
            );
            if (
              cached &&
              JSON.stringify(cached.cards) === JSON.stringify(r.cards)
            )
              continue;
          }
          if (unified && ((!old && slots <= 0) || r.size > free)) {
            summary += "No room for " + r.deck.name + ". ";
            continue;
          }
          if (!old && --slots < 0)
            return end(
              "Not enough watch slots. Free a deck slot and sync again."
            );
          if (r.size > free)
            return end(
              "Not enough watch space for " +
                r.deck.name +
                ". Free up space and sync again."
            );
          free += (old ? old.size : 0) - r.size;
          var token;
          do {
            token = -1 - Math.floor(Math.random() * 2147483646);
          } while (
            state.tokens.indexOf(token) >= 0 ||
            changes.some(function (c) {
              return c.token === token;
            })
          );
          names[name] = token;
          var item = {
            name: name,
            token: token,
            background: !!request.background,
            block: true,
            cards: r.cards,
            repple: {
              token: token,
              deck: r.deck.id,
              ids: r.ids,
              keys: r.keys,
              done: {},
              prefix: "recall-" + Date.now() + "-" + -token
            }
          };
          if (old) {
            item.replace = old.token;
            item.revision = old.revision;
          }
          changes.push(item);
        }
        if (!request.background)
          put("mode", request.auto === false ? "manual" : "auto");
        put("selected", selectedBeforeFilter);
        end(
          summary +
            (unified
              ? count +
                " due · " +
                wanted.length +
                (wanted.length === 1 ? " deck." : " decks.")
              : wanted.length
                ? count
                  ? count + " due across " + wanted.length + " selected."
                  : "No cards due."
                : "No due decks selected.") +
            (skipped ? " " + skipped + " unsupported cards skipped." : ""),
          changes.length ? changes : undefined
        );
      }
      fetchDeck(0);
    }
  }
  function installed(item) {
    if (item.mirror) {
      var links = read("links", {});
      if (item.replace) delete links[item.replace];
      links[item.token] = item.mirror;
      put("links", links);
      return;
    }
    if (!item.repple) return;
    saveQueues(
      queues()
        .filter(function (q) {
          return q.deck !== item.repple.deck && q.token !== item.replace;
        })
        .concat([item.repple])
    );
  }
  return {
    stats: function (reply) {
      if (!key() || busy)
        return reply({ error: "Connect Repple and wait for sync to finish." });
      api(
        key(),
        "stats/overview",
        null,
        function (err, s) {
          if (err || !s || !s.today)
            return reply({ error: err || "Couldn’t read study stats." });
          reply({
            streak: s.streak,
            longest: s.longestStreak,
            retention: s.retention,
            total: s.totalCards,
            reviewed: s.today.reviewed,
            ms: s.today.studyTimeMs
          });
        },
        true
      );
    },
    beginLogin: function (m) {
      if (busy || sending) return {};
      store.removeItem("rp.loginError");
      return oauth.begin(m);
    },
    completeLogin: function (m, lib, reply) {
      oauth.complete(
        m,
        function (err) {
          if (err) {
            store.setItem("rp.loginError", err);
            if (reply) reply({ error: err });
            return;
          }
          store.removeItem("rp.loginError");
          if (typeof console !== "undefined")
            console.log("Recall: Repple OAuth connected");
          command({ action: "list" }, lib, function () {});
          if (reply) reply({ connected: true });
        },
        function (token, commit) {
          api(
            token,
            "decks",
            null,
            function (err, data) {
              if (err || !data || !Array.isArray(data.decks))
                return commit(err || "Couldn’t check this account.");
              var old = read("decks", []);
              if (
                key() &&
                (old.length || queues().length) &&
                !old.some(function (d) {
                  return data.decks.some(function (x) {
                    return x.id === d.id;
                  });
                })
              )
                return commit(
                  "No matching decks. Sign in with the same Repple account."
                );
              commit();
            },
            true,
            true
          );
        }
      );
    },
    preview: function (token, i, done) {
      var q = queues().filter(function (x) {
        return x.token === token;
      })[0];
      if (!q || !q.ids[i] || !key() || busy) return;
      var schedule = (q.keys && q.keys[i]) || "0";
      api(
        key(),
        "cards/" +
          encodeURIComponent(q.ids[i]) +
          "/preview?view=buttons&schedulingKey=" +
          encodeURIComponent(schedule),
        null,
        function (err, rows) {
          if (err || !Array.isArray(rows)) return;
          var seconds = {};
          rows.forEach(function (r) {
            if (r && r.card && r.log && r.card.scheduled_days > 0)
              seconds[r.log.rating] = Math.max(
                1,
                Math.round(86400 * r.card.scheduled_days)
              );
          });
          if (seconds[1] && seconds[3]) done(seconds[3], seconds[1]);
        },
        true
      );
    },
    clearMessage: function () {
      message = "";
    },
    running: function () {
      return busy;
    },
    status: status,
    command: command,
    flush: flush,
    installed: installed,
    forget: forget
  };
};
