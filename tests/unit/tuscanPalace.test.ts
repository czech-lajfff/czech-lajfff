import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { buildTileGeometry, packWalkableRoofFaces } from '../../src/world/buildingGeometry';
import { fitIprRoof } from '../../src/world/iprRoof';
import { COVER } from '../../src/world/roofDetails';
import { TUSCAN, tuscanFront, tuscanPavilionRoof } from '../../src/world/tuscanPalace';
import { MODEL_PANE } from '../../src/world/shopRooms';
import { PASSAGE_PLASTER } from '../../src/world/passageShape';
import bridgeTiles from '../../src/data/iprBridgeTiles.json';
import { iprBuildingFile } from '../../src/data/iprTileFiles.mjs';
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
  expect(tris - 1750).toBeLessThanOrEqual(350);
  expect(panes.size).toBe(76);
  expect(covered.size).toBe(rays.length);
  // Obě věže musejí dosáhnout k přední hraně střechy, i když je ve dvoře nižší okap.
  for (const south of [true,false]) {
    const tower = points.filter(p => (p.z > -204.5) === south);
    expect(tower.some(p => Math.abs(p.y - 101.3) < 0.001)).toBe(true);
    expect(Math.max(...tower.map(p => p.y))).toBeCloseTo(101.47, 1);
  }
});

it('měděnku dostanou oba nástavce a pochozí trojúhelníky zůstanou z IPR', () => {
  const file = 't_-4_-1.bin';
  const rec = decodeTile(readFileSync('public/data/world/' + file)).buildings.find(b => b.id === TUSCAN)!;
  const bytes = Uint8Array.from(readFileSync('public/data/ipr-3d/' + iprBuildingFile(-4, -1, bridgeTiles))).buffer;
  const roof = fitIprRoof(rec, decodeIprTile(bytes, -4, -1).get(4538)!, 76.65)!;
  const info = { rec, base: 76.65, top: 91, iprRoof: roof };
  const copper = roof.near.filter(tuscanPavilionRoof);
  expect(copper.some(t => t[0][2] > -204.55)).toBe(true);
  expect(copper.some(t => t[0][2] < -204.55)).toBe(true);
  expect(copper.length).toBeLessThan(roof.near.length);
  const geo = buildTileGeometry([info], () => false)!;
  const covered = [...new Set(geo.index)].filter(i => geo.extra[i*4+2] === COVER.copper);
  expect(covered.length).toBeGreaterThan(0);
  expect(covered.every(i => geo.position[i*3+1] > 99.26)).toBe(true);
  expect(packWalkableRoofFaces([info], () => true)).toEqual(Float32Array.from(roof.near.flat(2)));
});
