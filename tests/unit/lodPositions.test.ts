import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { WorldManifest } from '../../src/data/types';
import { Buildings, packLodPositions } from '../../src/world/Buildings';
import { decodeLod, unpackWorld } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildLodQuadrants, simplifyLodList, LOD_MIN_AREA } from '../../src/world/buildingGeometry';

// Stejný výpočet jako v shaderu bloků (makeLodMaterial).
function decode(a: THREE.BufferAttribute, i: number): number[] {
  const code = a.getW(i) + 32768, cx = Math.floor(code / 256);
  return [(cx - 128) * 256 + a.getX(i) / 32, a.getY(i) / 32, (code - cx * 256 - 128) * 256 + a.getZ(i) / 32];
}

const geometry = (p: number[]) => new THREE.BufferGeometry()
  .setAttribute('position', new THREE.BufferAttribute(Float32Array.from(p), 3));

it('uloží pozice po 1/32 m a týž bod vyjde v sousedních dlaždicích shodně', () => {
  const point = [-4500.0043, 187.3391, 6999.9962];
  // každá dlaždice má jiné sousedy, a tedy jiný střed
  const read = [[-4800, 6800], [-4200, 7300]].map(([x, z]) => {
    const a = packLodPositions(geometry([...point, x, 150, z])).getAttribute('position') as THREE.BufferAttribute;
    expect(a.array.byteLength).toBe(16);
    return decode(a, 0);
  });
  expect(read[0]).toEqual(read[1]);
  read[0].forEach((v, k) => expect(Math.abs(v - point[k])).toBeLessThanOrEqual(1 / 64 + 1e-3));
});

it('dávka sdílí aTile s pozicí a obaly má v metrech', () => {
  const b = new Buildings({ tileSize: 500 } as WorldManifest);
  const g = buildLodGeometry([{ b: { id: 1, h: 12, p: Float32Array.of(-990, 510, -980, 510, -980, 518, -990, 518) }, base: 100, tx: -2, tz: 1 }])!;
  const size = { vertices: g.position.length / 3, indices: g.index.length };
  b.initLod(1, [size, size, size]);
  b.addLodTile(-2, 1, g, [g, g]);
  for (const mesh of b.lodGroup.children as THREE.BatchedMesh[]) {
    expect(mesh.geometry.getAttribute('aTile')).toBe(mesh.geometry.getAttribute('position'));
    expect(mesh.geometry.getAttribute('aNormal')).toBe(mesh.geometry.getAttribute('normal'));
    const box = mesh.getBoundingBoxAt(0, new THREE.Box3())!, sphere = mesh.getBoundingSphereAt(0, new THREE.Sphere())!;
    expect([box.min.x, box.max.z]).toEqual([-990, 518]);
    expect(sphere.center.x).toBeCloseTo(-985, 1);
    const a = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < g.position.length / 3; i++) {
      decode(a, i).forEach((v, k) => expect(v).toBeCloseTo(g.position[i * 3 + k], 1));
    }
  }
});

it('do rozsahu Int16 se vejdou všechny bloky z vydaných dat', async () => {
  const file = readFileSync('public/data/world/lod.bin');
  const lod = decodeLod(await unpackWorld(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)));
  for (const lt of lod.tiles) {
    const list = lt.buildings.map(b => ({ b, base: 0, tx: lt.tx, tz: lt.tz }));
    // stejné tři úrovně jako worker světa (loadFar)
    const blocks = [buildLodGeometry(list, undefined, true), ...[2, 3].flatMap(l => buildLodQuadrants(
      simplifyLodList(list, LOD_MIN_AREA[l], l === 2), (lt.tx + 0.5) * 500, (lt.tz + 0.5) * 500))];
    for (const g of blocks) if (g) expect(() => packLodPositions(geometry([...g.position]))).not.toThrow();
  }
}, 60000);
