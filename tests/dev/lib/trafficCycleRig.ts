import * as THREE from 'three';
import { EDGE, ROAD_CLASSES, WAY } from '../../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../../src/roads/RoadGraph';
import { Traffic } from '../../../src/roads/Traffic';
import { mulberry32 } from '../../../src/core/util';
import { boxEntry, BOX, type RouteStep } from '../../../src/roads/trafficLogic';
import type { GameCtx } from '../../../src/core/ctx';
import type { VehicleManager } from '../../../src/vehicles/Vehicles';

const DT = 1 / 60;

function fixture(shortExit = false) {
  // Čtyři krátké jednosměrky s vjezdy; na severovýchodě je volný výjezd.
  const nodes = [[0, 0], [16, 0], [16, 16], [0, 16], [-70, 0], [16, -70], [86, 16], [0, 86], [86, 0]];
  const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 0], [5, 1], [6, 2], [7, 3], [1, 8]];
  if (shortExit) {
    // Krátké odbočky mají při losování přednost před jediným průjezdným výjezdem.
    nodes.push([21, 0], [21, 1], [21, -1]);
    edges.splice(8, 0, [1, 9], [1, 10], [1, 11]);
  }
  const graph = new RoadGraph({
    names: [],
    nodes: { x: Float32Array.from(nodes, n => n[0]), z: Float32Array.from(nodes, n => n[1]), flags: new Uint8Array(nodes.length) },
    ways: {
      id: new Float64Array([1]), cls: new Uint8Array([ROAD_CLASSES.indexOf('residential')]),
      lanes: new Uint8Array([1]), speed: new Uint8Array([30]), limit: new Uint8Array([50]), w: new Float32Array([6]),
      flags: new Uint8Array([WAY.AI | WAY.ONEWAY]), surf: new Uint8Array([0]), name: new Int32Array([-1]),
    },
    edges: {
      a: Uint32Array.from(edges, e => e[0]), b: Uint32Array.from(edges, e => e[1]),
      way: new Uint32Array(edges.length), flags: new Uint8Array(edges.length).fill(EDGE.CAR_F),
      shapeStart: new Uint32Array(edges.length + 1),
      len: Float32Array.from(edges, ([a, b]) => Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1])),
    },
    shape: new Float32Array(),
  });
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles: { has: () => true, keys: () => [][Symbol.iterator]() } },
    player: { pos: new THREE.Vector3(-15, 20, -15), mode: 'none' },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 }, time: { hour: 8, minute: 0 },
    audio: { stopSiren: () => {} }, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, { vehicles: [], current: null } as unknown as VehicleManager, () => [], () => 'clear');
  traffic.maxCars = 0;
  traffic.emergencyAt = Infinity;
  traffic.setGraph(graph);
  (traffic as unknown as { rnd: () => number }).rnd = mulberry32(7);
  return { graph, traffic };
}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function clearance(a: Traffic['cars'][number], b: Traffic['cars'][number]): number {
  let best = Infinity;
  for (const ta of [-1, 0, 1]) for (const tb of [-1, 0, 1]) {
    const ax = a.x + ta * Math.sin(a.h) * a.spec.capsuleHalf, az = a.z + ta * Math.cos(a.h) * a.spec.capsuleHalf;
    const bx = b.x + tb * Math.sin(b.h) * b.spec.capsuleHalf, bz = b.z + tb * Math.cos(b.h) * b.spec.capsuleHalf;
    best = Math.min(best, Math.hypot(ax - bx, az - bz));
  }
  return best - a.spec.capsuleRadius - b.spec.capsuleRadius;
}

/** Bez události dlaždice: fronta se doplní z grafu dřív, než auto dojede ke konci hrany. */
export function emptyRoute() {
  const { graph, traffic } = fixture();
  const car = traffic.spawnAt(5, true, 48, 4)!;
  car.route.length = 0;
  for (let i = 0; i < 10 * 60 && car.edge === 5; i++) {
    traffic.update(DT);
    check(car.v > 0.3, 'Auto bez fronty zastavilo na průjezdné hraně.');
  }
  check(traffic.cars.includes(car) && graph.d.edges.a[car.edge] === 1, 'Původní vůz nepokračoval přes uzel.');
  const end = traffic.spawnAt(8, true, 68, 0)!;
  for (let i = 0; i < 60; i++) traffic.update(DT);
  check(!end.route.length && end.edge === 8, 'Slepá jednosměrka dostala nelegální krok.');
  return 'prázdná trasa: stejný vůz pokračoval, slepá jednosměrka se neotočila';
}

