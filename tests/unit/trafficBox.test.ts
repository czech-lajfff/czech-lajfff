import { inStages } from '../lib/inStages';
// Obsazenost křižovatky (F5 A2a, #51): čistá logika (src/roads/trafficLogic.ts) a simulace dopravní AI
// (src/roads/Traffic.ts) na syntetických grafech: křížící se dráhy, do not block the box, přednost a provoz ze
// všech vjezdů bez překrytí aut.
import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { Crossing } from '../../src/roads/crossings';
import { PHASE } from '../../src/roads/signals';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { Polyline } from '../../src/core/util';
import { BOX, HOLD, newBoxPath, boxPathPush, pathsConflict, boxEntry, boxDecideDist, boxCanStop, boxCanRepickCycle, type BoxPath } from '../../src/roads/trafficLogic';

const C = (name: string) => ROAD_CLASSES.indexOf(name);

/** přímá dráha z (x0, z0) do (x1, z1) s body po 1,5 m, u od uFrom */
function line(x0: number, z0: number, x1: number, z1: number, uFrom: number, r = 0.96): BoxPath {
  const p = newBoxPath();
  p.r = r;
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / BOX.step);
  for (let i = 0; i <= n; i++) boxPathPush(p, x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, uFrom + L * i / n);
  return p;
}

/** dráha s odbočkou: rovně do rohu (cx, cz), pak dál; u = 0 v rohu */
function turn(x0: number, z0: number, cx: number, cz: number, x1: number, z1: number): BoxPath {
  const p = newBoxPath();
  p.r = 0.96;
  const a = line(x0, z0, cx, cz, -Math.hypot(cx - x0, cz - z0)), b = line(cx, cz, x1, z1, 0);
  for (const q of [a, b]) for (let i = 0; i < q.n; i++) boxPathPush(p, q.x[i], q.z[i], q.u[i]);
  return p;
}

describe('obsazenost křižovatky: dráhy', () => {
  // křižovatka 10 × 10 m se středem v počátku, pruhy 1,75 m vpravo od osy (sever = −z)
  const northbound = line(1.75, 6, 1.75, -6, -6); // jede na sever (−z), vpravo = +x
  const southbound = line(-1.75, -6, -1.75, 6, -6);
  const eastbound = line(-6, 1.75, 6, 1.75, -6); // jede na východ, vpravo = +z (jih)

  it('kolmé dráhy se kříží, protisměry vedle sebe ne', () => {
    expect(pathsConflict(northbound, -Infinity, eastbound, -Infinity)).toBe(true);
    expect(pathsConflict(northbound, -Infinity, southbound, -Infinity)).toBe(false);
  });

  it('projetá část dráhy (za zádí vozu) už nepřekáží', () => {
    // východní auto má záď za průsečíkem (x = 1,75 → u ≈ −0,25) o víc než poloměry a rezervu
    expect(pathsConflict(northbound, -Infinity, eastbound, 1.75 + 0.96 * 2 + BOX.margin + 0.5)).toBe(false);
    expect(pathsConflict(northbound, -Infinity, eastbound, 0)).toBe(true);
  });

  it('odbočení vpravo z protilehlých vjezdů se nekříží, vlevo proti rovně ano', () => {
    // ze severu (jede na jih, x = −1,75) vpravo na západ; z jihu (na sever, x = 1,75) vpravo na východ
    const rightFromNorth = turn(-1.75, -6, -1.75, -1.75, -6, -1.75);
    const rightFromSouth = turn(1.75, 6, 1.75, 1.75, 6, 1.75);
    expect(pathsConflict(rightFromNorth, -Infinity, rightFromSouth, -Infinity)).toBe(false);
    // z jihu vlevo na západ (přes střed) proti protijedoucímu rovně ze severu
    const leftFromSouth = turn(1.75, 6, 1.75, -1.75, -6, -1.75);
    expect(pathsConflict(leftFromSouth, -Infinity, southbound, -Infinity)).toBe(true);
  });

  it('dva vjezdy do stejného pruhu výjezdu se kříží (zařazení)', () => {
    // z jihu vpravo na východ a ze západu rovně na východ: oba v pravém pruhu výjezdu (z = 1,75)
    const rightFromSouth = turn(1.75, 6, 1.75, 1.75, 6, 1.75);
    expect(pathsConflict(rightFromSouth, -Infinity, eastbound, -Infinity)).toBe(true);
  });
});

