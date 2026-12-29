import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { foreignRoadway, roadwaysAt } from '../../src/city/foreignRoadway';
import { layoutLamps } from '../../src/city/lampLayout';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { RoadRec } from '../../src/data/types';

const road = (id: number, p: number[], over: Partial<RoadRec> = {}) => ({ id, t: 'secondary', w: 10, p, ...over }) as unknown as RoadRec;

const collision = {
  terrain: { isWater: () => false, isPortalCut: () => false, heightAt: () => 0 }, rayDistance: () => Infinity,
  resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
  addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
} as unknown as Collision;
const drain = (lamps: StreetLamps) => { for (let i = 0; lamps.pending && i < 5000; i++) lamps.pump(0); expect(lamps.pending).toBe(0); };
const spots = (lamps: StreetLamps, key: string) => lamps['chunks'].get(key)!.lamps!.map((l) => [l.x, l.z]);

describe('lampy mimo cizí vozovku', () => {
  it('posune stožár podél obruby mimo horní vozovku a zachová počet lamp', () => {
    const own = road(1, [4000, 3000, 4032, 3000], { t: 'primary' });
    const before = layoutLamps([own], []);
    const after = layoutLamps([own], [], { hitsRoad: (_, x) => Math.abs(x - 4016) < 5 });
    expect(before).toHaveLength(2);
    expect(after).toHaveLength(2);
    for (const l of after) {
      expect(Math.abs(l.x - 4016)).toBe(6);
      expect(Math.abs(l.z - 3000)).toBeCloseTo(5.7);
    }
  });
  it('pozná vozovku jiné silnice i přes hranici mřížky, vlastní, most a tunel ne', () => {
    const own = road(1, [0, 0, 200, 0]), other = road(2, [0, 9, 200, 9]);
    const inLane = foreignRoadway([[own, other, road(3, [0, 40, 200, 40], { bridge: true } as never), road(4, [0, 60, 200, 60], { tunnel: true } as never), road(5, [0, 80, 200, 80], { t: 'pedestrian' } as never)]]);
    for (const x of [1, 47.9, 48.1, 150]) {
      expect(inLane(own, x, 5.7)).toBe(true);
      expect(inLane(own, x, 4.2)).toBe(false); // jen okraj, šířky jsou zaokrouhlené
      expect(inLane(other, x, 9)).toBe(false);
      for (const z of [40, 60, 80]) expect(inLane(own, x, z)).toBe(false);
    }
    expect(inLane(null, 20, 1)).toBe(true);
    expect(inLane(road(6, [0, 0, 9, 9], { bridge: true } as never), 20, 1)).toBe(false);
  });
  it('dva souběžné pásy mají lampy jen po vnějších stranách a nezůstanou bez světla', () => {
    const lamps = layoutLamps([road(1, [0, 0, 200, 0]), road(2, [0, 9, 200, 9])], []);
    expect(lamps.every((l) => l.z < -5 || l.z > 14)).toBe(true);
    expect(lamps.length).toBeGreaterThanOrEqual(10);
  });
  it('zohlední i silnici, kterou nese sousední dlaždice', () => {
    const own = road(1, [0, 0, 200, 0]), other = road(2, [0, 9, 200, 9]);
    expect(layoutLamps([own], []).some((l) => l.z > 5)).toBe(true);
    expect(layoutLamps([own], [], { around: [[other]] }).some((l) => l.z > 5)).toBe(false);
  });
  it('před dolním ústím Letenského tunelu nestojí lampa ve vozovce, po stranách zůstávají', () => {
    const { roads, areas } = decodeTile(readFileSync('public/data/world/t_0_-2.bin'));
    const inLane = foreignRoadway([roads]), mouth = layoutLamps(roads, areas).filter((l) => l.x > 372 && l.x < 395 && l.z > -906 && l.z < -890);
    expect(mouth.length).toBeGreaterThanOrEqual(2);
    for (const l of mouth) expect(inLane(null, l.x, l.z)).toBe(false);
  });
  it('dlaždice má stejné lampy, i když soused dorazí nebo zmizí uprostřed výpočtu', () => {
    // poslední silnice leží u hranice a její lampy by padly do vozovky, kterou nese až sousední dlaždice
    const a = [...Array.from({ length: 30 }, (_, i) => road(i + 1, [20, 20 + i * 12, 200, 20 + i * 12], { t: 'residential', w: 5 })), road(90, [20, 495, 400, 495], { w: 10 })];
    const b = [road(99, [20, 504, 400, 504])];
    const run = (steps: number, remove = false) => {
      const lamps = new StreetLamps(collision);
      if (remove) { lamps.addChunk('0,1', b, []); drain(lamps); }
      lamps.addChunk('0,0', a, []);
      if (steps >= 0) {
        // jeden krok výpočtu na jedno volání
        let tick = 0;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => (tick += 1000));
        try { for (let i = 0; i < steps; i++) lamps.pump(0); } finally { clock.mockRestore(); }
        if (steps) expect(lamps['job']?.key).toBe('0,0');
      } else drain(lamps);
      if (remove) lamps.removeChunk('0,1'); else lamps.addChunk('0,1', b, []);
      drain(lamps);
      return spots(lamps, '0,0');
    };
    const expected = run(-1);
    expect(expected.some(([, z]) => z > 485 && z < 490)).toBe(true);
    expect(expected.some(([, z]) => z > 499)).toBe(false);
    for (const steps of [0, 1, 3, 6, 9, 12, 25]) expect(run(steps)).toEqual(expected);
    const alone = run(-1, true);
    expect(alone.some(([, z]) => z > 499)).toBe(true);
    for (const steps of [1, 6, 12, 25]) expect(run(steps, true)).toEqual(alone);
  });
  it('ulice mezi zdmi blíž, než je její šířka v datech, lampu do vozovky nedostane', () => {
    expect(layoutLamps([road(1, [0, 0, 200, 0])], [], { blocked: (_x, z) => Math.abs(z) > 4.4 })).toEqual([]);
  });
  it('přechod pozná, i když ho nese jiná dlaždice než vozovku', () => {
    expect(roadwaysAt([[road(1, [0, 0, 200, 0])], [road(2, [40, -12, 40, 12], { t: 'footway', w: 2 })]])(41.5, 6)).toEqual([-2]);
  });
  it('nová lampa nestojí na přechodu, chodník podél ulice jí nevadí', () => {
    const roads = [road(1, [0, 0, 200, 0]), road(2, [40, -12, 40, 12], { t: 'footway', w: 2 }), road(3, [0, 7, 200, 7], { t: 'footway', w: 2 })];
    const at = roadwaysAt([roads]);
    expect(at(41.5, 6)).toEqual([-2]); // zebra přesahuje kraj vozovky
    expect(at(44, 6)).toEqual([]);
    expect(at(44, 4)).toEqual([1]);
  });
  it('když je u kraje cizí vozovka, lampa se posune až za ni, a jen kde je tma', () => {
    const roads = [road(1, [0, 0, 200, 0]), ...[-8.5, 8.5].flatMap((z, k) => Array.from({ length: 25 }, (_, i) => road(10 + k * 100 + i, [i * 8, z, i * 8 + 8, z])))];
    const lamps = layoutLamps(roads, []), inLane = foreignRoadway([roads]);
    expect(lamps.length).toBeGreaterThanOrEqual(4);
    for (const l of lamps) { expect(Math.abs(l.z)).toBeGreaterThan(13); expect(inLane(null, l.x, l.z)).toBe(false); }
    const xs = lamps.map((l) => l.x).sort((p, q) => p - q);
    for (const [i, x] of xs.entries()) expect(x - (xs[i - 1] ?? 0)).toBeLessThan(60);
    const existing = Array.from({ length: 11 }, (_, i) => ({ ...lamps[0], x: i * 20, z: 15 }));
    expect(layoutLamps(roads, [], { existing })).toEqual([]);
  });
  it.each(['living_street', 'service'])('náhradní lampa nestojí ani v souběžné malé ulici (%s)', (t) => {
    // okraj zabírá cizí pás, hned za ním vede malá ulice; první volné místo je až za ní
    const row = (id: number, z: number, over: Partial<RoadRec>) => Array.from({ length: 25 }, (_, i) => road(id + i, [i * 8, z, i * 8 + 8, z], over));
    const roads = [road(1, [0, 0, 200, 0]), ...[-1, 1].flatMap((k) => [...row(k > 0 ? 100 : 200, k * 6.5, { w: 4 }), ...row(k > 0 ? 300 : 400, k * 9.5, { t, w: 3 } as never)])];
    const lamps = layoutLamps(roads, []), at = roadwaysAt([roads]);
    expect(lamps.length).toBeGreaterThanOrEqual(4);
    for (const l of lamps) expect(at(l.x, l.z), `${l.x} ${l.z}`).toEqual([]);
  });
  it('kde místo zabrala jen cizí vozovka, tam lampa do vlastní vozovky neustoupí', () => {
    // prostřední ze tří souběžných vozovek nemá volný kraj, krajní jsou moc krátké, aby dostaly lampu
    const roads = [road(1, [0, 0, 200, 0], { t: 'trunk', w: 14 }), ...[-12, 12].flatMap((z, k) => Array.from({ length: 25 }, (_, i) => road(10 + k * 100 + i, [i * 8, z, i * 8 + 8, z], { t: 'trunk', w: 14 })))];
    expect(layoutLamps(roads, [])).toEqual([]);
  });
  it('kvůli parkování se lampa neposune do vozovky souběžné silnice', () => {
    // stranou Staroměstského náměstí: na jeho dočasných plochách (vánoční trh) lampy nestojí
    const X = 200, Z = 300, own = road(2, [X, Z, X + 32, Z], { t: 'residential', w: 6 });
    const layout = (roads: RoadRec[], cars?: Float32Array) => {
      const lamps = new StreetLamps(collision, () => cars);
      lamps.addChunk('0,0', roads, []); lamps.pump(Infinity);
      return lamps['chunks'].get('0,0')!.lamps!.find((l) => Math.hypot(l.x - X - 16, l.z - Z) < 8)!;
    };
    const { x, z } = layout([own]), side = Math.sign(z - Z);
    // stání napříč zabere celý posun podél ulice, volno zůstává jen směrem od ní
    const cars = Float32Array.from([-4.5, -2.7, -0.9, 0.9, 2.7, 4.5].flatMap((d) => [x + d, z, 0]));
    const free = layout([own], cars);
    expect(Math.abs(free.z - Z)).toBeGreaterThan(Math.abs(z - Z) + 1);
    // souběžná vozovka začíná metr za lampou
    const other = road(3, [X, z + side * 6, X + 32, z + side * 6], { t: 'residential', w: 10 });
    const inLane = foreignRoadway([[other]]), kept = layout([own, other], cars);
    expect(inLane(null, free.x, free.z)).toBe(true);
    expect(inLane(null, kept.x, kept.z)).toBe(false);
  });
});
