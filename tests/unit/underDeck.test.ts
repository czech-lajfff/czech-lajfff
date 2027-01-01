// Kamera za lodí pod mostky přes Čertovku: skutečná data, deska je strop, ne zem.
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { CameraRig, type CameraCollision } from '../../src/player/CameraRig';
import { underDeck } from '../../src/player/underDeck';
import { Bridges } from '../../src/world/Bridges';
import { canalOf, exactCanal, raiseBanks } from '../../src/world/canal';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { sinkWeirHumps, weirWalls } from '../../src/world/weirWalls';
import { readRiver } from '../../tools/lib/river-files.mjs';

const DATA = 'public/data/', base = decodeBase(readFileSync(DATA + 'world/base.bin')), data = decodeTerrain(readFileSync(DATA + 'terrain.bin'));
const canal = canalOf(base.water)!;
raiseBanks(data, canal, base.water);
const river = new RiverMask(base.water, readRiver(), base.bbox);
exactCanal(canal, river);
sinkWeirHumps(data, river, weirWalls(base.water, river));
const terrain = new Terrain(data, base.bbox, river, 1);
terrain.setCanal(canal);
const bridges = new Bridges(base, terrain), city = new Collision(terrain, bridges, []);

vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
vi.stubGlobal('document', { getElementById: () => null, documentElement: { classList: { contains: () => false } } });

function boatRig(): CameraRig {
  const input = { uiOpen: false, active: false, mouseDX: 0, mouseDY: 0, wheel: 0 };
  const rig = new CameraRig(new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 500), input as never, city);
  rig.setMode(7, 2.1, true);
  rig.distance = 7;
  return rig;
}

/** střed mostku nad vodou [x, z] a směr koryta po proudu */
const BRIDGES: [string, number, number, number][] = [
  ['silnice u ústí', -936, 44, 2.22], ['u mlýna', -978, 149, Math.PI], ['Velkopřevorský', -981, 256, Math.PI], ['lávka 421', -1020, 424, Math.PI], ['lávka 500', -1036, 502, Math.PI], ['lávka 541', -1026, 544, -2.91],
];

for (const [name, bx, bz, down] of BRIDGES) for (const heading of name === 'u mlýna' ? [down] : [down, down + Math.PI]) it(`${name}, směr ${heading === down ? 'po' : 'proti'} proudu`, () => {
  const deck = bridges.deckAt(bx, bz)!, level = terrain.waterLevelAt(bx, bz), rig = boatRig(), dx = Math.sin(heading), dz = Math.cos(heading);
  expect(deck - level).toBeGreaterThan(2);
  let under = 0, jump = 0, where = 0, last = Infinity, seen = 0;
  const DT = 1 / 60;
  for (let s = -12; s <= (name === 'u mlýna' ? 0 : 14); s += 2 * DT) {
    const x = bx + dx * s, z = bz + dz * s;
    if (!river.pool(x, z)) continue;
    rig.target.set(x, terrain.waterLevelAt(x, z), z);
    rig.yaw = heading; rig.pitch = 0.25;
    rig.update(DT);
    const c = rig.camera.position, soffit = city.soffitAt(c.x, c.z, rig.target.y);
    // nestojí na desce ani v ní
    if (soffit !== undefined && city.groundAt(c.x, c.z, -Infinity).water) { under++; expect(c.y, `${name} z ${z.toFixed(1)}`).toBeLessThan(soffit); }
    expect(c.y).toBeGreaterThan(terrain.waterLevelNear(c.x, c.z) + 0.3);
    if (last !== Infinity && Math.abs(c.y - last) > jump) { jump = Math.abs(c.y - last); where = s; }
    last = c.y;
    if (Math.hypot(c.x - x, c.z - z) > 1) seen++;
  }
  expect(seen).toBeGreaterThan(200);
  // mostek u mlýna je krátký a loď zastaví jez uprostřed pod ním: kamera zůstává za ním
  if (name !== 'u mlýna') expect(under).toBeGreaterThan(20);
  expect(jump, `skok u ${where.toFixed(2)} m`).toBeLessThan(0.15);
});

