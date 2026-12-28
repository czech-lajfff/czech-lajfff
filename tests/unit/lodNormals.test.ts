import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { packLodNormals } from '../../src/world/Buildings';

// stěna, svislá stěna s kótou okapu (64 + 187,3) a střecha s převýšením 7,4 m v délce normály
const NORMALS = [1, 0, 0, 0.6, 251.3, -0.8, 6.84, -9.12, 0];
const geometry = () => new THREE.BufferGeometry()
  .setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(NORMALS), 3));

afterEach(() => vi.unstubAllGlobals());

// Node 18 nemá Float16Array, tam normály zůstávají ve Float32 (druhý test).
it.skipIf(typeof (globalThis as { Float16Array?: unknown }).Float16Array !== 'function')('zabalí normály bloků do 8 B na vrchol a zachová kóty v délce i ve složce', () => {
  const normal = packLodNormals(geometry()).getAttribute('normal') as THREE.BufferAttribute;
  expect([normal.itemSize, normal.array.byteLength, normal.array.constructor.name]).toEqual([4, 24, 'Float16Array']);
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) {
    const want = NORMALS[i * 3 + k], got = [normal.getX(i), normal.getY(i), normal.getZ(i)][k];
    expect(Math.abs(got - want)).toBeLessThanOrEqual(Math.abs(want) / 2048);
  }
  expect(Math.hypot(normal.getX(2), normal.getY(2), normal.getZ(2))).toBeCloseTo(11.4, 2);
});

it('bez Float16Array nechá normály ve Float32', () => {
  vi.stubGlobal('Float16Array', undefined);
  const normal = packLodNormals(geometry()).getAttribute('normal') as THREE.BufferAttribute;
  expect([normal.itemSize, normal.array.constructor.name]).toEqual([3, 'Float32Array']);
});
