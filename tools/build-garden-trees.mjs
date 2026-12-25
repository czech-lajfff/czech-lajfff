// Stromy v zahradách z digitálního modelu povrchu IPR 1 m (#1404, docs/ZAHRADY.md) → public/data/garden-trees/.
// Vstupy: model povrchu a rastr výšek budov (IPR), terén DMR 5G a zahrady z RÚIAN (ČÚZK). Žádná data OSM; stromy, které
// už má OSM nebo které stojí v domě, vyřadí až simulace za běhu.
// Použití: node tools/build-garden-trees.mjs --dsm=DSM_1m_voda.tif --vfr=20261130_OB_554782_UKSH.xml.zip --roofs=data-raw/ipr-vysky
//   [--tiles=-7,-5;-6,-5] [--out=public/data/garden-trees]
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fromFile } from 'geotiff';
import { encodeGardenTrees, gardenTreeFile } from '../src/data/gardenTreeCodec.mjs';
import { loadDmr5g, wgsToKrovak } from './fetch-dem.mjs';
import { krovakToWgs } from './ipr-3d/projection.mjs';
import { findTrees } from './lib/canopy.mjs';
import { MIN_YARD } from './lib/gardens.mjs';
import { toLatLon, toLocal } from './lib/proj.mjs';
import { rasterAt } from './lib/roofHeights.mjs';
import { loadRoofRaster } from './lib/roofRaster.mjs';
import { readParcels } from './lib/ruianParcels.mjs';

const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
const out = arg('out', 'public/data/garden-trees'), PAD = 8;
const world = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')).list, only = arg('tiles') && new Set(arg('tiles').split(';'));
const dsm = await (await fromFile(arg('dsm'))).getImage(), [ox, , , oy] = dsm.getBoundingBox(), dem = await loadDmr5g(undefined, 5, { offline: true });
const roofs = await loadRoofRaster(arg('roofs', 'data-raw/ipr-vysky'));
const parcels = (await readParcels(arg('vfr'))).filter((p) => p.d === 5 || p.yard >= MIN_YARD).map(({ rings }) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < rings[0].length; i += 2) { x0 = Math.min(x0, rings[0][i]); x1 = Math.max(x1, rings[0][i]); y0 = Math.min(y0, rings[0][i + 1]); y1 = Math.max(y1, rings[0][i + 1]); }
  return { rings, x0, y0, x1, y1 };
});

function ground(e, n) {
  const x = (e - dem.xmin) / dem.res - 0.5, y = (dem.ymax - n) / dem.res - 0.5, i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  if (i < 0 || j < 0 || i + 1 >= dem.w || j + 1 >= dem.h) return NaN;
  const at = (a, b) => dem.data[(j + b) * dem.w + i + a];
  return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
}
/** 1 = střed pixelu leží v zahradě nebo dvorku */
function gardenMask(e0, n1, w, h) {
  const mask = new Uint8Array(w * h);
  for (const { rings, x0, y0, x1, y1 } of parcels) {
    if (x1 < e0 || x0 > e0 + w || y1 < n1 - h || y0 > n1) continue;
    for (let j = Math.max(0, Math.floor(n1 - y1)); j <= Math.min(h - 1, n1 - y0); j++) {
      const n = n1 - j - 0.5, xs = [];
      for (const r of rings) for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2)
        if ((r[a + 1] > n) !== (r[b + 1] > n)) xs.push(r[a] + ((n - r[a + 1]) / (r[b + 1] - r[a + 1])) * (r[b] - r[a]));
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil(xs[k] - e0 - 0.5)); i < Math.min(w, xs[k + 1] - e0 - 0.5); i++) mask[j * w + i] = 1;
    }
  }
  return mask;
}

mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (/^g_-?\d+_-?\d+\.bin$/.test(f)) rmSync(`${out}/${f}`);
const tiles = [], hash = createHash('sha256');
let count = 0, bytes = 0;
for (const [tx, tz] of [...world].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
  if (only && !only.has(`${tx},${tz}`)) continue;
  const corners = [[0, 0], [500, 0], [0, 500], [500, 500]].map(([x, z]) => wgsToKrovak(...toLatLon(tx * 500 + x, tz * 500 + z)));
  const c0 = Math.floor(Math.min(...corners.map((c) => c[0])) - ox) - PAD, c1 = Math.ceil(Math.max(...corners.map((c) => c[0])) - ox) + PAD;
  const r0 = Math.floor(oy - Math.max(...corners.map((c) => c[1]))) - PAD, r1 = Math.ceil(oy - Math.min(...corners.map((c) => c[1]))) + PAD;
  if (c0 < 0 || r0 < 0 || c1 > dsm.getWidth() || r1 > dsm.getHeight()) { console.warn(`${tx},${tz}: mimo model povrchu`); continue; }
  const [surface] = await dsm.readRasters({ window: [c0, r0, c1, r1] }), w = c1 - c0, h = r1 - r0, e0 = ox + c0, n1 = oy - r0;
  const mask = gardenMask(e0, n1, w, h), grid = new Float32Array(w * h);
  if (!mask.some(Boolean)) continue;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const e = e0 + i + 0.5, n = n1 - j - 0.5, up = surface[j * w + i] - ground(e, n);
    // Budova i s okrajem 1,5 m: hrana střechy v modelu povrchu vypadá jako strom.
    if (up >= 1 && ![[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].some(([a, b]) => rasterAt(roofs, e + a, n + b) > 0)) grid[j * w + i] = up;
  }
  const list = [];
  for (const [i, j, height, crown] of findTrees(grid, w, h)) {
    if (!mask[j * w + i]) continue;
    const [x, z] = toLocal(...krovakToWgs(e0 + i + 0.5, n1 - j - 0.5)), lx = x - tx * 500, lz = z - tz * 500;
    if (lx >= 0 && lx < 500 && lz >= 0 && lz < 500) list.push([lx, lz, height, crown]);
  }
  if (!list.length) continue;
  const file = encodeGardenTrees(list);
  writeFileSync(`${out}/${gardenTreeFile(tx, tz)}`, file);
  hash.update(file); tiles.push([tx, tz]); count += list.length; bytes += file.length;
}
writeFileSync(`${out}/index.json`, JSON.stringify({
  format: 1, version: hash.digest('hex').slice(0, 12), license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  attribution: 'datový podklad © IPR Praha; © ČÚZK, 2026',
  source: ['https://www.arcgis.com/home/item.html?id=a6120ef1652e4df2b1202c1a8ad4e0c7', 'https://www.arcgis.com/home/item.html?id=b5db29c4f156475086de2d25e430d290', 'https://services.cuzk.gov.cz/vfr', 'https://ags.cuzk.gov.cz/arcgis/rest/services/3D/dmr5g/ImageServer'],
  modified: 'Upraveno: poloha, výška a šířka koruny stromů odvozené z Digitálního modelu povrchu 1 m po odečtení terénu DMR 5G a budov, jen uvnitř zahrad z RÚIAN; druh stromu zdroj neuvádí. Odečet 23. 12. 2026.',
  tiles,
}) + '\n');
console.log(`Stromy v zahradách: ${count} v ${tiles.length} dlaždicích, ${(bytes / 1024).toFixed(1)} kB`);
