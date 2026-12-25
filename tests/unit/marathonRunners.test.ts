import { TRAM_LIFT } from '../../src/roads/roadGeometry';
import { BODIES } from '../../src/people/archetypes';
import { bibDigits, plainColor, withBib } from '../../src/people/bib';
import { PART } from '../../src/people/rig';
import { expect, it } from 'vitest';
import { keepRunnerOnRoad, marathonBarrierOffset, marathonRunnerLooks, returnEdges, runnerOffset, runnerSurfaceLift, RUNNER_LOOKS, startNumber, withStartNumber } from '../../src/attractions/marathonRunners';
import { carriageLift, CROSSING_LIFT, FOOTWAY_LIFT, PEDESTRIAN_LIFT } from '../../src/roads/surfaceLevels';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';
import route from '../../src/data/marathonRoute.json';

it('každý vzhled má jinou dvojici barev svršku a spodního dílu, v teple i v zimě', () => {
  for (const dress of [{ temp: 16, month: 5 }, { temp: 3, month: 12 }]) {
    const looks = marathonRunnerLooks(dress);
    expect(looks).toHaveLength(RUNNER_LOOKS);
    expect(new Set(looks.map(({ palette: p }) => `${p[PART.TOP]}/${p[PART.BOTTOM]}`)).size).toBe(RUNNER_LOOKS);
    for (const { palette: p, wear } of looks) {
      expect(wear!.topColor).toBe(p[PART.TOP]);
      expect([p[PART.TOP], p[PART.SKIN]]).toContain(p[PART.SLEEVE]);
      expect(wear!.closed).toBe(true);
    }
  }
});

it('každý má jiné startovní číslo podle tisícovky, sousedé v poli po sobě jdoucí čísla nemají', () => {
  const field = 11_800, numbers = Array.from({ length: field }, (_, rank) => startNumber(rank, field));
  expect(new Set(numbers).size).toBe(field);
  expect(Math.min(...numbers)).toBe(1);
  expect(Math.max(...numbers)).toBe(field);
  numbers.forEach((n, rank) => {
    if (Math.floor((n - 1) / 1000) !== Math.floor(rank / 1000)) throw Error(`číslo ${n} mimo tisícovku pořadí ${rank}`);
    if (rank && Math.abs(n - numbers[rank - 1]) === 1) throw Error(`po sobě jdoucí čísla u pořadí ${rank}`);
  });
  const [look] = marathonRunnerLooks({ temp: 16, month: 5 });
  expect(withStartNumber(look, 1234).wear!.bib).toBe(1234);
  expect(look.wear!.bib).toBeUndefined();
  expect(bibDigits(11_800)).toEqual([1, 1, 8, 0, 0]);
  expect(bibDigits(7)).toEqual([7]);
  for (const color of [0, 0x1c1c1e, 0xffffff]) {
    expect(Math.fround(withBib(color))).toBeLessThan(0);
    expect(plainColor(Math.fround(withBib(color)))).toBe(color);
    expect(plainColor(color)).toBe(color);
  }
});

it('boty stojí na povrchu příslušného pásu, na mostě přímo na mostovce', () => {
  expect(runnerSurfaceLift('primary', false)).toBe(carriageLift('primary'));
  expect(runnerSurfaceLift('residential', false)).toBe(carriageLift('residential'));
  expect(runnerSurfaceLift('crossing', false)).toBe(CROSSING_LIFT);
  expect(runnerSurfaceLift('pedestrian', false)).toBe(PEDESTRIAN_LIFT);
  expect(runnerSurfaceLift('cycleway', false)).toBe(FOOTWAY_LIFT);
  expect(runnerSurfaceLift('footway', false)).toBe(FOOTWAY_LIFT);
  expect(runnerSurfaceLift('secondary', true)).toBe(0);
});

it('na obou krajích každého úseku trati zbývá rezerva k obrubníku', () => {
  const graph = new RoadGraph(readRoads());
  let clearance = Infinity;
  for (const [edge, dm] of route.samples) {
    const c = graph.pointAt(edge, dm / 10);
    const half = graph.d.ways.w[graph.wayOf(edge)] / 2;
    for (const offset of [-1.05, 1.05]) {
      const p = { x: c.x + Math.cos(c.h) * offset, z: c.z - Math.sin(c.h) * offset, edge };
      keepRunnerOnRoad(graph, p);
      const near = graph.nearest(p.x, p.z, null, 2, e => e === edge);
      if (!near) throw new Error(`Běžec mimo úsek ${edge}`);
      clearance = Math.min(clearance, half - near.dist);
    }
  }
  expect(clearance).toBeGreaterThanOrEqual(0.55 - 1e-6);
});

it('Podolské nábřeží má mezi protiběžci aspoň metr, běžná ulice celou šířku', () => {
  const twoWay = returnEdges(route.samples);
  expect(twoWay.has(126310)).toBe(true);
  expect(returnEdges([[7, 0], [7, 10], [8, 30], [8, 20], [7, 0], [7, 10]]).size).toBe(0);
  const offsets = Array.from({ length: 11800 }, (_, rank) => runnerOffset(rank, 8, true));
  expect(2 * Math.abs(Math.max(...offsets))).toBeGreaterThanOrEqual(1);
  expect(Math.min(...offsets)).toBeGreaterThanOrEqual(-3.45);
  expect(runnerOffset(0, 6, false)).toBeLessThan(0);
  expect(runnerOffset(1, 6, false)).toBeGreaterThan(0);
});

it('v maratonu běží jen dospělí, přibližně čtvrtina žen', () => {
  const looks = marathonRunnerLooks({ temp: 16, month: 5 });
  expect(looks.every(look => BODIES[look.body].kind === 'adult')).toBe(true);
  expect(looks.filter(look => BODIES[look.body].female).length / looks.length).toBeCloseTo(0.25, 1);
});

it('zábrany na náměstí stojí vně sloupů brány i nad úzkou pěší cestou', () => {
  expect(marathonBarrierOffset(6, true)).toBeGreaterThan(6 + 0.75 + 0.3);
  expect(marathonBarrierOffset(6, false)).toBeCloseTo(3.8);
});

it('v Podolí běží po tramvajovém pásu, vedle něj po vozovce a na mostě po mostovce', () => {
  expect(runnerSurfaceLift('tertiary', false, 0.806)).toBe(TRAM_LIFT);
  expect(runnerSurfaceLift('tertiary', false, 1.45)).toBe(TRAM_LIFT);
  expect(runnerSurfaceLift('tertiary', false, 1.46)).toBe(carriageLift('tertiary'));
  expect(runnerSurfaceLift('crossing', false, 0.7)).toBe(CROSSING_LIFT);
  expect(runnerSurfaceLift('tertiary', true, 0.7)).toBe(0);
});
