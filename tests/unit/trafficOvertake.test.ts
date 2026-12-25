// Osobní rychlost řidiče, předjíždění (zjednodušený MOBIL) a zastavení taxi a dodávek u okraje (F5 A2b): čistá logika
// (src/roads/trafficLogic.ts) a simulace dopravní AI (src/roads/Traffic.ts) na syntetických grafech bez prohlížeče.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY, NODE, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import {
  driverFactor, mobilGain, overtakeAllowed, laneNeighbors, parkSpot, parkDuration, curbOffset, laneOffset, laneChangeClear,
  HOLD, MOBIL, PARK, DRIVE_MIN, DRIVE_MAX, OVERTAKE_NO_ZONE, LANE_CHANGE_TIME, LANE_COOLDOWN, type OvertakeScene, type NearCar,
} from '../../src/roads/trafficLogic';

const C = (name: string) => ROAD_CLASSES.indexOf(name);
const me = { v: 12, v0: 13, len: 4.3 };

describe('osobní rychlost řidiče', () => {
  it('faktor 0,85–1,05, průměr 0,95', () => {
    expect(driverFactor(0, 0)).toBeCloseTo(DRIVE_MIN);
    expect(driverFactor(1, 1)).toBeCloseTo(DRIVE_MAX);
    expect(driverFactor(0.5, 0.5)).toBeCloseTo(0.95);
    expect(driverFactor(0.2, 0.9)).toBeGreaterThan(DRIVE_MIN);
  });
});

describe('MOBIL (čistá logika)', () => {
  it('stojící vůz vpředu a volný vedlejší pruh: výhoda nad prahem', () => {
    expect(mobilGain(me, { gap: 30, v: 0 }, null, null, false)).toBeGreaterThan(MOBIL.threshold);
    // auto stojící ve frontě za vozem (IDM rovnováha) se také rozjede do volného pruhu
    expect(mobilGain({ v: 0, v0: 13, len: 4.3 }, { gap: 2.2, v: 0 }, null, null, false)).toBeGreaterThan(MOBIL.threshold);
  });

  it('stejně rychlý provoz v obou pruzích: bez výhody; pravý pruh má mírnou přednost', () => {
    const l = { gap: 40, v: 12 };
    const left = mobilGain(me, l, { gap: 40, v: 12 }, null, false);
    const right = mobilGain(me, l, { gap: 40, v: 12 }, null, true);
    expect(left).toBeLessThan(MOBIL.threshold);
    expect(right).toBeLessThan(MOBIL.threshold);
    expect(right - left).toBeCloseTo(2 * MOBIL.rightBias);
  });

  it('rychlý následník těsně za mezerou: nebezpečné (−∞); vzdálený jen sníží výhodu podle politeness', () => {
    expect(mobilGain(me, { gap: 30, v: 0 }, null, { gap: 4, v: 16, v0: 16 }, false)).toBe(-Infinity);
    const free = mobilGain(me, { gap: 30, v: 0 }, null, null, false);
    const polite = mobilGain(me, { gap: 30, v: 0 }, null, { gap: 35, v: 14, v0: 14 }, false);
    expect(polite).toBeLessThanOrEqual(free);
    expect(polite).toBeGreaterThan(MOBIL.threshold);
  });

  it('v cílovém pruhu stojí vůz ještě blíž: nevyplatí se', () => {
    expect(mobilGain(me, { gap: 40, v: 0 }, { gap: 15, v: 0 }, null, false)).toBeLessThan(MOBIL.threshold);
  });

  it('nejbližší vozidla vpředu a vzadu v cílovém pruhu', () => {
    const near: NearCar[] = [
      { along: 30, lo: -3.2, hi: -3.2, v: 10, len: 4.3 },
      { along: 12, lo: -3.2, hi: -3.2, v: 10, len: 4.3 },
      { along: 8, lo: 0, hi: 0, v: 10, len: 4.3 }, // vlastní pruh
      { along: -20, lo: -3.2, hi: -3.2, v: 10, len: 4.3 },
      { along: -9, lo: -3.2, hi: 0, v: 10, len: 4.3 }, // přejíždí do cílového pruhu: už ho zabírá
    ];
    const r = laneNeighbors(-3.2, near, near.length, { ahead: -1, behind: -1 });
    expect([r.ahead, r.behind]).toEqual([1, 4]);
    expect(laneNeighbors(3.2, near, near.length, r)).toEqual({ ahead: -1, behind: -1 });
  });
});

