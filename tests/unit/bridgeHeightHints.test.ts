import { Vector3 } from 'three';
import { Collision } from '../../src/world/Collision';
import { GodCharacters } from '../../src/modes/GodCharacters';
import { expect, it } from 'vitest';
import { Game } from '../../src/core/Game';
import { Transit } from '../../src/transit/Transit';
import { Places } from '../../src/activities/Places';

// Dvě patra u Nuselského mostu. Bez výšky dotaz vrací horní desku.
const groundAt = (_x: number, _z: number, y = Infinity) => ({ y: y < 50 ? 10 : 52 });

it('při rozjezdu pod mostem kamera hledá zeď za vozem dole', () => {
  const rig = { driving: true, firstPerson: false };
  const vehicles = { current: { pos: new Vector3(662, 10, 2341), speed: 0, heading: 0, carSpec: { length: 8 } } };
  const collision = { groundAt, inside: (_x: number, _z: number, y: number) => y < 12, resolve: () => ({ hit: false }) };
  Game.prototype['holdLongChase'].call({ vehicles, rig, collision, chaseClear: 0 } as unknown as Game, .05);
  expect(rig.firstPerson).toBe(true);
});

it('výstup z usazeného vlaku pod mostem zachová patro, bez polohy výšku neodhaduje', () => {
  const transit = Object.assign(Object.create(Transit.prototype), { ctx: { collision: { groundAt } }, tmp: new Vector3() });
  const car = { line: { track: { sample: () => [642, 2537] } }, s: 14, placed: true, y: 10 };
  expect(transit.trackPos(car).y).toBe(10);
  car.placed = false;
  expect(transit.trackPos(car).y).toBe(52);
});

it('ke dveřím pod krajem mostu lze přijít ve výšce prahu', () => {
  const collision = { freeSpot: () => true, rayDistance: () => 2,
    groundAt: (x: number, z: number, y?: number) => groundAt(x, z, !x && !z ? 10 : y) };
  const places = { ctx: { collision } } as unknown as Places;
  const check = Places.prototype['standsClear'].call(places, 0, 0);
  let result = check.next();
  while (!result.done) result = check.next();
  expect(result.value).toBe(true);
});

it('postava při kroku v Nuslích nevyskočí na most', () => {
  const collision = { groundAt, resolve: () => ({ hit: false }) };
  const host = { g: { collision } } as unknown as GodCharacters;
  const actor = { x: 662, z: 2331, y: 10, heading: 0, phase: 0, walking: true };
  GodCharacters.prototype['walk'].call(host, actor, { x: 665, z: 2331 }, 3, 0, 1, 2, .05);
  expect(actor.x).toBeCloseTo(662.15);
  expect(actor.y).toBe(10);
});

it.each(['práh', 'krok'])('volno na mostě nestačí, když je dole zablokovaný %s', (blocked) => {
  const collision = Object.assign(Object.create(Collision.prototype), {
    groundAt, sealed: [], inside: () => false, rayDistance: () => 2,
    resolve: (x: number, z: number, _r: number, y: number) => ({
      hit: y < 12 && (blocked === 'práh' ? x === 0 && z === 0 : Math.hypot(x, z) > 1),
    }),
  });
  const places = { ctx: { collision } } as unknown as Places;
  const check = Places.prototype['standsClear'].call(places, 0, 0, 10);
  let result = check.next();
  while (!result.done) result = check.next();
  expect(result.value).toBe(false);
});
