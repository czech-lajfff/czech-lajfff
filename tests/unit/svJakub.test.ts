import { readFileSync } from 'node:fs';
import { Box3, Group, Mesh, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { LandmarkBatches } from '../../src/world/Landmarks';
import { LOD_BAND, LOD_DIST } from '../../src/world/viewLod';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { svJakub } from '../../src/world/svJakub';
import { TowerKit } from '../../src/world/towerModels';

const read = (file: string) => readFileSync(new URL(`../../public/data/world/${file}`, import.meta.url));
const site = TOWERS.find((t) => t.key === 'svJakub')!;
const c = Math.cos(site.a), s = Math.sin(site.a);
const frame = (x: number, z: number) => [site.c[0] + x * c - z * s, site.c[1] + x * s + z * c];
const churchIds = [28517340, 462196625, 462196626, 462196627, 462196628, 462196629, 462196630];
const town = decodeTile(read('t_0_-1.bin'));
function model(lod = 0) {
  const k = new TowerKit();
  k.lod = lod;
  svJakub(k);
  k.group.updateMatrixWorld(true);
  return k;
}

describe('bazilika sv. Jakuba Většího', () => {
  it('nahrazuje pouze své části v dlaždici i v LOD datech, nikoli konvent či dům naproti', () => {
    expect(site.ids).toEqual(churchIds);
    const church = town.buildings.filter(b => b.name === site.name);
    expect(church.map(b => b.id)).toEqual(churchIds);
    expect(church.every(isHiddenBuilding)).toBe(true);
    for (const id of [2318347, 173673095, 141887039]) {
      const neighbour = town.buildings.find(b => b.id === id);
      expect(neighbour).toBeDefined();
      expect(isHiddenBuilding(neighbour!)).toBe(false);
    }
    const lod = decodeLod(read('lod.bin')).tiles.flatMap(t => t.buildings).filter(b => churchIds.includes(b.id));
    expect(lod.some(b => b.id === 462196626)).toBe(true);
    expect(lod.every(isHiddenBuilding)).toBe(true);
    // Západní báň má v herním OSM 47 m, severní 41 m (souřadnice v pořadí od západu).
    const west = church.find(b => b.id === 462196627)!;
    const north = church.find(b => b.id === 462196629)!;
    expect([west.h, north.h]).toEqual([47, 41]);
    expect(west.p[0]).toBeLessThan(north.p[0]);
    expect(west.p[1]).toBeGreaterThan(north.p[1]);
    expect(isHiddenBuilding({ id: 28517340, p: [0, 0, 2, 0, 2, 2], h: 15 })).toBe(false);
  });

  it('rámec drží západní fasádu, osu a obrys odsazeného závěru', () => {
    expect(frame(-37.08, 5.31)[0]).toBeCloseTo(236.1, 0);
    expect(frame(-37.08, 5.31)[1]).toBeCloseTo(-84.1, 0);
    expect(frame(38.98, 0.1)[0]).toBeCloseTo(311.3, 0);
    const box = new Box3().setFromObject(model().group);
    expect(box.min.x).toBeGreaterThan(-39);
    expect(box.max.x).toBeCloseTo(39, 0);
    expect(box.max.x - box.min.x).toBeLessThan(78);
    const { walls } = model();
    // Líc neukrajuje z průchozího pruhu ulic ani ze severního zářezu mezi lodí a chórem.
    for (const { p } of walls) {
      for (let i = 0; i < p.length; i += 2) expect(p[i]).toBeGreaterThanOrEqual(-38.24);
    }
  });

  it('výšky střech a obou bání zůstávají ve všech LOD; detail má méně než 3 000 trojúhelníků', () => {
    const count: number[] = [];
    for (let lod = 0; lod < 3; lod++) {
      const { group } = model(lod);
      const box = new Box3().setFromObject(group);
      expect(box.max.y).toBeCloseTo(60.5);
      for (const [x, z, top] of [[-13, -0.66, 31.5], [5.78, -10.24, 60.5], [-33.96, 9.09, 50.5], [30.5, -1.85, 31.5]]) {
        const ray = new Raycaster(new Vector3(x, 75, z), new Vector3(0, -1, 0));
        expect(ray.intersectObject(group, true)[0]?.point.y).toBeCloseTo(top, 0);
      }
      let n = 0;
      group.traverse(o => {
        if (o instanceof Mesh) n += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
      });
      count.push(n);
    }
    console.log('Sv. Jakub LOD0 / LOD1 / LOD2:', count.join(' / '));
    expect(count[0]).toBeLessThanOrEqual(3000);
    expect(count[1]).toBeLessThan(count[0] * 0.7);
    expect(count[2]).toBeLessThan(count[1]);
  });

  it.each([false, true])('v dávce je jen jedna úroveň, i uvnitř pásma prolnutí (náhrada: %s)', compact => {
    const b = new LandmarkBatches(new Group(), compact);
    const e = b.add(model().group, [model(1).group, model(2).group]);
    e.discreteLod = site.discreteLod;
    expect(e.slots).toHaveLength(1);
    expect(e.parts.size).toBe(0);
    const instances = e.slots[0].inst;
    const mesh = instances[0]!.batch.mesh;
    expect(!!mesh.userData.fallbackCompact).toBe(compact);
    expect(instances.map(li => li!.id)).toEqual([0, 1, 2]);
    for (const [level, end] of LOD_DIST.landmarks.entries()) {
      for (const [delta, wanted] of [[-LOD_BAND.landmarks / 2, level], [1, level + 1]]) {
        const cam = e.center.clone().add(new Vector3(end + e.radius + delta, 0, 0));
        b.updateLod(cam, 1);
        b.updateDoors(cam);
        expect(e.level).toBe(wanted);
        expect(instances.map(li => mesh.getVisibleAt(li!.id))).toEqual(instances.map((_, i) => i === wanted));
      }
    }
  });
});
