import { describe, expect, it } from 'vitest';
import { LocalGraphSearch, LocalWalkSearch, type LocalWalkSurface } from '../../src/law/localWalkSearch';

const origin = { x: 0, y: 0, z: 0 };
const find = (goal: { x: number; y: number; z: number }, surface: LocalWalkSurface) => {
  const search = new LocalWalkSearch(origin, goal, surface);
  let time = 0, result;
  do { result = search.advance(time + 2, () => time++); } while (result === undefined);
  return result;
};

describe('místní pěší hledání', () => {
  it('obejde překážku a postupuje po částech', () => {
    const surface: LocalWalkSurface = {
      groundAt: () => ({ y: 0, water: false }),
      clearAt: (x, z) => !(x > 1.4 && x < 2.6 && Math.abs(z) < 1.4),
    };
    const route = find({ x: 4, y: 0, z: 0 }, surface);
    expect(route).not.toBeNull();
    expect(route!.some(p => Math.abs(p.z) >= 2)).toBe(true);
    expect(route!.every(p => surface.clearAt(p.x, p.z, p.y))).toBe(true);
  });
  it('nenajde cestu skrz uzavřenou zeď', () => {
    const surface: LocalWalkSurface = { groundAt: () => ({ y: 0, water: false }), clearAt: x => x < 1.5 || x > 2.5 };
    expect(find({ x: 4, y: 0, z: 0 }, surface)).toBeNull();
  });
  it('odmítne vodu a příliš vysoký schod', () => {
    const surface: LocalWalkSurface = { groundAt: (x) => ({ y: x > 1.5 ? 2 : 0, water: x > 1.5 }), clearAt: () => true };
    expect(find({ x: 4, y: 2, z: 0 }, surface)).toBeNull();
  });
  it('přeskočí nedosažitelný bližší uzel grafu', () => {
    const surface: LocalWalkSurface = { groundAt: () => ({ y: 0, water: false }), clearAt: x => x < 1.5 || x > 2.5 };
    const search = new LocalGraphSearch(origin, [
      { id: 1, x: 3, y: 0, z: 0, edges: [] },
      { id: 2, x: -4, y: 0, z: 0, edges: [] },
    ], surface);
    let time = 0, result;
    do { result = search.advance(time + 2, () => time++); } while (result === undefined);
    expect(result?.node.id).toBe(2);
    expect(result?.path.at(-1)?.x).toBe(-4);
  });
  it('po odmítnutí odříznutého uzlu pokračuje v již rozpracovaném hledání', () => {
    const surface: LocalWalkSurface = { groundAt: () => ({ y: 0, water: false }), clearAt: () => true };
    const search = new LocalGraphSearch(origin, [
      { id: 1, x: 1, y: 0, z: 0, edges: [] }, { id: 2, x: 3, y: 0, z: 0, edges: [] },
    ], surface);
    let time = 0, first;
    do { first = search.advance(time + 2, () => { time += 0.05; return time; }); } while (first === undefined);
    expect(first?.node.id).toBe(1);
    search.reject();
    let second;
    do { second = search.advance(time + 2, () => { time += 0.05; return time; }); } while (second === undefined);
    expect(second?.node.id).toBe(2);
  });
  it('pokračuje ve stejné buňce po pozastavení kolizního dotazu', () => {
    const attempts = new Set<string>();
    const surface: LocalWalkSurface = {
      groundAt: () => ({ y: 0, water: false }),
      clearAt: (x, z) => { const key = `${x},${z}`; if (!attempts.has(key)) { attempts.add(key); return undefined; } return true; },
    };
    const search = new LocalGraphSearch(origin, [{ id: 1, x: 4, y: 0, z: 0, edges: [] }], surface);
    let time = 0, result, slices = 0;
    do { result = search.advance(time + 2, () => { time += 0.05; return time; }); slices++; } while (result === undefined && slices < 10000);
    expect(result?.node.id).toBe(1);
    expect(slices).toBeGreaterThan(1);
  });
});
