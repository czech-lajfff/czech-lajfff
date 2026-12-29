// Zaparkovaná auta jako překážky kamery: musí platit i v Ultra, kde je kreslí podrobná dávka a hrubá síť je skrytá.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

const ultra = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/vehicles/carUltra', async (load) => ({
  ...await load<typeof import('../../src/vehicles/carUltra')>(),
  ultraCars: () => ultra.on ? { source: () => ({ begin() {}, end() {}, add: () => true, relevel() {} }), parkingSource: () => ({ begin() {}, end() {}, add: () => true, relevel() {} }) } : null,
}));
import { StreetParking } from '../../src/vehicles/StreetParking';

function parking(cars = new Float32Array([2, 0, 0, 2, 7, 0])) {
  const tile = { key: '0_0', data: { cars } };
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 2, 0);
  const world = { onTileLoaded: [], onTileUnloaded: [], onParkingChanged: [], forEachTile: (f: (t: unknown) => void) => f(tile), tilesNear: () => [tile] };
  const ctx = { scene: new THREE.Scene(), camera, world, terrain: { heightAt: () => 0, isPortalCut: () => false }, collision: { standAt: () => 0, addSegs() {}, addTile() {}, removeTile() {}, newCrowns: new Set<string>() } };
  return { camera, tile, world, p: new StreetParking(ctx as never, { version: 0, vehicles: [] }) };
}

describe('zaparkovaná auta jako překážky kamery', () => {
  beforeEach(() => { ultra.on = false; });

  it.each([['běžná kvalita', false], ['Ultra se samými podrobnými auty', true]])('%s: kamera o autech ví', (_name, on) => {
    ultra.on = on;
    const { p } = parking();
    p.update(true);
    expect(p.mesh.visible).toBe(!on);
    expect(p.cameraObstaclesNear(0, 0, 8)).toHaveLength(2);
  });

  it.each([false, true])('v interiéru a z velké výšky se auta nekreslí a kameře nepřekážejí (Ultra %s)', (on) => {
    ultra.on = on;
    const { p, camera } = parking();
    p.update(true); p.update(false);
    expect(p.cameraObstaclesNear(0, 0, 8)).toEqual([]);
    camera.position.y = 5000; p.update(true);
    expect(p.cameraObstaclesNear(0, 0, 8)).toEqual([]);
  });
});

it.each([false, true])('směr vypočte jen jednou a neotočí auto před kamerou (již viditelné %s)', visible => {
  const { p, camera } = parking();
  if (visible) p.update(true);
  const nearest = vi.fn(() => ({ edge: 0, s: 5, dist: 2 }));
  const graph = { d: { edges: { way: [0] }, ways: { w: [6] } }, nearest,
    allowed: (_e: number, forward: boolean) => !forward, pointAt: () => ({ h: 0 }) };
  const frame = vi.fn();
  vi.stubGlobal('requestAnimationFrame', frame);
  try {
    p.setGraph(graph as never);
    expect(nearest).not.toHaveBeenCalled();
    frame.mock.calls[0][0]();
    expect(frame).toHaveBeenCalledOnce();
  } finally { vi.unstubAllGlobals(); }
  expect(nearest).toHaveBeenCalledTimes(2);
  for (let i = 0; i < 30; i++) p.update(true);
  if (visible) {
    expect(p.cameraObstaclesNear(0, 0, 8).map(c => c.heading)).toEqual([0, 0]);
    camera.position.x = 80;
    p.update(true);
    camera.position.x = 0;
    p.update(true);
  }
  for (const car of p.cameraObstaclesNear(0, 0, 8)) expect(car.heading).toBeCloseTo(Math.PI);
  expect(p.cameraObstaclesNear(0, 0, 8)).toHaveLength(2);
  expect(nearest).toHaveBeenCalledTimes(2);
});

it.each([false, true])('po vyčerpání času pokračuje jen u stále načtené dlaždice (odebrána %s)', removed => {
  const { p, tile, world } = parking(new Float32Array(9 * 3));
  const nearest = vi.fn(() => null);
  const frame = vi.fn();
  vi.stubGlobal('requestAnimationFrame', frame);
  const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(3);
  try {
    p.setGraph({ d: {}, nearest } as never);
    frame.mock.calls[0][0]();
    expect(nearest).toHaveBeenCalledTimes(8);
    if (removed) for (const unload of world.onTileUnloaded as ((t: typeof tile) => void)[]) unload(tile);
    frame.mock.calls[1][0]();
    expect(nearest).toHaveBeenCalledTimes(removed ? 8 : 9);
    expect(frame).toHaveBeenCalledTimes(2);
  } finally { clock.mockRestore(); vi.unstubAllGlobals(); }
});
