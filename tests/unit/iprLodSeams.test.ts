import { readFileSync } from 'node:fs';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { describe, expect, it } from 'vitest';
import type { BuildingRec } from '../../src/data/types';
import type { IprFace } from '../../src/data/ipr3d';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';

const rec = (id: number, p: number[], extra?: Partial<BuildingRec>): BuildingRec => ({
  id, p: Float32Array.from(p), h: 12, ...extra,
});
const ipr = rec(1, [0, 0, 4, 0, 5, 5, 4, 10, 0, 10]);
const coarseIpr = rec(1, [0, 0, 4, 0, 4, 10, 0, 10]);
const neighbour = rec(2, [4, 0, 9, 0, 10, 4, 9, 10, 4, 10, 5, 5]);
const coarseNeighbour = rec(2, [4, 0, 9, 0, 9, 10, 4, 10]);
const expected = [4, 0, 9, 0, 9, 10, 4, 10, 5, 5];
const active = new Map([[1, ipr]]);

describe('společný styk IPR a zjednodušeného LOD1', () => {
  it('vrátí pouze vrcholy celé sdílené cesty a uchová kopii jediného souseda', () => {
    const unrelated = rec(3, [20, 0, 30, 0, 30, 10, 20, 10]);
    const neighbours = collectIprLodNeighbours([unrelated, ipr, neighbour], [ipr]);
    expect([...neighbours.keys()]).toEqual([2]);
    expect(neighbours.get(2)!.buffer).not.toBe(neighbour.p.buffer);
    const fixed = restoreIprLodSeams([coarseIpr, coarseNeighbour, unrelated], neighbours, active);
    expect([...fixed.keys()]).toEqual([2]);
    expect(Array.from(fixed.get(2)!)).toEqual(expected);
    expect(Array.from(coarseNeighbour.p)).toEqual([4, 0, 9, 0, 9, 10, 4, 10]);
  });

  it('platí i pro opačný směr obrysu a zápis s jiným počátečním bodem', () => {
    const reversedNeighbour = rec(2, [9, 10, 10, 4, 9, 0, 4, 0, 5, 5, 4, 10]);
    const reversedIpr = rec(1, [5, 5, 4, 0, 0, 0, 0, 10, 4, 10]);
    const neighbours = collectIprLodNeighbours([reversedNeighbour, reversedIpr], [reversedIpr]);
    const fixed = restoreIprLodSeams([coarseNeighbour, coarseIpr], neighbours, new Map([[1, reversedIpr]]));
    expect(Array.from(fixed.get(2)!)).toEqual(expected);
  });

  it('obnoví nezávislé tětivy více sousedů, i kolem jednoho domu', () => {
    const house = rec(1, [0, 0, 4, 0, 5, 5, 4, 10, 0, 10, -1, 5]);
    const west = rec(3, [-4, 0, 0, 0, -1, 5, 0, 10, -4, 10]);
    const reducedWest = rec(3, [-4, 0, 0, 0, 0, 10, -4, 10]);
    const neighbours = collectIprLodNeighbours([house, neighbour, west], [house]);
    const fixed = restoreIprLodSeams([coarseIpr, coarseNeighbour, reducedWest], neighbours, new Map([[1, house]]));
    expect(Array.from(fixed.get(2)!)).toEqual(expected);
    expect(fixed.get(3)).toEqual(west.p);
  });

  it('dvůr neotvírá ani nezavírá bez odpovídající společné tětivy v LOD1', () => {
    const courtyard = rec(1, [-10, -10, 20, -10, 20, 20, -10, 20], { holes: [neighbour.p] });
    const neighbours = collectIprLodNeighbours([courtyard, neighbour], [courtyard]);
    expect(neighbours.has(2)).toBe(true);
    const fixed = restoreIprLodSeams([courtyard, coarseNeighbour], neighbours, new Map([[1, courtyard]]));
    expect(fixed.size).toBe(0);
    expect(courtyard.holes![0]).toBe(neighbour.p);
  });

  it('odmítne částečný, posunutý, neověřený či dvojí nárok', () => {
    const candidates = collectIprLodNeighbours([ipr, neighbour], [ipr]);
    const nearMatch = rec(1, [0, 0, 4, 0, 5.02, 5, 4, 10, 0, 10]);
    const halfMatch = rec(1, [0, 0, 4, 0, 5, 5, 3.8, 10, 0, 10]);
    const duplicate = { ...ipr, id: 3 };
    for (const roofs of [new Map(), new Map([[1, nearMatch]]), new Map([[1, halfMatch]]),
      new Map([[1, ipr], [3, duplicate]])]) {
      expect(restoreIprLodSeams([coarseIpr, coarseNeighbour], candidates, roofs).size).toBe(0);
    }
    const duplicateLodRecord = { ...coarseNeighbour, id: 4 };
    expect(restoreIprLodSeams([coarseIpr, coarseNeighbour, duplicateLodRecord], candidates, active).size).toBe(0);
    const sameLodId = { ...neighbour, id: neighbour.id + 2 ** 32 };
    expect(collectIprLodNeighbours([ipr, neighbour, sameLodId], [ipr]).size).toBe(0);
  });

  it('odmítne výsledek, kde by obnovená cesta protla jinou tětivu', () => {
    const a = rec(1, [-1, 0, 0, 0, 5, 2, 0, 4, -1, 4]);
    const short = rec(1, [-1, 0, 0, 0, 0, 4, -1, 4]);
    const full = rec(2, [0, 0, 4, 0, 6, 2, 4, 4, 0, 4, 5, 2]);
    const reduced = rec(2, [0, 0, 4, 0, 4, 4, 0, 4]);
    const neighbours = collectIprLodNeighbours([a, full], [a]);
    expect(restoreIprLodSeams([short, reduced], neighbours, new Map([[1, a]])).size).toBe(0);
  });

  it('sestaví sousedův plochý blok se stejnou výškou a líci, fallback ponechá beze změny', () => {
    const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });
    // Střecha v celé šířce umožní osadit v testu užší lomený obrys.
    const faces = [
      face([-1, 14, -1], [6, 14, 11], [6, 14, -1]),
      face([-1, 14, -1], [-1, 14, 11], [6, 14, 11]),
    ];
    const iprRoof = fitIprRoof(ipr, faces, 0);
    expect(iprRoof).toBeTruthy();
    const roofs = new Map([[1, { rec: ipr, base: 0, top: 12, iprRoof: iprRoof! }]]);
    const list = [coarseIpr, coarseNeighbour].map(b => ({ b, base: 0, tx: 0, tz: 0 }));
    const neighbours = collectIprLodNeighbours([ipr, neighbour], [ipr]);
    const fixed = buildLodGeometry(list, undefined, true, roofs, neighbours)!;
    const fallback = buildLodGeometry(list, undefined, true)!;
    expect(buildLodGeometry(list, undefined, true, undefined, neighbours)).toEqual(fallback);
    const unchanged = buildLodGeometry(list, undefined, true, roofs)!;
    expect(fixed.index.length - unchanged.index.length).toBe(9); // dvě stěny a trojúhelník střechy místo jedné stěny
    for (let i = unchanged.position.length - 4 * (4 + 1) * 3; i < fixed.position.length; i += 3) {
      expect([-3, 12]).toContain(fixed.position[i + 1]);
    }
  });
});