export function denseCycle(shortExit = false) {
  return runDenseCycle(shortExit, 8.5);
}

/** Cyklus vzniká až ve chvíli, kdy čelo auta stojí v křižovatce, ale střed stále může bezpečně zvolit výjezd. */
export function lateCycle() {
  const { traffic } = fixture();
  const free = 8;
  const cars = Array.from({ length: 4 }, (_, e) => {
    const car = traffic.spawnAt(e, true, 12.5, 0)!;
    car.route.splice(0, car.route.length, ...Array.from({ length: 8 }, (_, j) => ({
      edge: (e + j + 1) % 4, forward: true, turn: -Math.PI / 2, lanes: 1, len: 16, junction: true,
    })));
    return car;
  });
  // Reprodukuje snímek po vzniku cyklu: všechny vozy čekají na dalšího, ale žádný už nemá čelo před křižovatkou.
  for (let i = 0; i < cars.length; i++) {
    cars[i].wait = 4;
    cars[i].v = 0;
    (cars[i] as unknown as { boxBy: number }).boxBy = cars[(i + 1) % cars.length].id;
  }
  traffic.update(DT);
  const released = cars[0];
  check(traffic.stats.boxCycles === 1 && released.route[0]?.edge === free,
    'Cyklické čekání uvnitř nájezdové části křižovatky nepřesměrovalo žádného řidiče.');
  let entered = false;
  for (let i = 0; i < 15 * 60; i++) {
    traffic.update(DT);
    if (released.edge === free) entered = true;
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) {
      check(clearance(cars[a], cars[b]) > 0, 'Při uvolnění pozdního cyklu se překryly karoserie.');
    }
  }
  check(entered, 'Uvolněný vůz neprojel zvoleným volným výjezdem.');
  return `hustá křižovatka: pozdní cyklus uvolnil vůz ${released.id} bez překrytí aut`;
}

function runDenseCycle(shortExit: boolean, startS: number) {
  const { traffic, graph } = fixture(shortExit);
  const free = shortExit ? 11 : 8;
  const cars = Array.from({ length: 4 }, (_, e) => {
    const car = traffic.spawnAt(e, true, startS, 0)!;
    if (shortExit) car.wait = 0.1; // kontrola zacyklení proběhne už ve třetí sekundě
    const ring: RouteStep[] = Array.from({ length: 8 }, (_, j) => ({
      edge: (e + j + 1) % 4, forward: true, turn: -Math.PI / 2, lanes: 1, len: 16, junction: true,
    }));
    car.route.splice(0, car.route.length, ...ring);
    return car;
  });
  let blocked = false;
  let entered = false;
  let released = 0;
  let releasedAt = -1;
  for (let i = 0; i < 20 * 60; i++) {
    const before = cars.map(c => ({ edge: c.edge, odo: c.odo }));
    traffic.update(DT);
    if (traffic.stats.boxCycles > released) {
      released = traffic.stats.boxCycles;
      releasedAt = i / 60;
    }
    if (i === 120) {
      // Neopisuje implementaci detektoru: pro tuto fixture známe pořadí všech čtyř čekajících.
      blocked = cars.every((c, j) => c.edge === j && c.wait >= 1 && c.boxBy === cars[(j + 1) % 4].id);
    }
    for (let j = 0; j < cars.length; j++) {
      const c = cars[j], b = before[j];
      check(traffic.cars.includes(c) && Math.abs(c.odo - b.odo - c.v * DT) < 1e-8, 'Vůz byl nahrazen nebo posunut mimo simulaci.');
      if (c.edge !== b.edge) {
        check(graph.d.edges.a[c.edge] === graph.d.edges.b[b.edge], 'Vůz přeskočil nesousední hranu.');
        entered = true;
      }
      for (let k = j + 1; k < cars.length; k++) {
        const o = cars[k], r = c.spec.capsuleRadius + o.spec.capsuleRadius - 0.3;
        for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
          const ax = c.x + a * Math.sin(c.h) * c.spec.capsuleHalf, az = c.z + a * Math.cos(c.h) * c.spec.capsuleHalf;
          const bx = o.x + b * Math.sin(o.h) * o.spec.capsuleHalf, bz = o.z + b * Math.cos(o.h) * o.spec.capsuleHalf;
          check(Math.hypot(ax - bx, az - bz) >= r, 'Při uvolnění se překryly karoserie.');
        }
      }
    }
    if (shortExit && i === 195) check(cars[0].edge === free || cars[0].route[0]?.edge === free, 'Krátká slepá odbočka vytlačila použitelný výjezd.');
    if (cars[0].edge === free && cars.slice(1).every((c, j) => c.odo > 16 && c.edge !== j + 1)) break;
  }
  check(blocked, 'Před uvolněním nevznikl očekávaný cyklus stojících aut.');
  check(entered && cars[0].edge === free && cars.slice(1).every(c => c.odo > 16), 'Kolona se nerozjela volným výjezdem.');
  check(released > 0, 'Cyklus nebyl uvolněn přesměrováním žádného řidiče.');
  check(releasedAt >= 0 && releasedAt < 15, `Uvolnění cyklu trvalo příliš dlouho: ${releasedAt.toFixed(1)} s.`);
  return `hustá křižovatka: cyklus uvolnil vůz ${cars[0].id} za ${releasedAt.toFixed(1)} s bez překrytí aut`;
}

