// Shoda osazení střech IPR (`fitIprRoof`) s jinou verzí na všech vydaných dlaždicích, číslo po čísle, a čas obou.
// Použití po změně src/world/iprRoof.ts:
//   git show origin/main:src/world/iprRoof.ts > src/world/iprRoofOld.ts
//   npx vite-node tests/offline/ipr-fit-parity.ts src/world/iprRoofOld.ts; rm src/world/iprRoofOld.ts
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildingIprLoader, iprDigest, isIprBuildingTile } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import * as now from '../../src/world/iprRoof';

const other = process.argv[2];
if (!other) throw new Error('Zadej cestu k původnímu iprRoof.ts.');
const before = await import(resolve(other)) as typeof now;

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
const { list } = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')) as { list: [number, number][] };
const { terrainSha256 } = JSON.parse(readFileSync('public/data/ipr-3d/manifest.json', 'utf8')) as { terrainSha256: string };
const load = buildingIprLoader('x/', terrain.waterLevelAsl, terrainSha256);
const different: string[] = [];
let tiles = 0, houses = 0, kept = 0, msBefore = 0, msNow = 0;
for (const [tx, tz] of list) {
  const file = `t_${tx}_${tz}.bin`;
  if (!isIprBuildingTile(file)) continue;
  const bytes = exact(new Uint8Array(unpackWorldSync(read('world/' + file))));
  const selected = await load(tx, tz, () => iprDigest(bytes));
  assert.ok(selected, `${file}: podklad IPR se nenačetl`);
  tiles++;
  const records = decodeTile(bytes).buildings;
  const fit = (m: typeof now) => {
    const faces = structuredClone(selected); // osazení může vstupní plochy změnit
    const t = performance.now();
    const ridge = m.fitRidgeRoofs(records, faces, (rec) => base(rec.p));
    const roofs = records.filter((rec) => faces.has(rec.id)).map((rec) => [rec.id, ridge?.get(rec.id) ?? m.fitIprRoof(rec, faces.get(rec.id)!, base(rec.p))] as const);
    return { roofs, ms: performance.now() - t };
  };
  // střídat pořadí, ať zahřátí JIT nezvýhodní jednu verzi
  const first = tiles % 2 ? fit(before) : fit(now), second = tiles % 2 ? fit(now) : fit(before);
  const [a, b] = tiles % 2 ? [first, second] : [second, first];
  msBefore += a.ms; msNow += b.ms;
  a.roofs.forEach(([id, roof], i) => {
    houses++;
    if (roof) kept++;
    // JSON zapíše číslo přesně, jen zápornou nulu ne; funkci výšky u křídel vynechá
    const plain = (r: typeof roof) => JSON.stringify(r, (_, v) => Object.is(v, -0) ? '-0' : v);
    if (plain(roof) !== plain(b.roofs[i][1])) different.push(`${file} ${id}`);
  });
}
console.log(`čas: původní ${msBefore.toFixed(0)} ms, nový ${msNow.toFixed(0)} ms (${(100 * (1 - msNow / msBefore)).toFixed(0)} % méně)`);
assert.deepEqual(different, [], `jiný výsledek u ${different.length} z ${houses} budov`);
console.log(`dlaždic ${tiles}, budov ${houses}, osazených střech ${kept}: výsledek shodný`);