describe('obsazenost křižovatky: vjezd (do not block the box)', () => {
  const span = 10, len = 4.5;
  it('překážka před vjezdem: auto stejně zastaví před křižovatkou', () => {
    expect(boxEntry(5, 3, span, len)).toBe('held');
    expect(boxEntry(5, 4.5, span, len)).toBe('held');
  });

  it('stojící fronta nebo přechod hned za křižovatkou: čekat před ní', () => {
    expect(boxEntry(5, 6, span, len)).toBe('block');
    expect(boxEntry(5, 5 + span + len + 1, span, len)).toBe('block');
  });

  it('za křižovatkou místo pro celý vůz: vjet (při volné dráze)', () => {
    expect(boxEntry(5, 5 + span + len + BOX.room + 0.1, span, len)).toBe('go');
    expect(boxEntry(5, Infinity, span, len)).toBe('go');
  });

  it('rozhodnutí o vjezdu na pohodlné brzdné dráze, rozhodnuté auto už nezastaví', () => {
    expect(boxDecideDist(0)).toBe(BOX.decideMin);
    expect(boxDecideDist(14)).toBeGreaterThan(14 * 14 / (2 * BOX.decideBrake));
    expect(boxCanStop(boxDecideDist(14), 14)).toBe(true);
    expect(boxCanStop(5, 14)).toBe(false);
    expect(boxCanStop(3, 0)).toBe(true);
    expect(boxCanStop(-1, 0)).toBe(false);
  });

  it('cyklus lze přesměrovat, když je střed vozu ještě před uzlem, i když už je čelo v křižovatce', () => {
    expect(boxCanRepickCycle(BOX.cycleRepickMin)).toBe(false);
    expect(boxCanRepickCycle(BOX.cycleRepickMin + 0.01)).toBe(true);
    expect(boxCanRepickCycle(0)).toBe(false);
  });

});

// ---------- simulace ----------

interface Sim { traffic: Traffic; g: RoadGraph; edge: (a: number, b: number) => number }

function sim(input: RoadGraphInput): Sim {
  const g = new RoadGraph(decodeRoads(encodeRoads(input)));
  const tiles = new Map<string, unknown>();
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) tiles.set(`${x},${z}`, {});
  const player = new THREE.Vector3(200, 0, 200);
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0, streetAt: () => ({ y: 0, bridge: false }), bridges: { roadDeckAt: () => null, deckAt: () => null } },
    player: { pos: player, mode: 'foot' },
    audio: { context: null, muted: false, volumes: { effects: 1 }, siren: () => {}, stopSiren: () => {} },
    hud: { notify: () => {} },
  } as unknown as GameCtx;
  ctx.camera.position.set(200, 2, 200);
  const traffic = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear', () => 0, () => []);
  traffic.maxCars = 0;
  traffic.emergencyAt = Infinity;
  traffic.setGraph(g);
  const edge = (a: number, b: number) => { for (let i = 0; i < g.edgeCount; i++) if (g.d.edges.a[i] === a && g.d.edges.b[i] === b) return i; return -1; };
  return { traffic, g, edge };
}

type Car = Traffic['cars'][number];
/** nejmenší vzdálenost kapslí dvou aut minus součet poloměrů (záporná = překrytí) */
function clearance(a: Car, b: Car): number {
  let best = Infinity;
  for (const ta of [-1, -0.5, 0, 0.5, 1]) for (const tb of [-1, -0.5, 0, 0.5, 1]) {
    const ax = a.x + Math.sin(a.h) * ta * a.spec.capsuleHalf, az = a.z + Math.cos(a.h) * ta * a.spec.capsuleHalf;
    const bx = b.x + Math.sin(b.h) * tb * b.spec.capsuleHalf, bz = b.z + Math.cos(b.h) * tb * b.spec.capsuleHalf;
    best = Math.min(best, Math.hypot(ax - bx, az - bz));
  }
  return best - a.spec.capsuleRadius - b.spec.capsuleRadius;
}

/**
 * Čtyřramenná křižovatka v uzlu 0 (0, 0) s rameny 150 m (uzly 1–4: východ, jih, západ, sever), obousměrné silnice
 * s pruhem v každém směru. `ew` / `ns` = třída silnice východ–západ a sever–jih, signals = semafory na vjezdech.
 */
function cross(ew: string, ns: string, signals = false): Sim {
  const ways = [
    { id: 1, cls: C(ew), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 },
    { id: 2, cls: C(ns), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 1 },
  ];
  const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 150, z: 0, flags: 0 }, { x: 0, z: 150, flags: 0 }, { x: -150, z: 0, flags: 0 }, { x: 0, z: -150, flags: 0 }];
  const both = EDGE.CAR_F | EDGE.CAR_B, sig = signals ? EDGE.SIG_B : 0;
  const edges = [1, 2, 3, 4].map((n) => ({ a: n, b: 0, way: n % 2 ? 0 : 1, flags: both | sig, shape: [] }));
  return sim({ names: ['Hlavní', 'Příčná'], ways, nodes, edges });
}

/**
 * Provoz ze všech čtyř vjezdů po `seconds` s (nové auto na vjezdu, je-li místo, náhodné odbočení, na konci ramene
 * otočka): nejmenší odstup kapslí aut z různých vjezdů v okolí křižovatky, nejdelší čekání a počet průjezdů.
 */
function* run(s: Sim, seconds: number, gap = 5, apps = [1, 2, 3, 4].map((n) => s.edge(n, 0))) {
  const { traffic } = s;
  const from = new Map<Car, number>();
  const seen = new Set<Car>();
  const per = new Map<number, number>();
  let minClear = Infinity, maxWait = 0, passed = 0, next = 0;
  for (let i = 0; i < seconds * 60; i++) {
    if (i && i % (15 * 60) === 0) yield;
    const t = i / 60;
    if (t >= next) {
      next = t + gap;
      for (const e of apps) {
        if (traffic.cars.some((c) => c.edge === e && c.forward && c.s < 25)) continue;
        const c = traffic.spawnAt(e, true, 8, 10, 0);
        if (c) from.set(c, e);
      }
    }
    traffic.update(1 / 60);
    const cars = traffic.cars;
    for (const c of cars) {
      maxWait = Math.max(maxWait, c.wait);
      const e = from.get(c);
      if (!seen.has(c) && e !== undefined && c.edge !== e) { seen.add(c); passed++; per.set(e, (per.get(e) ?? 0) + 1); }
    }
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) {
      const p = cars[a], q = cars[b];
      if (from.get(p) === from.get(q) || Math.hypot(p.x, p.z) > 25 || Math.hypot(q.x, q.z) > 25) continue;
      if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 > 100) continue;
      minClear = Math.min(minClear, clearance(p, q));
    }
    // auta za křižovatkou (otočka na konci ramene) už nepočítat podle vjezdu
    for (const c of cars) if (from.has(c) && c.edge !== from.get(c) && Math.hypot(c.x, c.z) > 30) from.delete(c);
  }
  return { minClear, maxWait, passed, minPassed: Math.min(...apps.map((e) => per.get(e) ?? 0)) };
}

