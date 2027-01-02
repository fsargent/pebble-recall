Offline browser dependencies from the published npm packages, with licenses alongside.

* fflate 0.8.4 — umd/index.js
* fzstd 0.1.1 — umd/index.js
* sql.js 1.17.0 — dist/sql-wasm-browser.js and dist/sql-wasm-browser.wasm compressed with gzip -n -9

The watch app never executes these dependencies. decks.py embeds them in a worker inside the phone settings page. No CDN or network permissions are needed.
js-sha256 0.11.1 from npm, MIT licensed. Used to compute the S256 PKCE challenge in settings.