it('Břetislavova obnoví sedm styků a jediný vrchol dvora pouze společně s aktivní střechou', () => {
  const read = (file: string) => Uint8Array.from(readFileSync('public/data/world/' + file)).buffer;
  const detail = decodeTile(read('t_-4_-1.bin')).buildings;
  const lod = decodeLod(read('lod.bin')).tiles.find(t => t.tx === -4 && t.tz === -1)!.buildings;
  const house = detail.find(b => b.id === 31616970)!;
  const wing = detail.find(b => b.id === 672991906)!;
  const court = detail.find(b => b.id === 430503885)!;
  const roofs = new Map([[house.id, house]]);
  const neighbours = collectIprLodNeighbours(detail, [house]);
  const fix = restoreIprLodSeams(lod, neighbours, roofs);
  expect(fix.size).toBe(2);
  expect(fix.get(wing.id)).toEqual(wing.p);
  const old = lod.find(b => b.id === court.id)!;
  expect(fix.get(court.id)).toEqual(Float32Array.of(...old.p.slice(0, 6), ...court.p.slice(6, 8), ...old.p.slice(6)));
  expect(restoreIprLodSeams(lod, neighbours, new Map()).size).toBe(0);
  const moved = { ...old, p: old.p.slice() };
  moved.p[4] += 0.1;
  for (const invalid of [lod.filter(b => b.id !== 672991905), [...lod, old], lod.map(b => b === old ? moved : b)]) {
    expect(restoreIprLodSeams(invalid, neighbours, roofs).size).toBe(0);
  }
  const missing = new Map(neighbours);
  missing.delete(court.id);
  expect(restoreIprLodSeams(lod, missing, roofs).size).toBe(0);
  const duplicate = new Map(roofs).set(1, { ...house, id: 1 });
  expect(restoreIprLodSeams(lod, neighbours, duplicate).size).toBe(0);
});

