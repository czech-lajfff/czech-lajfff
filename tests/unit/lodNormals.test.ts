import * as THREE from 'three';
import { expect, it } from 'vitest';
import { LOD_EAVE_FLOOR, LOD_EAVE_STEP, LOD_RISE_STEP, packLodNormals } from '../../src/world/Buildings';

// stěna, svislá stěna s kótou okapu (64 + 187,3) a střecha s převýšením 7,4 m v délce normály
const NORMALS = [1, 0, 0, 0.6, 251.3, -0.8, 6.84, -9.12, 0];
const geometry = () => new THREE.BufferGeometry()
  .setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(NORMALS), 3));

/** stejné čtení jako ve shaderu bloků (makeLodMaterial) */
function unpack(a: THREE.BufferAttribute, i: number) {
  const w = a.array[4 * i + 3], y = a.array[4 * i + 1];
  const eave = w < 0 ? ((y + 127) * 127 - w - 1) * LOD_EAVE_STEP + LOD_EAVE_FLOOR : undefined;
  const v = new THREE.Vector3(a.getX(i), w < 0 ? 0 : a.getY(i), a.getZ(i)).normalize();
  return { v, eave, rise: w > 0 ? (w - 1) * LOD_RISE_STEP : undefined };
}

it('zabalí normály bloků do 4 B na vrchol a zachová kóty okapu a převýšení', () => {
  const geo = packLodNormals(geometry()), normal = geo.getAttribute('normal') as THREE.BufferAttribute;
  expect([normal.itemSize, normal.array.byteLength, normal.array.constructor.name, normal.normalized]).toEqual([4, 12, 'Int8Array', true]);
  expect(geo.getAttribute('aNormal')).toBe(normal);
  const [wall, band, roof] = [0, 1, 2].map((i) => unpack(normal, i));
  expect(wall).toMatchObject({ eave: undefined, rise: undefined });
  expect(wall.v.angleTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(0.01);
  expect(Math.abs(band.eave! - 187.3)).toBeLessThanOrEqual(LOD_EAVE_STEP);
  expect(band.v.angleTo(new THREE.Vector3(0.6, 0, -0.8))).toBeLessThan(0.01);
  expect(Math.abs(roof.rise! - 7.4)).toBeLessThanOrEqual(LOD_RISE_STEP / 2 + 1e-6);
  expect(roof.v.angleTo(new THREE.Vector3(0.6, 0.8, 0))).toBeLessThan(0.01);
});

it('kóta okapu pod hladinou u jezu (Troja, Štvanice) zůstane záporná', () => {
  const geo = new THREE.BufferGeometry().setAttribute('normal', new THREE.BufferAttribute(Float32Array.of(0, 64 - 6.3, 1), 3));
  const normal = packLodNormals(geo).getAttribute('normal') as THREE.BufferAttribute;
  expect(Math.abs(unpack(normal, 0).eave! + 6.3)).toBeLessThanOrEqual(LOD_EAVE_STEP);
});
