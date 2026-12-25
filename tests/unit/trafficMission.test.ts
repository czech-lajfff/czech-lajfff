// Vozidla řízená misí (#189): jízda po silnicích k cíli, příjezd, objížďka uzavírky, uvolnění a siréna hráče.
import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import { PARK } from '../../src/roads/trafficLogic';
import { MAX_DRIVEN, planDrive } from '../../src/roads/trafficMission';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

const cls = ROAD_CLASSES.indexOf('secondary'), TWO = EDGE.CAR_F | EDGE.CAR_B;

/** mřížka 4 × 4 křižovatek po 200 m, obousměrné silnice s jedním pruhem; uzel i, j leží na (200 i, 200 j) */
function sim(vehicles: unknown = { current: null, vehicles: [] }, mode = 'foot') {
  const nodes = [], edges = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    nodes.push({ x: i * 200, z: j * 200, flags: 0 });
    const a = j * 4 + i;
    if (i < 3) edges.push({ a, b: a + 1, way: 0, flags: TWO, shape: [] });
    if (j < 3) edges.push({ a, b: a + 4, way: 0, flags: TWO, shape: [] });
  }
  const g = new RoadGraph(decodeRoads(encodeRoads({ names: [''], nodes, edges,
    ways: [{ id: 1, cls, lanes: 2, speed: 50, w: 9, flags: WAY.AI, surf: 0, name: 0 }] })));
  const tiles = new Map<string, unknown>();
  for (let x = -1; x <= 2; x++) for (let z = -1; z <= 2; z++) tiles.set(`${x},${z}`, {});
  const player = { pos: new THREE.Vector3(300, 0, 340), mode };
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles }, time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 }, player,
    audio: { context: null, muted: true, volumes: { effects: 0 }, siren: () => {}, stopSiren: () => {} }, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, vehicles as VehicleManager, () => [], () => 'clear');
  traffic.maxCars = 0;
  traffic.emergencyAt = Infinity;
  traffic.setGraph(g);
  const edge = (a: number, b: number) => [...Array(g.edgeCount).keys()].find((e) => g.d.edges.a[e] === a && g.d.edges.b[e] === b)!;
  const run = (s: number, until: () => boolean = () => false) => { for (let i = 0; i < s * 60; i++) { traffic.update(1 / 60); if (until()) return true; } return false; };
  return { traffic, g, edge, run, player };
}

it('k cíli v ulici, kam provoz nejezdí, se město kvůli běžnému provozu neprohledává', () => {
  const { g, edge } = sim(), E = g.d.edges, goal = edge(11, 15), start = edge(0, 1);
  // kolem cílové hrany vedou jen ulice bez provozu
  const usable = (e: number) => ![11, 15].some((n) => E.a[e] === n || E.b[e] === n);
  const route = vi.spyOn(g, 'route'), to = g.nearest(600, 500, 'car', 60)!;
  expect(to.edge).toBe(goal);
  const plan = planDrive(g, start, true, 5, to, undefined, () => false, usable)!;
  expect(plan.steps[plan.steps.length - 1].edge).toBe(goal);
  expect(route.mock.calls.length).toBeGreaterThan(0);
  for (const [, , , , filter] of route.mock.calls) expect(filter!(edge(10, 11))).toBe(true);
});

