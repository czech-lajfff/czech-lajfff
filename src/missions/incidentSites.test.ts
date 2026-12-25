import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../roads/RoadGraph';
import { clearOfWalls, clearRoadOffset, bodyGap, kerbGap, kerbSpot, nearestByRoad, nearestHydrant, pickIncident } from './incidentSites';
import { hospitals } from './emsDispatch';

const graph = new RoadGraph(readRoads());
const from = { x: 0, z: 0 }, range = { min: 500, max: 3500 };

describe('místa událostí', () => {
  it('jsou opakovatelná, na mnoha ulicích a v zadané délce trasy', () => {
    const sites = Array.from({ length: 40 }, (_, seed) => pickIncident(graph, from, seed, range));
    expect(pickIncident(graph, from, 7, range)).toEqual(sites[7]);
    expect(sites.every(s => s && s.meters >= range.min && s.meters <= range.max && s.street)).toBe(true);
    expect(new Set(sites.map(s => s!.street)).size).toBeGreaterThan(25);
  });

  it('fungují i u okrajů mapy a respektují vyloučené místo', () => {
    for (const p of [{ x: -4143, z: -464 }, { x: 3077, z: 1823 }, { x: 3091, z: -3129 }])
      expect(pickIncident(graph, p, 3, range)).not.toBeNull();
    expect(pickIncident(graph, from, 1, range, () => true)).toBeNull();
  });

  it('z pěší zóny vyjede k nejbližší silnici', () => {
    // Okraj Staroměstského náměstí: nejbližší silnice je přes 80 m daleko.
    const square = { x: -12, z: 40 };
    expect(graph.nearest(square.x, square.z, 'car', 60)).toBeNull();
    expect(Array.from({ length: 6 }, (_, i) => pickIncident(graph, square, i + 1, { min: 300, max: 1800 })).some(Boolean)).toBe(true);
  });

  it('po předání na kterémkoli příjmu přijde další výzva', () => {
    for (const h of hospitals) for (const d of [0, 10, -10]) for (let seed = 1; seed <= 3; seed++)
      expect(pickIncident(graph, { x: h.x + d, z: h.z + d }, seed, range), `${h.label} ${d} ${seed}`).not.toBeNull();
  });

  it('nemocnice vybírá podle silnice a všechny jsou dosažitelné', () => {
    for (const h of hospitals) expect(nearestByRoad(graph, h, [h])?.meters, h.label).toBeLessThan(30);
    for (const h of hospitals.slice(1)) expect(graph.routeXZ(-4143, -464, h.x, h.z, 'car', 15)?.length, h.label).toBeGreaterThan(0);
    const best = nearestByRoad(graph, from, hospitals)!;
    const all = hospitals.map(h => graph.routeXZ(0, 0, h.x, h.z, 'car', 60)!.length);
    expect(best.meters).toBeCloseTo(Math.min(...all), 3);
  });
});

it('místo na chodníku se vyhne překážce i vodě', () => {
  const site = { x: 0, z: 0, edge: 0, heading: 0, street: 'Zkušební', width: 6, meters: 1000 };
  const open = { groundAt: () => ({ y: 0, water: false }), resolve: () => ({ hit: false }) };
  expect(kerbSpot(site, open)).toMatchObject({ x: 4.5, z: 0 });
  expect(kerbSpot(site, { ...open, resolve: (x: number) => ({ hit: x > 0 }) })!.x).toBeLessThan(0);
  expect(kerbSpot(site, { ...open, groundAt: () => ({ y: 0, water: true }) })).toBeNull();
  const free = kerbSpot(site, open, 0.9, 1, p => Math.abs(p.z), 7)!;
  expect(Math.abs(free.z)).toBeGreaterThan(7 - 0.001);
  // V plné ulici vyhraje nejvolnější místo.
  expect(kerbSpot(site, open, 0.9, 1, p => 4 - Math.abs(p.z - 6) / 10, 5)).toMatchObject({ x: 4.5, z: 6 });
});

it('hydrant je skutečný a cisterna k němu dojede', () => {
  const near = nearestHydrant(graph, from, 18)!;
  expect(Math.hypot(near.x, near.z)).toBeLessThan(250);
  for (let seed = 1; seed <= 12; seed++) {
    const site = pickIncident(graph, from, seed, range)!, h = nearestHydrant(graph, site, 18)!;
    expect(graph.nearest(h.x, h.z, 'car', 18), site.street).not.toBeNull();
    expect(Math.hypot(h.x - site.x, h.z - site.z)).toBeLessThan(1500);
  }
});