describe('zákazové zóny předjíždění', () => {
  const free: OvertakeScene = { stopDist: Infinity, junctionDist: Infinity, inJunction: false, crossingDist: Infinity, crossingBusy: false, leaderHold: HOLD.none };
  it('volná silnice za pomalejším nebo u okraje stojícím vozem: smí', () => {
    expect(overtakeAllowed(free)).toBe(true);
    expect(overtakeAllowed({ ...free, leaderHold: HOLD.parked })).toBe(true);
    expect(overtakeAllowed({ ...free, stopDist: OVERTAKE_NO_ZONE + 1, junctionDist: OVERTAKE_NO_ZONE + 1 })).toBe(true);
  });
  it('do 30 m před stopčárou a křižovatkou, v křižovatce, před přechodem a před obsazeným přechodem: ne', () => {
    expect(overtakeAllowed({ ...free, stopDist: 29 })).toBe(false);
    expect(overtakeAllowed({ ...free, junctionDist: 25 })).toBe(false);
    expect(overtakeAllowed({ ...free, inJunction: true })).toBe(false);
    expect(overtakeAllowed({ ...free, crossingDist: 10 })).toBe(false);
    expect(overtakeAllowed({ ...free, crossingDist: 40, crossingBusy: true })).toBe(false);
  });
  it('vůz stojící před přechodem, na červenou, v křižovatce nebo za tramvají se neobjíždí', () => {
    for (const h of [HOLD.crossing, HOLD.red, HOLD.yield, HOLD.transit, HOLD.merge, HOLD.deadEnd]) expect(overtakeAllowed({ ...free, leaderHold: h })).toBe(false);
  });
});

describe('zastavení u okraje (čistá logika)', () => {
  it('místo mimo zakázané úseky, nebo žádné', () => {
    const half = 2.5;
    // bez zákazů hned na začátku rozsahu
    expect(parkSpot(20, 100, half, [], 0)).toBe(20);
    // přechod 25–35 a křižovatka od 80: první volné místo za přechodem
    const bans = [25, 35, 80, 1e9];
    expect(parkSpot(24, 100, half, bans, 2)).toBe(37.5);
    // zákazy navazují: přechod, za ním zastávka
    expect(parkSpot(24, 100, half, [25, 35, 36, 60, 80, 1e9], 3)).toBe(62.5);
    // místo se nevejde
    expect(parkSpot(20, 100, half, [0, 70, 72, 1e9], 2)).toBe(-1);
    expect(parkSpot(90, 100, half, [], 0)).toBe(90);
    expect(parkSpot(99, 98, half, [], 0)).toBe(-1);
  });

  it('doba stání 10–40 s, na jednom pruhu ve směru nejvýš 20 s; posun k obrubníku', () => {
    expect(parkDuration(0, 2)).toBe(10);
    expect(parkDuration(1, 2)).toBe(40);
    expect(parkDuration(1, 1)).toBe(20);
    // obousměrná silnice 8 m, pruh 3,6 m: střed pruhu 1,8 m, okraj 4 m → posun 4 − 0,9 − 0,35 − 1,8
    expect(curbOffset(8, laneOffset(8, 2, false, 0), 1.8)).toBeCloseTo(0.95);
    expect(curbOffset(6, 3, 1.8)).toBe(0); // úzká vozovka: zůstane v pruhu
    expect(curbOffset(30, 1.8, 1.8)).toBe(1.6); // podezřelá šířka: nejvýš 1,6 m
  });

  it('vyjíždění od okraje: stojící vůz za autem nevadí, přijíždějící ano', () => {
    const stopped: NearCar = { along: -7, lo: 0, hi: 0, v: 0, len: 4.3 };
    expect(laneChangeClear({ v: 0, len: 5 }, 0, [stopped])).toBe(false);
    expect(laneChangeClear({ v: 0, len: 5 }, 0, [stopped], 1, true)).toBe(true);
    expect(laneChangeClear({ v: 0, len: 5 }, 0, [{ ...stopped, along: -15, v: 12 }], 1, true)).toBe(false);
  });
});