it('loďka stojící u jezu pod mostkem u mlýna je vidět od vody, ne z dlažby', () => {
  const rig = boatRig(), level = terrain.waterLevelAt(-977.4, 149.1);
  rig.target.set(-977.4, level, 149.1); rig.yaw = Math.PI; rig.pitch = 0.25; rig.snap();
  for (let i = 0; i < 60; i++) rig.update(1 / 60);
  const c = rig.camera.position;
  expect(c.y - level).toBeGreaterThan(0.3);
  expect(c.y - level).toBeLessThan(0.8);
  expect(Math.hypot(c.x + 977.4, c.z - 149.1)).toBeGreaterThan(3);
});

it('bez mostu, na mostě a pod vysokým mostem se nic nemění; kde není místo, dosah končí před mostem', () => {
  expect(underDeck(2, 4, 7, 0.35, () => undefined)).toEqual({ eye: 2, camera: 4, reach: 7 });
  expect(underDeck(2, 4, 7, 0.35, () => 9)).toEqual({ eye: 2, camera: 4, reach: 7 });
  expect(underDeck(2, 4, 7, 0.35, (s) => (s > 3 ? 0.4 : undefined)).reach).toBeLessThanOrEqual(3);
});

function pierRig() {
  const collision: CameraCollision = {
    groundAt(x, z) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Neplatná poloha nad molem');
      return { y: 1.3, water: true, level: 1.3 };
    },
    rayDistance3d: () => null,
    soffitAt: vi.fn((_x, z) => z < 1192 ? 1.5 : undefined),
  };
  // Pevný testovací pohled nesmí přejet přes omezení sklonu z ovládání myší.
  const input = { uiOpen: true, active: false, mouseDX: 0, mouseDY: 0, wheel: 0 };
  const rig = new CameraRig(new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 500), input as never, collision);
  rig.target.set(-539, 1.3, 1194);
  rig.yaw = 0;
  const duck = vi.fn(rig['stepDuck'].bind(rig));
  rig['stepDuck'] = duck;
  return { rig, collision, duck };
}

it.each([[0, 0], [0.005, 0], [7, Math.PI / 2]])('rameno %s m se sklonem %s rad zůstane u mola konečné', (distance, pitch) => {
  const { rig, collision, duck } = pierRig();
  rig.distance = rig.targetDistance = distance;
  rig.pitch = pitch;
  rig.snap();
  rig.update(0.03);
  expect(collision.soffitAt).not.toHaveBeenCalled();
  expect(duck.mock.lastCall?.[2]).toBe(distance);
  expect(duck.mock.results[0]?.value.pitch).toBe(pitch);
  expect(rig.camera.position.toArray().every(Number.isFinite)).toBe(true);
  expect(rig.camera.quaternion.toArray().every(Number.isFinite)).toBe(true);
});

it('nulové rameno po zkrácení pod lávkou zachová konečný sklon i polohu', () => {
  const { rig, duck } = pierRig();
  rig.distance = rig.targetDistance = 7;
  rig.pitch = 0;
  rig.snap();
  rig.update(0.03);
  expect(duck.mock.results[0]?.value.d).toBeGreaterThan(0);
  expect(duck.mock.results[0]?.value.d).toBeLessThan(7);
  expect(rig['duck'].reach).toBeGreaterThan(0);

  rig.distance = rig.targetDistance = 0;
  rig.update(0.03);
  expect(duck.mock.results[1]?.value).toMatchObject({ d: 0, pitch: 0 });
  expect(rig.camera.position.toArray().every(Number.isFinite)).toBe(true);
  expect(rig.camera.quaternion.toArray().every(Number.isFinite)).toBe(true);
});
