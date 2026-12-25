import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { courtFootprints, validCourts, validMarket } from '../../src/world/iprLodGroups';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';

const data = (file: string) => Uint8Array.from(readFileSync('public/data/world/' + file)).buffer;
const near = decodeTile(data('t_0_0.bin')).buildings;
const far = decodeLod(data('lod.bin')).tiles.find(t => !t.tx && !t.tz)!.buildings;
const owners = [173673227, 927257805];
const west = [128153, 4460726, 173673157, 173673225, 173673241, 320522906];
const east = [12549503, 927243542];

function restore(detail = near, overview = far, ids = owners) {
  const active = detail.filter(b => ids.includes(b.id));
  const sources = collectIprLodNeighbours(detail, active);
  return restoreIprLodSeams(overview, sources, new Map(active.map(b => [b.id, b])));
}

it('Havelská zachová protější okraj, společné úseky i původní dvory v obou pořadích', () => {
  for (const result of [restore(), restore([...near].reverse(), [...far].reverse())]) {
    for (const [id, indices] of [
      [128153, [0, 3, 4, 5, 6, 9, 10]],
      [173673225, [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11]],
      [173673241, [0, 1, 2, 3, 5]],
      [12549503, [0, 9, 11, 15, 16, 17, 18]],
      [927243542, [0, 1, 2, 3, 4, 8]],
    ] as const) {
      const b = near.find(d => d.id === id)!;
      expect(result.get(id)).toEqual(Float32Array.from(indices.flatMap(i => [b.p[2 * i], b.p[2 * i + 1]])));
      expect(result.courtyards?.get(id)).toEqual(b.holes ?? []);
    }
    for (const id of [4460726, 173673157, 320522906]) expect(result.get(id)).toEqual(near.find(d => d.id === id)!.p);
  }
});

it('neúplný blok, jiná kotva, překřížení nebo chybějící otvor zastaví jen příslušnou obnovu', () => {
  const a = near.find(b => b.id === 128153)!;
  const crossed = a.p.slice();
  crossed.set(a.p.subarray(10, 12), 8);
  crossed.set(a.p.subarray(8, 10), 10);
  const rest = near.filter(b => b !== a);
  const bad = far.map(b => b.id === a.id ? { ...b, p: b.p.slice() } : b);
  bad.find(b => b.id === a.id)!.p[4] += 0.01;
  for (const result of [
    restore(rest), restore([...near, a]), restore([...rest, { ...a, holes: [] }]),
    restore([...rest, { ...a, p: crossed }]), restore(near, bad),
    restore(near, far.filter(b => b.id !== 4460726)), restore(near, far, [owners[1]]),
  ]) {
    for (const id of west) expect(result.has(id)).toBe(false);
    for (const id of east) expect(result.has(id)).toBe(true);
  }
  expect(restore(near, far, []).size).toBe(0);
  const onlyWest = restore(near, far.filter(b => b.id !== 12549503));
  for (const id of east) expect(onlyWest.has(id)).toBe(false);
  for (const id of west) expect(onlyWest.has(id)).toBe(true);
});

const block = decodeTile(data('t_-3_0.bin')).buildings;
const boxes = decodeLod(data('lod.bin')).tiles.find(t => t.tx === -3 && !t.tz)!.buildings;
const market = [69194, 69195, 69197, 69193, 30325707, 30325077, 5651352, 30325074];

