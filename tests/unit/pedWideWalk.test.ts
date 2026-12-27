import { describe, expect, it } from 'vitest';
import type { RoadRec } from '../../src/data/types';
import { PAIR_LAT, squareSlot } from '../../src/city/pedGroupLogic';
import { pedRig } from './support/pedRig';

function walkers(road: Partial<RoadRec>) {
  const { ctx, peds, inner } = pedRig(0, 20);
  peds.addChunk('0,0', [{ id: 4053134, t: 'footway', p: new Float32Array([-90, 0, 90, 0]), w: 4, ...road }], []);
  for (let i = 0; i < 250 && !peds.list.some(p => p.group?.members.length === 2); i++) peds.update(0.05);
  const pair = peds.list.find(p => p.group?.members.length === 2)?.group?.members;
  if (!pair) throw new Error('Nevznikla dvojice');
  inner.timer = 1e9;
  return { ctx, peds, inner, pair };
}

describe('míjení na širokých pěších cestách', () => {
  it.each([{ t: 'footway', w: 3.2 }, { t: 'pedestrian', name: 'Karlův most', w: 10, bridge: 1 as const }])('na $t se drží vpravo i po rozdělení dvojice', road => {
    const { peds, pair } = walkers(road);
    const [a, b] = pair;
    expect(a.path.loop).toBe(false);
    expect(a.path.wide).toBe(true);
    expect(a.lat).toBeCloseTo(squareSlot(a.seed, 0).lat);
    expect(b.lat).toBeCloseTo(squareSlot(a.seed, 1).lat);
    expect(a.lat).toBeGreaterThan(0.3);
    expect(b.lat + 0.35).toBeLessThan(road.w / 2);
    for (const p of pair) p.group = undefined;
    for (let i = 0; i < 40; i++) peds.update(0.05);
    for (const p of pair) {
      if (road.w === 3.2) expect(p.lat).toBeCloseTo(squareSlot(p.seed).lat, 2);
      else {
        expect(p.lat).toBeGreaterThan(0.3);
        expect(p.lat).toBeLessThanOrEqual(3.6);
      }
    }
  });
  it('na deseti metrech využije celou šířku, u konců a před překážkou se stáhne', () => {
    const { ctx, peds, pair: [a] } = walkers({ w: 10 });
    const pos = (s: number, seed: number) => peds['walkingLat'](a.path, seed, s, { x: s - 90, z: 0 }, 0, 1);
    const seeds = Array.from({ length: 64 }, (_, k) => k);
    expect(Math.max(...seeds.map(seed => pos(70, seed)))).toBeGreaterThan(3.4);
    for (const seed of seeds) {
      expect(pos(70, seed)).toBe(pos(80, seed));
      expect(pos(0, seed)).toBe(squareSlot(seed).lat);
      expect(pos(180, seed)).toBe(squareSlot(seed).lat);
      for (let i = 1; i <= 90; i++) expect(Math.abs(pos(i / 10, seed) - pos((i - 1) / 10, seed))).toBeLessThan(0.06);
    }
    ctx.collision.rayDistance = () => 1.7;
    for (const seed of seeds) expect(pos(70, seed)).toBeLessThanOrEqual(1.3);
  });
  it('v pravoúhlém lomu se ani nejvzdálenější chodec nevrací zpět', () => {
    const { inner, peds, pair: [a] } = walkers({ w: 10, p: new Float32Array([-30, 0, 0, 0, 0, 30]) });
    inner.peds = [a];
    Object.assign(a, { seed: 19, group: undefined, dir: 1, latDir: 1, s: 14, lat: 3.446, x: -16, z: 3.446, speed: 1.5, pause: 0 });
    for (let i = 0; i < 420; i++) {
      const { x, z } = a;
      peds.update(0.05);
      expect(Math.hypot(a.x - x, a.z - z)).toBeLessThan(0.15);
      if (a.s >= 28.5 && a.s <= 31.5) expect(a.x + a.z).toBeGreaterThan(x + z);
    }
    expect(a.z).toBeGreaterThan(12);
    expect(a.x).toBeLessThan(-3);
  });
  it('na jedné stopě nevytvoří překryv různých skupin', () => {
    const { peds, inner } = pedRig(0, 20);
    peds.addChunk('0,0', Array.from({ length: 20 }, (_, id) => ({
      id, t: 'pedestrian' as const, w: 10, p: new Float32Array([-20, 0, 20, 0]),
    })), []);
    inner.prebuild();
    for (let i = 0; i < 6; i++) { inner.timer = 0; peds.update(0); }
    expect(peds.list.length).toBeGreaterThan(25);
    for (const [i, p] of peds.list.entries()) for (const q of peds.list.slice(i + 1)) {
      if (p.group && p.group === q.group) continue;
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(0.85 - 1e-6);
    }
  });
  it.each([{ w: 2 }, { t: 'steps' }, { arc: 1 as const }, { tram: 1 as const }, { t: 'primary', w: 12 }])('úzká či sdílená trasa zůstane beze změny %o', road => {
    const { pair } = walkers(road);
    expect(pair[0].path.wide).toBe(false);
  });
  it('dítě se drží vedle dospělého i při největším odstupu dospělé dvojice', () => {
    const { peds, pair: [a, b] } = walkers({});
    a.seed = 105;
    b.kind = 'child';
    for (let i = 0; i < 40; i++) peds.update(0.05);
    expect(b.lat - a.lat).toBeCloseTo(0.64, 2);
    expect(b.s).toBeCloseTo(a.s, 2);
  });
  it('u tramvajové trati zůstane za hranicí průjezdu i vnější člen dvojice', () => {
    const { inner, pair: [a] } = walkers({});
    const sim = inner as unknown as {
      tracks: { add(key: string, value: object, x0: number, z0: number, x1: number, z1: number): void };
      blockCuts(path: typeof a.path, id: number): number[][];
    };
    sim.tracks.add('mhd', { ax: 0, az: -50, bx: 0, bz: 50, r: 2.4 }, 0, -50, 0, 50);
    const cuts = sim.blockCuts(a.path, 4053134);
    expect(cuts.some(([lo, hi]) => lo <= 90 - PAIR_LAT - 1.7 && hi >= 90 + PAIR_LAT + 1.7)).toBe(true);
  });
  it('ve zúžení se druhý zařadí za prvního a po uvolnění se vrátí vedle něj', () => {
    const { peds, inner, pair: [a, b] } = walkers({});
    b.narrow = inner.now + 3;
    for (let i = 0; i < 55; i++) peds.update(0.05);
    expect(b.lat).toBeCloseTo(a.lat, 2);
    expect((a.s - b.s) * a.dir).toBeCloseTo(0.95, 2);
    for (let i = 0; i < 75; i++) peds.update(0.05);
    expect(b.lat - a.lat).toBeGreaterThan(0.7);
    expect(Math.abs(a.s - b.s)).toBeLessThan(0.2);
  });
});
