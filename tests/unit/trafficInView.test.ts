import { inStages } from '../lib/inStages';
// Auta provozu v záběru kamery nevznikají ani nemizí a policejní kontrolu objíždějí volným protisměrem.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import { seenByCamera } from '../../src/core/inView';
import { CAR_DRAW_DIST } from '../../src/roads/TrafficRender';
import { trafficTarget } from '../../src/roads/trafficLogic';
import { GameTime } from '../../src/core/GameTime';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

const camera = (x: number, y: number, z: number, tx: number, tz: number) => {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  cam.position.set(x, y, z); cam.lookAt(tx, y, tz); cam.updateMatrixWorld(true);
  return cam;
};

describe('vidí kamera vůz?', () => {
  const cam = camera(0, 2, 0, 100, 0);
  it('v záběru do 250 m ano, dál, za zády a mimo úhel ne', () => {
    expect(seenByCamera(cam, 240, 0, 0)).toBe(true);
    expect(seenByCamera(cam, 260, 0, 0)).toBe(false);
    expect(seenByCamera(cam, -50, 0, 0)).toBe(false);
    expect(seenByCamera(cam, 50, 0, 45)).toBe(true);
    expect(seenByCamera(cam, 50, 0, 80)).toBe(false);
    expect(seenByCamera(cam, 0, 0, 4)).toBe(true); // těsně u kamery zasahuje do záběru
  });
  it('schová ho jen překážka přes oba konce', () => {
    expect(seenByCamera(cam, 100, 0, 0, { viewBlocked: () => true })).toBe(false);
    expect(seenByCamera(cam, 100, 0, 0, { viewBlocked: (_x, _y, _z, _tx, _ty, tz) => tz > 0 })).toBe(true);
  });
});

const cls = ROAD_CLASSES.indexOf('secondary'), TWO = EDGE.CAR_F | EDGE.CAR_B;
function sim(vehicles: unknown[], cam: THREE.PerspectiveCamera, oneway = false, world: object = {}) {
  const way = (id: number) => ({ id, cls, lanes: 2, speed: 50, w: 7, flags: WAY.AI, surf: 0, name: 0 });
  const g = new RoadGraph(decodeRoads(encodeRoads({
    names: ['Silnice'], ways: [oneway ? { ...way(1), lanes: 1, w: 6.5, flags: WAY.AI | WAY.ONEWAY } : way(1), way(2)],
    nodes: [[0, 0], [400, 0], [-200, 0], [600, 0], [0, -150], [400, -150], [0, 200], [400, 200]].map(([x, z]) => ({ x, z, flags: 0 })),
    edges: [[0, 1, 0], [2, 0, 1], [1, 3, 1], [0, 4, 1], [4, 5, 1], [5, 1, 1], [0, 6, 1], [6, 7, 1], [7, 1, 1]].map(([a, b, w]) => ({ a, b, way: w, flags: oneway && !w ? EDGE.CAR_F : TWO, shape: [] })).sort((p, q) => p.a - q.a),
  })));
  const tiles = new Map<string, unknown>();
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) tiles.set(`${x},${z}`, {});
  const ctx = {
    scene: new THREE.Scene(), camera: cam, terrain: { isPortalCut: () => false }, world: { onTileLoaded: [], onTileUnloaded: [], tiles }, time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0, streetAt: () => ({ y: 0, bridge: false }), bridges: { roadDeckAt: () => null, deckAt: () => null }, ...world }, player: { pos: new THREE.Vector3(cam.position.x, 0, cam.position.z), mode: 'foot' },
    audio: { context: null, muted: true, volumes: { effects: 0 }, siren: () => {}, stopSiren: () => {} }, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, { current: null, vehicles } as unknown as VehicleManager, () => [], () => 'clear');
  traffic.emergencyAt = Infinity;
  traffic.setGraph(g);
  const main = [...Array(g.edgeCount).keys()].find((e) => g.d.edges.a[e] === 0 && g.d.edges.b[e] === 1)!;
  return { traffic, main, run: (s: number, each: () => void = () => {}) => { for (let i = 0; i < s * 60; i++) { traffic.update(1 / 60); each(); } } };
}

