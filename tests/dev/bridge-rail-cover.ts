// Kde povrch ulice leží na asfaltu mostu pod tramvajovou kolejí. Ulice se kreslí s předsazením v hloubce, takže
// kolejnice mostu pod ní mizí, i když jejich hlavy o centimetr vyčnívají (předmostí Palackého mostu).
// Staví silnice jako hra (RoadIndex) a mostovky jako Collision, bez prohlížeče: `npx vite-node tests/dev/bridge-rail-cover.ts`.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { KIND } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRoads } from '../../tools/lib/road-files.mjs';

/** okolí konce, ve kterém se vzorkuje (m): u Palackého začíná zakrytí 13 m od konce kolejí */
const REACH = 25;
/** povrch ulice nejvýš o tolik pod asfaltem mostu ho ještě překreslí (m) */
const COVER = 0.005;

const read = (f: string) => readFileSync(`public/data/${f}`);
const json = (f: string) => JSON.parse(read(f).toString());
const base = decodeBase(unpackWorldSync(read('world/base.bin')));
const grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const bridges = new Bridges(base, new Terrain(grid, base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1));
bridges.group.updateMatrixWorld(true);
const ray = new THREE.Raycaster(), from = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
/** nejvyšší nakreslený díl mostu v bodě (v ose koleje jeho asfalt), jen kolem výšky mostovky */
function drawn(x: number, z: number, deck: number): number | null {
  ray.set(from.set(x, deck + 0.2, z), down);
  ray.far = 0.5;
  return ray.intersectObject(bridges.group, true)[0]?.point.y ?? null;
}
const index = new RoadIndex(readRoads('public/data/roads.bin'));

const rails = base.bridgeRails.filter((r) => r.t === 'tram' && r.bridge);
const ends: { x: number; z: number }[] = [];
for (const { p } of rails) for (const [x, z] of [[p[0], p[1]], [p[p.length - 2], p[p.length - 1]]]) {
  if (!ends.some((e) => Math.hypot(e.x - x, e.z - z) < 30)) ends.push({ x, z });
}

const SURFACES = new Set<number>([KIND.carriage, KIND.nonAsphalt, KIND.sidewalk, KIND.curb, KIND.footway, KIND.pedestrian, KIND.mosaic]);
type Tri = number[];
const cells = new Map<string, Tri[]>(), built = new Set<string>();
function need(x: number, z: number): void {
  const tx = Math.floor(x / 500), tz = Math.floor(z / 500), key = `${tx},${tz}`;
  if (built.has(key)) return;
  built.add(key);
  let tile;
  try { tile = decodeTile(unpackWorldSync(read(`world/${tileFile(tx, tz)}`))); } catch { return; }
  for (const g of index.build(tile, grid, bridges.cech?.deckAt)) {
    if (!g) continue;
    for (let i = 0; i < g.index.length; i += 3) {
      const ids = [g.index[i], g.index[i + 1], g.index[i + 2]];
      if (!SURFACES.has((g.road[ids[0] * 4 + 3] >>> 8) & 15)) continue;
      const t = ids.flatMap((j) => [g.position[j * 3], g.position[j * 3 + 1], g.position[j * 3 + 2]]);
      for (let cx = Math.floor(Math.min(t[0], t[3], t[6]) / 4); cx <= Math.floor(Math.max(t[0], t[3], t[6]) / 4); cx++) {
        for (let cz = Math.floor(Math.min(t[2], t[5], t[8]) / 4); cz <= Math.floor(Math.max(t[2], t[5], t[8]) / 4); cz++) {
          const k = `${cx},${cz}`, list = cells.get(k);
          if (list) list.push(t); else cells.set(k, [t]);
        }
      }
    }
  }
}
/** nejvyšší povrch ulice nad bodem nejvýš do `top` */
function street(x: number, z: number, top: number): number | null {
  let best: number | null = null;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of cells.get(`${Math.floor(x / 4)},${Math.floor(z / 4)}`) ?? []) {
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const y = u * ay + v * by + (1 - u - v) * cy;
    if (y <= top && (best === null || y > best)) best = y;
  }
  return best;
}

const rows = ends.map((end) => {
  let samples = 0, covered = 0, worst = 0, at = '';
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) need(end.x + dx * REACH, end.z + dz * REACH);
  for (const { p } of rails) for (let i = 0; i + 3 < p.length; i += 2) {
    const ux = p[i + 2] - p[i], uz = p[i + 3] - p[i + 1], len = Math.hypot(ux, uz);
    for (let d = 0; d < len; d += 0.4) {
      const x = p[i] + ux * d / len, z = p[i + 1] + uz * d / len;
      if (Math.hypot(x - end.x, z - end.z) > REACH) continue;
      const deck = bridges.deckAt(x, z);
      if (deck === null) continue;
      samples++;
      const y = street(x, z, deck + 0.3);
      if (y === null) continue;
      const top = drawn(x, z, deck);
      if (top === null || y < top - COVER) continue;
      covered++;
      if (y - top >= worst) { worst = y - top; at = `${x.toFixed(1)};${z.toFixed(1)}`; }
    }
  }
  return { end: `${end.x.toFixed(0)};${end.z.toFixed(0)}`, samples, covered, metres: +(covered * 0.4).toFixed(1), worstCm: +(worst * 100).toFixed(1), at };
}).sort((a, b) => b.covered - a.covered);
console.log(`konce tramvajových mostů: ${rows.length}, se zakrytím: ${rows.filter((r) => r.covered).length}`);
console.table(rows.filter((r) => r.covered));
