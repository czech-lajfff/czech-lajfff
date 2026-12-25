import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  facadeBayCenters,
  ST_URSULA_BODY_DEPTH,
  ST_URSULA_EAVE_HEIGHT,
  ST_URSULA_GABLE_HEIGHT,
  ST_URSULA_HEIGHT,
  ST_URSULA_WIDTH,
} from '../../src/world/stUrsulaLayout';
import { stUrsula } from '../../src/world/stUrsula';
import { TowerKit } from '../../src/world/towerModels';

describe('fasáda kostela sv. Voršily', () => {
  it('rozmisťuje okenní osy rovnoměrně a souměrně kolem středu průčelí', () => {
    const bays = facadeBayCenters(34, 6);
    expect(bays).toHaveLength(6);
    expect(bays[0]).toBeCloseTo(-bays[5], 10);
    expect(bays[1]).toBeCloseTo(-bays[4], 10);
    expect(bays[2]).toBeCloseTo(-bays[3], 10);
    for (let i = 1; i < bays.length; i++) expect(bays[i] - bays[i - 1]).toBeCloseTo(34 / 6, 12);
    expect(facadeBayCenters(10, 2, 1)).toEqual([-2, 2]);
  });

  it('odmítá neproveditelný počet polí a záporné okraje', () => {
    expect(() => facadeBayCenters(0, 2)).toThrow(RangeError);
    expect(() => facadeBayCenters(10, 0)).toThrow(RangeError);
    expect(() => facadeBayCenters(10, 2, 5)).toThrow(RangeError);
    expect(() => facadeBayCenters(10, 2, -1)).toThrow(RangeError);
  });

  it('zachová hmotu kostela, štít a střechy ve třech LOD', () => {
    const levels = [0, 1, 2].map((lod) => {
      const kit = new TowerKit();
      kit.lod = lod;
      stUrsula(kit);
      kit.group.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(kit.group);
      const triangles = kit.group.children.reduce((sum, child) => {
        const mesh = child as THREE.Mesh;
        return sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
      }, 0);
      const roofs = kit.group.children.filter((child) => child.userData.stUrsulaRoof);
      const gables = kit.group.children.filter((child) => child.userData.gableSilhouette);
      return { bounds, triangles, walls: kit.walls, roofs, gables, group: kit.group };
    });
    expect(levels[0].triangles).toBeLessThanOrEqual(4946);
    expect(levels[1].triangles).toBeLessThanOrEqual(1474);
    expect(levels[1].triangles).toBeLessThan(levels[0].triangles);
    expect(levels[2].triangles).toBeLessThan(levels[1].triangles);
    expect(levels[2].triangles).toBeLessThanOrEqual(172);
    expect(levels.map((level) => level.roofs.length)).toEqual([1, 1, 1]);
    expect(levels.map((level) => level.gables.length)).toEqual([1, 1, 1]);
    for (const [lod, level] of levels.entries()) {
      expect(level.bounds.max.y, `LOD ${lod} vrchol`).toBeLessThanOrEqual(ST_URSULA_GABLE_HEIGHT);
      expect(level.bounds.min.y, `LOD ${lod} základ`).toBeLessThan(0);
      const wallXs = Array.from({ length: level.walls[0].p.length / 2 }, (_, i) => level.walls[0].p[i * 2]);
      expect(Math.max(...wallXs) - Math.min(...wallXs), `LOD ${lod} šířka půdorysu`).toBeCloseTo(ST_URSULA_WIDTH, 0);
      expect(level.walls).toHaveLength(1);
      expect(level.walls[0].top).toBeCloseTo(ST_URSULA_EAVE_HEIGHT, 1);
      const bodyZ = Array.from({ length: level.walls[0].p.length / 2 }, (_, i) => level.walls[0].p[i * 2 + 1]);
      expect(Math.max(...bodyZ) - Math.min(...bodyZ)).toBeCloseTo(ST_URSULA_BODY_DEPTH, 0);
    }
    expect(levels[0].bounds.max.y).toBeCloseTo(levels[2].bounds.max.y, 0);
    expect(levels[0].bounds.max.y).toBeGreaterThan(ST_URSULA_HEIGHT);
  });

  it('má jen dvě podlaží oken a každý fasádní prvek zůstává u líce stěny', () => {
    const kit = new TowerKit();
    stUrsula(kit);
    kit.group.updateMatrixWorld(true);
    const windows = kit.group.children.filter((mesh) => mesh.userData.windowFloor !== undefined);
    expect(new Set(windows.map((mesh) => mesh.userData.windowFloor))).toEqual(new Set([0, 1]));
    expect(windows.some((mesh) => mesh.userData.windowFloor === 2)).toBe(false);
    const eastFrontWindows = kit.group.children.filter((mesh) =>
      mesh.userData.windowZone === 'front' && Number(mesh.userData.windowAxis) > 9.7);
    expect(new Set(eastFrontWindows.map((mesh) => mesh.userData.windowAxis))).toEqual(new Set([14.55]));
    expect(new Set(eastFrontWindows.filter((mesh) => mesh.userData.windowFloor !== undefined)
      .map((mesh) => mesh.userData.windowFloor))).toEqual(new Set([0, 1]));

    const facade = kit.group.children.filter((mesh) => mesh.userData.facadePlane) as THREE.Mesh[];
    expect(facade.length).toBeGreaterThan(100);
    for (const mesh of facade) {
      const { x, z, nx, nz } = mesh.userData.facadePlane as { x: number; z: number; nx: number; nz: number };
      mesh.geometry.computeBoundingBox();
      const bounds = mesh.geometry.boundingBox!;
      const offsets: number[] = [];
      for (const px of [bounds.min.x, bounds.max.x]) for (const py of [bounds.min.y, bounds.max.y]) {
        for (const pz of [bounds.min.z, bounds.max.z]) {
          const point = mesh.localToWorld(new THREE.Vector3(px, py, pz));
          kit.group.worldToLocal(point);
          offsets.push((point.x - x) * nx + (point.z - z) * nz);
        }
      }
      expect(Math.min(...offsets), `${mesh.geometry.type} ${JSON.stringify(mesh.userData.facadePlane)} ${mesh.position.toArray()}`).toBeGreaterThanOrEqual(-0.1001);
      expect(Math.max(...offsets), mesh.geometry.type).toBeLessThanOrEqual(0.9001);
    }
  });
});
