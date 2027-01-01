import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Sky } from '../../src/world/Environment';

it('stíny schované Autem nežádají three.js o novou stínovou mapu', () => {
  const sky = new Sky(new THREE.Scene()), at = new THREE.Vector3();
  const update = () => sky.update(0.5, at, at, { elevation: 0.7, azimuth: 3 });
  const { shadow } = sky.sun;
  update();
  expect(shadow.autoUpdate).toBe(true);
  // Auto: mapa uvolněná, síla 0; three.js ji bez autoUpdate ani needsUpdate nezaloží
  shadow.needsUpdate = true;
  sky.shadowsHidden = true;
  expect([shadow.autoUpdate, shadow.needsUpdate]).toEqual([false, false]);
  update();
  expect([shadow.autoUpdate, shadow.intensity, shadow.map]).toEqual([false, 0, null]);
  expect(sky.sun.castShadow).toBe(true);
  sky.shadowsHidden = false;
  update();
  expect(shadow.autoUpdate).toBe(true);
});
