import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport } from '../../src/world/buildingGeometry';
import { COLLOREDO, COLLOREDO_PASSAGE, COLLOREDO_PIER, colloredoFront, colloredoRoof } from '../../src/world/colloredoPalace';
import { drawnDoors } from '../../src/world/doorFronts';
import { MODEL_PANE } from '../../src/world/shopRooms';

it('průčelí do Karlovy má jedenáct os a nezakrývá dveře ani průjezd', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_-1_0.bin'));
  const ground = 6.23, top = 20.56;
  const homes = tile.buildings.filter(b => b.id === COLLOREDO || b.id === COLLOREDO_PASSAGE || b.id === COLLOREDO_PIER);
  expect(homes).toHaveLength(3);
  const addedPanes: number[] = [];
  let triangles = 0;
  for (const rec of homes) {
    const base = rec.id === COLLOREDO ? 4.44 : 5.27;
    const info = { rec, base, top, streetHeight: () => ground };
    const support = buildWalkableRoofSupport(info);
    const geo = buildTileGeometry([info], () => false)!;
    expect(info.top).toBe(top);
    expect(buildWalkableRoofSupport(info)).toEqual(support);
    triangles += geo.index.length / 3;
    if (rec.id === COLLOREDO_PIER) continue;
    const levels = colloredoRoof(rec.id)!;
    const containsY = (height: number) => geo.position.some((value, i) => i % 3 === 1 && Math.abs(value - height) < .001);
    expect(containsY(levels.eave)).toBe(true);
    expect(containsY(levels.ridge)).toBe(true);
    const points: Vector3[] = [];
    let panes = 0;
    let gateHit = false;
    const x = rec.id === COLLOREDO ? -482.69 : -494.8;
    const door = rec.id === COLLOREDO ? drawnDoors(info).find(d => Math.hypot(d.x - x, d.z - 167.50) < .02) : undefined;
    const rays = [new Ray(new Vector3(x, ground + 1.65, 159), new Vector3(0, 0, 1))];
    if (rec.id === COLLOREDO_PASSAGE) {
      // Pěší průchod OSM 141509477 vede šikmo za čelní stěnou.
      const towards = new Vector3(-5.1, 0, 8.9).normalize();
      rays.push(new Ray(new Vector3(-490.7, 8.60, 166.4).addScaledVector(towards, -1), towards));
    }
    colloredoFront({
      setColor() {},
      vert(x, y, z, nx, ny, nz, u, v, code) {
        if (code === MODEL_PANE) panes++;
        return points.push(new Vector3(x, y, z)) - 1;
      },
      tri(a, b, c) {
        for (const ray of rays) {
          const hit = ray.intersectTriangle(points[a], points[b], points[c], false, new Vector3());
          if (!hit) continue;
          expect(door).toBeDefined();
          // Před lícem vrat zůstane volná značka ve vzdálenosti 20 cm od osy dveří.
          const depth = (hit.x - door!.x) * door!.nx + (hit.z - door!.z) * door!.nz;
          expect(depth).toBeLessThan(.16);
          gateHit = true;
        }
      },
    }, rec.id, rec.p, ground, levels.eave, rec.minH ? base + rec.minH : base - 3);
    expect(gateHit).toBe(rec.id === COLLOREDO);
    addedPanes.push(panes / 4);
  }
  expect(addedPanes.sort((a, b) => a - b)).toEqual([12, 21]);
  expect(triangles).toBeLessThanOrEqual(2000);
});

it('zaměřený hřeben se kreslí i v LOD1 střední kvality', () => {
  const tile = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t => t.tx === -1 && t.tz === 0)!;
  const b = tile.buildings.find(b => b.id === COLLOREDO)!;
  const geo = buildLodGeometry([{ b, base: 4.44, tx: -1, tz: 0 }], undefined, true)!;
  const vertices = geo.position.filter((_, i) => i % 3 === 1);
  expect(Math.max(...vertices)).toBeCloseTo(colloredoRoof(COLLOREDO)!.ridge, 3);
});
