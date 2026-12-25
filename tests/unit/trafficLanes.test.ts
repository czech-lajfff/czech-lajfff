// Trasa před autem, řazení do pruhů, přejíždění a odbočení vlevo (F5 A2a): čistá logika (src/roads/trafficLogic.ts)
// a simulace dopravní AI (src/roads/Traffic.ts) na malých syntetických grafech bez prohlížeče.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import {
  laneTarget, laneChangeClear, occupiesLane, lanesShared, oncomingThreat, turnSide, LANE_ZONE, LANE_CHANGE_TIME, LANE_COOLDOWN,
  chooseAvoidanceLane,
  type RouteStep, type LaneTarget, type NearCar,
} from '../../src/roads/trafficLogic';

const C = (name: string) => ROAD_CLASSES.indexOf(name);
const step = (len: number, lanes: number, turn = 0, junction = false): RouteStep => ({ edge: 0, forward: true, turn, len, lanes, junction });
const out = (): LaneTarget => ({ lo: 0, hi: 0, dist: 0, turnIdx: 0, turnDist: 0 });

describe('řazení do pruhů podle trasy (čistá logika)', () => {
  it('měkké překážce se auto vyhne jen volným sousedním pruhem s dostatečným odstupem', () => {
    expect(chooseAvoidanceLane(0, 0, -3.2, true, 3.2, true, 2, 2.5)).toBe(-1);
    expect(chooseAvoidanceLane(0, 0, -3.2, false, 3.2, true, 2, 2.5)).toBe(-1);
    expect([-1, 1]).toContain(chooseAvoidanceLane(0, 0, -3.2, true, 3.2, true, 0, 2.5));
  });
  it('odbočka vpravo = pravý pruh 0, vlevo = levý lanes − 1, rovně bez omezení', () => {
    const r = laneTarget([step(30, 3, -1.5, true)], 3, 40, LANE_ZONE, out());
    expect([r.lo, r.hi, r.dist, r.turnIdx]).toEqual([0, 0, 40, 0]);
    const l = laneTarget([step(30, 3, 1.5, true)], 3, 40, LANE_ZONE, out());
    expect([l.lo, l.hi]).toEqual([2, 2]);
    const s = laneTarget([step(30, 3, 0.1, true)], 3, 40, LANE_ZONE, out());
    expect([s.lo, s.hi, s.dist]).toEqual([0, 2, Infinity]);
    expect(turnSide(-1.5)).toBe(-1);
    expect(turnSide(0.2)).toBe(0);
  });

  it('pět krátkých hran před odbočkou: rozhoduje křižovatka za nimi, ohyb mimo křižovatku ne', () => {
    // uzly stupně 2 (ohyby i o 40°) a pak odbočka vlevo; zbytek aktuální hrany 20 m → křižovatka za 70 m
    const steps = [step(10, 2, 0.7), step(10, 2), step(10, 2, -0.7), step(10, 2), step(10, 2), step(40, 1, 1.6, true)];
    const r = laneTarget(steps, 2, 20, LANE_ZONE, out());
    expect([r.lo, r.hi, r.turnIdx, r.turnDist]).toEqual([1, 1, 5, 70]);
    // mimo zónu řazení se nerozhoduje
    const far = laneTarget(steps, 2, LANE_ZONE, LANE_ZONE, out());
    expect([far.lo, far.hi, far.turnIdx]).toEqual([0, 1, -1]);
    // průjezd rovně první křižovatkou: rozhodne až další odbočka
    const two = laneTarget([step(20, 2, 0, true), step(20, 2, -1.4, true)], 2, 10, LANE_ZONE, out());
    expect([two.lo, two.hi, two.turnIdx, two.turnDist]).toEqual([0, 0, 1, 30]);
  });

  it('zúžení omezí horní pruh; levý pruh před odbočkou je levý pruh zúžené hrany', () => {
    const r = laneTarget([step(20, 3), step(20, 2), step(30, 2, 1.5, true)], 3, 15, LANE_ZONE, out());
    expect([r.lo, r.hi, r.dist, r.turnDist]).toEqual([1, 1, 35, 55]);
    const n = laneTarget([step(50, 1)], 2, 25, LANE_ZONE, out());
    expect([n.lo, n.hi, n.dist, n.turnIdx]).toEqual([0, 0, 25, -1]);
  });

  it('auto během přejíždění zabírá oba pruhy (pro vozidla před i za sebou)', () => {
    const changing = { lane: 1, fromLane: 0, laneT: 0.4 };
    expect(occupiesLane(changing, 0)).toBe(true);
    expect(occupiesLane(changing, 1)).toBe(true);
    expect(occupiesLane({ ...changing, laneT: 1 }, 0)).toBe(false);
    expect(lanesShared(changing, { lane: 0, fromLane: 0, laneT: 1 }, 2)).toBe(true);
    // promítnutí na hranu s jedním pruhem
    expect(lanesShared({ lane: 1, fromLane: 1, laneT: 1 }, { lane: 0, fromLane: 0, laneT: 1 }, 1)).toBe(true);
    expect(lanesShared({ lane: 1, fromLane: 1, laneT: 1 }, { lane: 0, fromLane: 0, laneT: 1 }, 2)).toBe(false);
  });

  it('dvě auta do stejné mezery: druhé už vidí první, které do pruhu přejíždí', () => {
    // tři pruhy po 3,2 m (lat: pravý +3,2, prostřední 0, levý −3,2), auta A (pravý) a B (levý) vedle sebe
    const lat = [3.2, 0, -3.2];
    type Car = { lat: number; lane: number; fromLane: number; laneT: number };
    const A: Car = { lat: lat[0], lane: 0, fromLane: 0, laneT: 1 }, B: Car = { lat: lat[2], lane: 2, fromLane: 2, laneT: 1 };
    // pohled auta `me` na auto `o` (stejné místo podél silnice): příčný rozsah pruhů, které o zabírá
    const near = (me: Car, o: Car): NearCar => {
      const side = o.lat - me.lat;
      const a = lat[o.lane] - o.lat, b = o.laneT < 1 ? lat[o.fromLane] - o.lat : a;
      return { along: 0.5, lo: side + Math.min(0, a, b), hi: side + Math.max(0, a, b), v: 10, len: 4.3 };
    };
    const me = { v: 10, len: 4.3 };
    expect(laneChangeClear(me, lat[1] - A.lat, [near(A, B)])).toBe(true);
    Object.assign(A, { fromLane: 0, lane: 1, laneT: 0 }); // A začíná přejíždět (poloha se ještě nezměnila)
    expect(laneChangeClear(me, lat[1] - B.lat, [near(B, A)])).toBe(false);
    // daleko vpředu nebo vzadu v cílovém pruhu je místo; rychlejší auto vzadu potřebuje větší mezeru
    expect(laneChangeClear(me, 3.2, [{ along: 30, lo: 3.2, hi: 3.2, v: 10, len: 4.3 }])).toBe(true);
    expect(laneChangeClear(me, 3.2, [{ along: -14, lo: 3.2, hi: 3.2, v: 10, len: 4.3 }])).toBe(true);
    expect(laneChangeClear(me, 3.2, [{ along: -14, lo: 3.2, hi: 3.2, v: 16, len: 4.3 }])).toBe(false);
  });

  it('protijedoucí při odbočení vlevo: jedoucí rovně nebo vpravo ano, vlevo odbočující a stojící ne', () => {
    expect(oncomingThreat(40, 12, 6, 0)).toBe(true);
    expect(oncomingThreat(40, 12, 6, -1)).toBe(true);
    expect(oncomingThreat(40, 12, 6, 1)).toBe(false);
    expect(oncomingThreat(12, 0, 6, 0)).toBe(false); // stojí na červenou
    expect(oncomingThreat(5, 0.1, 6, 0)).toBe(true); // stojí uprostřed křižovatky
    expect(oncomingThreat(120, 12, 6, 0)).toBe(false);
    expect(oncomingThreat(40, 9, 6, 0, 2.5)).toBe(false); // po dlouhém čekání kratší odstup
  });
});

