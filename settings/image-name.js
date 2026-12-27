function imageName(field) {
  const m = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(
    field,
  );
  if (!m) return "";
  const name = (m[1] || m[2] || m[3])
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'");
  try {
    return decodeURIComponent(name);
  } catch (e) {
    return name;
  }
}

if (typeof module !== "undefined") module.exports = imageName;

// Only look up filenames in the package. Never fetch a URL from a card.
function soundName(field) {
  const tag = /\[sound:([^\]]+)\]/i.exec(field);
  if (tag) return tag[1].trim();
  const audio = /<audio\b[^>]*>/i.exec(field);
  return audio ? imageName(audio[0].replace(/^<audio/i, "<img")) : "";
}
if (typeof module !== "undefined") module.exports.soundName = soundName;
