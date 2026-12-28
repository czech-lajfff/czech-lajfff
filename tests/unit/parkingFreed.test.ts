// Volná místa u vozidla hráče se hledají jen v dlaždicích v jeho okolí; soused za hranicí dlaždice se nesmí vynechat.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { slotKey, StreetParking } from '../../src/vehicles/StreetParking';

it('uvolní místo před vozidlem hráče i v sousední dlaždici a po jeho odebrání ho vrátí', () => {
  // vozidlo hledí k +z, místo 6 m před ním už patří do druhé dlaždice; třetí auto je daleko
  const tiles = [{ key: '0_0', data: { cars: new Float32Array([2, 498, 0]) } }, { key: '0_1', data: { cars: new Float32Array([2, 504, 0, 2, 800, 0]) } }];
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 2, 500);
  const world = { onTileLoaded: [], onTileUnloaded: [], onParkingChanged: [], forEachTile: (f: (t: unknown) => void) => tiles.forEach(f), tilesNear: () => tiles };
  const ctx = { scene: new THREE.Scene(), camera, world, terrain: { heightAt: () => 0, isPortalCut: () => false }, collision: { standAt: () => 0, addSegs() {}, removeTile() {}, newCrowns: new Set<string>() } };
  const fleet = { version: 0, vehicles: [] as { pos: { x: number; z: number }; slot?: string }[] };
  const p = new StreetParking(ctx as never, fleet);
  const taken = () => p.slotsNear(0, 500, 400).map(s => s.z).sort((a, b) => a - b);
  p.update(true);
  expect(taken()).toEqual([498, 504, 800]);
  fleet.vehicles.push({ pos: { x: 2, z: 498 }, slot: slotKey(2, 498) }); fleet.version++;
  p.update(true);
  expect(taken()).toEqual([800]);
  fleet.vehicles.pop(); fleet.version++;
  p.update(true);
  expect(taken()).toEqual([498, 504, 800]);
});
