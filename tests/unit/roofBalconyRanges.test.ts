import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { WorldManifest } from '../../src/data/types';
import { Buildings } from '../../src/world/Buildings';
import { buildTileQuadrants, markFreeEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { FLAT_COVER } from '../../src/world/flatRoofs';

it('plochá střecha a blízké balkony v jednom kvadrantu mají nezávislé rozsahy i atributy', () => {
  const panel = (id: number, x: number, h: number): PlacedBuilding => ({
    rec: { id, p: Float32Array.of(x, 0, x + 42, 0, x + 42, 12, x, 12), h, t: 'apartments', roof: 'flat' },
    base: 0, top: h,
  });
  const panels = [panel(1, 2500, 20), panel(2, 2600, 25)];
  markFreeEdges(panels);
  const quads = buildTileQuadrants(panels, () => false, 2750, 250);
  const g = quads[0]!;
  const detailStart = g.detail!.start, ranges = g.near!;
  expect(g.flat?.some((box) => box.y > 25)).toBe(true);
  expect(g.capLevels).toEqual([{ y: 25, end: 6 }, { y: 20, end: 12 }]);
  expect(detailStart).toBeGreaterThan(12);
  expect(ranges[0].start).toBe(detailStart);
  expect(ranges.at(-1)!.start + ranges.at(-1)!.count).toBe(g.index.length);
  const facZ = (v: number) => g.extra[v * 4 + 2];
  expect([...g.index.slice(0, 12)].every((v) => facZ(v) === FLAT_COVER.membrane)).toBe(true);
  expect([...g.index.slice(detailStart)].every((v) => facZ(v) === 0)).toBe(true);
  const base = g.index.slice(0, detailStart);
  const nearSecond = ranges.filter((r) => r.x > 2600).flatMap((r) => [...g.index.slice(r.start, r.start + r.count)]);
  expect(nearSecond.length).toBeGreaterThan(0);

  const buildings = new Buildings({ tileSize: 500 } as WorldManifest);
  buildings.addTile('5:0', 5, 0, [], quads);
  const mesh = buildings.group.getObjectByName('btile:5:0:0') as THREE.Mesh;
  const { geometry, material } = mesh;
  const camera = new THREE.PerspectiveCamera(), shadowCamera = new THREE.OrthographicCamera();
  const scene = new THREE.Scene(), group = new THREE.Group(), unusedRenderer = {} as THREE.WebGLRenderer;
  const drawRange = geometry.drawRange;
  const end = detailStart + nearSecond.length;

  // Oko mezi střechami: skryje vyšší střechu a vybere jen balkony druhého domu.
  camera.position.set(2621, 22, -4);
  camera.updateMatrixWorld();
  buildings.updateLod(camera.position);
  expect(g.index.slice(0, detailStart)).toEqual(base);
  expect([...g.index.slice(detailStart, end)]).toEqual(nearSecond);
  mesh.onBeforeShadow(unusedRenderer, scene, camera, shadowCamera, geometry, material as THREE.Material, group);
  expect(drawRange).toEqual({ start: 0, count: detailStart });
  mesh.onAfterShadow(unusedRenderer, scene, camera, shadowCamera, geometry, material as THREE.Material, group);
  expect(drawRange).toEqual({ start: 0, count: end });
  const depth = new THREE.MeshDepthMaterial({ side: THREE.BackSide });
  for (const [height, skip] of [[100, 12], [-100, 0]]) {
    shadowCamera.position.set(2600, height, 10);
    shadowCamera.lookAt(2600, 0, 0);
    shadowCamera.updateMatrixWorld();
    mesh.onBeforeShadow(unusedRenderer, scene, camera, shadowCamera, geometry, depth, group);
    expect(drawRange).toEqual({ start: skip, count: detailStart - skip });
    mesh.onAfterShadow(unusedRenderer, scene, camera, shadowCamera, geometry, depth, group);
    expect(drawRange).toEqual({ start: 0, count: end });
  }
  mesh.onBeforeRender(unusedRenderer, scene, camera, geometry, material as THREE.Material, group);
  expect(drawRange).toEqual({ start: 6, count: end - 6 });
  mesh.onAfterRender(unusedRenderer, scene, camera, geometry, material as THREE.Material, group);
  expect(drawRange).toEqual({ start: 0, count: end });
});
