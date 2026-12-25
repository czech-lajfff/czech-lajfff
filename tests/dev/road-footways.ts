// Pěší pásy (chodník, pěší zóna) nakreslené přes vozovku ve stejné výšce: kolik jich je a kde (bez prohlížeče).
// Použití: npx vite-node tests/dev/road-footways.ts [--top=10] [--part=0/3] [--level=-0.001]
import { readFileSync } from 'node:fs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { KIND } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const [part, parts] = arg('part', '0/1').split('/').map(Number), top = +arg('top', '10');
console.warn = () => {};
const D = 'public/data/', terrain = decodeTerrain(readFileSync(`${D}terrain.bin`)), index = new RoadIndex(readRoads(`${D}roads.bin`));
const list = (JSON.parse(readFileSync(`${D}world/index.json`, 'utf8')) as { list: [number, number][] }).list.filter((_, i) => i % parts === part);
const LEVEL = +arg('level', '-0.001'), STEP = 0.5, spots: { n: number; x: number; z: number }[] = [];
let cells = 0, tiles = 0, crossed = 0;
for (const [tx, tz] of list) {
  const road = new Map<number, number>(), walk = new Map<number, number>(), zebra = new Map<number, number>();
  for (const g of index.build(decodeTile(readFileSync(`${D}world/${tileFile(tx, tz)}`)), terrain)) if (g) for (let i = 0; i < g.index.length; i += 3) {
    const kind = g.road[g.index[i] * 4 + 3] >> 8, to = kind === KIND.carriage || kind === KIND.nonAsphalt ? road : kind === KIND.footway || kind === KIND.pedestrian ? walk : kind === KIND.zebra ? zebra : null;
    if (!to) continue;
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [0, 1, 2].flatMap((k) => { const v = g.index[i + k] * 3; return [g.position[v] - tx * 500, g.position[v + 1], g.position[v + 2] - tz * 500]; });
    const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(d) < 1e-4) continue;
    for (let ix = Math.ceil(Math.min(ax, bx, cx) / STEP); ix <= Math.max(ax, bx, cx) / STEP; ix++) for (let iz = Math.ceil(Math.min(az, bz, cz) / STEP); iz <= Math.max(az, bz, cz) / STEP; iz++) {
      const x = ix * STEP, z = iz * STEP, u = ((bx - x) * (cz - z) - (cx - x) * (bz - z)) / d, v = ((cx - x) * (az - z) - (ax - x) * (cz - z)) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const key = (ix + 500) * 4000 + iz + 500, y = u * ay + v * by + (1 - u - v) * cy;
      to.set(key, Math.max(to.get(key) ?? -Infinity, y));
    }
  }
  const seen = new Set<number>();
  // prosvítá: pěší pás nad vozovkou (do 30 cm, výš je lávka nebo jiná úroveň)
  for (const [k, y] of walk) { const r = road.get(k); if (r !== undefined && y > r + LEVEL && y < r + 0.3) seen.add(k); }
  cells += seen.size; if (seen.size) tiles++;
  const left = new Set(seen);
  for (const k of seen) if (left.delete(k)) {
    const q = [k]; let n = 0, sx = 0, sz = 0, z = 0;
    while (q.length) { const c = q.pop()!; n++; if (zebra.has(c)) z++; sx += Math.floor(c / 4000) - 500; sz += c % 4000 - 500; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (left.delete(c + a * 4000 + b)) q.push(c + a * 4000 + b); }
    if (z >= 4) crossed++;
    if (n >= 4) spots.push({ n, x: tx * 500 + sx / n * STEP, z: tz * 500 + sz / n * STEP });
  }
}
console.log(`dlaždic ${list.length}, zasažených ${tiles}; míst nad 1 m² ${spots.length}, z toho pod zebrou ${crossed}, plocha ${(cells * STEP * STEP).toFixed(0)} m²`);
for (const s of spots.sort((a, b) => b.n - a.n).slice(0, top)) console.log(`  ${(s.n * STEP * STEP).toFixed(1)} m² (${s.x.toFixed(0)}, ${s.z.toFixed(0)})`);
