// Dávky vzdálené zástavby okolí po nahrání na kartu neuchovávají kopii vrcholů (render/releaseBatch.ts).
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TerrainData } from '../../src/data/types';
import { installBatchCulling } from '../../src/core/batchCulling';
import { isReleased } from '../../src/render/releaseBatch';
import { RegionBuildings } from '../../src/world/RegionBuildings';
import type { RBWorkerMsg } from '../../src/world/regionBuildingsWorker';

class FakeWorker {
  static last: FakeWorker;
  onmessage!: (event: MessageEvent<RBWorkerMsg>) => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { FakeWorker.last = this; }
}

/** jedna dlaždice s LOD1 i LOD2 z krychle */
function ready(): RBWorkerMsg {
  const box = new THREE.BoxGeometry(10, 10, 10), p = box.getAttribute('position').array as Float32Array, idx = box.index!.array;
  const vn = p.length / 3, n = idx.length;
  const position = new Float32Array(p.length * 2), color = new Uint8Array(vn * 6).fill(200), index = new Uint32Array(n * 2);
  position.set(p); position.set(p, p.length); index.set(idx); index.set(idx, n);
  return { t: 'ready', tiles: [{ tx: 0, tz: 0, count: 1, top: 5 }], tile: 1000, x0: 0, z0: 0, buildings: 1, ms: 1,
    far: { position, color, index, ranges: ([1, 2] as const).map((lod, k) => ({ tile: 0, lod, v: k * vn, vn, i: k * n, n, sphere: [0, 0, 0, 9] as [number, number, number, number] })) } };
}

const attributes = (m: THREE.BatchedMesh) => [...Object.values(m.geometry.attributes), m.geometry.index!] as THREE.BufferAttribute[];

function build() {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('location', { href: 'https://example.test/' });
  const buildings = new RegionBuildings(new THREE.MeshBasicMaterial(), new THREE.MeshStandardMaterial());
  buildings.load('/region/buildings.bin', {} as TerrainData, {} as TerrainData);
  FakeWorker.last.onmessage({ data: ready() } as MessageEvent<RBWorkerMsg>);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(500, 2000, 500);
  camera.lookAt(500, 0, 500);
  for (let i = 0; i < 5 && buildings.state !== 'ready'; i++) buildings.update(camera, 30000);
  return { buildings, camera, batch: buildings.group.children[0] as THREE.BatchedMesh };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('kopie dávek okolí', () => {
  it('zůstane, dokud dávka není na kartě (nebyla ještě vidět)', () => {
    const { buildings, batch } = build();
    expect(buildings.state).toBe('ready');
    expect(attributes(batch).some(isReleased)).toBe(false);
    expect(batch.geometry.getAttribute('position').array.length).toBeGreaterThan(0);
    buildings.dispose();
  });

  it('po nahrání se uvolní a obaly, výběr podle záběru i úklid fungují dál', () => {
    installBatchCulling();
    const { buildings, camera, batch } = build();
    for (const a of attributes(batch)) a.onUploadCallback();
    expect(attributes(batch).every(isReleased)).toBe(true);
    camera.updateMatrixWorld();
    batch.boundingSphere = null;
    expect(() => batch.computeBoundingSphere()).not.toThrow();
    buildings.update(camera, 30000);
    const culling = batch as unknown as { _updateDrawParameters(c: THREE.Camera, g: THREE.BufferGeometry, m: THREE.Material): void; _multiDrawCount: number };
    expect(() => culling._updateDrawParameters(camera, batch.geometry, batch.material as THREE.Material)).not.toThrow();
    expect(culling._multiDrawCount).toBeGreaterThan(0);
    expect(() => buildings.dispose()).not.toThrow();
  });
});
