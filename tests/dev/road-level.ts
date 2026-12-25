// O kolik leží vykreslená vozovka výš než zem, se kterou počítá hra (`Collision.groundAt` mimo mosty = výška terénu), v celém
// městě a bez prohlížeče. Běžný odstup třídy silnice (4 až 7 cm) se odečítá.
// Použití: npx vite-node tests/dev/road-level.ts [--quays=0] [--ground=before] [--top=12] [--near=x,z,r]
import { existsSync, readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { KIND, terrainSurface } from '../../src/roads/roadGeometry';
import { fitLetnaPortalTerrain } from '../../src/roads/letnaPortal';
import { carriageLift } from '../../src/roads/surfaceLevels';
import { RoadIndex } from '../../src/roads/workerRoads';
import { fitQuays } from '../../src/world/embankment';
import { fitBrickGateTerrain } from '../../src/world/brickGatePlan';
import { sampleHeight } from '../../src/world/heightfield';
import { RaisedRoads, raisedOf } from '../../src/world/raisedRoads';
import { fitHlavkuvApproaches } from '../../src/world/hlavkuvProfile';
import { fitSmichovQuayTerrain } from '../../src/world/smichovQuayProfile';
import { readRoads } from '../../tools/lib/road-files.mjs';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DATA = 'public/data', near = arg('near', '').split(',').map(Number);
console.warn = () => {};
const BEFORE = arg('ground', '') === 'before', raised = new RaisedRoads();
// jako Collision.groundAt mimo mosty; --ground=before je stav před #1408: bilineární výška bez zvednutých silnic
const ground = (x: number, z: number) => (BEFORE ? sampleHeight(terrain, x, z) : Math.max(terrainSurface(terrain, x, z), raised.at(x, z)));
const terrain = decodeTerrain(readFileSync(`${DATA}/terrain.bin`)), base = decodeBase(readFileSync(`${DATA}/world/base.bin`));
fitSmichovQuayTerrain(terrain); fitBrickGateTerrain(terrain);
if (arg('quays', '1') !== '0') fitQuays(terrain, base.water, base.bridges);
fitHlavkuvApproaches(terrain); fitLetnaPortalTerrain(terrain);
const index = new RoadIndex(readRoads(`${DATA}/roads.bin`));
const { list } = JSON.parse(readFileSync(`${DATA}/world/index.json`, 'utf8')) as { list: [number, number][] };
const tile = (x: number, z: number) => { const f = `${DATA}/world/${tileFile(x, z)}`; return existsSync(f) ? decodeTile(readFileSync(f)) : null; };

const LIMITS = [-0.1, -0.03, 0.03, 0.05, 0.1, 0.2, 0.4, 0.8], hist = new Array(LIMITS.length + 1).fill(0);
const spots = new Map<string, { n: number; max: number; x: number; z: number; name: string }>();
let total = 0, faces = 0, bytes = 0;
for (const [tx, tz] of list) {
  if (near.length === 3 && Math.hypot(tx * 500 + 250 - near[0], tz * 500 + 250 - near[1]) > near[2] + 360) continue;
  const t = tile(tx, tz);
  if (!t) continue;
  const edge = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j ? tile(tx + i, tz + j)?.rails ?? [] : [])));
  const cells = new Map<string, Pt[]>(), pts: Pt[] = [];
  interface Pt { x: number; z: number; y: number; lift: number; name: string }
  for (const r of t.roads) {
    if (r.bridge || r.tunnel || !/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|busway)/.test(r.t)) continue;
    for (let k = 0; k + 3 < r.p.length; k += 2) {
      const dx = r.p[k + 2] - r.p[k], dz = r.p[k + 3] - r.p[k + 1], len = Math.hypot(dx, dz);
      for (let s = 1; s < len; s += 2) for (const f of [-0.8, -0.4, 0, 0.4, 0.8]) {
        const u = f * r.w / 2, p = { x: r.p[k] + (dx * s - dz * u) / len, z: r.p[k + 1] + (dz * s + dx * u) / len, y: -Infinity, lift: carriageLift(r.t), name: r.name ?? '' };
        if (near.length === 3 && Math.hypot(p.x - near[0], p.z - near[1]) > near[2]) continue;
        const key = `${Math.floor(p.x / 4)},${Math.floor(p.z / 4)}`, l = cells.get(key);
        pts.push(p);
        if (l) l.push(p); else cells.set(key, [p]);
      }
    }
  }
  const geo = index.build(t, terrain, undefined, edge), up = raisedOf(geo);
  if (up) { raised.add('t', up); faces += up.faces.length / 9; bytes += up.faces.byteLength + up.index.byteLength; } else raised.remove('t');
  for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
    const [a, b, c] = [g.index[i] * 3, g.index[i + 1] * 3, g.index[i + 2] * 3], P = g.position, kind = (g.road[g.index[i] * 4 + 3] >> 8) & 15;
    if (kind !== KIND.carriage && kind !== KIND.nonAsphalt) continue;
    const bx = P[b] - P[a], bz = P[b + 2] - P[a + 2], cx = P[c] - P[a], cz = P[c + 2] - P[a + 2], d = bx * cz - cx * bz;
    if (Math.abs(d) < 1e-9) continue;
    const z0 = Math.floor(Math.min(P[a + 2], P[b + 2], P[c + 2]) / 4), z1 = Math.max(P[a + 2], P[b + 2], P[c + 2]) / 4, x1 = Math.max(P[a], P[b], P[c]) / 4;
    for (let x = Math.floor(Math.min(P[a], P[b], P[c]) / 4); x <= x1; x++) for (let z = z0; z <= z1; z++) for (const p of cells.get(`${x},${z}`) ?? []) {
      const v = ((p.x - P[a]) * cz - cx * (p.z - P[a + 2])) / d, w = (bx * (p.z - P[a + 2]) - (p.x - P[a]) * bz) / d;
      if (v >= 0 && w >= 0 && v + w <= 1) p.y = Math.max(p.y, P[a + 1] * (1 - v - w) + P[b + 1] * v + P[c + 1] * w);
    }
  }
  for (const p of pts) if (p.y > -Infinity) {
    const d = p.y - p.lift - ground(p.x, p.z);
    total++; hist[LIMITS.findIndex((l) => d < l) + 1]++;
    if (Math.abs(d) < 0.1) continue;
    const key = `${p.name}|${Math.round(p.x / 100)},${Math.round(p.z / 100)}`, s = spots.get(key);
    if (!s) spots.set(key, { n: 1, max: d, x: p.x, z: p.z, name: p.name });
    else { s.n++; if (Math.abs(d) > Math.abs(s.max)) { s.max = d; s.x = p.x; s.z = p.z; } }
  }
}
console.log('bodů vozovky', total, 'zvednutých trojúhelníků', faces, `(${(bytes / 1048576).toFixed(1)} MB za celé město)`);
const labels = [`≥ ${LIMITS.at(-1)}`, `< ${LIMITS[0]}`, ...LIMITS.slice(1).map((l, i) => `${LIMITS[i]} až ${l}`)];
labels.forEach((l, i) => console.log(l.padEnd(14), String(hist[i]).padStart(8), `${(100 * hist[i] / total).toFixed(2)} %`));
for (const s of [...spots.values()].sort((a, b) => b.n - a.n).slice(0, +arg('top', '12'))) console.log(`${s.n} bodů, nejvíc ${s.max.toFixed(2)} m: ${s.name || 'bez názvu'} (${s.x.toFixed(0)}, ${s.z.toFixed(0)})`);