describe('dispatch', () => {
  it('sanitka dojede k cíli přes několik křižovatek, stojí s majákem bez sirény a zůstane', () => {
    const { traffic, run } = sim();
    const d = traffic.dispatch({ owner: 'm', body: 'ambulance', from: { x: 60, z: 0 }, to: { x: 520, z: 600 }, lights: 'siren' })!;
    expect(d.car.siren).not.toBeNull();
    expect(d.left).toBeGreaterThan(900);
    const before = d.left;
    run(5);
    expect(d.state).toBe('driving');
    expect(d.left).toBeLessThan(before);
    expect(run(180, () => d.state === 'arrived')).toBe(true);
    expect(Math.hypot(d.car.x - 520, d.car.z - 600)).toBeLessThan(6);
    expect(d.car.siren).toBeNull();
    expect(d.car.beacons).toBe(true);
    const { x, z } = d.car;
    run(60);
    expect(Math.hypot(d.car.x - x, d.car.z - z)).toBeLessThan(0.1);
    expect(traffic.cars).toContain(d.car);
  });

  it('u okraje zastaví vpravo od pruhu a požadovaným směrem', () => {
    const { traffic, run } = sim();
    const d = traffic.dispatch({ owner: 'm', body: 'police', from: { x: 60, z: 0 }, to: { x: 500, z: 200, heading: -Math.PI / 2, stop: 'kerb' } })!;
    expect(run(240, () => d.state === 'arrived')).toBe(true);
    run(5);
    expect(Math.cos(d.car.h + Math.PI / 2)).toBeGreaterThan(0.95);
    expect(Math.abs(d.car.x - 500)).toBeLessThan(6);
    expect(d.car.latOffset).toBeGreaterThan(0.3);
    expect(d.car.beacons).toBe(false);
  });

  it('uzavřené silnici se vyhne i za jízdy', () => {
    const { traffic, run, edge } = sim();
    const d = traffic.dispatch({ owner: 'm', body: 'police', from: { x: 60, z: 0 }, to: { x: 560, z: 0 } })!;
    run(3);
    const closed = edge(1, 2);
    traffic.addIncident({ owner: 'x', x: 300, z: 0, length: 8, width: 8, blocks: 'road' });
    let entered = false;
    expect(run(240, () => { entered ||= d.car.edge === closed; return d.state === 'arrived'; })).toBe(true);
    expect(entered).toBe(false);
  });

  it('obsazené místo: zastaví za překážkou a hlásí příjezd', () => {
    const { traffic, run } = sim();
    const first = traffic.dispatch({ owner: 'a', body: 'police', from: { x: 420, z: 0 }, to: { x: 520, z: 0 } })!;
    expect(run(60, () => first.state === 'arrived')).toBe(true);
    const second = traffic.dispatch({ owner: 'a', body: 'ambulance', from: { x: 220, z: 0 }, to: { x: 520, z: 0 } })!;
    expect(run(90, () => second.state === 'arrived')).toBe(true);
    expect(second.car.x + second.car.len / 2).toBeLessThan(first.car.x - first.car.len / 2);
    expect(first.car.x - second.car.x).toBeLessThan(20);
  });

  it('přesměrování za jízdy i od cíle, uvolnění a odebrání', () => {
    const { traffic, run } = sim();
    const d = traffic.dispatch({ owner: 'm', body: 'police', from: { x: 60, z: 0 }, to: { x: 560, z: 0 }, lights: 'siren' })!;
    run(9);
    expect(traffic.redirect(d, { x: 200, z: 500 })).toBe(true);
    expect(run(200, () => d.state === 'arrived')).toBe(true);
    expect(Math.hypot(d.car.x - 200, d.car.z - 500)).toBeLessThan(6);
    expect(traffic.redirect(d, { x: 420, z: 600 }, 'off')).toBe(true);
    expect(d.car.beacons).toBe(false);
    expect(run(200, () => d.state === 'arrived')).toBe(true);
    traffic.releaseCar(d);
    traffic.releaseCar(d);
    expect(d.state).toBe('released');
    expect(traffic.redirect(d, { x: 0, z: 100 })).toBe(false);
    const { x, z } = d.car;
    run(20);
    expect(Math.hypot(d.car.x - x, d.car.z - z)).toBeGreaterThan(20);
    const e = traffic.dispatch({ owner: 'n', body: 'wasteTruck', from: { x: 60, z: 200 }, to: { x: 560, z: 200 } })!;
    expect(e.car.siren).toBeNull();
    traffic.dismissCar(e);
    traffic.dismissCar(e);
    expect(traffic.cars).not.toContain(e.car);
  });

  it('strop počtu, špatné místo a uvolnění podle vlastníka', () => {
    const { traffic } = sim();
    const go = (i: number) => traffic.dispatch({ owner: 'm', body: 'police', from: { x: 40 + 40 * (i % 3), z: 200 * Math.floor(i / 3) }, to: { x: 560, z: 600 } });
    const cars = [...Array(MAX_DRIVEN).keys()].map(go);
    expect(cars.every(Boolean)).toBe(true);
    expect(go(8)).toBeNull();
    traffic.releaseOwner('m');
    expect(cars.every((c) => c!.state === 'released')).toBe(true);
    expect(traffic.dispatch({ owner: 'm', body: 'police', from: { x: 5000, z: 0 }, to: { x: 0, z: 0 } })).toBeNull();
    expect(new Traffic({ scene: new THREE.Scene(), world: { onTileLoaded: [], onTileUnloaded: [], tiles: new Map() } } as unknown as GameCtx,
      { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear')
      .dispatch({ owner: 'm', body: 'police', from: { x: 0, z: 0 }, to: { x: 9, z: 0 } })).toBeNull();
  });
});

describe('siréna vozidla hráče', () => {
  const patrol = (siren: boolean) => {
    const v = { kind: 'police', siren, beacons: true, pos: new THREE.Vector3(230, 0, 2), heading: Math.PI / 2, speed: 0, spec: { radius: 1 }, carSpec: null, model: { root: { uuid: 'p' } }, wasDriven: true, occupied: true };
    const s = sim({ current: v, vehicles: [v] }, 'vehicle');
    s.player.pos.copy(v.pos);
    return s;
  };
  it('auta před hráčem uhnou k okraji a zpomalí; bez sirény jedou dál', () => {
    for (const siren of [true, false]) {
      const { traffic, edge, run } = patrol(siren);
      const car = traffic.spawnAt(edge(1, 2), true, 50, 10, 0)!;
      run(3);
      expect(car.yieldRole).toBe(siren ? 1 : 0);
      if (siren) expect(car.latYield).toBeGreaterThan(0.3); else expect(car.latYield).toBe(0);
    }
  });

  it('auto z příčné ulice počká, až hráč se sirénou křižovatkou projede', () => {
    for (const siren of [true, false]) {
      const { traffic, edge, run } = patrol(siren);
      traffic.update(1 / 60);
      const v = traffic as unknown as { ctx: { player: { pos: THREE.Vector3 } }; vehicles: { current: { pos: THREE.Vector3 } } };
      v.vehicles.current.pos.x = 360; v.ctx.player.pos.x = 360; // 40 m před křižovatkou (400, 0)
      const cross = traffic.spawnAt(edge(2, 6), false, 150, 10, 0)!; // z jihu k uzlu 2
      run(15);
      if (siren) { expect(cross.edge).toBe(edge(2, 6)); expect(cross.v).toBeLessThan(0.3); } else expect(cross.edge).not.toBe(edge(2, 6));
    }
  });

  it('vůz s majáky z vrat dostane přednost i bez sirény, bez majáků ne; po odjezdu se auto rozjede', () => {
    for (const lights of ['siren', 'beacons', 'off'] as const) {
      // vrata u ulice 0–200 m, vůz stojí 12 m od osy čelem k ní
      const v = { kind: 'fire', siren: lights === 'siren', beacons: lights !== 'off', pos: new THREE.Vector3(120, 0, 12), heading: Math.PI, speed: 0, spec: { radius: 1.2, wheelbase: 4.1 }, carSpec: { length: 6.8, width: 2.1 }, model: { root: { uuid: 'f' } }, wasDriven: true, occupied: true };
      const s = sim({ current: v, vehicles: [v] }, 'vehicle');
      s.player.pos.copy(v.pos);
      const car = s.traffic.spawnAt(s.edge(0, 1), true, 50, 11, 0)!;
      s.run(10); // plynule dobrzdí za 9,5 s
      if (lights === 'off') { expect(car.x).toBeGreaterThan(125); continue; }
      expect(car.v).toBeLessThan(0.3);
      expect(car.yieldRole).toBe(3);
      expect(120 - car.x - car.len / 2).toBeGreaterThan(12);
      v.pos.x = 400; v.pos.z = 300; s.player.pos.copy(v.pos);
      s.run(6);
      expect(car.v).toBeGreaterThan(3);
    }
  });

  it('stojícímu vozu s majáky provoz po chvíli přestane ustupovat', () => {
    const v = { kind: 'fire', siren: false, beacons: true, pos: new THREE.Vector3(120, 0, 12), heading: Math.PI, speed: 0, spec: { radius: 1.2, wheelbase: 4.1 }, carSpec: { length: 6.8, width: 2.1 }, model: { root: { uuid: 'f' } }, wasDriven: true, occupied: true };
    const s = sim({ current: v, vehicles: [v] }, 'vehicle');
    s.player.pos.copy(v.pos);
    const car = s.traffic.spawnAt(s.edge(0, 1), true, 50, 11, 0)!;
    expect(s.run(25, () => car.x > 130)).toBe(true);
  });

  it('auto, které samo čeká kousek před vraty, stojící vůz s majáky nezdrží provoz napořád', () => {
    const v = { kind: 'fire', siren: false, beacons: true, pos: new THREE.Vector3(120, 0, 12), heading: Math.PI, speed: 0, spec: { radius: 1.2, wheelbase: 4.1 }, carSpec: { length: 6.8, width: 2.1 }, model: { root: { uuid: 'f' } }, wasDriven: true, occupied: true };
    const s = sim({ current: v, vehicles: [v] }, 'vehicle');
    s.player.pos.copy(v.pos);
    const car = s.traffic.spawnAt(s.edge(0, 1), true, 110, 0, 0)!;
    expect(s.run(40, () => car.x > 130)).toBe(true);
  });

  it('zaparkované auto u vrat stojící vůz s majáky nezdrží provoz napořád', () => {
    const v = { kind: 'fire', siren: false, beacons: true, pos: new THREE.Vector3(120, 0, 12), heading: Math.PI, speed: 0, spec: { radius: 1.2, wheelbase: 4.1 }, carSpec: { length: 6.8, width: 2.1 }, model: { root: { uuid: 'f' } }, wasDriven: true, occupied: true };
    const s = sim({ current: v, vehicles: [v] }, 'vehicle');
    s.player.pos.copy(v.pos);
    // stojí za vraty v protisměru, na vůz tedy nečeká
    const parked = s.traffic.spawnAt(s.edge(0, 1), false, 85, 0, 0)!;
    parked.park = PARK.stopped; parked.parkT = Infinity;
    const car = s.traffic.spawnAt(s.edge(0, 1), true, 50, 11, 0)!;
    expect(s.run(40, () => car.x > 130)).toBe(true);
  });

  it('po zhasnutí majáků nezůstane žádnému autu přednost v křižovatce', () => {
    const v = { kind: 'fire', siren: false, beacons: true, pos: new THREE.Vector3(120, 0, 9), heading: Math.PI, speed: 0, spec: { radius: 1.2, wheelbase: 4.1 }, carSpec: { length: 6.8, width: 2.1 }, model: { root: { uuid: 'f' } }, wasDriven: true, occupied: true };
    const s = sim({ current: v, vehicles: [v] }, 'vehicle');
    s.player.pos.copy(v.pos);
    const car = s.traffic.spawnAt(s.edge(0, 1), true, 120, 0, 0)!, first = () => (s.traffic as unknown as { exit: { first: number } }).exit.first;
    expect(s.run(2, () => first() === car.id)).toBe(true);
    v.beacons = false;
    s.run(0.1);
    expect(first()).toBe(0);
  });
});