// ---------- simulace ----------

interface Sim { traffic: Traffic; g: RoadGraph; edge: (a: number, b: number) => number }

function sim(input: RoadGraphInput, stops: { x: number; z: number }[] = []): Sim {
  const g = new RoadGraph(decodeRoads(encodeRoads(input)));
  const tiles = new Map<string, unknown>();
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) tiles.set(`${x},${z}`, {});
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 },
    player: { pos: new THREE.Vector3(150, 0, 250), mode: 'foot' },
    audio: { context: null, muted: true, volumes: { effects: 0 } },
    hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear', () => 0, () => stops);
  traffic.maxCars = 0;
  traffic.setGraph(g);
  const edge = (a: number, b: number) => { for (let i = 0; i < g.edgeCount; i++) if (g.d.edges.a[i] === a && g.d.edges.b[i] === b) return i; return -1; };
  return { traffic, g, edge };
}

type Car = Traffic['cars'][number];
function clearance(a: Car, b: Car): number {
  let best = Infinity;
  for (const ta of [-1, 0, 1]) for (const tb of [-1, 0, 1]) {
    const ax = a.x + Math.sin(a.h) * ta * a.spec.capsuleHalf, az = a.z + Math.cos(a.h) * ta * a.spec.capsuleHalf;
    const bx = b.x + Math.sin(b.h) * tb * b.spec.capsuleHalf, bz = b.z + Math.cos(b.h) * tb * b.spec.capsuleHalf;
    best = Math.min(best, Math.hypot(ax - bx, az - bz));
  }
  return best - a.spec.capsuleRadius - b.spec.capsuleRadius;
}

/** rovná jednosměrka na východ 0 → 1 → 2 (uzel 1 volitelně přechod), pruhy a délky podle parametrů */
function straight(lanes: number, opts: { crossing?: boolean; len?: number; oneway?: boolean } = {}): Sim {
  const L = opts.len ?? 600, oneway = opts.oneway ?? true;
  const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 160, z: 0, flags: opts.crossing ? NODE.CROSSING : 0 }, { x: L, z: 0, flags: 0 }];
  const ways = [{ id: 1, cls: C('secondary'), lanes: oneway ? lanes : lanes * 2, speed: 50, w: oneway ? 3.5 * lanes : 8, flags: WAY.AI | (oneway ? WAY.ONEWAY : 0), surf: 0, name: 0 }];
  const fl = oneway ? EDGE.CAR_F : EDGE.CAR_F | EDGE.CAR_B;
  const edges = [{ a: 0, b: 1, way: 0, flags: fl, shape: [] }, { a: 1, b: 2, way: 0, flags: fl, shape: [] }];
  return sim({ names: ['Rovná'], ways, nodes, edges });
}

