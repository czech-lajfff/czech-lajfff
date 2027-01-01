import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Group, type Mesh, type Object3D } from 'three';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { Collision, Seg } from '../../src/world/Collision';
import type { LandmarkBatches } from '../../src/world/Landmarks';
import { sampleHeight } from '../../src/world/heightfield';
import { placeJosefovCemetery } from '../../src/world/josefovCemetery';
import { cemeteryLayout, cemeteryStones } from '../../src/world/josefovCemeteryLayout';

const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const layout = cemeteryLayout(decodeTile(readFileSync('public/data/world/' + tileFile(-1, -1))))!;

function setup() {
  const parent = new Group();
  const walls: Object3D[] = [];
  const colliders: Seg[] = [];
  const collision = {
    groundAt: (x: number, z: number) => ({ y: sampleHeight(terrain, x, z) }),
    addSegs: (_key: string, segs: Seg[]) => colliders.push(...segs),
  } as unknown as Collision;
  const batches = {
    add: (detail: Group, lods: Group[]) => { walls.push(detail, ...lods); return {}; },
    setVisible: () => undefined,
  } as unknown as LandmarkBatches;
  return { parent, walls, colliders, build: () => placeJosefovCemetery(parent, batches, collision, layout) };
}

function geometryHash(roots: Object3D[]) {
  const digest = createHash('sha256');
  for (const root of roots) root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    for (const attribute of [mesh.geometry.attributes.position, mesh.geometry.attributes.normal, mesh.geometry.attributes.color, mesh.geometry.index]) {
      if (!attribute) continue;
      const { buffer, byteOffset, byteLength } = attribute.array;
      digest.update(Buffer.from(buffer, byteOffset, byteLength));
    }
  });
  return digest.digest('hex');
}

it('zachová pořadí kamenů, vrcholy a všechny kolize vydaného hřbitova', () => {
  const { parent, walls, colliders, build } = setup();
  const stones = cemeteryStones(layout);
  expect(stones).toHaveLength(5097);
  expect(createHash('sha256').update(JSON.stringify(stones)).digest('hex')).toBe('320572d67921f39aebaa656fb7883c901d5b70f551dfe15aa8c8e47058c2e04e');
  build();
  expect(walls).toHaveLength(3);
  expect(parent.children[0].children).toHaveLength(32);
  // Původní synchronní stavba 625d0a3c1f na stejné vydané dlaždici a terénu.
  expect(geometryHash([...walls, parent])).toBe('53d507fcdb93b7a6e1485bcf4d5ef4a29af602b2691c234f7715ddc74d7af026');
  expect(createHash('sha256').update(JSON.stringify(colliders)).digest('hex')).toBe('7049ca29621ecfbbb4b689fc95989d205c3a063c60e83e990089eaea516c7893');
});
