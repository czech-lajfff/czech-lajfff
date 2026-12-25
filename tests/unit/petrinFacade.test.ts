import { afterEach, expect, it, vi } from 'vitest';
import { buildTileGeometry, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { packStreet } from '../../src/world/facade';
import { iprFacadeRise } from '../../src/world/iprFacadeBand';
import type { IprRoof } from '../../src/world/iprRoof';

const slope = (old: number, h: number, a: number, b: number, len = 21.7) =>
  iprFacadeRise(len, old, h, packStreet(h, a), packStreet(h, b));

it('rozhoduje podle kódovaných prahů a původních os i při opačném pořadí konců', () => {
  expect(slope(6.93, 6.138, 0.437, 0)).toBe(.5);
  expect(slope(6.93, 6.138, 0, 0.437)).toBe(.5);
  expect(slope(6.93, 6.138, .36, 0)).toBe(0);
});

it('nezakládá novou řadu, nedoplňuje chybějící osy ani nemění vyšší domy', () => {
  expect(slope(6.138, 6.93, .5, 0)).toBe(0);
  expect(slope(6.93, 6.138, .75, 0)).toBe(0);
  expect(slope(6.93, 6.138, .5, .5)).toBe(0);
  expect(slope(6.93, 6.138, .5, 0, 2.8)).toBe(0);
  expect(slope(6.93, 4.3, .5, 0)).toBe(0);
  expect(slope(6.93, 5.6, .5, 0)).toBe(0);
  expect(slope(7.1, 7.0, .5, 0)).toBe(0);
  expect(slope(10, 6.138, .5, 0)).toBe(0);
});

const rec = { id: 1, p: Float32Array.of(0, 0, 21.7, 0, 21.7, 8, 0, 8), h: 4.3 };
const iprRoof: IprRoof = { eave: 6.138, near: [], joins: [], risers: [], far: [], farJoins: [], farRisers: [], details: [], seamWidth: 0 };
const mesh = (change: Partial<PlacedBuilding> = {}) => buildTileGeometry([{
  rec, base: 0, top: 6.93, iprRoof, streetHeight: (x, z) => z ? 2 : x ? 0 : .437, ...change,
}], () => false)!;

afterEach(() => vi.unstubAllEnvs());

it('bez výslovného pokusu i v produkčním sestavení zachová původní stěnu', () => {
  const ordinary = mesh();
  expect(ordinary.index.length).toBe(24);
  vi.stubEnv('MODE', 'ipr-facade');
  vi.stubEnv('DEV', false);
  expect(mesh()).toEqual(ordinary);
});

it('dělí jen jednu stěnu v omítce, zachová prahy, líc, plochu a okap', () => {
  vi.stubEnv('MODE', 'ipr-facade');
  const geo = mesh(), fallback = mesh({ iprRoof: undefined });
  expect(geo.position.length).toBe(20 * 3);
  expect(geo.index.length).toBe(30);
  expect(geo.extra[3]).toBe(packStreet(6.15, .437));
  expect(geo.extra[7]).toBeCloseTo(6.15);
  for (const i of [0, 1]) expect(geo.extra.slice(i * 4, i * 4 + 3)).toEqual(fallback.extra.slice(i * 4, i * 4 + 3));
  expect(geo.position.slice(6, 9)).toEqual(geo.position.slice(15, 18));
  expect(geo.position.slice(9, 12)).toEqual(geo.position.slice(12, 15));
  expect(geo.position[7]).toBeGreaterThan(.5 + 3.12);
  expect(geo.extra[17]).toBeGreaterThan(3.12);
  expect(geo.extra[19]).toBeCloseTo(5.65);
  expect(geo.position[19]).toBeCloseTo(iprRoof.eave);
  let area = 0;
  for (let k = 0; k < 12; k += 3) {
    const [a, b, c] = Array.from(geo.index.slice(k, k + 3), i => i * 3);
    const p = geo.position;
    const cross = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]);
    expect(cross * geo.normal[a + 2]).toBeGreaterThan(0);
    area += Math.abs(cross) / 2;
  }
  expect(area).toBeCloseTo((3 + iprRoof.eave) * 21.7);
});

it('nezasáhne do výlohy, spojeného průčelí ani domu bez výšek ulice', () => {
  vi.stubEnv('MODE', 'ipr-facade');
  expect(mesh({ shopEdges: new Set([0]) }).index.length).toBe(24);
  expect(mesh({ streetHeight: undefined }).index.length).toBe(24);
  const p = Float32Array.of(0, 0, 18, 0, 21.7, 0, 21.7, 8, 0, 8);
  expect(mesh({ rec: { ...rec, p } }).index.length).toBe(30);
});
