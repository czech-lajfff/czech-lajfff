// Zaparkovaná auta jako překážky kamery: musí platit i v Ultra, kde je kreslí podrobná dávka a hrubá síť je skrytá.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

const ultra = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/vehicles/carUltra', async (load) => ({
  ...await load<typeof import('../../src/vehicles/carUltra')>(),
  ultraCars: () => ultra.on ? { source: () => ({ begin() {}, end() {}, add: () => true, relevel() {} }) } : null,
}));
import { StreetParking } from '../../src/vehicles/StreetParking';

function parking() {
  const tile = { key: '0_0', data: { cars: new Float32Array([2, 0, 0, 2, 7, 0]) } };
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 2, 0);
  const world = { onTileLoaded: [], onTileUnloaded: [], onParkingChanged: [], forEachTile: (f: (t: unknown) => void) => f(tile), tilesNear: () => [tile] };
  const ctx = { scene: new THREE.Scene(), camera, world, terrain: { heightAt: () => 0, isPortalCut: () => false }, collision: { standAt: () => 0, addSegs() {}, addTile() {}, removeTile() {}, newCrowns: new Set<string>() } };
  return { camera, p: new StreetParking(ctx as never, { version: 0, vehicles: [] }) };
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
