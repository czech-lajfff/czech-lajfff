// Trojúhelníky silnic ve dvou sadách dat bez prohlížeče: kvadranty, které hra ve střední kvalitě kreslí do 300 m od bodů
// rozpočtu (všemi směry, bez výřezu záběru). Hlásí i dlaždice, kde stavba povrchu ohlásila varování.
// Použití: npx vite-node tests/dev/road-tris.ts <složka A s world/ a roads.bin> <složka B>
import { existsSync, readFileSync } from 'node:fs';
import type { RailRec, TileData } from '../../src/data/types';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { curveTracks } from '../../src/roads/trackCurve';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';

const T = 500, FAR = 300;
/** plynulé osy kolejí jako po načtení dlaždice ve hře */
const curved = (t: TileData): TileData => { t.rails = curveTracks(t.rails); return t; };
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const points: [string, number, number][] = [['Staroměstské nám.', 50.08745, 14.42095], ['Malostranské nám.', 50.0883, 14.4043],
  ['Václavské nám.', 50.08105, 14.42795], ['Karlův most', 50.08648, 14.41135], ['Moráň', 50.07404, 14.41872], ['Dlouhá', 50.09054, 14.42785]];
const [a, b] = process.argv.slice(2, 4).map((dir) => {
  const index = new RoadIndex(readRoads(`${dir}/roads.bin`));
  const tile = (x: number, z: number): TileData | null => { const f = `${dir}/world/${tileFile(x, z)}`; return existsSync(f) ? curved(decodeTile(readFileSync(f))) : null; };
  const all: { x0: number; z0: number; x1: number; z1: number; n: number }[] = [];
  const { list } = JSON.parse(readFileSync(`${dir}/world/index.json`, 'utf8')) as { list: [number, number][] };
  const warn = console.warn;
  for (const [tx, tz] of list) {
    if (Math.abs(tx) > 5 || Math.abs(tz) > 5) continue;
    const t = tile(tx, tz), edge: RailRec[] = [];
    if (!t) continue;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (i || j) edge.push(...tile(tx + i, tz + j)?.rails ?? []);
    console.warn = (...args) => console.log(`varování ${dir} ${tx},${tz}:`, args.map((v) => (v instanceof Error ? v.message : v)).join(' '));
    for (const g of index.build(t, terrain, undefined, edge)) {
      if (!g) continue;
      const q = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, n: g.index.length / 3 };
      for (let i = 0; i < g.position.length; i += 3) {
        q.x0 = Math.min(q.x0, g.position[i]); q.x1 = Math.max(q.x1, g.position[i]);
        q.z0 = Math.min(q.z0, g.position[i + 2]); q.z1 = Math.max(q.z1, g.position[i + 2]);
      }
      all.push(q);
    }
  }
  console.warn = warn;
  return [...points.map(([, lat, lon]) => {
    const [x, z] = toLocal(lat, lon);
    return all.reduce((s, q) => s + (Math.hypot(Math.max(q.x0 - x, 0, x - q.x1), Math.max(q.z0 - z, 0, z - q.z1)) < FAR ? q.n : 0), 0);
  }), all.reduce((s, q) => s + q.n, 0)];
});
[...points.map((p) => p[0]), 'střed města celkem'].forEach((n, i) => console.log(`${n}: ${a[i]} → ${b[i]} (${b[i] - a[i]})`));
