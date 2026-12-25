// Shoda střech Hradu (src/world/castle/castlePlan.ts) s 3D modelem budov IPR Praha, list Praha 7-1 (CC BY 4.0).
// Použití: npx vite-node tools/ultra-landmarks/hrad-check.ts -- --raw=/…/data-raw
// Na mřížce 1 m uvnitř obrysů OSM porovná výšku nejvyšší střechy; archiv ověří podle otisku v tools/ipr-3d/sources.mjs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { castleTriangles, isCastle } from '../../src/world/castle/castleMesh';
import { CASTLE_COVERED, PALACE_PARTS } from '../../src/world/castle/castlePlan';
// @ts-expect-error nástroje bez typů
import { iprToLocal, krovakBounds } from '../ipr-3d/projection.mjs';
// @ts-expect-error nástroje bez typů
import { readShapeArchive } from '../ipr-3d/shapefile.mjs';
// @ts-expect-error nástroje bez typů
import { triangulateFace } from '../ipr-3d/geometry.mjs';
// @ts-expect-error nástroje bez typů
import { fileDigest, rawDirectory, SOURCES } from '../ipr-3d/sources.mjs';

const CELL = 4, LIMIT = 2;
type Tri = number[][];

/** nejvyšší plocha nad bodem [x, z] */
function surface(tris: Tri[]): (x: number, z: number) => number {
  const grid = new Map<string, Tri[]>();
  for (const t of tris) {
    const xs = t.map((p) => p[0]), zs = t.map((p) => p[2]);
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.max(...xs) / CELL; i++) {
      for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.max(...zs) / CELL; j++) {
        const k = `${i},${j}`, cell = grid.get(k);
        if (cell) cell.push(t); else grid.set(k, [t]);
      }
    }
  }
  return (x, z) => {
    let top = -Infinity;
    for (const [a, b, c] of grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-6) continue;
      const s = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d;
      const t = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
      if (s > -1e-6 && t > -1e-6 && s + t < 1 + 1e-6) top = Math.max(top, a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]));
    }
    return top;
  };
}

const archive = join(rawDirectory(process.argv.find((a) => a.startsWith('--raw='))?.slice(6)), SOURCES.buildings.file);
if ((await fileDigest(archive)).sha256 !== SOURCES.buildings.sha256) throw new Error(`Jiný obsah archivu ${archive}`);
const roofs: Tri[] = [];
for (const f of readShapeArchive(archive, 'BD3_Prah71', krovakBounds([-1760, -620, -1120, -190]))) {
  if (f.type !== 'Strecha') continue;
  // vadné plochy zdroje (nulový obsah) přeskočit
  try { roofs.push(...triangulateFace(f.rings.map((r: number[][]) => r.map((p) => iprToLocal(p, 185.1))))); } catch { /* bez trojúhelníků */ }
}
const ipr = surface(roofs);
const parts = [-4, -3].flatMap((tx) => decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(tx, -1)}`, import.meta.url))).buildings)
  .filter((b) => isCastle(b.id));
const palace = (id: number) => PALACE_PARTS.has(id) || CASTLE_COVERED.has(id);
for (const [name, list] of [['paláce', parts.filter((b) => palace(b.id))], ['katedrála', parts.filter((b) => !palace(b.id))]] as const) for (const far of [false, true]) {
  const model = surface(list.flatMap((b) => (castleTriangles(b.id, far, b.p) ?? []).filter((t) => t.eave !== undefined)
    .map(({ p }) => [p.slice(0, 3), p.slice(3, 6), p.slice(6, 9)])));
  let count = 0, sum = 0, missing = 0, off = 0;
  for (const { p } of list) {
    const xs = [...p].filter((_, i) => i % 2 === 0), zs = [...p].filter((_, i) => i % 2 === 1);
    for (let x = Math.min(...xs); x < Math.max(...xs); x++) for (let z = Math.min(...zs); z < Math.max(...zs); z++) {
      if (!pointInRing(x, z, p)) continue;
      const want = ipr(x, z), got = model(x, z);
      if (!Number.isFinite(want)) continue;
      count++;
      if (!Number.isFinite(got)) { missing++; continue; }
      sum += Math.abs(want - got);
      if (Math.abs(want - got) > LIMIT) off++;
    }
  }
  console.log(`${name} ${far ? 'LOD1' : 'LOD0'}: ${count} bodů, průměrná odchylka ${(sum / (count - missing)).toFixed(2)} m, `
    + `nad ${LIMIT} m ${(off / count * 100).toFixed(1)} %, bez střechy ${(missing / count * 100).toFixed(1)} %`);
}
