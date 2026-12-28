import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { packLodPositions } from '../../src/world/Buildings';
import { defineLodReaders } from '../dev/lib/ipr-lod-block.mjs';

afterEach(() => vi.unstubAllGlobals());

it('sondy přečtou pozice bloku LOD v metrech a floaty dlaždic nechají být', () => {
  const metres = [-2174.53125, 112.3, 158.3, -2100.2, 57.6, 201.45, -2050.9, 4.02, 260];
  const floats = new THREE.BufferAttribute(new Float32Array(metres), 3);
  const block = packLodPositions(new THREE.BufferGeometry().setAttribute('position', floats.clone())).getAttribute('position');
  vi.stubGlobal('window', {});
  defineLodReaders();
  expect(window.iprLodView(floats)).toBe(floats);
  expect(window.iprLodSlice(floats, 1, 2)).toEqual(new Float32Array(metres.slice(3)));
  const view = window.iprLodView(block), slice = window.iprLodSlice(block, 0, 3);
  metres.forEach((value, i) => {
    expect(Math.abs(slice[i] - value)).toBeLessThanOrEqual(1 / 64 + 1e-3);
  });
  const point = new THREE.Vector3().fromBufferAttribute(view, 2);
  expect(point.toArray()).toEqual([...slice.subarray(6)]);
});
