import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { loadBuildingIpr } from '../../src/data/ipr3d';
import { acceptedObjects, buildingFootprint, matchBuildings } from '../../tools/ipr-3d/pilot.mjs';
import { matchCompound, verifyCompounds } from '../../tools/ipr-3d/compound-buildings.mjs';
import { objectParts } from '../../tools/ipr-3d/object-parts.mjs';

const house = { id: 9, p: [0, 0, 8, 0, 8, 4, 0, 4] };
function part(id, x) {
  const ring = [[x, 0], [x + 4, 0], [x + 4, 4], [x, 4], [x, 0]];
  return {
    id, walls: [ring], invalid: [], dates: [], footprint: buildingFootprint({ p: ring.slice(0, 4).flat() }),
    faces: [[0, 2, 1], [0, 3, 2]].map(indices => ({
      kind: 1, points: indices.map(i => [ring[i][0], 10 + id, ring[i][1]]),
    })),
  };
}
const a = part(1, 0), b = part(2, 4);
function combine(parts, input = [house], all = parts) {
  const [single] = matchBuildings(input, all, [{ slot: 1, id: house.id }]);
  return { slot: 1, ...matchCompound(house, input, parts, single.candidates) };
}

it('dvě samostatná ID_BUD sdílejí jeden slot bez závislosti na pořadí zdroje', () => {
  const row = combine([a, b]);
  expect(row.candidates.map(c => c.iou)).toEqual([1, .5, .5]);
  const out = acceptedObjects([row], [a, b]);
  expect(out).toEqual(acceptedObjects([combine([a, b], [house], [b, a])], [b, a]));
  expect(out).toHaveLength(1);
  expect(out[0].faces).toEqual([...a.faces, ...b.faces]);
  expect(out[0].second.id).toBe(b.id);
  expect(() => acceptedObjects([row], [a])).toThrow();
});

it('samotné sousedství, chybějící či opakovaná část nebo změněný zdroj nestačí', () => {
  for (const pair of [[a], [a, a], [a, part(2, 5)], [a, { ...b, walls: [] }], [a, { ...b, invalid: [1] }]]) {
    expect(() => combine(pair)).toThrow();
  }
  const row = { slot: 1941, id: 179176517, iprId: 72652, secondIprId: 72873 };
  expect(() => verifyCompounds([row], [])).toThrow(/stěny/);
  expect(() => verifyCompounds([{ ...row, secondIprId: row.iprId }], [])).toThrow(/dvojice/);
});

it('ponechá ve hře i neplatného soupeře a odmítne nárok na polovinu jednoho dílu', () => {
  const rival = { ...a, id: 3, invalid: [{ type: 'Strecha' }], footprint: buildingFootprint(house) };
  expect(() => combine([a, b], [house], [a, b, rival])).toThrow(/Nejednoznačné/);
  const half = { id: 8, p: [0, 0, 2, 0, 2, 4, 0, 4] };
  expect(() => combine([a, b], [half, house])).toThrow(/Dvojí nárok/);
});

afterEach(() => vi.unstubAllGlobals());
const data = file => readFileSync('public/data/' + file);
it.each([[1, -2, 1941, 179176517, 96], [-2, -1, 4384, 182783342, 84]])(
  'aktivuje celek %i/%i bez požadavku na sousední BIN a při chybě jej celý odmítne',
  async (x, z, slot, id, count) => {
    vi.stubGlobal('crypto', webcrypto);
    const file = 't_' + x + '_' + z + '.bin';
    const catalog = JSON.parse(data('ipr-3d/manifest.p1-05.json'));
    const osm = () => Uint8Array.from(data('world/' + file)).buffer;
    let mode;
    const requested = new Set();
    vi.stubGlobal('fetch', async path => {
      if (path.endsWith('.bin')) {
        requested.add(path);
        if (mode === '404') return new Response(null, { status: 404 });
        const bytes = data(path);
        if (mode === 'hash') bytes[bytes.length - 1] ^= 1;
        return new Response(bytes);
      }
      const m = JSON.parse(data(path));
      if (m.objects) {
        m.objects.reverse();
        const obj = m.objects.find(o => o.slot === slot);
        if (mode === 'missing') delete obj.second;
        if (mode === 'changed') obj.second.id++;
        if (mode === 'duplicate') m.objects.push(obj);
      }
      return new Response(JSON.stringify(m));
    });
    for (mode of ['ok', 'missing', 'changed', 'duplicate', '404', 'hash', 'ok']) {
      const map = await loadBuildingIpr('', x, z, catalog.waterLevelAsl, catalog.terrainSha256, osm);
      if (mode === 'ok') expect(map?.get(id)).toHaveLength(count);
      else expect(map).toBeNull();
    }
    expect([...requested]).toEqual(['ipr-3d/' + file]);
  },
);

it('oba zdroje každého obrysu jsou v registru použité právě jednou', () => {
  const rows = Object.values(JSON.parse(readFileSync('src/data/iprBuildingTiles.json'))).flat();
  const ids = rows.flatMap(r => r.secondIprId === undefined ? [r.iprId] : [r.iprId, r.secondIprId]);
  // Totéž ID_BUD ve více slotech jen jako doložené díly jednoho objektu (D183), každý díl jednou.
  const parts = objectParts();
  for (const [iprId, slots] of parts) {
    expect(rows.filter(r => r.iprId === iprId || r.secondIprId === iprId).map(r => r.slot).sort((a, b) => a - b)).toEqual(slots);
  }
  const single = ids.filter(id => !parts.has(id));
  expect(new Set(single).size).toBe(single.length);
  for (const [slot, id, iprId, secondIprId] of [[1941, 179176517, 72652, 72873], [4384, 182783342, 77694, 77740]]) {
    expect(rows.filter(r => r.slot === slot || r.id === id)).toEqual([{ slot, id, iprId, secondIprId }]);
  }
});