// ---------- simulace Traffic na syntetickém grafu ----------

interface Sim { ctx: GameCtx; traffic: Traffic; g: RoadGraph; edge: (a: number, b: number) => number }

function sim(input: RoadGraphInput): Sim {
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
  const traffic = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear');
  traffic.maxCars = 0; // bez náhodných aut
  traffic.setGraph(g);
  const edge = (a: number, b: number) => { for (let i = 0; i < g.edgeCount; i++) if (g.d.edges.a[i] === a && g.d.edges.b[i] === b) return i; return -1; };
  return { traffic, g, edge, ctx };
}

const ONE = EDGE.CAR_F, TWO = EDGE.CAR_F | EDGE.CAR_B;
type Car = Traffic['cars'][number];
/** nejmenší vzdálenost os kapslí dvou aut minus součet poloměrů (< 0 = překrytí) */
function clearance(a: Car, b: Car): number {
  let best = Infinity;
  for (const ta of [-1, 0, 1]) for (const tb of [-1, 0, 1]) {
    const ax = a.x + Math.sin(a.h) * ta * a.spec.capsuleHalf, az = a.z + Math.cos(a.h) * ta * a.spec.capsuleHalf;
    const bx = b.x + Math.sin(b.h) * tb * b.spec.capsuleHalf, bz = b.z + Math.cos(b.h) * tb * b.spec.capsuleHalf;
    best = Math.min(best, Math.hypot(ax - bx, az - bz));
  }
  return best - a.spec.capsuleRadius - b.spec.capsuleRadius;
}

