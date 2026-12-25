import { describe, expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile, encodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { fitIprRoof } from '../../src/world/iprRoof';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const mesh = triangles => ({
  position: Float32Array.from(triangles.flat(2)),
  index: Uint16Array.from({ length: 3 * triangles.length }, (_, i) => i),
});

// Lokální řez podél x, první dům je jižně (+z), druhý severně.
// body = [vzdálenost, výška]; délka společné hrany nemusí být stejná.
function house(id, points, walls = [], reverse = false) {
  const z = id === 1 ? 4 : -4;
  const ring = [...points.map(([x]) => [x, 0]), [points.at(-1)[0], z], [points[0][0], z]];
  const rec = { id, p: (reverse ? ring.reverse() : ring).flat() };
  const roof = points.slice(1).map(([x, y], i) => {
    const tri = [[...points[i], 0], [x, y, 0], [x, y, z]];
    return z > 0 ? tri.reverse() : tri;
  });
  const lod0 = mesh([...roof, ...walls]);
  return { rec, lod0, lod1: lod0 };
}

function wall(start, end, low, high) {
  const a = [start, low, 0], b = [end, low, 0], c = [end, high, 0], d = [start, high, 0];
  return [[a, b, c], [a, c, d]];
}

const south = () => house(1, [[0, 10], [10, 10]]);
const north = walls => house(2, [[0, 15], [10, 15]], walls);
const length = spans => spans.reduce((sum, { from, to }) => sum + to.s - from.s, 0);
const samples = spans => spans.flatMap(s => [s.from, s.to]);

describe('Společná hrana dvou střech', () => {
  it('shodná rovina i při částečném překryvu, jiném členění a obrácení obrysů', () => {
    const a = house(1, [[0, 10], [10, 15]]);
    const b = house(2, [[2, 11], [4, 12], [8, 14]], [], true);
    for (const pair of [[a, b], [b, a]]) {
      const rows = partyWalls(pair);
      expect(rows).toHaveLength(2);
      expect(rows.flatMap(r => r.lod0).every(s => s.state === 'shoda')).toBe(true);
      expect(length(rows.flatMap(r => r.lod0))).toBeCloseTo(6);
    }
  });

  it('největší otvor je u lomu, ne v polovině ani na koncích', () => {
    const b = house(2, [[0, 10], [3, 16], [10, 10]]);
    b.rec.p = north([]).rec.p; // Lom krytiny uvnitř jediné hrany OSM.
    const [row] = partyWalls([south(), b], 185.1);
    const peak = samples(row.lod0).find(p => p.open === 6);
    expect(peak).toMatchObject({ s: 3, xz: [3, 0], y: [195.1, 201.1] });
    expect(length(row.lod0.filter(s => s.state === 'otevřený'))).toBeCloseTo(10 * (1 - 0.001 / 6), 6);
    expect(row.towardB[1]).toBe(-1);
  });

  it('svislý schod krytý dvěma překrývajícími se pásy, bez závislosti na pořadí domů', () => {
    const b = north([...wall(0, 10, 9, 13), ...wall(0, 10, 12, 15)]);
    for (const pair of [[south(), b], [b, south()]]) {
      const [row] = partyWalls(pair);
      expect(length(row.lod0)).toBeCloseTo(10);
      expect(row.lod0.every(s => s.state === 'krytý')).toBe(true);
      expect(samples(row.lod0).every(p => p.step === 5 && p.open === 0)).toBe(true);
    }
  });

  it('odvrácené indexy nezamění s chybějící geometrií; LOD posoudí zvlášť', () => {
    const b = north(wall(0, 10, 10, 15).map(t => t.reverse()));
    b.lod1 = north([]).lod0;
    const [row] = partyWalls([south(), b]);
    expect(row.lod0.every(s => s.state === 'odvrácený' && s.from.back === 5 && s.from.open === 0)).toBe(true);
    expect(row.lod1[0]).toMatchObject({ state: 'otevřený', higher: 1, from: { open: 5, back: 0 } });
  });

  it('měří skutečný otvor mezi dvěma pásy jen uvnitř hrany', () => {
    const [row] = partyWalls([south(), north([
      ...wall(0, 10, 9, 11), ...wall(0, 10, 13, 16), ...wall(0, 2, 11, 13), ...wall(3, 10, 11, 13),
    ])]);
    const gap = row.lod0.filter(s => s.state === 'otevřený');
    expect(gap[0].from.s).toBe(2);
    expect(length(gap)).toBeCloseTo(1);
    expect(samples(gap).every(p => p.open === 2)).toBe(true);
  });

  it('započte průsečík hran stěn, i když obě krajní svislice jsou zakryté', () => {
    // Dva trojúhelníky od země do 15 m na opačných koncích.
    const [row] = partyWalls([south(), north([
      [[0, 10, 0], [10, 10, 0], [10, 15, 0]],
      [[0, 10, 0], [10, 10, 0], [0, 15, 0]],
    ])]);
    expect(samples(row.lod0)).toContainEqual(expect.objectContaining({ s: 5, open: 2.5 }));
    expect(length(row.lod0.filter(s => s.state === 'otevřený'))).toBeCloseTo(9.996, 6);
  });

  it('zachytí průsečík dvou sklonů uvnitř úseku a změnu vyšší strany', () => {
    const [row] = partyWalls([south(), house(2, [[0, 8], [10, 13]])]);
    expect(row.lod0.filter(s => s.state === 'otevřený').map(s => s.higher)).toEqual([0, 1]);
    expect(samples(row.lod0)).toContainEqual(expect.objectContaining({ s: 4, step: 0 }));
  });

  it('šikmá hrana má délku v půdorysu a normálu od A k B', () => {
    const pair = [south(), north(wall(0, 10, 10, 15))];
    for (const { rec, lod0 } of pair) {
      for (const [arr, stride] of [[rec.p, 2], [lod0.position, 3]]) {
        for (let i = 0; i < arr.length; i += stride) {
          const j = i + stride - 1, x = arr[i], z = arr[j];
          arr[i] = 0.6 * x - 0.8 * z;
          arr[j] = 0.8 * x + 0.6 * z;
        }
      }
    }
    const [row] = partyWalls(pair);
    expect(row.length).toBeCloseTo(10);
    expect(row.towardB).toEqual([0.8, -0.6]);
    expect(row.lod0.every(s => s.state === 'krytý')).toBe(true);
  });

  it('roh, stejná strana ani oddělené obrysy nejsou společná hrana', () => {
    expect(partyWalls([south(), house(2, [[10, 15], [12, 15]])])).toEqual([]);
    expect(partyWalls([south(), south()])).toEqual([]);
    const b = north([]);
    b.rec.p = b.rec.p.map((v, i) => i % 2 ? v - 1 : v);
    expect(partyWalls([south(), b])).toEqual([]);
  });

  it('blízká mimoběžná hrana a chybějící profil mají neznámý stav', () => {
    const b = north([]);
    b.rec.p[3] = -0.03;
    const [near] = partyWalls([south(), b]);
    expect(near.exact).toBe(false);
    expect(near.offset[1]).toBeCloseTo(0.03);
    expect(near.lod0[0].state).toBe('neznámý');
    const [missing] = partyWalls([south(), { rec: north([]).rec }]);
    expect(missing.lod1[0]).toMatchObject({ state: 'neznámý', from: { y: [10, null] } });
    expect(missing.lod1[0].from).not.toHaveProperty('open');
  });

  it('přes x = 0: obě produkční LOD po ořezu a kvantování OSM i IPR3', () => {
    const buildings = [-1, 0].map((tx, i) => {
      const x = tx * 5, id = i + 1, y = i ? 12.06 : 10.04;
      const rec = { id, h: 10, p: [x, 1.02, x + 5, 1.02, x + 5, 9.04, x, 9.04] };
      const world = decodeTile(encodeTile({ tx, tz: 0, buildings: [rec], roads: [], rails: [], areas: [], pois: [], trees: [] }));
      const b = world.buildings[0];
      const v = [[x, y, 1.02], [x + 5, y, 1.02], [x + 5, y, 9.04], [x, y, 9.04]];
      const faces = [[0, 2, 1], [0, 3, 2]].map(indices => ({ kind: 1, points: indices.map(k => v[k]) }));
      const [file] = encodeTiles([{ slot: id, faces }]);
      const decoded = decodeIprTile(Uint8Array.from(file.bytes).buffer, tx, 0);
      const info = { rec: b, base: 0, top: b.h, iprRoof: fitIprRoof(b, decoded.get(id), 0) };
      expect(info.iprRoof).toBeTruthy();
      return {
        rec: b, tile: tileFile(tx, 0),
        lod0: buildTileGeometry([info], () => false),
        lod1: buildLodGeometry([{ b, base: 0, tx, tz: 0 }], undefined, true, new Map([[id, info]])),
      };
    });
    const [row] = partyWalls(buildings);
    expect(row.pair.map(b => b.tile)).toEqual(['t_-1_0.bin', 't_0_0.bin']);
    expect(row.from).toEqual([0, 1]);
    expect(row.to).toEqual([0, 9]);
    for (const spans of [row.lod0, row.lod1]) {
      expect(length(spans)).toBeCloseTo(8);
      expect(spans.every(s => s.state === 'krytý')).toBe(true);
      expect(spans[0].from.step).toBeCloseTo(2.1, 5);
    }
  });
});
