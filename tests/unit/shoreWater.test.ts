import { describe, expect, it } from 'vitest';
import { houseEdges, SHORE_REACH, ShoreWater, shoreWater } from '../../src/world/shoreWater';
import type { AreaRec } from '../../src/data/types';

const river = (p: number[], holes: number[][] = []): AreaRec => ({ id: 1, k: 'water', p: Float32Array.from(p), holes: holes.map((h) => Float32Array.from(h)) }) as unknown as AreaRec;
const inside = (x: number, z: number) => x > 0 && x < 40 && z > 0 && z < 40;
const mask = (wet: (x: number, z: number) => boolean) => ({ cell: 4, levels: new Float32Array([0, 2]), pool: (x: number, z: number) => (wet(x, z) ? 1 : 0) });
const run = (area: AreaRec, floor: (x: number, z: number) => number, wet = inside) => {
  const quads: number[][] = [];
  shoreWater([area], mask(wet), floor, (q, pool) => { expect(pool).toBe(1); quads.push(q); });
  return quads;
};
const square = [0, 0, 40, 0, 40, 40, 0, 40], back = [0, 40, 40, 40, 40, 0, 0, 0];

describe('lem hladiny ke břehu (#1368)', () => {
  it('sahá od obrysu až za místo, kde terén protne hladinu, bez ohledu na směr obrysu', () => {
    // východní břeh vystoupá nad hladinu (2 m) 6 m za obrysem, ostatní hned
    const floor = (x: number, z: number) => (x >= 40 && z > -1 && z < 41 ? (x < 46 ? 0 : 3) : inside(x, z) ? -1 : 3);
    for (const p of [square, back]) {
      const quads = run(river(p), floor).filter((q) => q[0] === 40 && q[2] === 40);
      expect(quads.reduce((sum, q) => sum + Math.abs(q[3] - q[1]), 0)).toBeCloseTo(40); // celá hrana bez mezer
      for (const q of quads) for (const x of [q[4], q[6]]) { expect(x).toBeGreaterThanOrEqual(46); expect(x).toBeLessThan(47.5); }
    }
  });
  it('nevznikne u zdi, v nížině bez břehu ani na společné hraně dvou ploch', () => {
    expect(run(river(square), (x, z) => (inside(x, z) ? -1 : 3))).toHaveLength(0);
    expect(run(river(square), (x, z) => (Math.max(-x, x - 40, -z, z - 40) < SHORE_REACH + 1 ? -1 : 3))).toHaveLength(0);
    expect(run(river(square), (x, z) => (x > 40 || inside(x, z) ? -1 : 3), (x, z) => x > 0 && z > 0 && z < 40)).toHaveLength(0);
  });
  it('za zdí a obrubou voda nestojí', () => {
    const quads: number[][] = [];
    const floor = (x: number, z: number) => (x >= 40 && x < 46 && z > -1 && z < 41 ? 0 : inside(x, z) ? -1 : 3);
    shoreWater([river(square)], mask(inside), floor, (q) => { if (q[0] === 40 && q[2] === 40) quads.push(q); }, (x, z, island) => x === 40 && z < 20 && !island);
    expect(quads.length).toBeGreaterThan(0);
    expect(Math.min(...quads.flatMap((q) => [q[1], q[3]]))).toBe(20);
  });
  it('u jezu se rozdělí podle hladin, horní voda nepřesáhne pod něj', () => {
    const quads: [number[], number][] = [];
    const weir = { cell: 4, levels: new Float32Array([0, 2, 0.5]), pool: (x: number, z: number) => (!inside(x, z) ? 0 : z < 10 ? 1 : 2) };
    shoreWater([river(square)], weir, (x, z) => (x >= 40 && x < 46 && z > -1 && z < 41 ? 0 : inside(x, z) ? -1 : 3), (q, pool) => { if (q[0] === 40 && q[2] === 40) quads.push([q, pool]); });
    expect(quads.map(([, pool]) => pool)).toEqual([1, 2, 2, 2]);
    expect(Math.max(quads[0][0][1], quads[0][0][3])).toBe(10);
  });
  it('u ostrova roste směrem do ostrova', () => {
    const hole = [15, 15, 25, 15, 25, 25, 15, 25], land = (x: number, z: number) => x > 17 && x < 23 && z > 17 && z < 23;
    const isle = (x: number, z: number) => x > 15 && x < 25 && z > 15 && z < 25;
    const quads = run(river(square, [hole]), (x, z) => (!inside(x, z) || land(x, z) ? 3 : -1), (x, z) => inside(x, z) && !isle(x, z));
    expect(quads).toHaveLength(4);
    for (const q of quads) for (const v of q.slice(4)) { expect(v).toBeGreaterThan(16); expect(v).toBeLessThan(24); }
  });
  it('brodí se jen pod lemem a ten ustoupí cestě ležící pod hladinou', () => {
    const shore = new ShoreWater(), low = () => 1.8, levels = [0, 0, 0, 2];
    const id = shore.add([40, 0, 40, 20, 46, 20, 46, 0], 3);
    for (const [x, z] of [[41, 1], [43, 10], [45, 18]]) expect(shore.pool(x, z)).toBe(3);
    for (const [x, z] of [[37, 10], [49, 10], [42, 25], [42, -3]]) expect(shore.pool(x, z)).toBe(0);
    const path = [{ p: [45, -5, 45, 25], w: 2 }];
    expect(shore.trim(path, () => 3, levels)).toEqual([]); // cesta na břehu nad hladinou
    expect(shore.trim([{ p: [60, 0, 60, 20], w: 2 }], low, levels)).toEqual([]);
    expect(shore.trim(path, low, levels)).toEqual([id]);
    expect(shore.quad(id)[4]).toBeCloseTo(43.6);
    expect(shore.pool(43, 10)).toBe(3);
    expect(shore.pool(45, 10)).toBe(0);
    expect(shore.trim(path, low, levels)).toEqual([]);
  });
  it('hluboko ponořenou cestu zakryje, nezůstane po ní suchá jáma', () => {
    const shore = new ShoreWater(), levels = [0, 0, 0, 2], path = [{ p: [45, -5, 45, 25], w: 2 }];
    const id = shore.add([40, 0, 40, 20, 46, 20, 46, 0], 3);
    expect(shore.trim(path, () => -0.5, levels)).toEqual([]);
    expect(shore.trim(path, () => 1.8, levels)).toEqual([id]);
  });
  it('ponechá vodu pod samostatným schodištěm a ochrání schody osazené v terénu', () => {
    const shore = new ShoreWater(), low = () => 1.8, levels = [0, 0, 0, 2];
    const id = shore.add([40, 0, 40, 20, 46, 20, 46, 0], 3);
    const stair = { id: 25, t: 'steps', p: [45, -5, 45, 25], w: 2 };
    const deck = (_x: number, _z: number, id: number) => id === 25 ? 2.5 : null;
    expect(shore.trim([stair], low, levels, undefined, deck)).toEqual([]);
    expect(shore.pool(45, 10)).toBe(3);
    expect(shore.trim([stair], low, levels, undefined, () => 1.9)).toEqual([id]);
    expect(shore.pool(45, 10)).toBe(0);
  });
  it('v libeňském rohu ořízne oba šikmé konce podle skutečné hrany chodníku', () => {
    const shore = new ShoreWater();
    const id = shore.add([3253, -2219.1, 3262.82, -2220.33, 3261.92, -2227.52, 3245.75, -2225.5], 3);
    const path = { id: 814008600, t: 'footway', p: [3222.2, -2220.5, 3270.3, -2230.7], w: 2.5 };
    expect(shore.trim([path], () => -4.55, [0, 0, 0, -4.4])).toEqual([id]);
    expect(shore.quad(id)[4]).toBeCloseTo(3261.95, 1);
    expect(shore.quad(id)[7]).toBeCloseTo(-2224.14, 1);
    // Mělčina před obrubou je krytá, osa chodníku i jeho návodní okraj jsou suché.
    expect(shore.pool(3251, -2224.1)).toBe(3);
    expect(shore.pool(3251, -2225.8)).toBe(0);
    expect(shore.pool(3251, -2226.6)).toBe(0);
  });
  it('omezení ze dvou dlaždic platí stejně v obou pořadích', () => {
    const narrow = [{ p: [44.4, -5, 44.4, 25], w: 2 }], wide = [{ p: [45.4, -5, 45.4, 25], w: 2 }];
    const trim = (tiles: [typeof narrow, typeof wide]) => {
      const shore = new ShoreWater();
      const id = shore.add([40, 0, 40, 20, 46, 20, 46, 0], 3);
      const keep = (x: number) => Math.abs(x - 44) < 0.01;
      for (const roads of tiles) shore.trim(roads, () => 1.8, [0, 0, 0, 2], keep);
      return shore.quad(id);
    };
    expect(trim([narrow, wide])).toEqual(trim([wide, narrow]));
    expect(trim([wide, narrow])[4]).toBeCloseTo(43);
  });
  it('mělký pruh mezi suchou osou a krajem cesty zůstane bez vody', () => {
    const shore = new ShoreWater(), levels = [0, 0, 0, 2];
    const id = shore.add([40, 0, 40, 20, 46, 20, 46, 0], 3);
    const path = { p: [45, -5, 45, 25], w: 2 };
    const floor = (x: number) => x < 44 || (x > 44.25 && x < 44.75) ? 1.8 : 2.1;
    expect(shore.trim([path], floor, levels)).toEqual([id]);
    expect(shore.pool(44.5, 10)).toBe(0);
  });
  it('úzký okraj hladiny, který buňky masky vynechaly, je voda k plavání i u zdi', () => {
    const rim = new ShoreWater(), wet = (x: number, z: number) => x > 3 && x < 40 && z > 0 && z < 40;
    shoreWater([river(square)], mask(wet), (x, z) => (inside(x, z) ? -1 : 3), () => {}, () => true, (q, pool) => { rim.add(q, pool); });
    for (const x of [0.2, 1.5, 2.9]) expect(rim.pool(x, 20)).toBe(1);
    expect(rim.pool(-0.5, 20)).toBe(0); // za obrysem už ne
    expect(rim.pool(39, 20)).toBe(0); // kde maska k obrysu sahá, pruh nevzniká
  });
  it('končí u zdi domu, stavbu ve vodě nechá stát v hladině', () => {
    const shore = new ShoreWater(), levels = [0, 0, 0, 1], id = shore.add([40, 0, 40, 20, 46, 20, 46, 0], 3), river = (x: number) => x < 40;
    const mill = { p: [38, 5, 50, 5, 50, 15, 38, 15] }, house = { p: [43, 5, 50, 5, 50, 15, 43, 15] };
    expect(shore.trim(houseEdges([mill], river), () => 0, levels)).toEqual([]);
    expect(shore.trim(houseEdges([house], river), () => 0, levels)).toEqual([id]);
    expect(shore.quad(id)[4]).toBeCloseTo(43.2);
  });
  it('u zdi s chybějícím terénem lem cesta nestáhne', () => {
    const shore = new ShoreWater(), levels = [0, 0, 0, 2], path = [{ p: [45, -5, 45, 25], w: 2 }];
    const id = shore.add([40, 0, 40, 20, 46, 20, 46, 0], 3);
    expect(shore.trim(path, () => 1.8, levels, (x) => x > 45)).toEqual([]);
    expect(shore.quad(id)[4]).toBe(46);
    const held = shore.add([40, 30, 40, 50, 46, 50, 46, 30], 3);
    expect(shore.trim([{ p: [45, 25, 45, 55], w: 2 }], () => 1.8, levels, (_x, z) => z < 31)).toEqual([]);
    expect(shore.quad(held)[4]).toBe(46);
  });
});
