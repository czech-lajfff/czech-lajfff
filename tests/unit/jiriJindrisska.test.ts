import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { decodeLod, decodeTile, tileFile, tileOf } from '../../src/data/worldCodec.mjs';
import type { BuildingRec } from '../../src/data/types';
import { Box3, Mesh, MeshBasicMaterial, DoubleSide, FrontSide, Raycaster, Sphere, Vector3 } from 'three';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { toLocal } from '../../src/geo/proj';
import { LOD_DIST, lodLevelHyst } from '../../src/world/viewLod';
import { FRONT, TOWER, TOWERS_AT, TURRET } from '../../src/world/stGeorgePlan';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';

const { tiles } = decodeLod(readFileSync(new URL('../../public/data/world/lod.bin', import.meta.url)));

describe('bazilika svatého Jiří a Jindřišská věž', () => {
  it('z Malostranského náměstí už stačí silueta baziliky', () => {
    const site = TOWERS.find((t) => t.key === 'stGeorge')!;
    const k = new TowerKit();
    TOWER_MODELS.stGeorge(k);
    const sphere = new Box3().setFromObject(k.group).getBoundingSphere(new Sphere());
    k.group.rotation.y = -site.a;
    k.group.position.set(site.c[0], 0, site.c[1]);
    k.group.localToWorld(sphere.center);
    const [x, z] = toLocal(50.08830, 14.40430);
    // Nejbližší bod šestimetrové orbity z budget.mjs; výškový rozdíl může vzdálenost jen zvětšit.
    const d = Math.hypot(x - sphere.center.x, z - sphere.center.z) - 6 - sphere.radius;
    expect(lodLevelHyst(d, LOD_DIST.landmarks, site.detailScale ?? 1, 0)).toBe(2);
  });

  for (const [key, height] of [
    ['stGeorge', 40.4],
    ['jindrisskaTower', 65.7],
  ] as const) {
    it(key + ': rozměry, kolize a klesající složitost', () => {
      let previous = Infinity;
      for (const lod of [0, 1, 2]) {
        const k = new TowerKit();
        k.lod = lod;
        TOWER_MODELS[key](k);
        expect(new Box3().setFromObject(k.group).max.y).toBeCloseTo(height, 2);
        const count = k.group.children.reduce((sum, obj) => {
          const g = (obj as Mesh).geometry;
          return sum + (g.index?.count ?? g.attributes.position.count) / 3;
        }, 0);
        expect(count).toBeLessThan(previous);
        expect(count).toBeLessThan([5500, 2500, 1100][lod]);
        previous = count;
        if (lod === 2) {
          const site = TOWERS.find((t) => t.key === key)!;
          const replaced = tiles.flatMap(({ tx, tz, buildings }) => buildings
            .filter((b) => site.ids.includes(b.id) && isHiddenBuilding(b))
            .map((b) => ({ b, tx, tz, base: 0 })));
          const block = buildLodGeometry(replaced);
          let added = 0;
          if (key === 'stGeorge') {
            // Měřit skutečné trojúhelníky, aby chybějící výplň neuvolnila rozpočet jiné části.
            const fields = [-6.35, -3.03, 3.03, 6.35].map(u => ({ u, count: 0 }));
            const windows = TOWERS_AT.flatMap(({ x, z, w, d }) => [-1, 1].flatMap(sign => [
              { axis: 'x' as const, face: x + sign * (w / 2 + 0.3), count: 0 },
              { axis: 'z' as const, face: z + sign * (d / 2 + 0.3), count: 0 },
            ]));
            let turret = 0, tip = false, middle = 0;
            for (const obj of k.group.children) {
              const { index, attributes: { position } } = (obj as Mesh).geometry;
              for (let i = 0; i < (index?.count ?? position.count); i += 3) {
                const tri = [i, i + 1, i + 2].map(j => new Vector3().fromBufferAttribute(position, index?.getX(j) ?? j));
                if (tri.every(p => Math.abs(p.x - FRONT.x + 0.55) < 0.001 && Math.abs(p.z - FRONT.z) < 0.81 && p.y > 8 && p.y < 12)) middle++;
                for (const w of windows) if (tri.every(p => Math.abs(p[w.axis] - w.face) < 0.001 && p.y > 21 && p.y < 28)) w.count++;
                for (const f of fields) if (tri.every(p => Math.abs(p.x - FRONT.x + 0.55) < 0.001 && Math.abs(p.z - FRONT.z - f.u) < 0.8)) f.count++;
                if (tri.every(p => p.y >= 16 && Math.hypot(p.x - TURRET.x, p.z - TURRET.z) <= TURRET.r + 0.31)) {
                  turret++;
                  if (tri.some(p => p.y === TURRET.top)) tip = true;
                }
              }
            }
            expect(middle).toBe(2);
            expect(windows.map(w => w.count)).toEqual(Array(8).fill(2));
            expect(fields.map(f => f.count)).toEqual([2, 2, 2, 2]);
            expect(turret).toBe(20);
            expect(tip).toBe(true);
            added = fields.reduce((n, f) => n + f.count, turret);
          }
          expect(count - added).toBeLessThanOrEqual((block?.index.length ?? 0) / 3 + (key === 'stGeorge' ? 12 : 0));
        }
        if (key === 'stGeorge') {
          const widths = k.walls.filter((w) => w.top === TOWER.eave).map((w) => w.p[2] - w.p[0]);
          expect(widths).toEqual([expect.closeTo(5.9, 5), expect.closeTo(6.8, 5)]);
        }
        console.info(key, 'LOD', lod, count);
      }
    });
    it(key + ': skryté části jen u památky', () => {
      const t = TOWERS.find((s) => s.key === key)!;
      const [tx, tz] = tileOf(...t.c);
      const file = new URL('../../public/data/world/' + tileFile(tx, tz), import.meta.url);
      const buildings: BuildingRec[] = decodeTile(readFileSync(file)).buildings;
      const named = buildings.filter((b) => b.name === t.name);
      expect(new Set(named.map((b) => b.id))).toEqual(new Set(t.ids));
      expect(named.every(isHiddenBuilding)).toBe(true);
      for (const id of t.ids) {
        expect(isHiddenBuilding({ id, p: t.c, h: height })).toBe(true);
        expect(isHiddenBuilding({ id, p: [0, 0], h: height })).toBe(false);
      }
    });
  }
  it('bazilikou není z náměstí ani z Jiřské vidět skrz pod okapy a na konci střech', () => {
    const k = new TowerKit(), side = new MeshBasicMaterial(); TOWER_MODELS.stGeorge(k); k.group.updateMatrixWorld(true);
    k.group.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).material = side; });
    const through = (eyes: number[][], target: (g: number, y: number) => number[]): number => {
      let n = 0, rays = 0;
      for (const [x, z] of eyes) for (let g = -24; g <= 24; g += 2.4) for (let y = 5; y <= 27; y += 1.1) {
        const o = new Vector3(x, 3.2, z), ray = new Raycaster(o, new Vector3(...target(g, y)).sub(o).normalize());
        side.side = FrontSide; const front = ray.intersectObject(k.group, true).length;
        side.side = DoubleSide; const any = front || ray.intersectObject(k.group, true).length;
        if (any) rays++;
        if (any && !front) n++;
      }
      expect(rays).toBeGreaterThan(400);
      return n;
    };
    expect(through([[-52, 14], [-50, -2], [-48, -14], [-40, 20]], (g, y) => [-10, y, g / 2])).toBe(0);
    // u hřebene a vrcholu valby zbývá pár tečných paprsků
    expect(through([[-30, 24], [-12, 25], [0, 24], [8, 23], [18, 24], [30, 22]], (g, y) => [g, y, 4])).toBeLessThanOrEqual(2);
  });
});
