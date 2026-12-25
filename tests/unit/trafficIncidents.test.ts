// Události na vozovce (#189): pruh se objíždí, uzavřená silnice auta otočí a navigace ji obejde.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import { freeLanes, incidentBlocks, insideIncident } from '../../src/roads/trafficIncidents';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

const cls = ROAD_CLASSES.indexOf('secondary'), TWO = EDGE.CAR_F | EDGE.CAR_B;

/** rovná silnice 0 → 1 (400 m na východ) mezi dvěma příčnými a severní objížďka 0–4–5–1 */
function town(lanes: number, w: number, oneway = false): RoadGraphInput {
  const way = (id: number, l: number, width: number) => ({ id, cls, lanes: l, speed: 50, w: width, flags: WAY.AI, surf: 0, name: 0 });
  return {
    names: ['Silnice'], ways: [way(1, lanes, w), way(2, 2, 8)],
    nodes: [[0, 0], [400, 0], [-200, 0], [600, 0], [0, -150], [400, -150]].map(([x, z]) => ({ x, z, flags: 0 })),
    edges: [
      { a: 0, b: 1, way: 0, flags: oneway ? EDGE.CAR_F : TWO, shape: [] },
      ...[[2, 0], [1, 3], [0, 4], [4, 5], [5, 1]].map(([a, b]) => ({ a, b, way: 1, flags: TWO, shape: [] })),
    ].sort((p, q) => p.a - q.a),
  };
}

function sim(input: RoadGraphInput, vehicles: unknown[] = []) {
  const g = new RoadGraph(decodeRoads(encodeRoads(input)));
  const tiles = new Map<string, unknown>();
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) tiles.set(`${x},${z}`, {});
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles }, time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 }, player: { pos: new THREE.Vector3(200, 0, 60), mode: 'foot' },
    audio: { context: null, muted: true, volumes: { effects: 0 } }, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, { current: null, vehicles } as unknown as VehicleManager, () => [], () => 'clear');
  traffic.maxCars = 0;
  traffic.emergencyAt = Infinity;
  traffic.setGraph(g);
  const edge = (a: number, b: number) => [...Array(g.edgeCount).keys()].find((e) => g.d.edges.a[e] === a && g.d.edges.b[e] === b)!;
  const main = edge(0, 1);
  const run = (s: number, each: () => void = () => {}) => { for (let i = 0; i < s * 60; i++) { traffic.update(1 / 60); each(); } };
  return { traffic, g, main, edge, run };
}

describe('události: čistá logika', () => {
  it('volné pruhy vedle překážky', () => {
    const at = (lat: number) => ({ blocks: 'lane' as const, lat, halfLat: 1 });
    const latOf = (l: number) => 6 - 3 * l, out = { lo: 0, hi: 0 };
    expect(freeLanes(at(6), true, 2, 0, latOf, out) && out).toEqual({ lo: 1, hi: 1 });
    expect(freeLanes(at(3), true, 3, 1, latOf, out) && out).toEqual({ lo: 0, hi: 0 });
    expect(freeLanes({ ...at(4.5), halfLat: 3 }, true, 2, 0, latOf, out)).toBe(false);
    expect(incidentBlocks(at(3), false, 3)).toBe(false); // v protisměru
    expect(incidentBlocks({ ...at(3), blocks: 'road' }, false, 3)).toBe(true);
  });

  it('bod v natočeném obdélníku', () => {
    const i = { x: 10, z: 0, heading: Math.PI / 2, length: 6, width: 2 };
    expect(insideIncident(i, 12.9, 0.9)).toBe(true);
    expect(insideIncident(i, 10, 2)).toBe(false);
  });
});

