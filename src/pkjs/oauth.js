// Public client, authorization code + S256. The callback only relays code and state.
module.exports = function (store, makeRequest) {
  var client = "oc_4810a469a5b60244ff161b56f5c3c6b6",
    redirect = "https://recall.felixsargent.com/oauth/",
    waiting = [];
  function form(obj) {
    return Object.keys(obj)
      .map(function (k) {
        return k + "=" + encodeURIComponent(obj[k]);
      })
      .join("&");
  }
  function read() {
    return JSON.parse(store.getItem("rp.oauth") || "null");
  }
  function begin(m) {
    if (
      !/^s?[a-f0-9]{48}$/.test(m.state) ||
      !/^[a-f0-9]{64}$/.test(m.verifier) ||
      !/^[\w-]{43}$/.test(m.challenge)
    )
      return {};
    store.setItem(
      "rp.login",
      JSON.stringify({ state: m.state, verifier: m.verifier, time: Date.now() })
    );
    return {
      url:
        "https://repple.sh/api/oauth/authorize?" +
        form({
          client_id: client,
          redirect_uri: redirect,
          response_type: "code",
          scope: "api",
          state: m.state,
          code_challenge: m.challenge,
          code_challenge_method: "S256"
        })
    };
  }
  function exchange(body, done, validate) {
    var xhr,
      finished = false,
      prior = store.getItem("rp.oauth"),
      oldKey = store.getItem("rp.key");
    function finish(err, result) {
      if (finished) return;
      finished = true;
      if (!err) {
        if (
          store.getItem("rp.oauth") !== prior ||
          store.getItem("rp.key") !== oldKey
        )
          return done("Connection changed. Sign in again.");
        if (
          !result ||
          typeof result.access_token !== "string" ||
          !result.access_token
        )
          return done("No access token. Sign in again.");
        var next = {
          access: result.access_token,
          refresh: result.refresh_token || body.refresh_token,
          expires: Date.now() + 1000 * (Number(result.expires_in) || 3600)
        };
        function commit(error) {
          if (error) return done(error);
          if (
            store.getItem("rp.oauth") !== prior ||
            store.getItem("rp.key") !== oldKey
          )
            return done("Connection changed. Sign in again.");
          try {
            store.setItem("rp.oauth", JSON.stringify(next));
            store.removeItem("rp.key");
          } catch (e) {
            return done("Free up space on your phone and sign in again.");
          }
          return done(null, next.access);
        }
        if (validate) return validate(next.access, commit);
        commit();
      }
      done(err);
    }
    try {
      xhr = makeRequest();
      xhr.open("POST", "https://repple.sh/api/oauth/token", true);
      xhr.timeout = 20000;
      xhr.setRequestHeader("Content-Type", "application/x-www-form-urlencoded");
      xhr.onerror =
        xhr.ontimeout =
        xhr.onabort =
          function () {
            finish("Repple sign-in was interrupted. Try again.");
          };
      xhr.onload = function () {
        if (xhr.status !== 200)
          return finish(
            "Repple sign-in failed (" + xhr.status + "). Sign in again."
          );
        var data;
        try {
          data = JSON.parse(xhr.responseText);
        } catch (e) {
          return finish("Invalid sign-in response.");
        }
        finish(null, data);
      };
      body.client_id = client;
      xhr.send(form(body));
    } catch (e) {
      finish("Allow repple.sh in Pebble to sign in.");
    }
  }
  function complete(m, done, validate) {
    var pending = JSON.parse(store.getItem("rp.login") || "null");
    if (
      !pending ||
      m.state !== pending.state ||
      Date.now() - pending.time > 600000
    )
      return done("Sign-in expired. Please try again.");
    store.removeItem("rp.login");
    if (!m.code || typeof m.code !== "string")
      return done("Sign-in cancelled.");
    exchange(
      {
        grant_type: "authorization_code",
        code: m.code,
        code_verifier: pending.verifier,
        redirect_uri: redirect
      },
      done,
      validate
    );
  }
  function access(force, done) {
    var o = read();
    if (!o) return done("Sign in to Repple.");
    if (!force && o.expires > Date.now() + 60000) return done(null, o.access);
    if (!o.refresh) return done("Repple session expired. Sign in again.");
    waiting.push(done);
    if (waiting.length !== 1) return;
    exchange(
      { grant_type: "refresh_token", refresh_token: o.refresh },
      function (err, value) {
        var callbacks = waiting;
        waiting = [];
        callbacks.forEach(function (fn) {
          fn(err, value);
        });
      }
    );
  }
  return {
    pending: function () {
      var login = JSON.parse(store.getItem("rp.login") || "null");
      return !!(
        login &&
        login.state[0] === "s" &&
        Date.now() - login.time < 600000
      );
    },
    begin: begin,
    complete: complete,
    read: read,
    access: access
  };
};