describe('stojící kamera v ulici', () => {
  it('před odkrytím připraví provoz po dávkách bez pohybu a nepřekročí strop', () => {
    const cam = camera(100, 2, 8, 400, 0), { traffic } = sim([], cam);
    traffic.maxCars = 14;
    const time = traffic.t;
    let done = false;
    for (let i = 0; i < 60 && !done; i++) {
      const before = traffic.count;
      done = traffic.prepareArrival(cam.position);
      expect(traffic.count - before).toBeLessThanOrEqual(6);
    }
    expect(done).toBe(true);
    expect(traffic.count).toBeGreaterThan(0);
    expect(traffic.count).toBeLessThanOrEqual(traffic.maxCars);
    expect(traffic.t).toBe(time);
  });
  inStages('za 60 s se v záběru do 250 m žádné auto neobjeví ani nezmizí', 3, function* () {
    const cam = camera(100, 2, 8, 400, 0), { traffic, run } = sim([], cam);
    traffic.maxCars = 32;
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const seen = (p: THREE.Vector3) => frustum.containsPoint(p) && p.distanceTo(cam.position) < 250;
    let was = new Map<number, THREE.Vector3>(), pops = 0, passed = 0;
    run(30);
    yield;
    const drop = () => {
      const now = new Map(traffic.cars.map((c) => [c.id, new THREE.Vector3(c.x, 1, c.z)]));
      if (was.size) {
        for (const [id, p] of now) { if (seen(p)) passed++; if (!was.has(id) && seen(p)) pops++; }
        for (const [id, p] of was) if (!now.has(id) && seen(p)) pops++;
      }
      was = now;
    };
    run(30, drop);
    yield;
    traffic.setGodDensity(0.1); // auta ubývají, ale ne před očima
    run(30, drop);
    expect(passed).toBeGreaterThan(1000);
    expect(pops).toBe(0);
  });
});

describe('uzavírka po skoku času', () => {
  it('v Podolí uklidí auto i při dokončení mapy uzavírek šest sekund po skoku do závodu', async () => {
    const { scene } = await import('./support/marathonScene');
    const { m, a, graph } = await scene();
    const edge = 126273, p = graph.pointAt(edge, 30);
    const { traffic, run } = sim([], camera(p.x, 2, p.z, p.x + 10, p.z));
    const ctx = traffic['ctx'];
    ctx.world.tiles.has = () => true;
    ctx.time = new GameTime(8 * 3600);
    traffic.setGraph(graph);
    traffic.maxCars = 0;
    a.deps.setEventRoadClosures = traffic.setEventClosures.bind(traffic);
    run(0.05);
    const car = traffic.spawnAt(edge, true, 30, 0);
    expect(car).toBeTruthy();
    ctx.time.seconds = 623 * 60;
    a.hour = ctx.time.hours;
    run(6);
    expect(traffic.cars.includes(car!)).toBe(true);
    m['syncClosures']();
    for (let i = 0; m['companionSteps'] && i < 5000; i++) m['syncClosures']();
    expect(traffic.eventClosed(edge)).toBe(true);
    run(0.05);
    expect(traffic.cars.includes(car!)).toBe(false);
  });

  it('auta ze zavřené ulice po skoku zmizí, bez skoku dojedou', () => {
    const cam = camera(100, 2, 8, 400, 0), { traffic, main, run } = sim([], cam);
    traffic.maxCars = 32;
    run(20);
    const onMain = () => traffic.cars.filter((c) => c.edge === main).length;
    expect(onMain()).toBeGreaterThan(0);
    traffic.setEventClosures([main]);
    run(0.05);
    expect(onMain()).toBeGreaterThan(0);
    (traffic['ctx'].time as unknown as { jumps: number }).jumps = 1;
    run(0.05);
    expect(onMain()).toBe(0);
  });
});

describe('nový výjezd složek před kamerou', () => {
  it('předchozí vůz zhasne a jede dál jako běžný; zmizí hned, jak není v záběru', () => {
    const cam = camera(100, 2, 8, 400, 0), { traffic, main, run } = sim([], cam);
    traffic.maxCars = 0;
    const old = traffic.spawnEmergency('ambulance', { edge: main, forward: true, s: 150, v: 3 })!;
    run(1);
    const next = traffic.spawnEmergency('police', { edge: main, forward: false, s: 60 })!;
    expect(traffic.cars).toContain(old);
    expect([old.beacons, old.siren, traffic.izsCar === next]).toEqual([false, null, true]);
    run(2);
    expect(traffic.cars).toContain(old);
    cam.lookAt(-400, 2, 0); cam.updateMatrixWorld(true);
    run(1);
    expect(traffic.cars).not.toContain(old);
    expect(traffic.cars).toContain(next);
  });
});

