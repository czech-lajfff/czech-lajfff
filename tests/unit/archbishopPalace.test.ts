import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { ARCHBISHOP, archbishopFront } from '../../src/world/archbishopPalace';
import { MODEL_PANE } from '../../src/world/shopRooms';
import { BARE_WALL } from '../../src/world/castle/castleFacade';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { Collision } from '../../src/world/Collision';
import { passagePlanner } from '../../src/world/passagePlan';
import { Ray, Vector3 } from 'three';

it('Arcibiskupský palác má volný průchod v západním křídle a samostatná noční skla', () => {
  const rec = decodeTile(readFileSync('public/data/world/t_-4_-1.bin')).buildings.find(b => b.id === ARCHBISHOP)!;
  const points: Vector3[] = [], panes = new Set<string>();
  const ray = new Ray(new Vector3(-1714.3, 75.1, -245.4), new Vector3(-.37,0,-.93).normalize());
  let tris = 0;
  archbishopFront({
    setColor() {},
    vert(x, y, z, nx, ny, nz, u, v, code) {
      if (code === MODEL_PANE) panes.add([u,v].join());
      else { expect(u).toBeGreaterThanOrEqual(BARE_WALL); expect(v).toBe(-1); }
      return points.push(new Vector3(x,y,z))-1;
    },
    tri(a,b,c) {
      const area = points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a])).length();
      expect(area).toBeGreaterThan(.00001);
      expect(ray.intersectTriangle(points[a],points[b],points[c],false,new Vector3())).toBeNull();
      tris++;
    },
  },rec.p,85.57);
  console.log('Arcibiskupský palác', tris, panes.size);
  expect(tris).toBeLessThanOrEqual(2000);
  expect(panes.size).toBe(29);
});

it('skutečný výběr cest workeru otevírá přední i zadní stěnu průchodu', () => {
  const rec = decodeTile(readFileSync('public/data/world/t_-4_-1.bin')).buildings.find(b => b.id === ARCHBISHOP)!;
  const roads = decodeBase(readFileSync('public/data/world/base.bin')).passages.filter(isBuildingPassage);
  const passage = passagePlanner(roads, () => 73)([rec.p, ...rec.holes ?? []]);
  expect(passage?.opens[0][13]?.length).toBe(1);
  expect(passage?.opens[0][15]?.length).toBe(1);
  const road = roads.find(r => r.id === 170330460)!;
  const terrain = { bbox: { minX: -1800, minZ: -320, maxX: -1600, maxZ: -200 }, heightAt: () => 73 };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never, [road.p], [road.w]);
  collision.addTile('palac', [{ rec, base: 63, top: 85.57, passage }] as never, []);
  const [x,z,u,v] = Array.from(road.p);
  for (let i = -3; i <= 33; i++) {
    expect(collision.resolve(x+(u-x)*i/30,z+(v-z)*i/30,.35,73).hit).toBe(false);
  }
});