describe('hořící auto a parkování', () => {
  const site = { x: 0, z: 0, edge: 1, heading: 0, street: 'Zkušební', width: 7, meters: 900 }, car = { length: 4.5, width: 1.8 };
  it('stojí u pravého okraje, vedle zaparkovaných aut blíž středu', () => {
    expect(clearRoadOffset(site, car, [])).toBeCloseTo(2.3);
    // Směr na jih (+z): vpravo je −x. Řada u pravého obrubníku napůl na chodníku.
    const row = [-6, 0, 6].map(z => ({ x: -3.4, z, heading: 0, length: 4.5, width: 1.8 }));
    const off = clearRoadOffset(site, car, row);
    expect(off).toBeGreaterThan(1);
    expect(3.4 - off).toBeGreaterThan(1.8);
    expect(clearRoadOffset(site, car, row.map(p => ({ ...p, x: 3.4 })))).toBeCloseTo(2.3);
  });
});

it('kontejner stojí u obrubníku nejméně 3 m od zaparkovaných aut, jinak na nejvolnějším místě', () => {
  const site = { x: 0, z: 0, edge: 0, heading: 0, street: 'Zkušební', width: 9, meters: 900 }, body = { length: 1.37, width: 1.08 };
  const car = (z: number, x = -3.6) => ({ x, z, heading: 0, length: 4.5, width: 1.8 });
  const at = (along: number) => Math.abs(along) <= 40 ? { x: 0, z: along, heading: 0 } : null;
  const free = kerbGap(site, body, [], 0.7, at);
  expect([free.x, free.z]).toEqual([-3.8, 0]);
  // Směr na jih (+z): vpravo je −x. Plná řada vpravo, volno je u levého obrubníku.
  const row = [-10, -5, 0, 5, 10].map(z => car(z));
  const left = kerbGap(site, body, row, 0.7, at);
  expect(left.x).toBeCloseTo(3.8);
  expect(left.gap).toBeGreaterThanOrEqual(3);
  // Auta po obou stranách: mezera až za koncem řady.
  const both = [...row, ...row.map(p => ({ ...p, x: 3.6 }))], end = kerbGap(site, body, both, 0.7, at);
  expect(Math.abs(end.z)).toBeGreaterThan(15);
  expect(Math.min(...both.map(p => bodyGap({ ...end, ...body }, p)))).toBeGreaterThanOrEqual(3);
  const full = Array.from({ length: 24 }, (_, i) => [car(i * 5 - 60), car(i * 5 - 60, 3.6)]).flat();
  expect(kerbGap(site, body, full, 0.7, at).gap).toBeLessThan(3);
});

it('odstup dvou těles platí i pro natočené auto', () => {
  const a = { x: 0, z: 0, heading: 0, length: 2, width: 2 };
  expect(bodyGap(a, { ...a, x: 5 })).toBeCloseTo(3);
  expect(bodyGap(a, { ...a, x: 5, heading: Math.PI / 4 })).toBeCloseTo(4 - Math.SQRT2);
  expect(bodyGap(a, { ...a, x: 1 })).toBe(0);
});

it('kontejner ani auto nestojí v domě, když je ulice v datech širší než mezera mezi domy', () => {
  const site = { x: 0, z: 0, edge: 0, heading: 0, street: 'Zkušební', width: 9, meters: 900 }, bin = { length: 1.37, width: 1.08 }, car = { length: 4.5, width: 1.8 };
  // Dům vpravo (−x) začíná 3,5 m od osy, vlevo stojí zeď 1,2 m od osy až po z = 10.
  const inside = (x: number, z: number) => x < -3.5 || (x > 1.2 && z < 10);
  const ground = { groundAt: () => ({ y: 0, water: false }), inside, resolve: (x: number, z: number, r: number) => ({ hit: inside(x - r, z) || inside(x + r, z) }) };
  const at = (along: number) => Math.abs(along) <= 40 ? { x: 0, z: along, heading: 0 } : null;
  const spot = kerbGap(site, bin, [], 0.7, at, 3, 45, clearOfWalls(bin, ground));
  expect(spot.x - bin.width / 2).toBeGreaterThan(-3.2);
  expect(spot.x).toBeLessThan(-2);
  expect(spot.z).toBe(0);
  const off = clearRoadOffset(site, car, [], clearOfWalls(car, ground));
  expect(off + car.width / 2).toBeLessThan(3.5);
  expect(off).toBeGreaterThan(1.5);
  // Když dům zasahuje až k ose, posune se podél ulice.
  const blocked = (x: number, z: number) => Math.abs(z) < 12 || x < -6 || x > 6;
  const far = kerbGap(site, bin, [], 0.7, at, 3, 45, clearOfWalls(bin, { ...ground, inside: blocked, resolve: () => ({ hit: false }) }));
  expect(Math.abs(far.z)).toBeGreaterThan(12);
});