describe('policejní kontrola ve vozovce', () => {
  const vehicle = (kind: string, x: number, z: number, beacons = false) => ({ kind, beacons, siren: false, pos: new THREE.Vector3(x, 0, z), heading: Math.PI / 2, speed: 0, wasDriven: true, occupied: kind !== 'police',
    spec: { radius: 1, wheelbase: 2.7 }, carSpec: { length: 4.6, width: 1.85, body: 'sedan' }, model: { root: { uuid: `${kind}${x}` } } });
  const setup = (oneway = false, world = {}) => {
    // kontrolované auto stojí u okraje, hlídka s majáky 8,5 m za ním
    const patrol = vehicle('police', 200, 2.1, true), s = sim([patrol, vehicle('car', 208.5, 2.4)], camera(180, 2, 12, 300, 0), oneway, world);
    s.traffic.maxCars = 0;
    return { ...s, patrol };
  };
  const hits = (c: { x: number; z: number; len: number }) => c.x + c.len / 2 > 197.7 && c.x - c.len / 2 < 210.8 && c.z + 0.9 > 1.15;

  it('auto ji objede, když je v protisměru volno', () => {
    const { traffic, main, run } = setup();
    run(4);
    const car = traffic.spawnAt(main, true, 100, 10, 0)!;
    let hit = false;
    run(40, () => { hit ||= hits(car); });
    expect(hit).toBe(false);
    expect(car.edge !== main || car.x > 220).toBe(true);
  });

  it('počká, dokud protijedoucí kolona neprojede, a pak ji objede', () => {
    const { traffic, main, run } = setup();
    run(4);
    const car = traffic.spawnAt(main, true, 150, 5, 0)!;
    const column = [100, 85, 70, 55].map((s) => traffic.spawnAt(main, false, s, 8, 0)!);
    let hit = false, waited = false, near = Infinity;
    run(60, () => {
      hit ||= hits(car);
      if (car.v < 0.2 && column.some((c) => c.edge === main && c.x > 200)) waited = true;
      for (const c of column) near = Math.min(near, Math.hypot(c.x - car.x, c.z - car.z));
    });
    expect([hit, waited]).toEqual([false, true]);
    expect(near).toBeGreaterThan(2.3);
    expect(car.edge !== main || car.x > 220).toBe(true);
  });

  it('v jednosměrce ji objede vlevo, jen když tam nestojí auto', () => {
    for (const free of [true, false]) {
      const { traffic, main, run } = setup(true, { rayDistance: (x: number, z: number, tx: number, tz: number) => (free ? Math.hypot(tx - x, tz - z) : 5) });
      run(4);
      const car = traffic.spawnAt(main, true, 100, 10, 0)!;
      let hit = false, left = 0;
      run(40, () => { hit ||= hits(car); if (car.edge === main) left = Math.min(left, car.lat); });
      expect(hit).toBe(false);
      expect(left).toBeGreaterThan(-2.4); // zůstane na vozovce
      if (free) expect(car.edge !== main || car.x > 220).toBe(true); else { expect(car.x).toBeLessThan(197); expect(car.v).toBe(0); }
    }
  });

  it('po odjezdu hlídky překážka zmizí', () => {
    const { traffic, patrol, run } = setup();
    run(4);
    const list = (traffic as unknown as { incidents: { list: unknown[] } }).incidents.list;
    expect(list).toHaveLength(1);
    patrol.speed = 5;
    run(0.1);
    expect(list).toHaveLength(0);
  });
});

describe('nižší limit aut (režim Auto)', () => {
  const setup = () => { const cam = camera(100, 2, 8, 400, 0); const s = sim([], cam); s.traffic.maxCars = 32; return { ...s, cam }; };

  it('přebytek stáhne postupně a mimo záběr, stojící kontrola hlídky zůstane', () => {
    const { traffic, run } = setup();
    run(60);
    expect(traffic.count).toBeGreaterThan(20);
    const held = traffic.cars[0];
    held.park = 2; held.parkT = Infinity;
    let was = new Set(traffic.cars.map((c) => c.id)), most = 0;
    traffic.maxCars = 8;
    run(40, () => {
      const now = new Set(traffic.cars.map((c) => c.id));
      let gone = 0;
      for (const id of was) if (!now.has(id)) gone++;
      most = Math.max(most, gone);
      was = now;
    });
    expect(most).toBeLessThanOrEqual(4);
    expect(traffic.count).toBeLessThanOrEqual(10);
    expect(traffic.cars).toContain(held);
  });

  it('po zvednutí limitu přidává po jednom autě, ne skokem', () => {
    const { traffic, run } = setup();
    traffic.maxCars = 8;
    run(30);
    const before = traffic.count;
    traffic.maxCars = 32;
    let most = 0, last = before;
    run(2, () => { most = Math.max(most, traffic.count - last); last = traffic.count; });
    expect(most).toBeLessThanOrEqual(1);
    expect(traffic.count - before).toBeLessThanOrEqual(5);
    run(40);
    expect(traffic.count).toBeGreaterThan(before + 8);
  });

  it('sníží-li limit jen cíl (32 → 30 v 8.00), stáhne se i tak a nic nezmizí v dosahu kreslení', () => {
    const { traffic, run, cam } = setup();
    run(60);
    const before = traffic.count, goal = trafficTarget(8, 'clear', 30);
    expect(before).toBeGreaterThan(goal);
    let was = [...traffic.cars];
    traffic.maxCars = 30;
    run(40, () => {
      const now = new Set(traffic.cars.map((c) => c.id));
      for (const c of was) if (!now.has(c.id)) expect(seenByCamera(cam, c.x, c.y, c.z, null, CAR_DRAW_DIST)).toBe(false);
      was = [...traffic.cars];
    });
    expect(traffic.count).toBeLessThanOrEqual(goal);
  });
});