it('Tržiště vrátí obrys křídla a dva úseky u sv. Prokopa jen se všemi vazbami', () => {
  const read = (file: string) => Uint8Array.from(readFileSync('public/data/world/' + file)).buffer;
  const detail = decodeTile(read('t_-3_0.bin')).buildings;
  const lod = decodeLod(read('lod.bin')).tiles.find(t => t.tx === -3 && t.tz === 0)!.buildings;
  const house = detail.find(b => b.id === 73785)!;
  const wing = detail.find(b => b.id === 30790266)!;
  const church = detail.find(b => b.id === 4440569)!;
  const roofs = new Map([[house.id, house]]);
  const neighbours = collectIprLodNeighbours(detail, [house]);
  const fix = restoreIprLodSeams(lod, neighbours, roofs);
  expect(fix.size).toBe(2);
  expect(fix.get(wing.id)).toEqual(wing.p);
  expect(fix.get(church.id)).toEqual(Float32Array.of(...church.p.slice(0, 10),
    ...church.p.slice(18, 20), ...church.p.slice(28)));
  expect(restoreIprLodSeams(lod, neighbours, new Map()).size).toBe(0);
  const collision = collectIprLodNeighbours([...detail, { ...house, id: house.id + 2 ** 32 }], [house]);
  expect(restoreIprLodSeams(lod, collision, roofs).size).toBe(0);
  const closed = new Map([[house.id, { ...house, holes: [] }]]);
  expect(restoreIprLodSeams(lod, neighbours, closed).size).toBe(0);
  for (const b of [wing, church]) {
    const old = lod.find(o => o.id === b.id)!;
    const moved = { ...old, p: old.p.slice() };
    moved.p[0] += .1;
    for (const bad of [lod.filter(o => o !== old), [...lod, old], lod.map(o => o === old ? moved : o)]) {
      expect(restoreIprLodSeams(bad, neighbours, roofs).size).toBe(0);
    }
    const duplicate = collectIprLodNeighbours([...detail, { ...b, id: b.id + 2 ** 32 }], [house]);
    expect(restoreIprLodSeams(lod, duplicate, roofs).size).toBe(0);
    const changed = b.p.slice();
    changed[1] += .1;
    expect(restoreIprLodSeams(lod, new Map(neighbours).set(b.id, changed), roofs).size).toBe(0);
  }
  expect(restoreIprLodSeams(lod, neighbours, new Map(roofs).set(1, { ...house, id: 1 })).size).toBe(0);
});

it('Václavské náměstí vrátí souseda pouze proti oběma úsekům jediné aktivní střechy', () => {
  const read = (file: string) => Uint8Array.from(readFileSync('public/data/world/' + file)).buffer;
  const detail = decodeTile(read('t_0_1.bin')).buildings;
  const lod = decodeLod(read('lod.bin')).tiles.find(t => t.tx === 0 && t.tz === 1)!.buildings;
  const house = detail.find(b => b.id === 30249560)!;
  const wing = detail.find(b => b.id === 30249558)!;
  expect(wing.p.slice(4, 10)).toEqual(Float32Array.of(...house.p.slice(22), ...house.p.slice(20, 22), ...house.p.slice(18, 20)));
  const roofs = new Map([[house.id, house]]);
  const neighbours = collectIprLodNeighbours(detail, [house]);
  expect(restoreIprLodSeams(lod, neighbours, roofs)).toEqual(new Map([[wing.id, wing.p]]));
  expect(restoreIprLodSeams(lod, neighbours, new Map()).size).toBe(0);
  expect(restoreIprLodSeams(lod, neighbours, new Map(roofs).set(1, { ...house, id: 1 })).size).toBe(0);
  for (const b of [house, wing]) {
    const old = lod.find(o => o.id === b.id)!;
    const moved = { ...old, p: old.p.slice() };
    moved.p[0] += .1;
    for (const bad of [lod.filter(o => o !== old), [...lod, old], lod.map(o => o === old ? moved : o)]) {
      expect(restoreIprLodSeams(bad, neighbours, roofs).size).toBe(0);
    }
    const duplicate = collectIprLodNeighbours([...detail, { ...b, id: b.id + 2 ** 32 }], [house]);
    expect(restoreIprLodSeams(lod, duplicate, roofs).size).toBe(0);
  }
  for (const i of [18, 22]) {
    const p = house.p.slice();
    p[i] += .1;
    expect(restoreIprLodSeams(lod, neighbours, new Map([[house.id, { ...house, p }]])).size).toBe(0);
  }
  const courtyard = collectIprLodNeighbours([{ ...wing, holes: [wing.p] }, house], [house]);
  expect(restoreIprLodSeams(lod, courtyard, roofs).size).toBe(0);
});

