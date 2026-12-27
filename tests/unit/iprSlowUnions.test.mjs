import { preparedTest } from '../lib/preparedTest';
// Dva domy, kterým postupné sjednocování rovin vyčerpalo mez polygon-clippingu a stavba střechy trvala sekundy.
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import polygon from 'polygon-clipping';
import { buildingIprLoader, iprDigest } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';

const read = name => Uint8Array.from(readFileSync(new URL('../../public/data/' + name, import.meta.url)));
let load, terrain;
beforeAll(async () => {
  vi.stubGlobal('crypto', webcrypto); // Node 18 ho globálně nemá
  vi.stubGlobal('fetch', async file => new Response(read(String(file).replace(/\?.*/, ''))));
  const buffer = unpackTerrainSync(read('terrain.bin').buffer);
  terrain = decodeTerrain(buffer);
  load = buildingIprLoader('', terrain.waterLevelAsl, await iprDigest(buffer));
});
afterAll(() => vi.unstubAllGlobals());

const plan = ([a, b, c]) => Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
/** výšky krytiny nad bodem; null do 2 mm od hrany některého trojúhelníku, kde krytí nejde rozhodnout */
const tops = (mesh, x, z) => {
  const out = [];
  for (const [a, b, c] of mesh) {
    const w = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
    const u = w(b, c), v = w(c, a), t = w(a, b), d = u + v + t;
    const near = [[u, b, c], [v, c, a], [t, a, b]].map(([k, p, q]) => k * Math.sign(d) / Math.hypot(q[0] - p[0], q[2] - p[2]));
    if (near.every(k => k > 0.002)) out.push((u * a[1] + v * b[1] + t * c[1]) / d);
    else if (near.every(k => k > -0.002)) return null;
  }
  return out;
};

for (const [id, tx, tz, near, far, farJoins] of [[114543333, 9, 1, 76, 55, 31], [49732377, 2, 7, 29, 20, 6]]) preparedTest(`dům ${id}: krytina zdálky bez děr, překryvů a posunu obrysu`, 5, async function* () {
  const packed = unpackWorldSync(read('world/' + tileFile(tx, tz)));
  const faces = (await load(tx, tz, async () => iprDigest(packed))).get(id);
  const rec = decodeTile(packed).buildings.find(b => b.id === id);
  let base = Infinity;
  for (let i = 0; i < rec.p.length; i += 2) base = Math.min(base, sampleHeight(terrain, rec.p[i], rec.p[i + 1]));
  yield;
  const union = vi.spyOn(polygon, 'union');
  const roof = fitIprRoof(rec, faces, base);
  // Žádné sjednocení nesmí skončit výjimkou po vyčerpání meze.
  expect(union.mock.results.filter(r => r.type === 'throw')).toEqual([]);
  union.mockRestore();
  expect([roof.near.length, roof.far.length, roof.farJoins.length]).toEqual([near, far, farJoins]);
  const sum = mesh => mesh.reduce((s, t) => s + plan(t), 0);
  yield;
  expect(sum(roof.far)).toBeCloseTo(sum(roof.near), 6);
  // V síti po 20 cm i metr za obrysem: tam, kde leží krytina zblízka, je i zdálky právě jedna a nejvýš o toleranci
  // sloučených rovin jinde; mimo obrys žádná.
  const xs = rec.p.filter((_, i) => i % 2 === 0), zs = rec.p.filter((_, i) => i % 2);
  const columns = [];
  for (let x = Math.min(...xs) - 1; x < Math.max(...xs) + 1; x += 0.2) columns.push(x);
  const quarter = Math.ceil(columns.length / 4);
  let inside = 0;
  for (const [i, x] of columns.entries()) {
    if (i && i % quarter === 0) yield;
    for (let z = Math.min(...zs) - 1; z < Math.max(...zs) + 1; z += 0.2) {
      const h = tops(roof.near, x, z), g = tops(roof.far, x, z);
      if (!h || !g) continue;
      if (g.length !== h.length || h.length > 1 || (h.length && Math.abs(h[0] - g[0]) > 0.08)) expect.fail(`[${x}, ${z}]: ${h} → ${g}`);
      inside += h.length;
    }
  }
  expect(inside).toBeGreaterThan(sum(roof.near) / 0.04 * 0.8);
});