it('Tržiště ponechá mezi průsečíky protější hranu přehledu a zachová dvory', () => {
  const corner = block.find(b => b.id === 5651352)!.p;
  const box = boxes.find(b => b.id === 5651352)!.p;
  for (const result of [restore(block, boxes, [5651356]), restore([...block].reverse(), [...boxes].reverse(), [5651356])]) {
    expect([...result.keys()].sort()).toEqual([...market].sort());
    for (const id of market) expect(result.courtyards?.get(id)).toEqual(block.find(b => b.id === id)!.holes ?? []);
    const p = result.get(5651352)!;
    expect(p.length).toBe(corner.length + 2);
    expect(p.slice(0, 20)).toEqual(corner.slice(0, 20));
    // Obě zaokrouhlené kotvy musí ležet na obou původních úsečkách
    // v mezích poloviny úhlopříčky skutečné buňky Float32.
    for (const i of [20, 22]) {
      const x = p[i], z = p[i + 1];
      const limit = Math.hypot(2 ** -14, 2 ** -19);
      for (const [ring, j] of [[box, 4], [corner, i - 2]] as const) {
        const k = (j + 2) % ring.length;
        const dx = ring[k] - ring[j], dz = ring[k + 1] - ring[j + 1];
        const u = ((x - ring[j]) * dx + (z - ring[j + 1]) * dz) / (dx * dx + dz * dz);
        expect(u).toBeGreaterThan(0);
        expect(u).toBeLessThan(1);
        expect(Math.hypot(x - ring[j] - dx * u, z - ring[j + 1] - dz * u)).toBeLessThan(limit);
      }
    }
    expect(p[21]).toBeGreaterThan(p[23]);
    const d = block.find(b => b.id === 69197)!.p;
    const f = boxes.find(b => b.id === 69197)!.p;
    expect(result.get(69197)).toEqual(Float32Array.of(...d.slice(0, 16), ...f.slice(4)));
  }
});

it('Tržiště při ztrátě průsečíku, změně cesty nebo otvoru neobnoví ani část skupiny', () => {
  const a = block.find(b => b.id === 5651352)!;
  const other = block.find(b => b.id === 69194)!;
  const crossed = a.p.slice();
  crossed.set(a.p.subarray(8, 10), 6);
  crossed.set(a.p.subarray(6, 8), 8);
  const rest = block.filter(b => b !== a);
  for (const result of [
    restore(block, boxes, []), restore(rest, boxes, [5651356]), restore([...block, a], boxes, [5651356]),
    restore([...rest, { ...a, p: crossed }], boxes, [5651356]),
    restore([...rest, { ...a, holes: [] }], boxes, [5651356]),
    restore(block, boxes.map(b => b.id === a.id ? { ...b, p: other.p } : b), [5651356]),
    restore(block, boxes.filter(b => b.id !== 69195), [5651356]),
  ]) {
    for (const id of market) expect(result.has(id)).toBe(false);
  }
});

it('Tržiště doplní poslední úsek 69197 jen s oběma ověřenými střechami', () => {
  const d = block.find(b => b.id === 69197)!.p;
  const f = boxes.find(b => b.id === 69197)!.p;
  const ids = [69196, 5651356];
  for (const result of [restore(block, boxes, ids), restore([...block].reverse(), [...boxes].reverse(), ids)]) {
    expect([...result.keys()].sort()).toEqual([...market].sort());
    expect(result.get(69197)).toEqual(Float32Array.of(...d.slice(0, 16), ...f.slice(4), ...d.slice(94)));
    for (const id of market) expect(result.courtyards?.get(id)).toEqual(block.find(b => b.id === id)!.holes ?? []);
  }
  expect(restore(block, boxes, [69196]).size).toBe(0);
  expect(restore(block, boxes.filter(b => b.id !== 69196), ids).size).toBe(0);
  expect(restore(block.map(b => b.id === 69196 ? { ...b, p: d } : b), boxes, ids).size).toBe(0);
});

it('Nerudova vrátí oba řetězce a všechny tři dvory jen se shodnými otisky', () => {
  const detail = decodeTile(data('t_-3_-1.bin')).buildings;
  const overview = decodeLod(data('lod.bin')).tiles.find(t => t.tx === -3 && t.tz === -1)!.buildings;
  const owner = detail.find(b => b.id === 86058)!;
  const wing = detail.find(b => b.id === 85570)!;
  const adjacent = detail.find(b => b.id === 86057)!;
  const active = [owner.id];
  for (const [a, b] of [[detail, overview], [[...detail].reverse(), [...overview].reverse()]] as const) {
    expect(validCourts(courtFootprints(b), collectIprLodNeighbours(a, [owner]), owner)).toBe(true);
    const seams = restore(a, b, active);
    const p = wing.p;
    expect(seams.get(wing.id)).toEqual(Float32Array.of(...p.slice(0, 10), ...p.slice(20, 22), ...p.slice(30)));
    expect(seams.get(adjacent.id)).toEqual(adjacent.p);
    expect(seams.courtyards?.get(wing.id)).toEqual(wing.holes);
    expect(seams.courtyards?.get(adjacent.id)).toEqual(adjacent.holes);
  }

  const missing = detail.filter(b => b !== wing);
  const changed = overview.map(b => b.id === adjacent.id ? { ...b, p: wing.p } : b);
  for (const [a, b] of [
    [missing, overview], [[...detail, wing], overview], [detail, changed],
    [[...missing, { ...wing, holes: wing.holes!.slice(1) }], overview],
    [detail, overview.filter(b => b.id !== owner.id)]
  ] as const) {
    expect(validCourts(courtFootprints(b), collectIprLodNeighbours(a, [owner]), owner)).toBe(false);
    expect(restore([...a], [...b], active).size).toBe(0);
  }
  expect(restore(detail, overview, []).size).toBe(0);
});

