/** Výstupní bitmapa smí zabrat nejvýš 256 MiB; na GPU zůstává jediný původní buffer. */
export function photoPlan(w: number, h: number, scale: number, bw: number, bh: number, limit: number) {
  if (![w,h,bw,bh,limit].every(v => Number.isSafeInteger(v) && v > 0) || ![1,2,4].includes(scale)) return null;
  const width = w * scale, height = h * scale;
  if (width * height > 64 * 1024 * 1024) return null;
  const tw = Math.min(w, bw, limit), th = Math.min(h, bh, limit);
  return { width, height, tw, th, *tiles() {
    for (let y = 0; y < height; y += th) for (let x = 0; x < width; x += tw)
      yield { x, y, w: Math.min(tw, width - x), h: Math.min(th, height - y) };
  } };
}