describe('obsazenost křižovatky v provozu (simulace)', () => {
  // hustý provoz (nové auto na každém vjezdu po 5 s a auta vracející se z konců ramen): bez zaboru dráhy po delším
  // čekání by proud z jiných vjezdů auto vyhladověl; bez obsazenosti se auta v křižovatce překrývala (~−1,8 m)
  inStages('neřízená křižovatka stejných silnic: provoz ze všech vjezdů bez překrytí a bez zablokování', 10, function* () {
    const r = yield* run(cross('residential', 'residential'), 150);
    expect(r.minClear).toBeGreaterThan(0);
    expect(r.passed).toBeGreaterThan(25);
    expect(r.minPassed).toBeGreaterThan(4);
    expect(r.maxWait).toBeLessThan(60);
  });

  inStages('hlavní a vedlejší silnice: bez překrytí a bez zablokování', 10, function* () {
    const r = yield* run(cross('secondary', 'residential'), 150);
    expect(r.minClear).toBeGreaterThan(0);
    expect(r.passed).toBeGreaterThan(25);
    // vedlejší silnice dává přednost hustému proudu po hlavní: projede méně aut a čeká dlouho (záměr, i bez obsazenosti)
    expect(r.minPassed).toBeGreaterThan(1);
  });

  inStages('semafory: bez překrytí ani při vjezdu na žlutou a odbočování', 10, function* () {
    const r = yield* run(cross('secondary', 'tertiary', true), 150, 4);
    expect(r.minClear).toBeGreaterThan(0);
    expect(r.passed).toBeGreaterThan(25);
    expect(r.minPassed).toBeGreaterThan(4);
    expect(r.maxWait).toBeLessThan(60);
  });

  it('do not block the box: semafor těsně za křižovatkou má červenou, auto počká před křižovatkou, příčné projede', () => {
    // křižovatka v uzlu 0, na výjezdu na východ semaforový uzel 5 (8 m za středem, stopčára 0,5 m před ním)
    const ways = [
      { id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 },
      { id: 2, cls: C('residential'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 1 },
    ];
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 150, z: 0, flags: 0 }, { x: 0, z: 150, flags: 0 }, { x: -150, z: 0, flags: 0 }, { x: 0, z: -150, flags: 0 }, { x: 8, z: 0, flags: 0 }];
    const both = EDGE.CAR_F | EDGE.CAR_B;
    const edges = [
      { a: 0, b: 5, way: 0, flags: both | EDGE.SIG_B, shape: [] }, { a: 2, b: 0, way: 1, flags: both, shape: [] }, { a: 3, b: 0, way: 0, flags: both, shape: [] },
      { a: 4, b: 0, way: 1, flags: both, shape: [] }, { a: 5, b: 1, way: 0, flags: both, shape: [] },
    ];
    const { traffic, edge } = sim({ names: ['Hlavní', 'Příčná'], ways, nodes, edges });
    const st = traffic.nearestStop(8, 0)!;
    expect(st.edge).toBe(edge(0, 5));
    let t = 0;
    traffic.t = 0;
    while (traffic.colorOf(st) !== 'red') traffic.t = (t += 0.1);
    const step = (e: number, fwd: boolean, len: number) => ({ edge: e, forward: fwd, turn: 0, len, lanes: 1, junction: true });
    const car = traffic.spawnAt(edge(3, 0), true, 100, 10, 0)!;
    car.route.length = 0;
    car.route.push(step(edge(0, 5), true, 8), { ...step(edge(5, 1), true, 142), junction: false });
    for (let i = 0; i < 60 * 10; i++) {
      traffic.update(1 / 60);
      expect(traffic.colorOf(st)).toBe('red');
      // čelo nikdy za okrajem křižovatky (poloviční šířka 4 m)
      if (car.edge === edge(3, 0)) expect(150 - car.s - car.len / 2).toBeGreaterThan(4);
    }
    expect(car.edge).toBe(edge(3, 0));
    expect(car.v).toBeLessThan(0.3);
    expect(car.hold).toBe(HOLD.red);
    // příčné auto ze severu na jih projede volnou křižovatkou
    const crossCar = traffic.spawnAt(edge(4, 0), true, 110, 10, 0)!;
    crossCar.route.length = 0;
    crossCar.route.push(step(edge(2, 0), false, 150));
    for (let i = 0; i < 60 * 6; i++) traffic.update(1 / 60);
    expect(crossCar.edge).toBe(edge(2, 0));
  });

  inStages('dvojitá vozovka (dva uzly 9 m od sebe, plochy se překrývají): bez překrytí aut z různých vjezdů', 10, function* () {
    // vozovka na západ z = −4,5 (uzel 1 = A), na východ z = 4,5 (uzel 0 = B), příčná obousměrná silnice A ↔ B
    const ways = [
      { id: 1, cls: C('secondary'), lanes: 1, speed: 50, w: 4, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 },
      { id: 2, cls: C('residential'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 1 },
    ];
    const nodes = [
      { x: 0, z: 4.5, flags: 0 }, { x: 0, z: -4.5, flags: 0 },
      { x: 150, z: -4.5, flags: 0 }, { x: -150, z: -4.5, flags: 0 }, { x: -150, z: 4.5, flags: 0 }, { x: 150, z: 4.5, flags: 0 },
      { x: 0, z: -150, flags: 0 }, { x: 0, z: 150, flags: 0 },
    ];
    const one = EDGE.CAR_F, both = EDGE.CAR_F | EDGE.CAR_B;
    // hrany seřazené podle uzlu a (kodek)
    const edges = [
      { a: 0, b: 5, way: 0, flags: one, shape: [] }, { a: 1, b: 3, way: 0, flags: one, shape: [] }, { a: 1, b: 0, way: 1, flags: both, shape: [] },
      { a: 2, b: 1, way: 0, flags: one, shape: [] }, { a: 4, b: 0, way: 0, flags: one, shape: [] },
      { a: 6, b: 1, way: 1, flags: both, shape: [] }, { a: 7, b: 0, way: 1, flags: both, shape: [] },
    ];
    const s = sim({ names: ['Nábřeží', 'Příčná'], ways, nodes, edges });
    const r = yield* run(s, 150, 4, [s.edge(2, 1), s.edge(4, 0), s.edge(6, 1), s.edge(7, 0)]);
    expect(r.minClear).toBeGreaterThan(0);
    expect(r.passed).toBeGreaterThan(25);
  });

  it('přednost: auto z vedlejší počká na auto po hlavní, které přijíždí současně', () => {
    const { traffic, edge } = cross('secondary', 'residential');
    // hlavní ze západu na východ (rovně), vedlejší z jihu; obě 40 m před středem
    const main = traffic.spawnAt(edge(3, 0), true, 110, 10, 0)!;
    const minor = traffic.spawnAt(edge(2, 0), true, 110, 10, 0)!;
    main.route.length = 0; minor.route.length = 0;
    // trasy: hlavní rovně na východ, vedlejší vlevo na západ (přes dráhu hlavní)
    const step = (e: number, fwd: boolean, turn: number) => ({ edge: e, forward: fwd, turn, len: 150, lanes: 1, junction: true });
    main.route.push(step(edge(1, 0), false, 0));
    minor.route.push(step(edge(3, 0), false, Math.PI / 2));
    let minClear = Infinity, mainFirst = false, minorHeld = false;
    for (let i = 0; i < 60 * 15; i++) {
      traffic.update(1 / 60);
      minClear = Math.min(minClear, clearance(main, minor));
      if (minor.hold === HOLD.yield || minor.hold === HOLD.box) minorHeld = true;
      if (main.edge === edge(1, 0) && minor.edge === edge(2, 0)) mainFirst = true;
    }
    expect(mainFirst).toBe(true);
    expect(minorHeld).toBe(true);
    expect(minClear).toBeGreaterThan(0);
    expect(minor.edge).toBe(edge(3, 0));
  });

  it('auto stojící v křižovatce (porucha): příčné auto na zelenou nevjede, po odjezdu projede', () => {
    const { traffic, edge } = cross('secondary', 'residential');
    const blocker = traffic.spawnAt(edge(2, 0), true, 148, 0, 0)!; // z jihu, čelo za středem
    blocker.stunned = 1e9;
    const car = traffic.spawnAt(edge(3, 0), true, 90, 10, 0)!;
    car.route.length = 0;
    car.route.push({ edge: edge(1, 0), forward: false, turn: 0, len: 150, lanes: 1, junction: true });
    for (let i = 0; i < 60 * 10; i++) { traffic.update(1 / 60); expect(clearance(car, blocker)).toBeGreaterThan(0); }
    expect(car.edge).toBe(edge(3, 0));
    expect(car.v).toBeLessThan(0.3);
    expect(car.hold).toBe(HOLD.box);
    traffic.cars.splice(traffic.cars.indexOf(blocker), 1);
    for (let i = 0; i < 60 * 8; i++) traffic.update(1 / 60);
    expect(car.edge).toBe(edge(1, 0));
  });

  it('trasa končící v křižovatce se doplní včas: auto o vjezdu rozhodne a před obsazenou křižovatkou zastaví (#1620)', () => {
    // západní vjezd: dlouhá hrana 3 → 5 (117 m) a krátká spojka 5 → 0 (9 m); trasa sahá přes ROUTE_AHEAD,
    // ale jen do křižovatky: bez doplnění by auto výjezd poznalo až na spojce, kdy už nezastaví
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 150, z: 0, flags: 0 }, { x: 0, z: 150, flags: 0 }, { x: -126, z: 0, flags: 0 }, { x: 0, z: -150, flags: 0 }, { x: -9, z: 0, flags: 0 }];
    const ways = [
      { id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 },
      { id: 2, cls: C('residential'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 1 },
    ];
    const both = EDGE.CAR_F | EDGE.CAR_B;
    const e = (a: number, b: number, way: number) => ({ a, b, way, flags: both, shape: [] as number[] });
    const { traffic, g, edge } = sim({ names: ['Hlavní', 'Příčná'], ways, nodes, edges: [e(1, 0, 0), e(2, 0, 1), e(3, 5, 0), e(4, 0, 1), e(5, 0, 0)] });
    const blocker = traffic.spawnAt(edge(2, 0), true, 148, 0, 0)!; // z jihu, čelo za středem
    blocker.stunned = 1e9;
    const car = traffic.spawnAt(edge(3, 5), true, 20, 10, 0)!;
    car.route.length = 0;
    car.route.push({ edge: edge(5, 0), forward: true, turn: 0, len: g.d.edges.len[edge(5, 0)], lanes: 1, junction: true });
    for (let i = 0; i < 60 * 25; i++) { traffic.update(1 / 60); expect(clearance(car, blocker)).toBeGreaterThan(0); }
    // stojí s čelem před okrajem křižovatky (poloviční šířka 4 m)
    expect(-car.x - car.len / 2).toBeGreaterThan(4);
    expect(car.v).toBeLessThan(0.3);
    expect(car.hold).toBe(HOLD.box);
    expect(traffic.stats.boxForced).toBe(0);
  });

  it('Anděl: při zúžení sleduje rozjetého souseda ještě před společným výjezdem', () => {
    const nodes = [0, 10, 110].map(x => ({ x, z: 0, flags: 0 }));
    const ways = [3, 1].map((lanes, id) => ({ id: id + 1, cls: C('secondary'), lanes, w: 3.5 * lanes,
      speed: 50, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }));
    const edges = [0, 1].map(a => ({ a, b: a + 1, way: a, flags: EDGE.CAR_F, shape: [] }));
    const { traffic, g, edge } = sim({ nodes, ways, edges, names: ['Ostrovského'] });
    const lead = traffic.spawnAt(edge(0, 1), true, 8, 4, 1)!;
    const car = traffic.spawnAt(edge(0, 1), true, 4, 5, 0)!;
    traffic['buildLaneIndex'](g);
    traffic['step'](g, car, 1 / 60, []);
    expect(car.boxBy).toBe(lead.id);
    expect(car.s).toBeLessThan(5);
    lead.v = 0;
    traffic['step'](g, car, 1 / 60, []);
    expect(car.boxBy).toBe(0);
  });

  it('Klimentská: po zúžení bere v úvahu vůz odbočující vedle ze stejného vjezdu', () => {
    const { traffic, g, edge } = cross('secondary', 'secondary');
    const a = traffic.spawnAt(edge(1, 0), false, 1, 6, 0)!;
    const b = traffic.spawnAt(edge(3, 0), true, 149, 5, 0)!;
    const exit = traffic['laneKey'](a.edge, a.forward);
    const own = { car: a, node: 0, app: traffic['laneKey'](b.edge, b.forward), exit, lane: 0, on: true, nodeOdo: a.odo - 1, half: 4 } as Car['res'][number];
    const other = { ...own, car: b, exit: exit + 2, lane: 1, nodeOdo: b.odo + 1 };
    a.res.push(own);
    traffic['boxes'].set(0, [own, other]);
    a.latAlign = 3;
    traffic['step'](g, a, 1 / 60, []);
    expect(a.latAlign).toBeCloseTo(3 - 3 / 60, 6);
    other.nodeOdo = b.odo - b.len - 1;
    traffic['step'](g, a, 1 / 60, []);
    expect(a.latAlign).toBeCloseTo((3 - 3 / 60) * Math.exp(-2.5 / 60), 6);
    other.nodeOdo = b.odo;
    other.app++;
    expect(traffic['turningBeside'](a)).toBe(false);
  });

  it('Kateřinská: nezajede do krátké spojky jen kvůli otočce proti přijíždějícím autům', () => {
    const nodes = [[-90, 0], [0, 0], [7, 0], [15, 0], [90, 0], [15, 40], [0, -70]]
      .map(([x, z]) => ({ x, z, flags: 0 }));
    const ways = [{ id: 1, cls: C('residential'), lanes: 2, speed: 30, w: 6.2, flags: WAY.AI, surf: 0, name: 0 }];
    const f = EDGE.CAR_F, both = f | EDGE.CAR_B;
    const edges = [[0, 1, f], [1, 2, both], [1, 6, f], [2, 3, both], [4, 3, f], [5, 3, f]]
      .map(([a, b, flags]) => ({ a, b, way: 0, flags, shape: [] }));
    const pick = () => {
      const { traffic, g, edge } = sim({ nodes, ways, edges, names: ['Kateřinská'] });
      const step = traffic['pickStep'](g, edge(0, 1), true, undefined, false, 0)!;
      return g.d.edges.b[step.edge];
    };
    expect(pick()).toBe(6);
    // Když jiný výjezd není, spojka zůstává dostupná.
    edges[2].flags = EDGE.CAR_B;
    expect(pick()).toBe(2);
    edges[2].flags = f;
    edges[4].flags = both;
    expect(pick()).toBe(2);
  });

  it('auto na slepém konci jednosměrky nehledá trasu znovu v každém snímku (#1620)', () => {
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: -150, z: 0, flags: 0 }];
    const ways = [{ id: 1, cls: C('residential'), lanes: 1, speed: 50, w: 4, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }];
    const { traffic, edge } = sim({ names: ['Slepá'], ways, nodes, edges: [{ a: 1, b: 0, way: 0, flags: EDGE.CAR_F, shape: [] }] });
    const car = traffic.spawnAt(edge(1, 0), true, 130, 5, 0)!;
    expect(car.route.length).toBe(0);
    const pick = vi.spyOn(traffic as unknown as { pickStep: () => unknown }, 'pickStep');
    for (let i = 0; i < 60 * 5; i++) traffic.update(1 / 60);
    expect(traffic.cars).toContain(car);
    expect(pick).not.toHaveBeenCalled();
  });

  it('cyklus se uvolní i u společného výjezdu, drží-li stojící vůz z kolony jen dráhu v dalším uzlu řetězu (#1620)', () => {
    const { traffic, g, edge } = cross('residential', 'residential');
    const a = traffic.spawnAt(edge(3, 0), true, 130, 0, 0)!;
    const b = traffic.spawnAt(edge(2, 0), true, 100, 0, 0)!;
    b.boxBy = a.id;
    const path = () => { const p = newBoxPath(); p.r = 0.96; for (let u = -6; u <= 6; u += BOX.step) boxPathPush(p, 0, u, u); return p; };
    const res = (car: Car, app: number, nodeOdo: number, locked: boolean) => ({ car, node: 0, app, exit: 7, lane: 0, off: 0, nodeOdo, half: 4, on: true, claim: false, locked, path: path() } as unknown as (typeof a.res)[number]);
    const own = res(a, 1, a.odo + 6, false), far = res(b, 2, b.odo + 28, true);
    traffic['boxes'].set(0, [far]);
    traffic['byId'].set(a.id, a).set(b.id, b);
    const blocker = () => traffic['boxBlocker'](g, own, true, true);
    expect(blocker()).toBeNull();
    far.locked = false;
    expect(blocker()).toBe(b);
  });

  it('po přesměrování cyklu nesmí auto změnit pruh, dokud záď nevyklidí rezervovaný uzel', () => {
    // Dva blízké uzly 1 (0,0) a 2 (16,0) spojené 16 m hranou se dvěma pruhy; za uzlem 2 je východ
    // rovně na 5 (66,0), odkud se jen odbočuje vpravo na 6 (66,50), takže nová trasa hned žádá pravý pruh.
    const C = (name: string) => ROAD_CLASSES.indexOf(name);
    const nodes = [
      { x: -120, z: 0, flags: 0 }, { x: 0, z: 0, flags: 0 }, { x: 16, z: 0, flags: 0 }, { x: 116, z: 40, flags: 0 },
      { x: 0, z: -80, flags: 0 }, { x: 66, z: 0, flags: 0 }, { x: 66, z: 50, flags: 0 }, { x: 66, z: -50, flags: 0 },
    ];
    const ways = [{ id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }];
    const one = EDGE.CAR_F;
    const e = (a: number, b: number) => ({ a, b, way: 0, flags: one, shape: [] as number[] });
    // 0→1 a 4→1 jsou vjezdy uzlu 1; 2→3 je současný výjezd, 2→5 alternativní rovný výjezd s odbočkou vpravo na 6.
    const s = sim({ names: ['Test'], ways, nodes, edges: [e(0, 1), e(1, 2), e(2, 3), e(2, 5), e(4, 1), e(5, 6), e(7, 5)] });
    const { traffic, g, edge } = s;
    const a = traffic.spawnAt(edge(1, 2), true, 6, 0, 1)!;
    a.route.length = 0;
    a.route.push({ edge: edge(2, 3), forward: true, turn: -Math.PI / 2, len: g.d.edges.len[edge(2, 3)], lanes: 2, junction: true });
    a.odo = 100; a.wait = 5; a.laneAt = -1e9; a.gapAt = 0;
    const half = (traffic as unknown as { boxHalf(node: number): number }).boxHalf(1);
    expect(half).toBe(4);
    const nodeOdo = a.odo - 6; // střed vozu je 6 m za středem uzlu 1, záď ještě uvnitř jeho vyklízecí zóny
    a.res.push({ car: a, node: 1, app: -1, exit: -1, lane: -1, off: 0, nodeOdo, half, on: true, claim: false, locked: true, path: newBoxPath() } as unknown as (typeof a.res)[number]);
    const b = traffic.spawnAt(edge(0, 1), true, 10, 0, 0)!;
    b.stunned = 1e9; b.wait = 5; b.boxBy = a.id; a.boxBy = b.id;
    const rearInside = () => a.odo - nodeOdo - a.len / 2 <= half + BOX.extra;
    expect(rearInside()).toBe(true);
    traffic.update(1 / 60);
    expect(traffic.stats.boxCycles).toBe(1);
    expect(traffic.stats.boxCycleRelease.id).toBe(a.id);
    expect(a.route[0]?.edge).toBe(edge(2, 5));
    expect(a.route[1]?.edge).toBe(edge(5, 6));
    expect(a.laneChanges).toBe(0);
    expect(a.lane).toBe(1);
    for (let i = 0; i < 60 * 6 && a.laneChanges === 0; i++) {
      traffic.update(1 / 60);
      if (rearInside()) { expect(a.laneChanges).toBe(0); expect(a.lane).toBe(1); }
    }
    expect(rearInside()).toBe(false);
    expect(a.laneChanges).toBe(1);
    expect(a.lane).toBe(0);
  });

  it('uvolnění cyklu nepřesměruje vůz s aktivní rezervací před sebou, po průjezdu a vyklizení ano', () => {
    const { traffic, edge } = cross('residential', 'residential');
    const a = traffic.spawnAt(edge(1, 0), true, 130, 0, 0)!;
    const b = traffic.spawnAt(edge(2, 0), true, 130, 0, 0)!;
    const oldExit = edge(3, 0);
    a.route.length = 0;
    a.route.push({ edge: oldExit, forward: false, turn: Math.PI / 2, lanes: 1, len: 150, junction: false });
    a.wait = 5; a.boxBy = b.id;
    // řetěz blízkých křižovatek: rezervovaný uzel je ještě před vozem
    a.odo = 100;
    const nodeOdo = a.odo + 5;
    a.res.push({ car: a, node: 0, app: -1, exit: oldExit * 2, lane: -1, off: 0, nodeOdo, half: 3.25, on: true, claim: false, locked: true, path: newBoxPath() } as unknown as (typeof a.res)[number]);
    b.stunned = 1e9; b.wait = 5; b.boxBy = a.id;
    traffic.update(1 / 60);
    expect(traffic.stats.boxCycles).toBe(0);
    expect(a.route[0]?.edge).toBe(oldExit);
    // po průjezdu uzlem a úplném vyjetí z něj se rezervace uvolní a cyklus se přesměruje
    a.odo += 20; a.wait = 5; a.boxBy = b.id; b.wait = 5; b.boxBy = a.id;
    traffic['cycleAt'] = 0;
    traffic.update(1 / 60);
    expect(traffic.stats.boxCycles).toBe(1);
    expect(traffic.stats.boxCycleRelease).toEqual({ id: a.id, edge: edge(1, 0), wait: 5 });
    expect(a.route[0]?.edge).not.toBe(oldExit);
  });

  it('do not block the box: za křižovatkou stojí kolona, auto počká před křižovatkou a příčný provoz projede', () => {
    const { traffic, edge } = cross('secondary', 'residential');
    // kolona na výjezdu na východ hned za křižovatkou (od 7 m za středem)
    const queue: Car[] = [];
    for (let k = 0; k < 3; k++) { const q = traffic.spawnAt(edge(1, 0), false, 9 + k * 7, 0, 0)!; q.stunned = 1e9; queue.push(q); }
    const car = traffic.spawnAt(edge(3, 0), true, 100, 10, 0)!;
    car.route.length = 0;
    car.route.push({ edge: edge(1, 0), forward: false, turn: 0, len: 150, lanes: 1, junction: true });
    for (let i = 0; i < 60 * 10; i++) traffic.update(1 / 60);
    const half = 4;
    expect(car.edge).toBe(edge(3, 0));
    expect(150 - car.s - car.len / 2).toBeGreaterThan(half);
    expect(car.v).toBeLessThan(0.3);
    // příčné auto ze severu na jih projede křižovatkou (nikdo v ní nestojí)
    const crossCar = traffic.spawnAt(edge(4, 0), true, 110, 10, 0)!;
    crossCar.route.length = 0;
    crossCar.route.push({ edge: edge(2, 0), forward: false, turn: 0, len: 150, lanes: 1, junction: true });
    for (let i = 0; i < 60 * 8; i++) traffic.update(1 / 60);
    expect(crossCar.edge).toBe(edge(2, 0));
    // kolona se rozjede → auto projede
    for (const q of queue) traffic.cars.splice(traffic.cars.indexOf(q), 1);
    for (let i = 0; i < 60 * 8; i++) traffic.update(1 / 60);
    expect(car.edge).toBe(edge(1, 0));
  });

  it('dlouho bez místa za křižovatkou: auto si ho zabere jen proti autům se stejným výjezdem (#1620)', () => {
    const { traffic, g, edge } = cross('secondary', 'residential');
    for (let k = 0; k < 3; k++) traffic.spawnAt(edge(1, 0), false, 9 + k * 7, 0, 0)!.stunned = 1e9;
    const car = traffic.spawnAt(edge(3, 0), true, 100, 10, 0)!;
    car.route.length = 0;
    car.route.push({ edge: edge(1, 0), forward: false, turn: 0, len: 150, lanes: 1, junction: true });
    for (let i = 0; i < 60 * 20; i++) traffic.update(1 / 60);
    expect(car.res.some((r) => r.claim)).toBe(false);
    for (let i = 0; i < 60 * 25; i++) traffic.update(1 / 60);
    const claim = car.res.find((r) => r.claim)!;
    expect(claim).toMatchObject({ on: false, room: true });
    expect(car.edge).toBe(edge(3, 0));
    const other = traffic.spawnAt(edge(4, 0), true, 60, 0, 0)!;
    const rival = (exit: number) => ({ ...claim, car: other, app: claim.app + 2, exit, claim: false, room: false });
    expect(traffic['blockerAt'](rival(claim.exit), claim.node, false, false)).toBe(car);
    expect(traffic['blockerAt'](rival(claim.exit + 2), claim.node, false, false)).toBeNull();
  });
});