it('D104 vrátí pouze hranu protější 4265915, druhou tětivu u 4265916 zachová', () => {
  const read = (file: string) => Uint8Array.from(readFileSync('public/data/world/' + file)).buffer;
  const detail = decodeTile(read('t_0_1.bin')).buildings;
  const lod = decodeLod(read('lod.bin')).tiles.find(t => t.tx === 0 && t.tz === 1)!.buildings;
  const house = detail.find(b => b.id === 4265915)!;
  const wing = detail.find(b => b.id === 27909257)!;
  const roofs = new Map([[house.id, house]]);
  const neighbours = collectIprLodNeighbours(detail, [house]);
  const path = restoreIprLodSeams(lod, neighbours, roofs).get(wing.id)!;
  expect([...path]).toEqual([...wing.p.slice(0, 2), ...wing.p.slice(6)]);
  expect([...path.slice(4, 10)]).toEqual([...house.p.slice(4, 10)]);
  expect(restoreIprLodSeams(lod, neighbours, new Map()).has(wing.id)).toBe(false);
  for (const b of [house, wing]) {
    const duplicate = collectIprLodNeighbours([...detail, { ...b, id: b.id + 2 ** 32 }], [house]);
    expect(restoreIprLodSeams(lod, duplicate, roofs).has(wing.id)).toBe(false);
    const changed = lod.map(o => {
      if (o.id !== b.id) return o;
      const p = o.p.slice();
      p[0] += .1;
      return { ...o, p };
    });
    expect(restoreIprLodSeams(changed, neighbours, roofs).has(wing.id)).toBe(false);
  }
});

it.each([
  [112, 0, 0, 31776143, 31776829],
  [142, -1, -1, 141898348, 141898353],
])('D%i vrátí protější obrys jen s ověřeným domem a přehledem', (_, tx, tz, id, other) => {
  const read = (file: string) => Uint8Array.from(readFileSync('public/data/world/' + file)).buffer;
  const detail = decodeTile(read(`t_${tx}_${tz}.bin`)).buildings;
  const lod = decodeLod(read('lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz)!.buildings;
  const house = detail.find(b => b.id === id)!;
  const wing = detail.find(b => b.id === other)!;
  const roofs = new Map([[house.id, house]]);
  const neighbours = collectIprLodNeighbours(detail, [house]);
  const path = restoreIprLodSeams(lod, neighbours, roofs).get(wing.id)!;
  expect(path).toEqual(wing.p);
  expect(path).not.toEqual(lod.find(b => b.id === wing.id)!.p);
  expect(restoreIprLodSeams(lod, neighbours, new Map()).has(wing.id)).toBe(false);
  for (const b of [house, wing]) {
    const duplicate = collectIprLodNeighbours([...detail, { ...b, id: b.id + 2 ** 32 }], [house]);
    expect(restoreIprLodSeams(lod, duplicate, roofs).has(wing.id)).toBe(false);
    const changed = lod.map(o => {
      if (o.id !== b.id) return o;
      const p = o.p.slice();
      p[0] += .1;
      return { ...o, p };
    });
    expect(restoreIprLodSeams(changed, neighbours, roofs).has(wing.id)).toBe(false);
  }
});