/** Výjezd v pohybu, ale mezera zatím příliš krátká pro celé auto. */
export function movingExit() {
  const { traffic } = fixture();
  const car = traffic.spawnAt(5, true, 61, 0)!;
  const leader = traffic.spawnAt(8, true, 11, 2)!;
  car.route.splice(0, car.route.length, { edge: 8, forward: true, turn: Math.PI / 2, lanes: 1, len: 70, junction: true });
  const front = 70 - car.s - 3 - car.len / 2;
  const gap = 70 - car.s + leader.s - (car.len + leader.len) / 2;
  check(boxEntry(front, gap, 6, car.len, BOX.room) === 'block', 'Chybí krátká výjezdová mezera.');
  traffic.update(DT);
  check(!car.res.some(r => r.on), 'Vůz rezervoval křižovatku bez skutečného místa za ní.');
  for (let i = 0; i < 12 * 60 && car.edge === 5; i++) traffic.update(DT);
  check(car.edge === 8, 'Po uvolnění výjezdu auto neprojelo.');
  return 'pomalý výjezd: auto počkalo na celý volný prostor';
}

/** Dva vjezdy do jednoho pruhu: čekající vůz si musí nechat rezervovaný i výjezd před sebou. */
export function sharedExit() {
  const { graph, traffic } = fixture();
  const car = traffic.spawnAt(5, true, 30, 0)!;
  const blocker = traffic.spawnAt(0, true, 6, 0)!;
  const merge = (turn: number): RouteStep => ({ edge: 8, forward: true, turn,
    lanes: 1, len: graph.d.edges.len[8], junction: true });
  car.route.splice(0, car.route.length, merge(Math.PI / 2));
  blocker.route.splice(0, blocker.route.length, merge(0));
  traffic.update(DT);
  check(blocker.res.some(r => r.on && r.node === 1), 'Blokující vůz nemá rezervovaný výjezd.');
  // Stav z minulého kroku: vůz s rezervací čeká na auto z druhého vjezdu.
  // Při jeho prvním rozhodnutí musí stále platit celá rezervovaná dráha.
  blocker.v = 0;
  blocker.boxBy = car.id;
  car.s = 61;
  traffic.update(DT);
  check(!car.res.some(r => r.on && r.node === 1), 'Uvolnění cyklu pustilo dva vozy do společného výjezdu.');
  for (let i = 0; i < 12 * 60 && car.edge === 5; i++) traffic.update(DT);
  check(blocker.edge === 8 && car.edge === 8 && blocker.s > car.s, 'Vozy neprojely společným výjezdem jeden za druhým.');
  return 'společný výjezd: vozy projely po sobě, stojící vůz nepřišel o rezervovanou dráhu';
}
