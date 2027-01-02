// Zastávka MHD na trati závodu: čekající odejdou ke kraji uzavírky, nikdo nepřibývá a po otevření se vrátí.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { Closures } from '../../src/city/closures';
import type { GameCtx } from '../../src/core/ctx';
import { Polyline } from '../../src/core/util';
import type { PlacedPerson } from '../../src/people/PlacePeople';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { StopPeople } from '../../src/transit/StopPeople';
import type { Transit } from '../../src/transit/Transit';

function rig(wall = Infinity) {
  const track = new Polyline([0, 0, 0, 200]);
  const line = { route: { mode: 'tram' }, track, stopS: [100] };
  const ctx = {
    player: { pos: new THREE.Vector3(10, 0, 100) }, time: { hours: 8 },
    camera: new THREE.PerspectiveCamera(), terrain: { isWater: () => false },
    world: { tiles: new Map(), missingAround: () => ({ missing: 0, total: 1 }) },
    collision: {
      groundAt: () => ({ y: 0, bridge: false, water: false, level: 0 }), feetAt: () => 0, inside: (x: number) => Math.abs(x) > wall,
      resolve: (x: number, z: number) => ({ x, z, hit: false }), rayDistance: (ax: number, az: number, bx: number, bz: number) => Math.hypot(bx - ax, bz - az),
    },
  } as unknown as GameCtx;
  const transit = { lines: [line], cars: [], lineActive: () => true, stopLevelOf: () => undefined } as unknown as Transit;
  const stop = new StopPeople(ctx, transit, new PeopleRenderer({ capacity: 64 }), () => ({ temp: 15, month: 5 }));
  const closures = stop.closures = new Closures(), camera = new THREE.PerspectiveCamera();
  const run = (s: number) => { for (let i = 0; i < s * 10; i++) stop.update(0.1, camera); };
  const waiting = () => [...(stop as unknown as { active: Map<unknown, { waiting: { p: PlacedPerson }[] }> }).active.values()].flatMap((a) => a.waiting.map((w) => w.p));
  return { ctx, stop, closures, run, waiting };
}
const strips = [{ ax: 0, az: 0, bx: 0, bz: 200, r: 6 }];

it('zastávka na uzavřené trati se vyklidí ke kraji a po závodě se zase plní', () => {
  const { stop, closures, run, waiting } = rig();
  run(60);
  const before = waiting().length;
  expect(before).toBeGreaterThan(1);

  closures.set('závod', { strips });
  run(15);
  expect(waiting()).toHaveLength(before);
  expect(waiting().filter((p) => !closures.open(p.x, p.z, false))).toHaveLength(0);
  const people = waiting();
  people.forEach((p, i) => { for (const q of people.slice(0, i)) expect(Math.hypot(p.x - q.x, p.z - q.z), 'nikdo nestojí v druhém').toBeGreaterThan(0.55); });
  run(60);
  expect(waiting().length, 'na zavřené zastávce nikdo nepřibývá').toBe(before);

  closures.set('závod', null);
  run(15);
  expect(waiting().every((p) => Math.abs(p.x) < 4 || !!p.target)).toBe(true);

  // kdo k zavřené zastávce teprve přijde, najde ji prázdnou
  stop.clear(); // jako když hráč odejde z okolí
  closures.set('závod', { strips });
  run(30);
  expect(waiting()).toHaveLength(0);
});

it('kdo nemá od zastávky kam ustoupit, nejde do zdi a zmizí jen mimo záběr', () => {
  const { ctx, closures, run, waiting } = rig(6.2);
  run(60);
  const before = waiting().length;
  // kamera se na zastávku dívá
  ctx.camera.position.set(10, 2, 60); ctx.camera.lookAt(0, 1, 90); ctx.camera.updateMatrixWorld();
  closures.set('závod', { strips });
  run(15);
  expect(waiting()).toHaveLength(before);
  expect(waiting().every((p) => Math.abs(p.x) < 6.2)).toBe(true);
  ctx.camera.lookAt(10, 2, 0); ctx.camera.updateMatrixWorld();
  run(1);
  expect(waiting()).toHaveLength(0);
});

it('před zavřenou zastávkou se nepřipravují vystupující a připravení zmizí s uzavírkou', () => {
  const { stop, closures, run } = rig(), s = stop as unknown as { transit: { lines: { stopS: number[] }[]; cars: unknown[] }; active: Map<unknown, { exits: unknown[] }> };
  run(5);
  // tramvaj 50 m před zastávkou
  s.transit.cars.push({ line: s.transit.lines[0], s: 50, next: 0, dwell: 0, stoppedAt: -1, mesh: { visible: true } });
  const exits = () => [...s.active.values()].reduce((n, a) => n + a.exits.length, 0);
  run(1);
  expect(exits()).toBeGreaterThan(0);
  closures.set('závod', { strips });
  run(1);
  expect(exits()).toBe(0);
  run(5);
  expect(exits()).toBe(0);
});

it('když uzavírka přibude i na místě, kam čekající ustoupili, odejdou znovu', () => {
  const { closures, run, waiting } = rig();
  run(60);
  closures.set('závod', { strips });
  run(15);
  const before = waiting().length;
  expect(before).toBeGreaterThan(1);
  closures.set('diváci', { strips: [{ ax: 0, az: 0, bx: 0, bz: 200, r: 9 }] });
  run(15);
  expect(waiting()).toHaveLength(before);
  expect(waiting().filter((p) => !closures.open(p.x, p.z, false))).toHaveLength(0);
});

it('při ústupu z uzavírky může čekající pod okraj mostu na stejném chodníku', () => {
  const { ctx, closures, run, waiting } = rig();
  ctx.collision.groundAt = (x, _z, hint = Infinity) => {
    const bridge = Math.abs(x) > 5 && hint > 5;
    return { y: bridge ? 10 : 0, bridge, water: false, level: 0 };
  };
  ctx.collision.feetAt = (x, z, hint) => ctx.collision.groundAt(x, z, hint).y;
  run(60);
  expect(waiting().length).toBeGreaterThan(1);
  closures.set('závod', { strips });
  run(15);
  expect(waiting().some(p => Math.abs(p.x) > 6)).toBe(true);
  expect(waiting().every(p => p.y === 0)).toBe(true);
});
