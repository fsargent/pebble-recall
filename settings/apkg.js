// Runs in a disposable worker. No deck HTML, scripts or templates are executed.
const maxDB = 24 * 1024 * 1024;
function unpack(bytes) {
  const names = ["collection.anki21b", "collection.anki21", "collection.anki2"];
  let total = 0;
  const files = fflate.unzipSync(bytes, {
    filter(entry) {
      if (!names.includes(entry.name)) return false;
      total += entry.originalSize;
      if (total > maxDB + 1024 * 1024)
        throw Error("Collection is too large. Export a smaller deck.");
      return true;
    },
  });
  const name = names.find((key) => files[key]);
  if (!name) throw Error("No Anki collection found in this package.");
  const packed = files[name];
  if (name !== names[0]) return packed;
  // Limit both the decoder's history window and the total expanded database.
  const flags = packed[4];
  if (flags & 32) {
    const width = 1 << (flags >> 6),
      offset = 5 + [0, 1, 2, 4][flags & 3];
    let n = 0;
    for (let i = width - 1; i >= 0; i--) n = n * 256 + packed[offset + i];
    if (n > maxDB) throw Error("Collection exceeds 24 MB.");
  } else if (packed[5] >= 15 << 3)
    throw Error("This collection needs too much memory.");
  const chunks = [];
  let length = 0;
  const decoder = new fzstd.Decompress((chunk) => {
    length += chunk.length;
    if (length > maxDB) throw Error("Collection exceeds 24 MB.");
    chunks.push(chunk.slice());
  });
  decoder.push(packed, true);
  const result = new Uint8Array(length);
  let pos = 0;
  for (const chunk of chunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  return result;
}

// Read only the question and answer strings from Anki's template protobuf.
function templateStrings(data) {
  let pos = 0;
  const result = ["", ""];
  function integer() {
    let n = 0;
    for (let i = 0; i < 10 && pos < data.length; i++) {
      const x = data[pos++];
      n += (x & 127) * 2 ** (i * 7);
      if (x < 128) return n;
    }
    throw Error("Invalid template encoding");
  }
  while (pos < data.length) {
    const key = integer(),
      wire = key % 8;
    if (wire === 2) {
      const length = integer(),
        end = pos + length;
      if (end > data.length) break;
      if (key === 10 || key === 18)
        result[key === 10 ? 0 : 1] = fflate.strFromU8(data.subarray(pos, end));
      pos = end;
    } else if (wire === 0) integer();
    else if (wire === 1) pos += 8;
    else if (wire === 5) pos += 4;
    else break;
  }
  return result;
}
function mapping(fields, formats) {
  const [q, a] = formats;
  function references(text) {
    const found = [];
    text.replace(/{{\s*([^{}]+?)\s*}}/g, (_, expr) => {
      if (/^[#^/!]/.test(expr)) return "";
      const parts = expr.split(":"),
        index = fields.indexOf(parts.pop().trim());
      if (index >= 0)
        found.push({ index, cloze: parts.some((p) => /^cloze$/i.test(p)) });
      return "";
    });
    return found;
  }
  const questions = references(q),
    answers = references(a);
  const front = questions.find((f) => f.cloze) || questions[0];
  const back = front && answers.find((f) => f.index !== front.index);
  const flags = [];
  const html = q + " " + a;
  if (
    /<(?:script|button|input|iframe|details)\b|\bon\w+\s*=|{{\s*(?:type|hint):/i.test(
      html,
    )
  )
    flags.push("interactive controls");
  if (/<a\b[^>]*href/i.test(html)) flags.push("links");
  if (/{{\s*tts\b|<audio\b/i.test(html)) flags.push("audio");
  if (!front || (!front.cloze && !back)) flags.push("custom layout");
  else if (
    questions.length > 1 ||
    answers.filter((f) => f.index !== front.index).length >
      (front.cloze ? 0 : 1)
  )
    flags.push("extra fields");
  return {
    front: front?.index ?? 0,
    back: back?.index ?? 1,
    cloze: !!front?.cloze,
    valid: !!front && (front.cloze || !!back),
    flags,
  };
}

function readCards(db) {
  db.run("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
  const tables = db
    .exec("SELECT name FROM sqlite_master WHERE type='table'")[0]
    .values.flat();
  if (!["cards", "notes", "col"].every((t) => tables.includes(t)))
    throw Error("Invalid Anki database.");
  const decks = new Map(),
    models = new Map();
  if (tables.includes("decks") && tables.includes("notetypes")) {
    for (const [id, name] of db.exec(
      "SELECT cast(id as text),name FROM decks",
    )[0].values)
      decks.set(id, name.replace(/\x1f/g, "::"));
    for (const [id, name] of db.exec(
      "SELECT cast(id as text),name FROM notetypes",
    )[0].values)
      models.set(id, { name, fields: [], formats: [] });
    if (tables.includes("fields") && tables.includes("templates")) {
      for (const [id, ord, name] of db.exec(
        "SELECT cast(ntid as text),ord,name FROM fields NOT INDEXED",
      )[0].values) {
        if (models.has(id)) models.get(id).fields[ord] = name;
      }
      for (const [id, ord, config] of db.exec(
        "SELECT cast(ntid as text),ord,config FROM templates NOT INDEXED",
      )[0].values) {
        if (!models.has(id)) continue;
        try {
          models.get(id).formats[ord] = templateStrings(config);
        } catch (e) {
          models.get(id).formats[ord] = ["", ""];
        }
      }
    }
  } else {
    const [ds, ms] = db.exec("SELECT decks,models FROM col LIMIT 1")[0]
      .values[0];
    for (const [id, d] of Object.entries(JSON.parse(ds))) decks.set(id, d.name);
    for (const [id, m] of Object.entries(JSON.parse(ms)))
      models.set(id, {
        name: m.name,
        fields: (m.flds || []).map((f) => f.name),
        formats: (m.tmpls || []).map((t) => [t.qfmt || "", t.afmt || ""]),
      });
  }
  for (const model of models.values()) {
    model.maps = model.formats.map((t) => mapping(model.fields, t));
    if (!model.maps.length) model.maps.push(mapping([], ["", ""]));
  }
  const groups = new Map();
  const stmt = db.prepare(
    "SELECT cast(c.did as text),c.ord,cast(n.mid as text),n.flds FROM cards c JOIN notes n ON n.id=c.nid ORDER BY CASE WHEN c.type=0 THEN 0 ELSE 1 END, CASE WHEN c.type=0 THEN c.due ELSE c.id END,c.id LIMIT 20001",
  );
  let count = 0,
    size = 0;
  try {
    while (stmt.step()) {
      const [did, ord, mid, raw] = stmt.get();
      size += raw.length;
      if (++count > 20000 || size > 12000000)
        throw Error("Too many cards. Export a smaller deck.");
      if (!groups.has(did))
        groups.set(did, { name: decks.get(did) || "Imported", rows: [] });
      const model = models.get(mid);
      const map =
        model?.maps[ord] || (model?.maps[0]?.cloze ? model.maps[0] : null);
      groups.get(did).rows.push({
        order: count,
        map,
        source:
          groups.get(did).name + " · Card " + (groups.get(did).rows.length + 1),
        fields: raw.split("\x1f"),
        ord,
        reverse: ord === 1 && /reversed card/i.test(model?.name || ""),
      });
    }
  } finally {
    stmt.free();
  }
  if (!groups.size) throw Error("No cards in this package.");
  return Array.from(groups.values());
}

// Anki 2.1.50+ stores a zstd-compressed protobuf list. Earlier exports
// use a JSON object mapping archive entry numbers to original filenames.
function inflateMedia(bytes, limit) {
  if (!bytes || bytes.length > limit) throw Error("Media too large");
  if (
    bytes[0] !== 40 ||
    bytes[1] !== 181 ||
    bytes[2] !== 47 ||
    bytes[3] !== 253
  )
    return bytes;
  if (!(bytes[4] & 32) && bytes[5] > 14 << 3)
    throw Error("Media window too large");
  let n = 0;
  const parts = [];
  const dec = new fzstd.Decompress((chunk) => {
    n += chunk.length;
    if (n > limit) throw Error("Media too large");
    parts.push(chunk.slice());
  });
  dec.push(bytes, true);
  const result = new Uint8Array(n);
  let pos = 0;
  for (const part of parts) {
    result.set(part, pos);
    pos += part.length;
  }
  return result;
}
function mediaNames(data) {
  if (data[0] === 123) return JSON.parse(fflate.strFromU8(data));
  const names = [];
  let pos = 0;
  function integer() {
    let n = 0;
    for (let shift = 0; shift < 32 && pos < data.length; shift += 7) {
      const v = data[pos++];
      n += (v & 127) * 2 ** shift;
      if (v < 128) return n;
    }
    throw Error("Malformed media index");
  }
  function field() {
    const length = integer(),
      end = pos + length;
    if (end > data.length) throw Error("Incomplete media index");
    return end;
  }
  while (pos < data.length) {
    if (integer() !== 10) break;
    const end = field();
    if (integer() !== 10) break;
    const stop = field();
    if (stop > end) break;
    names.push(fflate.strFromU8(data.subarray(pos, stop)));
    pos = end;
  }
  return names;
}
function packageMedia(zip, groups, speaker) {
  const audio = new Set();
  const wanted = new Set();
  for (const g of groups)
    for (const row of g.rows)
      for (const value of row.fields) {
        const name = imageName(value);
        if (name) wanted.add(name);
        const sound = speaker && soundName(value);
        if (sound) audio.add(sound);
      }
  if (!wanted.size && !audio.size) return [];
  const index = fflate.unzipSync(zip, {
    filter: (e) => e.name === "media" && e.originalSize <= 4194304,
  }).media;
  if (!index) return [];
  const names = mediaNames(inflateMedia(index, 4194304));
  let budget = 32 * 1024 * 1024;
  const entries = fflate.unzipSync(zip, {
    filter: (e) => {
      if (
        !/^\d+$/.test(e.name) ||
        (!wanted.has(names[e.name]) && !audio.has(names[e.name])) ||
        e.originalSize > 8388608 ||
        e.originalSize > budget
      )
        return false;
      budget -= e.originalSize;
      return true;
    },
  });
  const files = [];
  budget = 32 * 1024 * 1024;
  for (const key of Object.keys(entries)) {
    try {
      const bytes = inflateMedia(entries[key], Math.min(budget, 8388608));
      files.push([names[key], bytes, audio.has(names[key])]);
      budget -= bytes.length;
    } catch (e) {
      /* Skip unreadable images, keep the deck. */
    }
  }
  return files;
}

self.onmessage = async function (event) {
  try {
    const data = unpack(new Uint8Array(event.data.buffer));
    if (
      data.length > maxDB ||
      fflate.strFromU8(data.subarray(0, 16)) !== "SQLite format 3\0"
    )
      throw Error("Invalid or oversized Anki database.");
    const binary = Uint8Array.from(atob("__WASM__"), (c) => c.charCodeAt(0));
    const SQL = await initSqlJs({ wasmBinary: fflate.gunzipSync(binary) });
    let db = new SQL.Database(data);
    // Stock SQLite lacks Anki's "unicase" collation. The WITHOUT ROWID
    // metadata tables need it even for a scan. Substitute a same-width name
    // in the worker's disposable schema only. Never query by field name.
    const schema = db.exec(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name IN ('fields','templates')",
    );
    let changed = false;
    for (const [ddl] of schema[0]?.values || []) {
      const fixed = ddl.replace(/\bCOLLATE unicase\b/gi, "COLLATE BINARY ");
      if (fixed === ddl) continue;
      const pattern = fflate.strToU8(ddl);
      for (
        let pos = data.indexOf(pattern[0]);
        pos >= 0;
        pos = data.indexOf(pattern[0], pos + 1)
      ) {
        if (!pattern.every((byte, i) => data[pos + i] === byte)) continue;
        data.set(fflate.strToU8(fixed), pos);
        changed = true;
      }
    }
    if (changed) {
      db.close();
      db = new SQL.Database(data);
    }
    try {
      const groups = readCards(db);
      let files = [];
      try {
        files = packageMedia(new Uint8Array(event.data.buffer), groups, event.data.speaker);
      } catch (e) {
        /* Text remains usable. */
      }
      self.postMessage(
        { groups, files },
        files.map((f) => f[1].buffer),
      );
    } finally {
      db.close();
    }
  } catch (error) {
    self.postMessage({ error: error.message || "Cannot read this package." });
  }
};
