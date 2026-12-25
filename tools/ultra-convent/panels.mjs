// Atlas gotických desek Anežského kláštera v Ultra: node tools/ultra-convent/panels.mjs <složka s *_print.jpg> → public/textures/ultra/desky.webp
// Reprodukce z Cleveland Museum of Art Open Access (CC0 1.0), odkazy jsou v public/data/LICENSE-DATA.md. Potřebuje knihovnu sharp
// mimo repozitář (NODE_PATH nebo spuštění ze složky, kde je nainstalovaná); do závislostí hry nepatří.
import { createRequire } from 'node:module';
const sharp = createRequire(`${process.cwd()}/`)('sharp');
const [dir, out] = process.argv.slice(2);

/** přírůstkové číslo, výřez malby bez rámu (podíly šířky a výšky snímku: x0, y0, x1, y1), sloupec a řada pořadí v atlasu */
export const PANELS = [
  ['annunciation', '1954.393', [0.093, 0.071, 0.907, 0.918]],
  ['death', '1936.496', [0.012, 0.01, 0.985, 0.985]],
  ['coronation', '1929.920', [0.008, 0.006, 0.992, 0.994]],
  ['calvary', '1964.454', [0.012, 0.01, 0.988, 0.99]],
  ['passion-left', '1945.115.a', [0.128, 0.066, 0.893, 0.925]],
  ['barbara', '2022.86', [0.052, 0.078, 0.222, 0.91]],
  ['crucifixion', '1951.453.a', [0.04, 0.046, 0.955, 0.965]],
  ['passion-right', '1945.115.b', [0.107, 0.077, 0.882, 0.93]],
  ['baptist', '1966.238', [0.012, 0.008, 0.988, 0.992]],
  ['lamentation', '2022.86', [0.322, 0.127, 0.675, 0.879]],
  ['catherine', '2022.86', [0.767, 0.082, 0.951, 0.92]],
];
const W = 4096, H = 2048, rowH = H / 2 - 8, layers = [], rects = {};
let x = 4, y = 4;
for (const [id, file, [a, b, c, d]] of PANELS) {
  const src = `${dir}/${file}_print.jpg`, m = await sharp(src).metadata(), w0 = Math.round((c - a) * m.width), h0 = Math.round((d - b) * m.height), w = Math.round(rowH * w0 / h0);
  if (x + w + 4 > W) { x = 4; y += H / 2; }
  // okraj 4 px se opakuje, ať do sebe malby v mipmapách neprosvítají
  layers.push({ input: await sharp(src).extract({ left: Math.round(a * m.width), top: Math.round(b * m.height), width: w0, height: h0 }).resize(w, rowH, { fit: 'fill' }).extend({ top: 4, bottom: 4, left: 4, right: 4, extendWith: 'copy' }).toBuffer(), left: x - 4, top: y - 4 });
  rects[id] = [x / W, 1 - (y + rowH) / H, (x + w) / W, 1 - y / H].map((v) => +v.toFixed(5)); rects[id].push(+(w / rowH).toFixed(3));
  x += w + 8;
}
const info = await sharp({ create: { width: W, height: H, channels: 3, background: '#4a3a22' } }).composite(layers).webp({ quality: 80, effort: 6, smartSubsample: true }).toFile(out);
console.log(info.size); for (const [k, v] of Object.entries(rects)) console.log(`  '${k}': [${v.join(', ')}],`);
await sharp(out).resize(1400).jpeg({ quality: 85 }).toFile(`${dir}/atlas.jpg`);