describe('vyklizení křižovatky při zásahu terminálu', () => {
  it('nezapočítá auto před stopčarou a skutečnou tramvaj ve středu počítá', () => {
    const { traffic, g } = cross('primary', 'primary', true);
    const junction = traffic.nearestSignalizedJunction(0, 0);
    if (!junction) throw new Error('Zkušební řadič chybí.');
    const stop = traffic.signalStops.find(s => s.ctrl === junction.ctrl && s.forward);
    if (!stop) throw new Error('Zkušební stopčára chybí.');
    const car = traffic.spawnAt(stop.edge, stop.forward, 0, 0, 0);
    if (!car) throw new Error('Zkušební vůz nelze vytvořit.');
    const stopS = stop.forward ? stop.s : g.d.edges.len[stop.edge] - stop.s;
    car.s = stopS - car.len / 2 - 0.05;
    car.x = junction.x; car.z = junction.z; // stopčára může ležet uvnitř širokého OSM řadiče
    expect(traffic['terminalJunctionClear'](junction, [stop])).toBe(true);
    car.s = stopS + 0.2;
    expect(traffic['terminalJunctionClear'](junction, [stop])).toBe(false);
    traffic.cars.splice(traffic.cars.indexOf(car), 1);

    const track = new Polyline([0, -40, 0, 40]);
    const tram = { x: 0, z: -15, h: 0, speed: 0, length: 30, kind: 'tram' as const, track, front: 40 };
    traffic['trams'] = () => [tram];
    expect(traffic['terminalJunctionClear'](junction, [stop])).toBe(false);
    tram.front = 40 - junction.radius - 1.5;
    expect(traffic['terminalJunctionClear'](junction, [stop])).toBe(true);
  });

  it('po uplynutí pojistky zelená nepustí auto proti tramvaji uvízlé ve středu', () => {
    const { traffic, g } = cross('primary', 'primary', true);
    const junction = traffic.nearestSignalizedJunction(0, 0);
    if (!junction) throw new Error('Zkušební řadič chybí.');
    const stop = traffic.signalStops.find(s => s.ctrl === junction.ctrl && s.forward && Math.abs(Math.sin(s.h)) > 0.8);
    if (!stop) throw new Error('Příčný vjezd chybí.');
    const track = new Polyline([0, -40, 0, 40]);
    const tram = { x: 0, z: 0, h: 0, speed: 0, length: 20, kind: 'tram' as const, track, front: 50 };
    traffic['trams'] = () => [tram];
    const stopS = stop.forward ? stop.s : g.d.edges.len[stop.edge] - stop.s;
    const car = traffic.spawnAt(stop.edge, stop.forward, stopS - 20, 5, 0);
    if (!car) throw new Error('Zkušební vůz nelze vytvořit.');
    expect(traffic.setTerminalSignal(junction, 'direction', stop.h)).toBe(true);
    const override = traffic['signalOverride'];
    if (!override) throw new Error('Převzetí semaforu chybí.');
    override.state = { ...override.state, phase: 'active', action: 'direction', group: stop.group, since: traffic.t };
    for (let i = 0; i < 60 * 8; i++) traffic.update(1 / 60);
    expect(car.s + car.len / 2).toBeLessThanOrEqual(stopS + 0.2);
    expect(car.hold).toBe(HOLD.transit);
  });

  it('zásah po odchodu hráče pokračuje a sám se vrátí do normálního cyklu', () => {
    const { traffic } = cross('primary', 'primary', true);
    const junction = traffic.nearestSignalizedJunction(0, 0);
    if (!junction) throw new Error('Zkušební řadič chybí.');
    expect(traffic.setTerminalSignal(junction, 'all-red', junction.heading)).toBe(true);
    traffic['ctx'].player.pos.set(10000, 0, 10000);
    for (let i = 0; i < 100; i++) traffic.update(1);
    expect(traffic.terminalSignalBusy()).toBe(false);
  });

  it('čeká na chodce z aktuálního snímku a propustí směr po jeho odchodu', () => {
    const { traffic } = cross('primary', 'primary', true);
    const junction = traffic.nearestSignalizedJunction(0, 0), crossings = traffic.crossings;
    if (!junction || !crossings) throw new Error('Zkušební řadič nebo přechod chybí.');
    const occupied: Crossing = {
      id: 1, node: junction.node, tile: '0,0', x: junction.x, z: junction.z,
      ax: 1, az: 0, half: 4, hw: 3, ctrl: junction.ctrl, group: 0, edges: [],
      tram: false, ai: true, alive: true, peds: [{ x: 0, z: 0, vx: 1, vz: 0 }],
      waiting: 0, danger: false, carWait: 0, holdUntil: 0, pedStamp: crossings.pedFrame, carStamp: -1,
    };
    vi.spyOn(crossings, 'near').mockReturnValue([occupied]);
    expect(traffic.setTerminalSignal(junction, 'flash', junction.heading)).toBe(true);
    traffic.update(PHASE.amber);
    traffic.update(PHASE.allRed);
    expect(traffic.pedestrianGreenLeft(junction.ctrl, 0)).toBe(0);
    crossings.pedFrame++;
    traffic.update(0.05);
    expect(traffic.pedestrianGreenLeft(junction.ctrl, 0)).toBeNull();
  });
});
