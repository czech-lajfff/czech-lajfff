// Příčný sklon vozovek a kolejí na nábřežích, jak se opravdu kreslí, a koleje pod asfaltem.
//   npx vite-node tests/dev/street-levels.ts [--terrain=public/data/terrain.bin] [--old]   (--old = bez vyrovnání, pro srovnání)
import { existsSync, readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { KIND, RAIL_HEAD, type RoadGeo } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { prepareCech } from '../../src/world/historicBridgeLayout';
import { levelStreetGround, STREET_LEVELS } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';

const old = process.argv.includes('--old'), file = process.argv.find((a) => a.startsWith('--terrain='))?.slice(10) ?? 'public/data/terrain.bin';
const terrain = decodeTerrain(unpackTerrainSync(readFileSync(file))), base = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin')));
fitStartTerrain(terrain, base);
const touched = [...STREET_LEVELS.upper, ...STREET_LEVELS.lower].map(({ i }) => [terrain.x0 + (i % terrain.nx) * terrain.cell, terrain.z0 + Math.floor(i / terrain.nx) * terrain.cell]);
const near = new Set(touched.map(([x, z]) => `${Math.round(x / 10)},${Math.round(z / 10)}`)), at = (x: number, z: number) => near.has(`${Math.round(x / 10)},${Math.round(z / 10)}`);
if (old) { (STREET_LEVELS as { upper: unknown }).upper = []; (STREET_LEVELS as { lower: unknown }).lower = []; } else levelStreetGround(terrain);
const read = (x: number, z: number) => { const f = `public/data/world/${tileFile(x, z)}`; return existsSync(f) ? decodeTile(readFileSync(f)) : null; };
const index = new RoadIndex(readRoads('public/data/roads.bin')), cech = prepareCech(base, terrain);

const slopes: Record<string, { v: number; x: number; z: number; m: number }[]> = { vozovka: [], kolej: [] }, buried: string[] = [];
let tris = 0, walls = 0, rails = 0;
for (const key of new Set(touched.map(([x, z]) => `${Math.floor(x / 500)},${Math.floor(z / 500)}`))) {
  const [tx, tz] = key.split(',').map(Number), tile = read(tx, tz);
  if (!tile) continue;
  const edge = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j ? read(tx + i, tz + j)?.rails ?? [] : [])));
  const geo = index.build(tile, terrain, cech ? (x, z) => (cech as { roadY?: (x: number, z: number) => number | null }).roadY?.(x, z) ?? null : undefined, edge).filter((g): g is RoadGeo => !!g);
  // plochy v mřížce 4 m: vozovka pro srovnání s kolejí
  const cells = new Map<string, number[][]>(), tops: { x: number; y: number; z: number }[] = [];
  for (const g of geo) for (let t = 0; t < g.index.length; t += 3) {
    tris++;
    const v = [0, 1, 2].map((k) => { const i = g.index[t + k]; return [g.position[i * 3], g.position[i * 3 + 1], g.position[i * 3 + 2], g.road[i * 4], g.road[i * 4 + 1]]; });
    const kind = (g.road[g.index[t] * 4 + 3] >> 8) & 15, x = (v[0][0] + v[1][0] + v[2][0]) / 3, z = (v[0][2] + v[1][2] + v[2][2]) / 3;
    if (kind === KIND.curb && Math.max(...v.map((q) => q[1])) - Math.min(...v.map((q) => q[1])) > 0.3) walls++;
    if (!at(x, z) || (kind !== KIND.carriage && kind !== KIND.tram)) continue;
    // sklon ve směru napříč (souřadnice u pásu)
    const [a, b, c] = v, du1 = b[3] - a[3], ds1 = b[4] - a[4], du2 = c[3] - a[3], ds2 = c[4] - a[4], det = du1 * ds2 - du2 * ds1, area = Math.abs(det) / 2;
    if (area > 0.2) slopes[kind === KIND.tram ? 'kolej' : 'vozovka'].push({ v: Math.abs((b[1] - a[1]) * ds2 - (c[1] - a[1]) * ds1) / Math.abs(det) * 100, x, z, m: area });
    if (kind === KIND.carriage) { const k = `${Math.floor(x / 8)},${Math.floor(z / 8)}`; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const q = `${Math.floor(x / 8) + i},${Math.floor(z / 8) + j}`; if (cells.has(q)) cells.get(q)!.push(v.flatMap((p) => p.slice(0, 3))); else cells.set(q, [v.flatMap((p) => p.slice(0, 3))]); } void k; }
    else for (const w of [[0.34, 0.33, 0.33], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]]) tops.push({ x: v[0][0] * w[0] + v[1][0] * w[1] + v[2][0] * w[2], y: v[0][1] * w[0] + v[1][1] * w[1] + v[2][1] * w[2], z: v[0][2] * w[0] + v[1][2] * w[1] + v[2][2] * w[2] });
  }
  for (const p of tops) {
    rails++;
    for (const f of cells.get(`${Math.floor(p.x / 8)},${Math.floor(p.z / 8)}`) ?? []) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = f, d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az), s = ((p.x - ax) * (cz - az) - (cx - ax) * (p.z - az)) / d, q = ((bx - ax) * (p.z - az) - (p.x - ax) * (bz - az)) / d;
      if (s < 0 || q < 0 || s + q > 1) continue;
      if (ay + (by - ay) * s + (cy - ay) * q > p.y + 0.005) { buried.push(`${p.x.toFixed(0)};${p.z.toFixed(0)}`); break; }
    }
  }
}
for (const [name, list] of Object.entries(slopes)) {
  list.sort((a, b) => a.v - b.v);
  const all = list.reduce((s, q) => s + q.m, 0), over = list.filter((q) => q.v > 4), q = (f: number) => { let s = 0; return list.find((o) => (s += o.m) >= all * f)?.v.toFixed(2); };
  console.log(`${name}: ${all.toFixed(0)} m², příčný sklon medián ${q(0.5)} p95 ${q(0.95)} p99 ${q(0.99)} %, nad 4 % ${(over.reduce((s, o) => s + o.m, 0) / all * 100).toFixed(2)} % plochy; nejhorší ${[...new Set(over.slice(-60).reverse().map((o) => `${Math.round(o.x / 20) * 20};${Math.round(o.z / 20) * 20} ${o.v.toFixed(0)} %`))].slice(0, 12).join(' | ')}`);
}
console.log(`kolej pod asfaltem: ${buried.length} z ${rails} bodů ${[...new Set(buried)].slice(0, 12).join(' | ')}`);
console.log(`trojúhelníků ${tris}, z toho zídky ${walls}`);
void RAIL_HEAD;
