// Vyjme památku z 3D modelu budov IPR Praha (CC BY 4.0, list podle data-raw/ipr-3d) do rámce landmarkRules.TOWERS.
// Výstup JSON ukáže tests/dev/model-preview.ts místo úrovně modelu, takže jde porovnat hmotu i výšky ze stejné kamery.
//   npx vite-node tools/ultra-landmarks/ipr-ram.ts -- --key=nationalTheatre --out=/…/nd.json --raw=/…/data-raw [--sheet=BD3_Prah_7-1_shp.zip:BD3_Prah71] [--m=6]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOWERS } from '../../src/world/landmarkRules';
// @ts-expect-error nástroje bez typů
import { iprToLocal, krovakBounds } from '../ipr-3d/projection.mjs';
// @ts-expect-error nástroje bez typů
import { readShapeArchive } from '../ipr-3d/shapefile.mjs';
// @ts-expect-error nástroje bez typů
import { triangulateFace } from '../ipr-3d/geometry.mjs';

const arg = (k: string, d = '') => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const site = TOWERS.find((t) => t.key === arg('key'));
if (!site) throw new Error('neznámý klíč památky');
const [file, stem] = arg('sheet', 'BD3_Prah_7-1_shp.zip:BD3_Prah71').split(':'), margin = Number(arg('m', '6'));
const c = Math.cos(site.a), s = Math.sin(site.a), [cx, cz] = site.c, R = Math.hypot(site.w, site.d) / 2 + margin;
const faces: { type: string; tris: number[][][] }[] = [];
let low = Infinity;
for (const f of readShapeArchive(join(arg('raw'), 'ipr-3d', file), stem, krovakBounds([cx - R, cz - R, cx + R, cz + R]))) {
  const rings = f.rings.map((r: number[][]) => r.map((p) => { const [x, y, z] = iprToLocal(p, 185.1), dx = x - cx, dz = z - cz; return [dx * c + dz * s, y, -dx * s + dz * c]; }));
  const o = rings[0], mx = o.reduce((a: number, p: number[]) => a + p[0], 0) / o.length, mz = o.reduce((a: number, p: number[]) => a + p[2], 0) / o.length;
  if (Math.abs(mx) > site.w / 2 + margin || Math.abs(mz) > site.d / 2 + margin) continue;
  for (const p of o) low = Math.min(low, p[1]);
  try { faces.push({ type: f.type, tris: triangulateFace(rings) }); } catch { /* vadná plocha zdroje */ }
}
const base = Number(arg('base', String(low)));
for (const f of faces) f.tris = f.tris.map((t) => t.map(([x, y, z]) => [x, y - base, z]));
writeFileSync(arg('out'), JSON.stringify(faces));
// výšky střech po metru: plocha průmětu
const bins = new Map<number, number>(), types: Record<string, number> = {};
for (const f of faces) {
  types[f.type] = (types[f.type] ?? 0) + 1;
  if (f.type !== 'Strecha') continue;
  for (const [a, b, d] of f.tris) { const y = Math.round((a[1] + b[1] + d[1]) / 3), q = Math.abs((b[0] - a[0]) * (d[2] - a[2]) - (d[0] - a[0]) * (b[2] - a[2])) / 2; bins.set(y, (bins.get(y) ?? 0) + q); }
}
console.log(site.key, 'pata (hra)', base.toFixed(2), types, [...bins].sort((a, b) => a[0] - b[0]).map(([y, q]) => `${y}:${Math.round(q)}`).join(' '));