it('Josefov aktivuje střechu jen se všemi třemi platnými sousedy přehledu', () => {
  const detail = decodeTile(data('t_-1_-1.bin')).buildings;
  const overview = decodeLod(data('lod.bin')).tiles.find(t => t.tx === -1 && t.tz === -1)!.buildings;
  const owner = detail.find(b => b.id === 30123528)!;
  for (const id of [30123529, 30123532, 30123530]) {
    const neighbour = detail.find(b => b.id === id)!;
    for (const [a, b] of [[detail, overview], [[...detail].reverse(), [...overview].reverse()]] as const) {
      const paths = collectIprLodNeighbours(a, [owner]);
      expect(validCourts(courtFootprints(b), paths, owner)).toBe(true);
      expect(restore([...a], [...b], [owner.id]).get(id)).toEqual(neighbour.p);
      expect(validCourts(courtFootprints(b.filter(o => o.id !== id)), paths, owner)).toBe(false);
      expect(validCourts(courtFootprints(b), collectIprLodNeighbours([...a, neighbour], [owner]), owner)).toBe(false);
      expect(validCourts(courtFootprints(b), collectIprLodNeighbours(a.map(x =>
        x.id === id ? { ...x, p: owner.p } : x), [owner]), owner)).toBe(false);
    }
    expect(restore(detail, overview, []).has(id)).toBe(false);
  }
});

it('D172 převezme třetí střechu Tržiště jen s oběma staršími a úplnými sousedy', () => {
  const ids = [69196, 5651356, 30325707];
  const owners = block.filter(b => ids.includes(b.id));
  const active = new Map(owners.map(rec => [rec.id, { rec }]));
  const paths = collectIprLodNeighbours(block, owners);
  const old = restore(block, boxes, ids.slice(0, 2));
  for (const [a, b] of [[block, boxes], [[...block].reverse(), [...boxes].reverse()]]) {
    expect(validMarket(courtFootprints(b), collectIprLodNeighbours(a, owners), active)).toBe(true);
    const current = restore(a, b, ids);
    expect(current.has(30325707)).toBe(false);
    for (const id of market.filter(id => id !== 30325707)) expect(current.get(id)).toEqual(old.get(id));
  }
  for (const id of ids) {
    const incomplete = new Map(active);
    incomplete.delete(id);
    expect(validMarket(courtFootprints(boxes), paths, incomplete)).toBe(false);
  }
  for (const id of [...ids, 69193, 69194]) {
    expect(validMarket(courtFootprints(boxes.filter(b => b.id !== id)), paths, active)).toBe(false);
    const duplicate = [...block, block.find(b => b.id === id)!];
    expect(validMarket(courtFootprints(boxes), collectIprLodNeighbours(duplicate, owners), active)).toBe(false);
  }
});

it('D172 v Josefově vyžaduje oba otisky dvorního souseda', () => {
  const detail = decodeTile(data('t_-1_-1.bin')).buildings;
  const overview = decodeLod(data('lod.bin')).tiles.find(t => t.tx === -1 && t.tz === -1)!.buildings;
  const owner = detail.find(b => b.id === 27820693)!;
  const paths = collectIprLodNeighbours(detail, [owner]);
  expect(validCourts(courtFootprints(overview), paths, owner)).toBe(true);
  expect(validCourts(courtFootprints(overview.filter(b => b.id !== 1321668611)), paths, owner)).toBe(false);
  expect(validCourts(courtFootprints(overview), collectIprLodNeighbours(
    detail.filter(b => b.id !== 1321668611), [owner]), owner)).toBe(false);
});
