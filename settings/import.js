function parseDeck(text, front, back, header, excluded) {
  var sep,
    rows = [],
    row = [],
    field = "",
    quoted = false;
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  text = text.replace(/^(?:#[^\n]*\n)+/, function (lines) {
    var match = /#separator:(\w+)/i.exec(lines);
    if (match)
      sep = { tab: "\t", comma: ",", semicolon: ";", pipe: "|" }[
        match[1].toLowerCase()
      ];
    return "";
  });
  var first = text.trim().split("\n")[0];
  sep =
    sep ||
    (first.indexOf("\t") >= 0
      ? "\t"
      : first.indexOf("|") >= 0
        ? "|"
        : first.indexOf(";") >= 0
          ? ";"
          : ",");
  for (var i = 0; i <= text.length; i++) {
    var c = text[i] || "\n";
    if (c === '"' && (quoted || !field)) {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === sep || c === "\n")) {
      row.push(field);
      field = "";
      if (c === "\n") {
        if (row.join("").trim()) rows.push(row);
        row = [];
      }
    } else field += c;
  }
  if (quoted) throw Error("Unclosed quotation mark");
  if (header) rows.shift();
  return prepareCards(
    rows.map(function (fields, i) {
      return { fields: fields, source: "Row " + (i + (header ? 2 : 1)) };
    }),
    front,
    back, null, false, excluded,
  );
}

