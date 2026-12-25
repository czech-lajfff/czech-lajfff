// Stáhne rastr absolutních výšek budov (1 m, EPSG:5514) do data-raw/ipr-vysky/ (hotové dlaždice přeskočí).
// Zdroj: Absolutní výšky budov, datový podklad © IPR Praha, CC BY 4.0,
//   https://www.arcgis.com/home/item.html?id=b5db29c4f156475086de2d25e430d290
// Použití: node tools/fetch-roof-heights.mjs [--bbox=J,Z,S,V] [--out=data-raw/ipr-vysky]
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dmr5gBBox } from './fetch-dem.mjs';
import { BBOX } from './lib/proj.mjs';
import { ROOF_ORIGIN, ROOF_TILE } from './lib/roofRaster.mjs';

const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
const OUT = arg('out', 'data-raw/ipr-vysky');
const [south, west, north, east] = arg('bbox', [BBOX.south, BBOX.west, BBOX.north, BBOX.east].join()).split(',').map(Number);
const SERVICE = 'https://gs-pub.praha.eu/imgs/rest/services/d3m/absolutni_vysky_budov/ImageServer/exportImage';
const r = dmr5gBBox(50, { south, west, north, east }), [E0, N0] = ROOF_ORIGIN, T = ROOF_TILE;

await mkdir(OUT, { recursive: true });
let bytes = 0, count = 0;
for (let j = Math.floor((r.ymin - N0) / T); j <= Math.floor((r.ymax - N0) / T); j++)
  for (let i = Math.floor((r.xmin - E0) / T); i <= Math.floor((r.xmax - E0) / T); i++) {
    const file = path.join(OUT, `abs_${i}_${j}.tif`);
    if (existsSync(file)) continue;
    const e = E0 + i * T, n = N0 + j * T;
    const q = new URLSearchParams({ bbox: [e, n, e + T, n + T].join(), bboxSR: '5514', imageSR: '5514', size: `${T},${T}`,
      format: 'tiff', pixelType: 'F32', compression: 'LZW', interpolation: 'RSP_NearestNeighbor', f: 'image' });
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(`${SERVICE}?${q}`, { signal: AbortSignal.timeout(180_000) });
        const buf = Buffer.from(await res.arrayBuffer());
        if (!res.ok || !['II*\0', 'MM\0*'].includes(buf.toString('latin1', 0, 4))) throw new Error(`HTTP ${res.status}, odpověď není TIFF`);
        await writeFile(`${file}.part`, buf);
        await rename(`${file}.part`, file);
        bytes += buf.length; count++;
        break;
      } catch (error) {
        if (attempt === 3) throw new Error(`${file}: ${error.message}`);
        await new Promise((done) => setTimeout(done, 3000 * attempt));
      }
    }
  }
console.log(`Rastr výšek budov: staženo ${count} dlaždic, ${(bytes / 1e6).toFixed(1)} MB → ${OUT}`);
