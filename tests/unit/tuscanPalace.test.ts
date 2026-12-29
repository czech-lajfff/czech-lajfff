import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { TUSCAN, tuscanFront } from '../../src/world/tuscanPalace';
import { MODEL_PANE } from '../../src/world/shopRooms';
import { PASSAGE_PLASTER } from '../../src/world/passageShape';
import { Ray, Vector3 } from 'three';

it('Toskánský palác má samostatná skla v obou křídlech a nástavcích', () => {
  const { buildings } = decodeTile(readFileSync('public/data/world/t_-4_-1.bin'));
  const rec = buildings.find(b => b.id === TUSCAN)!;
  // Od obou krajů starého portálu směrem do náměstí musí paprsek protínat nový rizalit.
  const old = buildings.find(b => b.id === 477657884)!;
  const normal = new Vector3(rec.p[31]-rec.p[13],0,rec.p[12]-rec.p[30]).normalize();
  const rays = [4,5,9,10].map(i => new Ray(new Vector3(old.p[i*2],79,old.p[i*2+1]),normal));
  const covered = new Set<Ray>();
  const points: Vector3[] = [], panes = new Set<string>();
  let tris = 0;
  tuscanFront({
    setColor() {},
    vert(x, y, z, nx, ny, nz, u, v, code) {
      if (code === MODEL_PANE) panes.add([u,v].join());
      else expect([u,v]).toEqual(PASSAGE_PLASTER);
      return points.push(new Vector3(x,y,z))-1;
    },
    tri(a,b,c) {
      const area = points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a])).length();
      expect(area).toBeGreaterThan(.00001);
      for (const ray of rays) if (ray.intersectTriangle(points[a],points[b],points[c],false,new Vector3())) covered.add(ray);
      tris++;
    },
  },rec.p,87.46);
  console.log('Toskánský palác', tris, panes.size);
  expect(tris).toBeLessThanOrEqual(2000);
  expect(panes.size).toBe(76);
  expect(covered.size).toBe(rays.length);
  // Obě věže musejí dosáhnout k přední hraně střechy, i když je ve dvoře nižší okap.
  for (const south of [true,false]) {
    const tower = points.filter(p => (p.z > -204.5) === south);
    expect(Math.max(...tower.map(p => p.y))).toBeCloseTo(100.15, 1);
  }
});