describe('dopravní AI: trasa a pruhy (simulace)', () => {
  /**
   * Jednosměrka na východ se dvěma pruhy: 0 → 1 (100 m), pak pět krátkých hran po 10 m (uzly stupně 2) do
   * křižovatky 6; z ní jen vlevo na sever (7), zprava přitéká jednosměrka (8 → 6), rovně nic.
   */
  function shortEdges(): Sim {
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 100, z: 0, flags: 0 }];
    for (let i = 1; i <= 5; i++) nodes.push({ x: 100 + i * 10, z: 0, flags: 0 });
    nodes.push({ x: 150, z: -100, flags: 0 }, { x: 150, z: 100, flags: 0 }); // 7 sever, 8 jih
    const ways = [
      { id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 7, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 },
      { id: 2, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 },
    ];
    const e = (a: number, b: number, way = 0, flags = ONE) => ({ a, b, way, flags, shape: [] as number[] });
    const edges = [e(0, 1), e(1, 2), e(2, 3), e(3, 4), e(4, 5), e(5, 6), e(6, 7, 1, TWO), e(8, 6, 1, ONE)];
    return sim({ names: ['Hlavní'], ways, nodes, edges });
  }

  it('fronta trasy sahá přes pět krátkých hran až za křižovatku se zvolenou odbočkou', () => {
    const { traffic, edge } = shortEdges();
    const car = traffic.spawnAt(edge(0, 1), true, 40, 10, 0)!;
    expect(car.route.map((s) => s.edge)).toEqual([edge(1, 2), edge(2, 3), edge(3, 4), edge(4, 5), edge(5, 6), edge(6, 7)]);
    expect(car.route[5].junction).toBe(true);
    expect(turnSide(car.route[5].turn)).toBe(1);
    expect(car.route.slice(0, 5).every((s) => !s.junction)).toBe(true);
  });

  it('před odbočkou vlevo za pěti krátkými hranami auto zařadí do levého pruhu a odbočí z něj', () => {
    const { traffic, edge } = shortEdges();
    const car = traffic.spawnAt(edge(0, 1), true, 20, 10, 0)!;
    let laneAtTurn = -1, laneTAtTurn = -1, starts: number[] = [], last = car.laneChanges;
    for (let i = 0; i < 60 * 30 && car.edge !== edge(6, 7); i++) {
      if (car.edge === edge(5, 6)) { laneAtTurn = car.lane; laneTAtTurn = car.laneT; }
      traffic.update(1 / 60);
      if (car.laneChanges !== last) { starts.push(traffic.t); last = car.laneChanges; }
    }
    expect(car.edge).toBe(edge(6, 7));
    expect(laneAtTurn).toBe(1);
    expect(laneTAtTurn).toBe(1);
    expect(starts.length).toBe(1);
    expect(traffic.stats.repicks).toBe(0);
  });

  it('zúžení ze dvou pruhů na jeden: auta vedle sebe se zařadí bez překrytí, každé nejvýš jednou za 8 s', () => {
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 120, z: 0, flags: 0 }, { x: 300, z: 0, flags: 0 }];
    const ways = [
      { id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 7, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 },
      { id: 2, cls: C('secondary'), lanes: 1, speed: 50, w: 4, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 },
    ];
    const edges = [{ a: 0, b: 1, way: 0, flags: ONE, shape: [] }, { a: 1, b: 2, way: 1, flags: ONE, shape: [] }];
    const { traffic, edge } = sim({ names: ['Úzká'], ways, nodes, edges });
    const a = traffic.spawnAt(edge(0, 1), true, 20, 11, 0)!;
    const b = traffic.spawnAt(edge(0, 1), true, 21, 11, 1)!;
    let minClear = Infinity;
    const starts = new Map<Car, number[]>([[a, []], [b, []]]);
    const prev = new Map<Car, number>([[a, 0], [b, 0]]);
    for (let i = 0; i < 60 * 25; i++) {
      traffic.update(1 / 60);
      minClear = Math.min(minClear, clearance(a, b));
      for (const c of [a, b]) if (c.laneChanges !== prev.get(c)) { starts.get(c)!.push(traffic.t); prev.set(c, c.laneChanges); }
    }
    expect(a.edge).toBe(edge(1, 2));
    expect(b.edge).toBe(edge(1, 2));
    expect(minClear).toBeGreaterThan(0);
    expect(a.lane + b.lane).toBe(0);
    for (const s of starts.values()) for (let k = 1; k < s.length; k++) expect(s[k] - s[k - 1]).toBeGreaterThanOrEqual(LANE_CHANGE_TIME + LANE_COOLDOWN - 0.01);
  });

  /**
   * Obousměrná silnice západ–východ (0 – 1 – 2) a křižovatka 1 s ulicí na sever (3). Z východu (2 → 1) se do
   * křižovatky smí jen jet, takže auto od západu může jen vlevo na sever; protijedoucí jede rovně nebo vpravo.
   */
  function leftTurn(): Sim {
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 150, z: 0, flags: 0 }, { x: 350, z: 0, flags: 0 }, { x: 150, z: -150, flags: 0 }];
    const ways = [
      { id: 1, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 },
      { id: 2, cls: C('secondary'), lanes: 2, speed: 50, w: 8, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 },
    ];
    const edges = [
      { a: 0, b: 1, way: 0, flags: TWO, shape: [] }, { a: 1, b: 2, way: 1, flags: EDGE.CAR_B, shape: [] },
      { a: 1, b: 3, way: 0, flags: TWO, shape: [] },
    ];
    return sim({ names: ['Hlavní'], ways, nodes, edges });
  }

  it('odbočení vlevo: počká na protijedoucí auto a projede bez překrytí', () => {
    const { traffic, edge } = leftTurn();
    const left = traffic.spawnAt(edge(0, 1), true, 70, 11, 0)!;
    expect(turnSide(left.route[0].turn)).toBe(1);
    // protijedoucí dorazí do křižovatky zhruba současně
    const onc = traffic.spawnAt(edge(1, 2), false, 110, 12, 0)!;
    let minClear = Infinity, passedFirst: Car | null = null;
    for (let i = 0; i < 60 * 30; i++) {
      traffic.update(1 / 60);
      minClear = Math.min(minClear, clearance(left, onc));
      if (!passedFirst && left.edge === edge(1, 3)) passedFirst = left;
      if (!passedFirst && onc.edge !== edge(1, 2)) passedFirst = onc;
    }
    expect(passedFirst).toBe(onc);
    expect(traffic.stats.leftYields).toBeGreaterThan(0);
    expect(left.edge).toBe(edge(1, 3));
    expect(minClear).toBeGreaterThan(0.5);
  });

  it('protijedoucí stojící daleko na červenou odbočení vlevo nebrzdí; vozidlo vpředu se hledá jen ve sdíleném pruhu', () => {
    const { traffic, edge } = leftTurn();
    const left = traffic.spawnAt(edge(0, 1), true, 70, 11, 0)!;
    const onc = traffic.spawnAt(edge(1, 2), false, 140, 0, 0)!;
    onc.stunned = 30; // stojí
    for (let i = 0; i < 60 * 12; i++) traffic.update(1 / 60);
    expect(left.edge).toBe(edge(1, 3));
    expect(traffic.stats.leftYields).toBe(0);
  });

  it('auto ve vedlejším pruhu před sebou nebrzdí (oprava hledání vozidla vpředu)', () => {
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 60, z: 0, flags: 0 }, { x: 400, z: 0, flags: 0 }];
    const ways = [{ id: 1, cls: C('primary'), lanes: 2, speed: 50, w: 7, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }];
    const edges = [{ a: 0, b: 1, way: 0, flags: ONE, shape: [] }, { a: 1, b: 2, way: 0, flags: ONE, shape: [] }];
    const { traffic, edge } = sim({ names: ['Dvoupruhová'], ways, nodes, edges });
    const me = traffic.spawnAt(edge(0, 1), true, 30, 12, 0)!;
    // stojící auto na příští hraně v levém pruhu
    const other = traffic.spawnAt(edge(1, 2), true, 15, 0, 1)!;
    other.stunned = 60;
    let minV = Infinity;
    for (let i = 0; i < 60 * 4; i++) { traffic.update(1 / 60); minV = Math.min(minV, me.v); }
    expect(minV).toBeGreaterThan(10);
    expect(me.edge).toBe(other.edge);
    expect(me.s).toBeGreaterThan(other.s + 5); // projelo vedle
    // ve stejném pruhu ano
    other.lane = other.fromLane = 0;
    other.s = me.s + 30;
    other.edge = me.edge;
    for (let i = 0; i < 60 * 6; i++) traffic.update(1 / 60);
    expect(me.v).toBeLessThan(0.5);
    expect(clearance(me, other)).toBeGreaterThan(0);
  });

  it('auto v dvoupruhu bezpečně objede Golema volným pruhem; jednopruh zůstává na brzdu', () => {
    const nodes = [{ x: 0, z: 0, flags: 0 }, { x: 400, z: 0, flags: 0 }];
    const ways = [{ id: 1, cls: C('primary'), lanes: 2, speed: 50, w: 7, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }];
    const { traffic, edge } = sim({ names: ['Dvoupruh'], ways, nodes, edges: [{ a: 0, b: 1, way: 0, flags: ONE, shape: [] }] });
    const car = traffic.spawnAt(edge(0, 1), true, 30, 12, 0)!;
    const obstacle = { x: car.x + 55, y: 0, z: car.z, radius: 2.4, trafficRadius: 0.65 };
    traffic.setSoftObstacles([obstacle]);
    for (let i = 0; i < 60 * 12; i++) traffic.update(1 / 60);
    expect(car.laneChanges).toBeGreaterThan(0);
    expect(car.x).toBeGreaterThan(obstacle.x + 8);

    const single = sim({ names: ['Jednopruh'],
      ways: [{ id: 2, cls: C('secondary'), lanes: 1, speed: 50, w: 4, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }],
      nodes, edges: [{ a: 0, b: 1, way: 0, flags: ONE, shape: [] }] });
    const waiting = single.traffic.spawnAt(single.edge(0, 1), true, 30, 12, 0)!;
    const blocking = { x: waiting.x + 45, y: 0, z: waiting.z, radius: 2.4, trafficRadius: 0.65 };
    single.traffic.setSoftObstacles([blocking]);
    for (let i = 0; i < 60 * 12; i++) single.traffic.update(1 / 60);
    expect(waiting.laneChanges).toBe(0);
    expect(waiting.v).toBeLessThan(0.5);
    expect(waiting.x).toBeLessThan(blocking.x - waiting.spec.length / 2);
  });

  it('odpojení dlaždice zkrátí frontu trasy a její návrat ji obnoví', () => {
    const { traffic, edge, ctx } = shortEdges();
    const car = traffic.spawnAt(edge(0, 1), true, 40, 10, 0)!;
    expect(car.route.length).toBe(6);
    const trim = (k: string) => (traffic as unknown as { trimRoutes(k: string): void }).trimRoutes(k);
    trim('3,3'); // cizí dlaždice
    expect(car.route.length).toBe(6);
    // vstupní uzel prvního kroku (x = 100) leží na dlaždici 0,0: trasa končí koncem aktuální hrany
    trim('0,0');
    expect(car.route.length).toBe(0);
    for (const f of ctx.world.onTileLoaded) f({ key: '0,0' } as Parameters<typeof f>[0]);
    expect(car.route.length).toBe(6);
  });

  it('hráč v cestě: auto před ním zastaví, loď pod mostem provoz nezdrží, protijedoucí se bere jako stojící', () => {
    /** auto jede na východ 30 s, hráč ve vozidle 60 m před ním v jeho pruhu; vrací ujetou dráhu */
    const drive = (y: number, speed: number, heading: number): number => {
      const { traffic, edge } = sim({
        names: ['Most'], ways: [{ id: 1, cls: C('secondary'), lanes: 1, speed: 50, w: 4, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 0 }],
        nodes: [{ x: 0, z: 0, flags: 0 }, { x: 400, z: 0, flags: 0 }], edges: [{ a: 0, b: 1, way: 0, flags: ONE, shape: [] }],
      });
      const t = traffic as unknown as { ctx: { player: { pos: THREE.Vector3; mode: string } }; vehicles: { current: unknown } };
      t.ctx.player.mode = 'vehicle';
      t.vehicles.current = { speed, heading, spec: { radius: 1.2 } };
      const car = traffic.spawnAt(edge(0, 1), true, 20, 10, 0)!;
      t.ctx.player.pos.set(80, y, car.z);
      for (let i = 0; i < 60 * 12; i++) traffic.update(1 / 60);
      return car.x;
    };
    expect(drive(-7, 0, 0)).toBeGreaterThan(120); // loď pod mostem
    expect(drive(0, 0, Math.PI / 2)).toBeLessThan(80); // stojící vozidlo
    expect(drive(0, 12, -Math.PI / 2)).toBeLessThan(80); // proti směru
  });
});
