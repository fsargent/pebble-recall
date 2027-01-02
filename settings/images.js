// Decode local raster files only. Never load URLs or execute deck markup.
async function thumbnail(bytes, color) {
  const signature = Array.from(bytes.slice(0, 4)).join(",");
  const type =
    signature === "137,80,78,71"
      ? "image/png"
      : signature.startsWith("255,216,255,")
        ? "image/jpeg"
        : signature.startsWith("71,73,70,")
          ? "image/gif"
          : signature === "82,73,70,70"
            ? "image/webp"
            : null;
  if (!type) return null;
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });
    const scale = Math.min(
      (color ? 144 : 112) / img.naturalWidth,
      (color ? 96 : 68) / img.naturalHeight,
    );
    const canvas = document.createElement("canvas");
    const w = (canvas.width = Math.max(
      1,
      Math.round(img.naturalWidth * scale),
    ));
    const h = (canvas.height = Math.max(
      1,
      Math.round(img.naturalHeight * scale),
    ));
    const ctx = canvas.getContext("2d");
    // Keep small pixel art sharp while fitting the same watch bounds.
    ctx.imageSmoothingEnabled = scale < 2;
    ctx.drawImage(img, 0, 0, w, h);
    const image = ctx.getImageData(0, 0, w, h),
      p = image.data;
    // Choose a contrasting matte from visible ink only. Transparent PNGs
    // often have black RGB values in the fully transparent background.
    let ink = 0, weight = 0;
    for (let j = 0; j < p.length; j += 4) {
      const alpha = p[j + 3];
      ink += alpha * (0.299 * p[j] + 0.587 * p[j + 1] + 0.114 * p[j + 2]);
      weight += alpha;
    }
    if (!weight) return null;
    const matte = ink > 160 * weight ? 0 : 255;
    const pixels = [],
      bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let i = 0; i < w * h; i++) {
      const j = i * 4;
      const alpha = p[j + 3];
      if (alpha < 255) {
        for (let c = 0; c < 3; c++)
          p[j + c] = (p[j + c] * alpha + matte * (255 - alpha)) / 255;
        p[j + 3] = 255;
      }
      if (color) {
        let v = 0;
        for (let c = 0; c < 3; c++) {
          const level = Math.round(p[j + c] / 85);
          p[j + c] = level * 85;
          v = v * 4 + level;
        }
        pixels.push(v);
      } else {
        const gray = p[j] * 0.299 + p[j + 1] * 0.587 + p[j + 2] * 0.114;
        const white =
          gray > 16 * bayer[(Math.floor(i / w) % 4) * 4 + ((i % w) % 4)] + 8;
        p[j] = p[j + 1] = p[j + 2] = white ? 255 : 0;
        pixels[i >> 3] = (pixels[i >> 3] || 0) | (white ? 1 << (i % 8) : 0);
      }
    }
    ctx.putImageData(image, 0, 0);
    // A colour literal uses six bits. High-bit markers encode runs of 3–127.
    const out = [w, h, color ? 1 : 0];
    if (color) {
      for (let i = 0; i < pixels.length;) {
        let n = 1;
        while (n < 127 && pixels[i + n] === pixels[i]) n++;
        if (n >= 3) {
          out.push(128 + n, pixels[i]);
          i += n;
        } else out.push(pixels[i++]);
      }
    } else out.push(...pixels);
    return { bytes: String.fromCharCode(...out), preview: canvas.toDataURL() };
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function convertImages(files) {
  const images = new Map();
  let size = 0;
  for (const [name, bytes] of files) {
    if (size > 2 * 1024 * 1024) break;
    try {
      const thumb = await thumbnail(bytes, lib.color !== false);
      if (thumb) {
        images.set(name, thumb);
        size += thumb.bytes.length;
      }
    } catch (e) {
      /* Keep text when a picture cannot be decoded. */
    }
  }
  return images;
}