describe('vozidlo, které jede samo (soupeř v závodě)', () => {
  const rival = (x: number, z: number, speed: number) => ({ pos: new THREE.Vector3(x, 0, z), heading: Math.PI / 2, speed, wasDriven: true, occupied: false,
    spec: { radius: 1, wheelbase: 2.6 }, carSpec: { length: 4.4, width: 1.8, body: 'coupe' }, model: { root: { uuid: 'r' } } });

  it('auto za ním jede dál, za stojícím zastaví', () => {
    for (const speed of [10, 0]) {
      const v = rival(150, 2, speed), { traffic, main, run } = sim(town(2, 8), [v]);
      const car = traffic.spawnAt(main, true, 120, 10, 0)!;
      v.pos.z = car.lat;
      let slowest = Infinity;
      run(8, () => { v.pos.x += speed / 60; slowest = Math.min(slowest, car.v); });
      if (speed) expect(slowest).toBeGreaterThan(6); else expect(car.v).toBe(0);
    }
  });

  it('nové auto nevznikne blízko před ním, u stojícího ano', () => {
    const closest = (speed: number) => {
      const v = rival(200, 3, speed), { traffic, run } = sim(town(2, 8), [v]);
      traffic.maxCars = 30;
      let near = Infinity;
      const seen = new Set<number>();
      run(6, () => { for (const c of traffic.cars) if (!seen.has(c.id)) { seen.add(c.id); near = Math.min(near, Math.hypot(c.x - 200, c.z - 3)); } });
      expect(seen.size).toBeGreaterThan(3);
      return near;
    };
    expect(closest(10)).toBeGreaterThan(105);
    expect(closest(0)).toBeLessThan(105);
  });

  it('auto nepřejede do pruhu, kterým vedle něj jede', () => {
    for (const beside of [true, false]) {
      const v = rival(100, 0, 6), { traffic, main, run } = sim(town(4, 13), [v]);
      const car = traffic.spawnAt(main, true, 100, 6, 0)!, slow = traffic.spawnAt(main, true, 118, 2, 0)!;
      const left = traffic.spawnAt(main, true, 5, 0, 1)!.lat;
      slow.drive = 0.15;
      v.pos.z = left;
      run(6, () => { v.pos.x = beside ? car.x : -500; });
      expect(car.laneChanges).toBe(beside ? 0 : 1);
    }
  });
});

