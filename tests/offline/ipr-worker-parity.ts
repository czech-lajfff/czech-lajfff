// Dá se osazení střech IPR přesunout do druhého workeru? Vstup i výsledek projdou `structuredClone` (totéž dělá
// postMessage) a porovnají se s výpočtem na místě: čísla, společná pole a klíče křídel. Měří i cenu předání.
// Návrh: docs/perf/druhy-worker-strechy.md. Vzorek každé 8. dlaždice, nebo celý svět po dílech souběžně:
//   npx vite-node tests/offline/ipr-worker-parity.ts [díl/dílů]      (0/1 = všechny dlaždice)
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildingIprLoader, iprDigest, isIprBuildingTile, type IprFace } from '../../src/data/ipr3d';
import type { BuildingRec } from '../../src/data/types';
import { decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, fitRidgeRoofs, type IprRoof } from '../../src/world/iprRoof';

const [part, parts] = (process.argv[2] ?? '0/8').split('/').map(Number);
assert.ok(part >= 0 && part < parts, 'díl zadej jako 0/4');
// Node 18 nemá globální crypto
if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
const exact = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const read = (file: string) => exact(readFileSync('public/data/' + file));
globalThis.fetch = (async (url: string) => new Response(read(String(url).replace(/^x\//, '')))) as typeof fetch;

const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
const base = (p: ArrayLike<number>) => {
  let y = Infinity;
  for (let k = 0; k < p.length; k += 2) y = Math.min(y, sampleHeight(terrain, p[k], p[k + 1]));
  return y;
};
/** úloha pro druhý worker: jen budovy se střechou a výšky terénu, samotný terén se nepředává */
type Job = { houses: { rec: BuildingRec; base: number }[]; faces: Map<number, IprFace[]> };
const fit = ({ houses, faces }: Job) => {
  const at = new Map(houses.map((h) => [h.rec.id, h.base]));
  const ridge = fitRidgeRoofs(houses.map((h) => h.rec), faces, (rec) => at.get(rec.id)!);
  return new Map(houses.map(({ rec, base: y }) => [rec.id, ridge?.get(rec.id) ?? fitIprRoof(rec, faces.get(rec.id)!, y)]));
};
/** JSON s odkazy: stejný objekt podruhé jen číslem, takže hlídá i sdílená pole (near = far) a klíče křídel */
const plain = (roof: IprRoof | null) => {
  const seen = new Map<object, number>();
  const walk = (v: unknown): unknown => {
    if (typeof v === 'function') throw new Error('střecha obsahuje funkci, ta se předat nedá');
    if (Object.is(v, -0)) return '-0';
    if (typeof v !== 'object' || v === null) return v === undefined || Number.isFinite(v) || typeof v !== 'number' ? v : String(v);
    if (seen.has(v)) return `#${seen.get(v)}`;
    seen.set(v, seen.size);
    if (v instanceof Map) return ['Map', ...[...v].map((e) => e.map(walk))];
    return Array.isArray(v) ? v.map(walk) : Object.entries(v).map(([k, x]) => [k, walk(x)]);
  };
  return JSON.stringify(walk(roof));
};

const { list } = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')) as { list: [number, number][] };
const { terrainSha256 } = JSON.parse(readFileSync('public/data/ipr-3d/manifest.json', 'utf8')) as { terrainSha256: string };
const load = buildingIprLoader('x/', terrain.waterLevelAsl, terrainSha256);
let tiles = 0, houses = 0, kept = 0, wings = 0, fitMs = 0, copyMs = 0;
for (const [i, [tx, tz]] of list.filter(([x, z]) => isIprBuildingTile(`t_${x}_${z}.bin`)).entries()) {
  if (i % parts !== part) continue;
  const file = `t_${tx}_${tz}.bin`, bytes = exact(new Uint8Array(unpackWorldSync(read('world/' + file))));
  const faces = await load(tx, tz, () => iprDigest(bytes));
  assert.ok(faces, `${file}: podklad IPR se nenačetl`);
  tiles++;
  const job: Job = { faces, houses: decodeTile(bytes).buildings.filter((rec) => faces.has(rec.id)).map((rec) => ({ rec, base: base(rec.p) })) };
  let t = performance.now();
  const sent = structuredClone(job); // před výpočtem, osazení může vstup změnit
  copyMs += performance.now() - t;
  t = performance.now();
  const here = fit(job);
  fitMs += performance.now() - t;
  const there = fit(sent);
  t = performance.now();
  const back = structuredClone(there);
  copyMs += performance.now() - t;
  for (const [id, roof] of here) {
    houses++;
    if (roof) kept++;
    if (roof?.wing) wings++;
    assert.equal(plain(back.get(id) ?? null), plain(roof), `${file} ${id}: jiná střecha po předání`);
  }
}
console.log(`díl ${part}/${parts}: dlaždic ${tiles}, budov ${houses}, střech ${kept}, z toho s křídlem ${wings}: shodné`);
console.log(`výpočet ${fitMs.toFixed(0)} ms, předání tam i zpět ${copyMs.toFixed(0)} ms (${(100 * copyMs / fitMs).toFixed(1)} %)`);
