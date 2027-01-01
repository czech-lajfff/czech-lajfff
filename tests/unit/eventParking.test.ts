import { Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { parkingAfterExclusions } from '../../src/city/CityLife';
import { EventParking } from '../../src/vehicles/eventParking';
import { VehicleManager, type Vehicle } from '../../src/vehicles/Vehicles';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { Marathon } from '../../src/attractions/Marathon';
import route from '../../src/data/marathonRoute.json';

const graph = new RoadGraph(readRoads());

it('na nábřeží mění viditelné stání až po odvrácení pohledu a zachová výluku lampy', () => {
  const edge = 126310, p = graph.pointAt(edge, graph.d.edges.len[edge] / 2);
  const x = p.x + 4.35 * Math.cos(p.h), z = p.z - 4.35 * Math.sin(p.h);
  const key = '0,0', base = Float32Array.of(x, z, p.h, 120, 0, 0);
  const lamps = new Map([[key, new Set(['1200,0'])]]);
  const tile = { data: { parkingBase: base } };
  const ctx = { terrain: { heightAt: () => 0 }, world: { tiles: new Map([[key, tile]]) } };
  const refresh = vi.fn();
  const event = new EventParking(ctx as never, refresh);
  const cars = () => parkingAfterExclusions(key, base, lamps, event.excluded(key))!;
  event.set(graph, new Set([edge]));
  expect(event.blocked(x, z)).toBe(true);
  event.apply(key, () => false);
  expect(cars().length).toBe(3);
  event.apply(key, () => true);
  expect(cars().length).toBe(0);
  event.remove(key);
  event.apply(key);
  expect(cars().length).toBe(0);
  event.set(graph, new Set());
  event.apply(key, () => false);
  expect(cars().length).toBe(0);
  event.apply(key, () => true);
  expect(cars()).toEqual(base.slice(0, 3));
  expect(refresh).toHaveBeenCalledTimes(2);
});

it('od půlnoci do posledního průběhu používá pro každou hranu vlastní konec zákazu', async () => {
  let edges = new Set<number>();
  const a = {
    day: { y: 2026, m: 5, d: 3 }, hour: 0,
    deps: { roadGraph: () => graph, setEventRoadClosures() {}, setEventParkingClosures: (e: Set<number>) => { edges = e; } },
    ctx: { world: { onTileUnloaded: [] }, player: { pos: { x: 0, z: 0 } } },
  };
  const m = new Marathon(a as never, async () => route);
  m.update(0);
  await Promise.resolve();
  m.update(0);
  expect(edges.has(126310)).toBe(true);
  const all = edges.size;
  a.hour = 10 + 23 / 60;
  m['syncParking'](true);
  expect(edges.has(126310)).toBe(true);
  expect(edges.size).toBeLessThan(all);
  a.hour = 13;
  m['syncParking'](true);
  expect(edges.has(126310)).toBe(false);
  expect(edges.size).toBeGreaterThan(0);
  a.day.d++;
  m.update(0);
  expect(edges.size).toBe(0);
});

it('přesune stejný vůz na nejbližší volné místo, až když nejsou vidět oba konce', () => {
  const car = { pos: new Vector3(), parked: true, owned: true } as Vehicle;
  const fleet: VehicleManager = Object.assign(Object.create(VehicleManager.prototype), {
    ctx: { terrain: { heightAt: () => 1 }, collision: { standAt: () => 1, groundAt: () => ({ y: 2 }), inside: () => false, resolve: () => ({ hit: false }) } },
    parkSpots: [5, 15, 25, 35, 45].map(x => ({ x, z: 0, h: 1, slot: String(x) })),
    parkingClosed: (x: number) => x < 10, reservedSlot: '15', parkingAvailable: (slot: string) => slot !== '25',
    vehicles: [car, { pos: new Vector3(35, 0, 0) }], version: 1, place: vi.fn(),
  });
  expect(fleet.relocateParked(car, x => x !== 0)).toBe(false);
  expect(fleet.relocateParked(car, x => x !== 45)).toBe(false);
  car.occupied = true;
  expect(fleet.relocateParked(car, () => true)).toBe(false);
  car.occupied = false;
  expect(fleet.relocateParked(car, () => true)).toBe(true);
  expect(car.pos.toArray()).toEqual([45, 1, 0]);
  expect(car.slot).toBe('45');
  expect(fleet.version).toBe(2);
});