function prepareCards(rows, defaultFront, defaultBack, images, manual, excluded, audio) {
  const candidates=[];
  const offsets = new Map(),
    previews = new Map();
  let binary = "",
    missing = 0,
    sounds = 0, audioMissing = 0, audioSize = 0, audioCount = 0,
    hasImages = false;
  function attach(text, img, voice) {
    if (!img) return text;
    if (!offsets.has(img)) {
      offsets.set(img, binary.length);
      if (voice) { audioSize += img.bytes.length; audioCount++; }
      else previews.set(binary.length, img.preview);
      binary += img.bytes;
    }
    return (voice ? "\x02" : "\x01") + offsets.get(img) + ";" + text;
  }
  function clean(s) {
    return (s || "")
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/\r\n?/g, "\n")
      .replace(/<br\b[^>]*>|<\/(?:p|div|li|pre|tr|h[1-6])\s*>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "• ")
      .replace(/<\/t[dh]>/gi, "  ")
      .replace(/<[^>]+>/g, "")
      .replace(/\[sound:[^\]]*\]/gi, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/\t/g, "    ")
      .replace(/ +\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  var cards = [],
    skipped = 0;
  var media = 0,
    issues = [];
  function mediaKind(raw) {
    if (/<(?:img|svg)\b/i.test(raw)) return "image";
    if (/\[sound:|<audio\b/i.test(raw)) return "audio";
    if (/<video\b/i.test(raw)) return "video";
    return "";
  }
  function excerpt(raw) {
    var text = clean(raw);
    if (!text) return mediaKind(raw) ? "[" + mediaKind(raw) + "]" : "[empty]";
    return text.length > 70
      ? Array.from(text).slice(0, 68).join("") + "…"
      : text;
  }
  rows.forEach(function (card, index) {
    const map = !manual && card.map?.valid ? card.map : null;
    const front = map ? map.front : defaultFront,
      back = map ? map.back : defaultBack;
    const reverse = !map && card.reverse;
    function skip(reason) {
      skipped++;
      var issue = issues.find(function (x) {
        return x.reason === reason;
      });
      if (!issue) {
        issue = { reason: reason, count: 0, examples: [] };
        issues.push(issue);
      }
      issue.count++;
      if (issue.examples.length < 2)
        issue.examples.push({
          source: card.source || "Card " + (index + 1),
          question: excerpt(reverse ? rawBack : rawFront),
          answer: excerpt(reverse ? rawFront : rawBack),
        });
    }
    var r = card.fields,
      a = r[front] || "",
      b = map?.cloze ? "" : r[back] || "";
    var rawFront = a,
      rawBack = b;
    if (/\[sound:|<(?:img|video|audio|svg)\b/i.test(a + b)) media++;
    if (card.ord !== undefined && /{{c\d+::/i.test(a)) {
      var answers = [];
      a = a.replace(/{{c(\d+)::([^{}]*?)}}/gi, function (_, number, content) {
        var pieces = content.split("::");
        if (+number !== card.ord + 1) return pieces[0];
        answers.push(pieces[0]);
        return "[" + (pieces[1] || "...") + "]";
      });
      b = answers.join(", ");
    } else if (reverse) {
      var tmp = a;
      a = b;
      b = tmp;
    } else if (map?.cloze) {
      return skip("The prompt has no matching blank. Check the cloze field.");
    } else if (card.ord > 0 && !map) {
      return skip(
        "This Anki template needs a custom layout. Export it as a basic front and back card.",
      );
    }
    a = clean(a);
    b = clean(b);
    if (
      /{{c\d+::/i.test(a + b) ||
      (card.ord !== undefined && /\{\{c\d+::/i.test(rawFront) && !b)
    )
      return skip(
        "This fill-in-the-blank card could not be expanded. Use a simple question and answer.",
      );
    const names = [imageName(rawFront), imageName(rawBack)];
    if (reverse) names.reverse();
    if (names.some(Boolean)) hasImages = true;
    if (/\[sound:|<audio\b/i.test(rawFront + rawBack)) sounds++;
    const refs = [soundName(rawFront), soundName(rawBack)];
    if (reverse) refs.reverse();
    const clips = refs.map(name => audio && name && audio.get(name));
    if (audio) audioMissing += refs.filter((name, i) => name && !clips[i]).length;
    const pics = names.map((name) => images && name && images.get(name));
    if (images) missing += names.filter((name, i) => name && !pics[i]).length;
    if ((!a && !pics[0] && !clips[0]) || (!b && !pics[1] && !clips[1])) {
      var frontMissing = !a && !pics[0] && !clips[0];
      if (
        !a &&
        !b &&
        !mediaKind(rawFront) &&
        !mediaKind(rawBack) &&
        r.length > Math.max(front, back)
      )
        return skip(
          "Question and answer are empty. Choose different fields or add text to both sides.",
        );
      var side = frontMissing ? "Question" : "Answer";
      if (refs[frontMissing ? 0 : 1] && audio)
        return skip(side + " audio is missing, unsupported or longer than five seconds. Include a shorter recording or add text.");
      if (names[frontMissing ? 0 : 1])
        return skip(
          side +
            (images
              ? " image is missing or unreadable. Include the image in your export."
              : " contains only an image. Enable image import or add text."),
        );
      var raw = reverse
        ? frontMissing
          ? rawBack
          : rawFront
        : frontMissing
          ? rawFront
          : rawBack;
      var kind = mediaKind(raw);
      if (kind)
        return skip(
          side +
            " contains only " +
            (kind === "video"
              ? "video"
              : kind === "audio"
                ? "audio"
                : "an image") +
            ". Add text to that side.",
        );
      var column = reverse
        ? frontMissing
          ? back
          : front
        : frontMissing
          ? front
          : back;
      if (!r[column] && column >= r.length)
        return skip(side + " field is missing. Check the selected columns.");
      return skip(side + " is empty. Choose a different field or fill it in.");
    }
    if (/[\x00-\x09\x0b-\x1f]/.test(a + b))
      return skip(
        "The text contains a control character. Remove it and try again.",
      );
    if (unescape(encodeURIComponent(a + b)).length > 960)
      return skip(
        "Both sides together exceed 0.94 KB. Shorten the text or split the card.",
      );
    // Two side markers per side can exceed the watch pair buffer.
    const markers = pics.filter(Boolean).length + clips.filter(Boolean).length;
    if (markers > 3 && unescape(encodeURIComponent(a+b)).length + 9*markers > 990)
      return skip("Card text and media references are too long. Shorten this card.");
    const id=card.order || card.source || index;
    const ignored=!!excluded&&excluded.has(id);
    candidates.push({id,ignored,a,b,pics,clips});
    if(!ignored)cards.push([a,b].map((text,i) =>
      attach(attach(text,pics[i]),clips[i],true)));
  });
  return {
    cards,candidates,
    skipped,
    media,
    issues,
    binary,
    previews,
    missing,
    sounds, audioMissing, audioSize, audioCount,
    hasImages,
  };
}
if (typeof module !== "undefined") {
  var imageName = require("./image-name");
  var soundName = imageName.soundName;
  module.exports = parseDeck;
}
