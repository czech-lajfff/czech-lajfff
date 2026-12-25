// Spojení úlomků střech IPR na vydaných datech: tvar se nesmí hnout o víc než centimetr a krytina nesmí mít díry ani překryvy.
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { buildingIprLoader, iprDigest } from '../../src/data/ipr3d';
import { fitIprRoof } from '../../src/world/iprRoof';
import { joinRoofFaces } from '../../src/world/iprRoofFaces';
import { sampleHeight } from '../../src/world/heightfield';

const read = name => Uint8Array.from(readFileSync(new URL('../../public/data/' + name, import.meta.url)));
const TOP = 0.01, EDGE = 0.002;
// Josefov, Senovážné náměstí, Malá Strana, Staré Město a dvě dlaždice dál od centra
const TILES = [[-1, -1], [1, 0], [-3, -1], [0, 0], [1, 2], [2, -1]];
let load, terrain;

beforeAll(async () => {
  vi.stubGlobal('crypto', webcrypto); // Node 18 ho globálně nemá
  vi.stubGlobal('fetch', async file => new Response(read(String(file).replace(/\?.*/, ''))));
  const buffer = unpackTerrainSync(read('terrain.bin').buffer);
  terrain = decodeTerrain(buffer);
  load = buildingIprLoader('', terrain.waterLevelAsl, await iprDigest(buffer));
});
afterAll(() => vi.unstubAllGlobals());

/** výšky všech trojúhelníků nad bodem; `null`, když bod leží na některé hraně a krytí nejde rozhodnout */
function cover(tris, x, z) {
  const out = [];
  for (const [a, b, c, box] of tris) {
    if (x < box[0] || x > box[1] || z < box[2] || z > box[3]) continue;
    const det = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
    const s = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / det, t = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / det;
    const near = [[b, c, 1 - s - t], [a, c, s], [a, b, t]].map(([p, q, w]) => w * Math.abs(det) / Math.hypot(q[0] - p[0], q[2] - p[2]));
    if (near.every(d => d > EDGE)) out.push(a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]));
    else if (near.every(d => d > -EDGE)) return null;
  }
  return out.sort((p, q) => p - q);
}
const boxed = t => [...t, [Math.min(...t.map(p => p[0])) - EDGE, Math.max(...t.map(p => p[0])) + EDGE, Math.min(...t.map(p => p[2])) - EDGE, Math.max(...t.map(p => p[2])) + EDGE]];
const plan = ([a, b, c]) => Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;

it.each(TILES)('dlaždice %i, %i: stejná krytina z méně trojúhelníků', async (tx, tz) => {
  const packed = unpackWorldSync(read('world/' + tileFile(tx, tz)));
  const roofs = await load(tx, tz, async () => iprDigest(packed));
  let houses = 0, before = 0, after = 0, checked = 0;
  for (const rec of decodeTile(packed).buildings) {
    const faces = roofs.get(rec.id);
    if (!faces) continue;
    let base = Infinity;
    for (let i = 0; i < rec.p.length; i += 2) base = Math.min(base, sampleHeight(terrain, rec.p[i], rec.p[i + 1]));
    const roof = fitIprRoof(rec, faces, base);
    if (!roof) continue;
    const old = roof.near, joined = joinRoofFaces(old).flatMap(f => f.tris.map(t => t.map(i => f.points[i])));
    houses++; before += old.length; after += joined.length;
    // Žádný dům nezdraží a krytina má stejný půdorys.
    expect(joined.length, `${rec.id}`).toBeLessThanOrEqual(old.length);
    const size = old.reduce((s, t) => s + plan(t), 0);
    expect(Math.abs(joined.reduce((s, t) => s + plan(t), 0) - size), `${rec.id}: plocha`).toBeLessThan(0.02 + size * 1e-4);
    const lists = [old, joined].map(l => l.filter(t => plan(t) > 1e-4).map(boxed));
    // Těžiště a okolí rohů každého starého i nového trojúhelníku: stejně vrstev krytiny (žádná díra ani překryv) ve stejné výšce.
    for (const list of lists) for (const [a, b, c] of list) for (const [u, v, w] of [[1 / 3, 1 / 3, 1 / 3], [.94, .03, .03], [.03, .94, .03], [.03, .03, .94]]) {
      const x = u * a[0] + v * b[0] + w * c[0], z = u * a[2] + v * b[2] + w * c[2], [p, q] = lists.map(l => cover(l, x, z));
      if (!p || !q) continue;
      checked++;
      if (p.length !== q.length || p.some((y, i) => Math.abs(y - q[i]) > TOP)) expect.fail(`${rec.id} [${x.toFixed(2)}, ${z.toFixed(2)}]: ${p} → ${q}`);
    }
  }
  expect(houses).toBeGreaterThan(15);
  expect(checked).toBeGreaterThan(before);
  expect(after).toBeLessThan(before * 0.95);
}, 20_000);
