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
