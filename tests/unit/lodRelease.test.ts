import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { WorldManifest } from '../../src/data/types';
import { isReleased } from '../../src/render/releaseBatch';
import { Buildings } from '../../src/world/Buildings';
import { buildLodGeometry } from '../../src/world/buildingGeometry';

const house = (tx: number) => buildLodGeometry([{ b: { id: 1, h: 12, p: Float32Array.of(tx * 500 + 10, 10, tx * 500 + 20, 10, tx * 500 + 20, 18, tx * 500 + 10, 18) }, base: 100, tx, tz: 0 }])!;

it('po poslední dlaždici uvolní po nahrání vrcholy LOD2 a LOD3, LOD1 a barvy nechá', () => {
  for (const releaseIndex of [true, false]) {
    const b = new Buildings({ tileSize: 500 } as WorldManifest);
    b.releaseLodIndex = releaseIndex;
    const size = { vertices: 200, indices: 300 };
    b.initLod(2, [size, size, size]);
    const batches = b.lodGroup.children as THREE.BatchedMesh[];
    const attribute = (i: number, name: string) => name === 'index' ? batches[i].geometry.index! : batches[i].geometry.getAttribute(name) as THREE.BufferAttribute;
    const upload = () => batches.forEach((_, i) => ['position', 'normal', 'color', 'index'].forEach((n) => attribute(i, n).onUploadCallback()));
    b.addLodTile(0, 0, house(0), [house(0), house(0)]);
    upload();
    expect(isReleased(attribute(1, 'position')), 'dokud chybí dlaždice').toBe(false);
    b.addLodTile(1, 0, house(1), [house(1), house(1)]);
    expect(isReleased(attribute(1, 'position')), 'dokud se nenahraje').toBe(false);
    expect(attribute(2, 'normal').updateRanges.length).toBeGreaterThan(0);
    upload();
    for (const i of [1, 2]) {
      expect(isReleased(attribute(i, 'position'))).toBe(true);
      expect(isReleased(attribute(i, 'normal'))).toBe(true);
      expect(isReleased(attribute(i, 'index'))).toBe(releaseIndex);
      expect(isReleased(attribute(i, 'color'))).toBe(false);
      expect(attribute(i, 'index').array.BYTES_PER_ELEMENT).toBeGreaterThan(0);
    }
    expect(isReleased(attribute(0, 'position'))).toBe(false);
    b.updateLod(new THREE.Vector3(2000, 50, 0));
  }
});

it('první plné nahrání LOD1 odstraní staré rozsahy, další dlaždice má vlastní', () => {
  const b = new Buildings({ tileSize: 500 } as WorldManifest);
  b.initLod(2, [{ vertices: 200, indices: 300 }]);
  b.addLodTile(0, 0, house(0));
  const g = (b.lodGroup.children[0] as THREE.BatchedMesh).geometry;
  const attrs = [g.attributes.position, g.attributes.normal, g.attributes.color, g.index!] as THREE.BufferAttribute[];
  for (const a of attrs) {
    expect(a.updateRanges.length).toBeGreaterThan(0);
    a.onUploadCallback();
    expect(a.updateRanges).toHaveLength(0);
  }
  b.addLodTile(1, 0, house(1));
  for (const a of attrs) expect(a.updateRanges.every(r => r.start > 0) && a.updateRanges.length > 0).toBe(true);
});
