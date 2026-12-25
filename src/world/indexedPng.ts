// Dekódování indexovaného PNG (barevný typ 3, 8 bitů na pixel, bez prokládání) přímo ve workeru, bez obrázku
// prohlížeče. Firefox dekóduje `createImageBitmap(blob)` z workeru synchronně na hlavním vlákně: textura krajinného
// pokryvu okolí (4096² px) tam při prvním letu zastavila hru na ~125 ms (#139).

export interface IndexedImage { width: number; height: number; /** indexy do palety, řádky shora */ pixels: Uint8Array; /** RGB po trojicích */ palette: Uint8Array }

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** zlib (deflate s hlavičkou) přes DecompressionStream */
async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** zpětné filtry řádků PNG (bpp = 1) na místě: `raw` = řádky s bajtem filtru, výsledek bez něj */
export function unfilterRows(raw: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (w + 1)], src = y * (w + 1) + 1, o = y * w, up = o - w;
    for (let x = 0; x < w; x++) {
      const a = x > 0 ? out[o + x - 1] : 0, b = y > 0 ? out[up + x] : 0, c = x > 0 && y > 0 ? out[up + x - 1] : 0;
      let p = raw[src + x];
      if (f === 1) p += a;
      else if (f === 2) p += b;
      else if (f === 3) p += (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        p += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (f !== 0) throw new Error(`PNG: neznámý filtr ${f}`);
      out[o + x] = p & 0xff;
    }
  }
  return out;
}

export async function decodeIndexedPng(buf: ArrayBuffer): Promise<IndexedImage> {
  const d = new Uint8Array(buf), view = new DataView(buf);
  if (SIGNATURE.some((b, i) => d[i] !== b)) throw new Error('PNG: chybí signatura');
  let width = 0, height = 0, palette: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (let i = 8; i + 8 <= d.length;) {
    const n = view.getUint32(i), type = String.fromCharCode(d[i + 4], d[i + 5], d[i + 6], d[i + 7]), body = d.subarray(i + 8, i + 8 + n);
    if (type === 'IHDR') {
      width = view.getUint32(i + 8); height = view.getUint32(i + 12);
      const [depth, color, , , interlace] = body.subarray(8, 13);
      if (depth !== 8 || color !== 3 || interlace !== 0) throw new Error(`PNG: podporovaný je jen indexovaný 8bitový bez prokládání (${depth}/${color}/${interlace})`);
    } else if (type === 'PLTE') palette = body.slice();
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    i += 12 + n;
  }
  if (!width || !palette || !idat.length) throw new Error('PNG: chybí IHDR, PLTE nebo IDAT');
  const joined = new Uint8Array(idat.reduce((s, c) => s + c.length, 0));
  let o = 0;
  for (const c of idat) { joined.set(c, o); o += c.length; }
  const raw = await inflate(joined);
  if (raw.length < (width + 1) * height) throw new Error('PNG: málo dat');
  return { width, height, pixels: unfilterRows(raw, width, height), palette };
}

/** RGBA (neprůhledné) z indexů a palety */
export function indexedToRgba(img: IndexedImage): Uint8ClampedArray<ArrayBuffer> {
  const { pixels, palette } = img, out = new Uint8ClampedArray(new ArrayBuffer(pixels.length * 4));
  const lut = new Uint32Array(256);
  const le = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  for (let k = 0; k * 3 + 2 < palette.length; k++) {
    const r = palette[k * 3], g = palette[k * 3 + 1], b = palette[k * 3 + 2];
    lut[k] = le ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
  }
  const out32 = new Uint32Array(out.buffer);
  for (let i = 0; i < pixels.length; i++) out32[i] = lut[pixels[i]];
  return out;
}
