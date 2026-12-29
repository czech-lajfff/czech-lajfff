import { expect, it } from 'vitest';
import { CarIndex, TrafficStore, type AiCar, type BoxRes } from '../../src/roads/trafficStore';
import { newBoxPath, type RouteStep } from '../../src/roads/trafficLogic';
import { CAR_SPECS } from '../../src/vehicles/carSpecs';

it('odebrání zachová pole a pořadí aut, vrátí jejich kroky a rezervace a nerecykluje ID', () => {
  const store = new TrafficStore(), cars = store.cars;
  const spawn = () => store.create({ spec: CAR_SPECS.car, edge: 1, forward: true, s: 8, v: 4, lane: 0,
    color: '#ffffff', drive: 1, x: 0, z: 8, h: 0, lat: 2, parkAt: Infinity });
  const a = spawn(), b = spawn(), c = spawn();
  const st = { edge: 2, forward: true, turn: 0, len: 20, lanes: 1, junction: true };
  const r = { car: b, node: 1, app: 1, exit: 2, lane: 0, off: 0, nodeOdo: 5, half: 3,
    on: true, claim: false, room: false, locked: false, path: newBoxPath() };
  b.route.push(st); b.res.push(r);
  const steps: RouteStep[] = [], reservations: BoxRes[] = [];
  expect(store.removeAt(1, steps, reservations)).toBe(b);
  expect(store.cars).toBe(cars);
  expect(cars).toEqual([a, c]);
  expect(b.route).toHaveLength(0); expect(b.res).toHaveLength(0);
  expect(steps[0]).toBe(st); expect(reservations[0]).toBe(r);
  b.roll = Math.PI; b.steer = 0.4;
  const fresh = spawn();
  expect(fresh.id).toBeGreaterThan(c.id);
  expect([fresh.roll, fresh.steer, fresh.brake, fresh.blink]).toEqual([0, 0, 0, 0]);
});

it('uzávěra neodebere auta a odmítne hranu obsazenou i plánovanou v trase', () => {
  const store = new TrafficStore(), cars = store.cars;
  const car = store.create({ spec: CAR_SPECS.car, edge: 1, forward: true, s: 8, v: 4, lane: 0,
    color: '#ffffff', drive: 1, x: 0, z: 8, h: 0, lat: 2, parkAt: Infinity });
  car.route.push({ edge: 2, forward: true, turn: 0, len: 20, lanes: 1, junction: true });
  expect(store.tryCloseEdge(1)).toBe(false);
  expect(store.tryCloseEdge(2)).toBe(false);
  expect(store.tryCloseEdge(3)).toBe(true);
  expect(store.tryCloseEdge(4)).toBe(false);
  expect(store.reopenEdge(4)).toBe(false);
  expect(store.closedEdge).toBe(3);
  expect(store.reopenEdge(3)).toBe(true);
  expect(store.closedEdge).toBe(-1);
  expect(store.cars).toBe(cars);
  expect(cars).toEqual([car]);
});

it('index aut: pole se recyklují, prázdný klíč nic nevrací a řazení je podle polohy', () => {
  const index = new CarIndex(), car = (id: number, s: number) => ({ id, s }) as AiCar;
  index.resize(4);
  index.add(1, car(1, 9)); index.add(1, car(2, 3)); index.add(3, car(3, 5));
  index.sort();
  const first = index.get(1);
  expect(first.map((c) => c.id)).toEqual([2, 1]);
  expect([...index.values()].flat()).toHaveLength(3);
  index.clear();
  expect(index.get(1)).toHaveLength(0);
  expect([...index.values()]).toHaveLength(0);
  index.add(1, car(4, 1));
  expect(index.get(1)).toBe(first);
  expect(index.get(2)).toHaveLength(0);
});

it('index aut zachová i více než 255 obsazených klíčů a další krok je použije jinde', () => {
  const index = new CarIndex();
  index.resize(700);
  for (let id = 0; id < 300; id++) index.add(id, { id } as AiCar);
  for (let id = 0; id < 300; id++) expect(index.get(id)[0].id).toBe(id);
  const first = index.get(0);
  index.clear();
  index.add(699, { id: 700 } as AiCar);
  expect(index.get(699)).toBe(first);
  expect(index.get(0)).toHaveLength(0);
  expect(index.get(255)).toHaveLength(0);
});