describe('události v provozu', () => {
  it('čtyřpruhová silnice: auto překážku v pravém pruhu objede vedlejším pruhem', () => {
    const { traffic, main, run } = sim(town(4, 13));
    const car = traffic.spawnAt(main, true, 100, 12, 0)!;
    const lat = car.lat;
    expect(traffic.addIncident({ owner: 'm', x: 260, z: lat, length: 6, width: 2, blocks: 'lane' })).toBeGreaterThan(0);
    let hit = false, slowest = Infinity;
    run(25, () => {
      if (Math.abs(car.x - 260) < 3 + car.len / 2 && Math.abs(car.z - lat) < 1.9) hit = true;
      if (car.edge === main) slowest = Math.min(slowest, car.v);
    });
    expect(hit).toBe(false);
    expect(car.edge).not.toBe(main);
    expect(slowest).toBeGreaterThan(3);
  });

  it('dvoupruhová silnice: objede ji volným protisměrem, protijedoucí auto nejdřív pustí', () => {
    const { traffic, main, run } = sim(town(2, 8));
    const car = traffic.spawnAt(main, true, 100, 10, 0)!;
    const other = traffic.spawnAt(main, false, 60, 10, 0)!;
    const lat = car.lat;
    traffic.addIncident({ owner: 'm', x: 220, z: lat, length: 6, width: 2, blocks: 'lane' });
    let hit = false, near = Infinity;
    run(45, () => {
      if (Math.abs(car.x - 220) < 3 + car.len / 2 && Math.abs(car.z - lat) < 1.9) hit = true;
      near = Math.min(near, Math.hypot(car.x - other.x, car.z - other.z));
    });
    expect(hit).toBe(false);
    expect(near).toBeGreaterThan(2.5);
    expect(car.x).toBeGreaterThan(230);
  });

  it('uzavřená silnice: auto před ní se otočí, nová auta na ni nevjedou, po uvolnění jezdí zase', () => {
    const { traffic, main, edge, run } = sim(town(2, 8));
    const car = traffic.spawnAt(main, true, 150, 10, 0)!;
    const from = traffic.spawnAt(edge(2, 0), true, 60, 10, 0)!;
    const id = traffic.addIncident({ owner: 'm', x: 250, z: 0, length: 8, width: 7, blocks: 'road' });
    let entered = false, reached = -Infinity;
    run(60, () => { if (from.edge === main) entered = true; if (car.edge === main) reached = Math.max(reached, car.x + car.len / 2); });
    expect(reached).toBeLessThan(246);
    expect(car.edge).not.toBe(main);
    expect(entered).toBe(false);
    expect(traffic.incidentClosures.has(main)).toBe(true);
    traffic.removeIncident(id);
    traffic.removeIncident(id);
    expect(traffic.incidentClosures.size).toBe(0);
  });

  it('prudké brzdění hlásí jen auto, které nestihne zastavit pohodlně', () => {
    for (const near of [true, false]) {
      const { traffic, main, run } = sim(town(2, 8));
      const skids: number[] = [];
      traffic.onSkid = (_id, _x, _z, strength) => skids.push(strength);
      traffic.spawnAt(main, true, 150, 13, 0);
      traffic.addIncident({ owner: 'm', x: near ? 172 : 260, z: 0, length: 4, width: 8, blocks: 'road' });
      run(4);
      expect(skids.length > 0).toBe(near);
      expect(skids.every((s) => s > 0 && s <= 1)).toBe(true);
    }
  });

  it('uzavření výjezdu, na který už auto odbočuje, mu nezmění trasu uprostřed křižovatky', () => {
    const { traffic, main, edge, run } = sim(town(2, 8));
    const car = traffic.spawnAt(edge(2, 0), true, 170, 8, 0)!;
    car.route.length = 0;
    car.route.push({ edge: main, forward: true, turn: 0, len: 400, lanes: 1, junction: true });
    const inside = () => car.res.some((r) => r.on && r.exit >> 1 === main);
    run(10, () => { if (inside() && !traffic.incidentList.length) traffic.addIncident({ owner: 'm', x: 250, z: 0, length: 8, width: 7, blocks: 'road' }); });
    expect(traffic.incidentList.length).toBe(1);
    expect(car.edge).toBe(main);
  });

  it('releaseOwner uvolní jen vlastní události a snese opakování i dopravu bez silnic', () => {
    const { traffic } = sim(town(2, 8));
    const o = { x: 100, z: 0, length: 5, width: 2, blocks: 'road' as const };
    traffic.addIncident({ ...o, owner: 'a' });
    traffic.addIncident({ ...o, owner: 'a', x: 300 });
    traffic.addIncident({ ...o, owner: 'b', x: 200 });
    traffic.releaseOwner('a');
    traffic.releaseOwner('a');
    expect(traffic.incidentList.map((i) => i.owner)).toEqual(['b']);
    expect(traffic.incidentClosures.size).toBe(1);
    expect(traffic.addIncident({ ...o, owner: 'a', z: 900 })).toBe(0); // poblíž není silnice
    const empty = new Traffic({ scene: new THREE.Scene(), world: { onTileLoaded: [], onTileUnloaded: [], tiles: new Map() } } as unknown as GameCtx,
      { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear');
    expect(empty.addIncident({ ...o, owner: 'a' })).toBe(0);
    empty.releaseOwner('a');
  });

  it('navigace uzavřenou silnici obejde, a když jinudy nelze, vede přes ni', () => {
    const { g, main } = sim(town(2, 8));
    const steps = (closed?: Set<number>) => g.routeXZ(-100, 0, 500, 0, 'car', 50, undefined, closed)!.steps.map((s) => s.edge);
    expect(steps()).toContain(main);
    expect(steps(new Set([main]))).not.toContain(main);
    const all = new Set([main, ...[...Array(g.edgeCount).keys()].filter((e) => g.d.edges.a[e] === 4 || g.d.edges.b[e] === 4)]);
    expect(steps(all)).toContain(main);
  });
});
