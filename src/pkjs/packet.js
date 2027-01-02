// Decode only this packet, starting on a complete base64 triple.
function mediaChunk(encoded, offset, limit) {
  var alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var start = (offset / 3) * 4,
    raw = [],
    bits = 0,
    value = 0;
  for (
    var i = start;
    i < Math.min(start + ((limit || 768) / 3) * 4, encoded.length);
    i++
  ) {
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

// Packet cursors always refer to original card indexes or media offsets.
// Each text frame ends on a card boundary. Media travels separately.
function chunk(deck, index, limit, compact) {
  if (index >= 20000) {
    var bytes = mediaChunk(deck.media, index - 20000, limit);
    return { bytes: bytes, next: index + bytes.length };
  }
  var bytes = [],
    j = index;
  for (; j < Math.min(index + (limit ? 128 : 16), deck.cards.length); j++) {
    var raw = unescape(encodeURIComponent(deck.cards[j].join("\0") + "\0"));
    if (bytes.length + (compact ? 0 : 7) + raw.length > (limit || 1000)) break;
    if (!compact) {
      var grades = deck.grades && deck.grades[j];
      for (var g = 0; g < 7; g++) bytes.push(grades ? grades[g] : 0);
    }
    for (var k = 0; k < raw.length; k++) bytes.push(raw.charCodeAt(k));
  }
  return { bytes: bytes, next: j };
}

function appendFrame(out, bytes, limit) {
  if (bytes.length < 64) return false;
  var encoded = require("./heatshrink").compress(new Uint8Array(bytes));
  if (
    encoded.length + 6 >= bytes.length ||
    out.length + 6 + encoded.length > limit
  )
    return false;
  var a = 0,
    b = 0;
  for (var i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 255;
    b = (b + a) % 255;
  }
  out.push(
    encoded.length & 255,
    encoded.length >>> 8,
    bytes.length & 255,
    bytes.length >>> 8,
    a,
    b
  );
  for (var j = 0; j < encoded.length; j++) out.push(encoded[j]);
  return true;
}

module.exports = function packet(msg, deck, limit, compress) {
  var media = msg.Index >= 20000;
  var compact = !media && limit && !deck.grades;
  if (compact) msg.State = 1;
  var part = chunk(deck, msg.Index, limit, compact);
  msg.Block = part.bytes;
  if (!compress || !limit) return;
  var end = media ? 20000 + deck.mediaSize : deck.cards.length;
  var output = [];
  // Bound watch I/O per acknowledgement even on highly repetitive input.
  for (var n = 0; n < 6; n++) {
    if (!appendFrame(output, part.bytes, limit)) break;
    if (part.next >= end || n === 5 || limit - output.length < 64) break;
    part = chunk(deck, part.next, limit, compact);
  }
  if (output.length) {
    msg.Codec = 1;
    msg.Block = output;
  }
};