describe('dopravní AI: zastavení a předjíždění (simulace)', () => {
  it('hlídka nezastavuje levý pruh a zrušený příjezd neodstaví vůz později', () => {
    const { traffic, edge } = straight(2);
    const e = edge(0, 1);
    expect(traffic.signalInspection(traffic.spawnAt(e, true, 10, 7, 1)!)).toBe(false);
    const c = traffic.spawnAt(e, true, 45, 7, 0)!;
    expect(traffic.signalInspection(c)).toBe(true);
    traffic.releaseInspection(c);
    expect(c.park).toBe(PARK.none);
    expect(c.parkAt).toBe(Infinity);
  });

  it('osobní vůz počká u krajnice na konec kontroly a pak obnoví běžnou jízdu', () => {
    const { traffic, edge } = straight(2);
    const c = traffic.spawnAt(edge(0, 1), true, 30, 8, 0)!;
    expect(traffic.signalInspection(c)).toBe(true);
    for (let i = 0; i < 60 * 55; i++) traffic.update(1 / 60);
    expect(c.park).toBe(PARK.stopped);
    expect(c.latOffset).toBeGreaterThan(0.3);
    expect(c.v).toBeLessThan(0.3);
    traffic.releaseInspection(c);
    for (let i = 0; i < 60 * 8; i++) traffic.update(1 / 60);
    expect(c.park).toBe(PARK.none);
    expect(c.parkAt).toBe(Infinity);
    expect(c.v).toBeGreaterThan(1);
  });

  it('dodávka zastaví u okraje s blinkrem vpravo, auto za ní ji objede volným pruhem, dodávka se pak zařadí zpět', () => {
    const { traffic, edge } = straight(2);
    const van = traffic.spawnAt(edge(0, 1), true, 30, 10, 0, 'van')!;
    const car = traffic.spawnAt(edge(0, 1), true, 2, 12, 0)!;
    traffic.requestStop(van);
    let stopped = false, blinkRight = false, brakeWhileParked = false, minClear = Infinity, passedWhileParked = false, back = false, maxOff = 0;
    const changes: number[] = [];
    let last = car.laneChanges;
    for (let i = 0; i < 60 * 70; i++) {
      traffic.update(1 / 60);
      if (van.park === PARK.stopped) {
        stopped = true;
        if (van.blink === -1) blinkRight = true;
        if (van.brake > 0) brakeWhileParked = true;
        maxOff = Math.max(maxOff, van.latOffset);
        const along = (o: Car) => (o.edge === edge(1, 2) ? 160 : 0) + o.s;
        if (along(car) > along(van) + 6) passedWhileParked = true;
      }
      if (stopped && van.park === PARK.none && van.v > 3) back = true;
      minClear = Math.min(minClear, clearance(van, car));
      if (car.laneChanges !== last) { changes.push(traffic.t); last = car.laneChanges; }
    }
    expect(traffic.stats.parks).toBe(1);
    expect(stopped).toBe(true);
    expect(blinkRight).toBe(true);
    expect(brakeWhileParked).toBe(false);
    expect(maxOff).toBeGreaterThan(0.3);
    expect(passedWhileParked).toBe(true);
    expect(traffic.stats.overtakes).toBeGreaterThanOrEqual(1);
    expect(minClear).toBeGreaterThan(0);
    for (let k = 1; k < changes.length; k++) expect(changes[k] - changes[k - 1]).toBeGreaterThanOrEqual(LANE_CHANGE_TIME + LANE_COOLDOWN - 0.01);
    expect(back).toBe(true);
    expect(van.latOffset).toBe(0);
  });

  it('jeden pruh ve směru: auto za stojící dodávkou počká bez překrytí a pak jede dál', () => {
    const { traffic, edge } = straight(1, { oneway: false });
    const van = traffic.spawnAt(edge(0, 1), true, 30, 10, 0, 'van')!;
    const car = traffic.spawnAt(edge(0, 1), true, 2, 12, 0)!;
    traffic.requestStop(van);
    let minClear = Infinity, queued = false, holdParked = false;
    for (let i = 0; i < 60 * 50; i++) {
      traffic.update(1 / 60);
      minClear = Math.min(minClear, clearance(van, car));
      if (van.park === PARK.stopped && car.v < 0.3) { queued = true; if (car.hold === HOLD.parked) holdParked = true; }
    }
    expect(queued).toBe(true);
    expect(holdParked).toBe(true);
    expect(traffic.stats.overtakes).toBe(0);
    expect(minClear).toBeGreaterThan(0);
    expect(van.park).toBe(PARK.none);
    expect(car.v).toBeGreaterThan(5);
  });

  it('místo zastavení není u přechodu, křižovatky ani zastávky MHD', () => {
    // přechod v x = 160; zastávka MHD v x = 230 na pravé straně; konec hrany 1 → 2 (slepý konec) v x = 600
    const stops = [{ x: 230, z: 4 }];
    const { traffic, edge } = sim({
      names: ['Rovná'],
      ways: [{ id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 7, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }],
      nodes: [{ x: 0, z: 0, flags: 0 }, { x: 160, z: 0, flags: NODE.CROSSING }, { x: 600, z: 0, flags: 0 }],
      edges: [{ a: 0, b: 1, way: 0, flags: EDGE.CAR_F, shape: [] }, { a: 1, b: 2, way: 0, flags: EDGE.CAR_F, shape: [] }],
    }, stops);
    expect(traffic.crossings?.byEdge.get(edge(0, 1))?.length).toBe(1);
    for (let k = 0; k < 6; k++) {
      const van = traffic.spawnAt(edge(0, 1), true, 100 + k * 6, 10, 0, 'van')!;
      traffic.requestStop(van);
      traffic.update(1 / 60);
      expect(van.park).toBe(PARK.approach);
      const x = (van.parkEdge === edge(1, 2) ? 160 : 0) + van.parkS;
      expect(Math.abs(x - 160)).toBeGreaterThan(8); // přechod
      expect(Math.abs(x - 230)).toBeGreaterThan(30); // zastávka
      expect(x).toBeLessThan(600 - OVERTAKE_NO_ZONE); // konec trasy
      traffic.cars.length = 0;
    }
  });

  it('auto nepředjede vůz stojící před obsazeným přechodem; porouchaný vůz (bez důvodu) objede', () => {
    const busy = (() => {
      const { traffic, edge } = straight(2, { crossing: true });
      const xi = traffic.crossings!;
      const x = xi.byEdge.get(edge(0, 1))![0].c;
      const front = traffic.spawnAt(edge(0, 1), true, 140, 0, 0)!;
      const car = traffic.spawnAt(edge(0, 1), true, 40, 12, 0)!;
      // chodec stojí v pravém pruhu (z = +1,75), levý pruh je volný
      for (let i = 0; i < 60 * 15; i++) {
        x.peds.length = 0; x.peds.push({ x: 160, z: 1.75, vx: 0, vz: 0 }); x.pedStamp = xi.pedFrame;
        traffic.update(1 / 60);
      }
      return { traffic, car, front };
    })();
    expect(busy.front.hold).toBe(HOLD.crossing);
    expect(busy.car.lane).toBe(0);
    expect(busy.traffic.stats.overtakes).toBe(0);
    expect(busy.car.edge).toBe(busy.front.edge);
    expect(busy.car.s).toBeLessThan(busy.front.s);
    // kontrola: stejné místo, vůz stojí bez důvodu daleko před přechodem → objede ho
    const { traffic, edge } = straight(2);
    const broken = traffic.spawnAt(edge(0, 1), true, 100, 0, 0)!;
    broken.stunned = 1e9;
    const car = traffic.spawnAt(edge(0, 1), true, 20, 12, 0)!;
    for (let i = 0; i < 60 * 15; i++) traffic.update(1 / 60);
    expect(traffic.stats.overtakes).toBe(1);
    expect(car.lane).toBe(1);
    expect((car.edge === edge(1, 2) ? 160 : 0) + car.s).toBeGreaterThan(110);
  });

  it('osobní rychlost: rychlejší řidič dožene pomalejšího a předjede ho, nejvýš jedno přejetí za 8 s', () => {
    const { traffic, edge } = straight(2);
    const slow = traffic.spawnAt(edge(0, 1), true, 60, 10, 0)!;
    const fast = traffic.spawnAt(edge(0, 1), true, 10, 12, 0)!;
    slow.drive = 0.85; fast.drive = 1.05;
    const pos = (o: Car) => (o.edge === edge(1, 2) ? 160 : 0) + o.s;
    const starts: number[] = [];
    let last = 0, minClear = Infinity, passed = false;
    for (let i = 0; i < 60 * 30; i++) {
      traffic.update(1 / 60);
      minClear = Math.min(minClear, clearance(slow, fast));
      if (fast.laneChanges !== last) { starts.push(traffic.t); last = fast.laneChanges; }
      if (pos(fast) > pos(slow) + 5) passed = true;
    }
    expect(passed).toBe(true);
    expect(traffic.stats.overtakes).toBeGreaterThanOrEqual(1);
    expect(minClear).toBeGreaterThan(0);
    for (let k = 1; k < starts.length; k++) expect(starts[k] - starts[k - 1]).toBeGreaterThanOrEqual(LANE_CHANGE_TIME + LANE_COOLDOWN - 0.01);
  });
});
