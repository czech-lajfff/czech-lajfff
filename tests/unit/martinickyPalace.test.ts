import { placeHouseNumbers } from '../../src/world/houseNumberLayout';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { MARTINICKY, martinickyFront } from '../../src/world/martinickyPalace';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { Collision } from '../../src/world/Collision';
import { passagePlanner } from '../../src/world/passagePlan';
import { MODEL_PANE } from '../../src/world/shopRooms';
import { PASSAGE_PLASTER } from '../../src/world/passageShape';

const tile = decodeTile(readFileSync('public/data/world/t_-4_-1.bin'));
const rec = tile.buildings.find(b => b.id === MARTINICKY)!;

it('Martinický palác má samostatná skla a tři štíty nad okapem náměstí', () => {
  const vertices: Vector3[] = [], panes = new Set<string>();
  let triangles = 0, color = 0;
  const wings = new Set<number>();
  martinickyFront({
    setColor(c) { color = c.getHex(); },
    vert(x,y,z,nx,ny,nz,u,v,code) {
      // Spodní hrana všech šesti volutových křídel leží 36 cm nad okapem.
      if (Math.abs(y - 84.66) < 1e-5) wings.add(color);
      if (code === MODEL_PANE) panes.add([u,v].join());
      else expect([u,v]).toEqual(PASSAGE_PLASTER);
      return vertices.push(new Vector3(x,y,z))-1;
    },
    tri(a,b,c) {
      const area = vertices[b].clone().sub(vertices[a]).cross(vertices[c].clone().sub(vertices[a])).length();
      expect(area).toBeGreaterThan(.00001);
      triangles++;
    },
  }, rec.p);
  console.log({ triangles, panes: panes.size });
  expect(wings).toEqual(new Set([0xf4eddb]));
  expect(triangles).toBeLessThanOrEqual(2000);
  expect(panes.size).toBe(33);
  for (const x of [-1877,-1867.5,-1856.8])
    expect(vertices.some(v => Math.abs(v.x-x)<1 && v.y>88)).toBe(true);
});

it('vrata nejsou veřejný průchod a pěší cesta před palácem je volná', () => {
  const roads = decodeBase(readFileSync('public/data/world/base.bin')).passages.filter(isBuildingPassage);
  const passage = passagePlanner(roads, () => 73)([rec.p, ...rec.holes ?? []]);
  expect(passage).toBeFalsy();
  const terrain = { bbox: { minX: -1900, minZ: -340, maxX: -1800, maxZ: -200 }, heightAt: () => 73 };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  collision.addTile('palac', [{ rec, base: 68, top: 84.3, passage }] as never, []);
  expect(collision.resolve(-1872.5,-269.1,.35,73).hit).toBe(true);
  const { p } = tile.roads.find(r => r.id === 1169649362)!;
  for (let i=0;i<=100;i++) expect(collision.resolve(p[0]+(p[2]-p[0])*i/100,p[1]+(p[3]-p[1])*i/100,.35,73).hit).toBe(false);
});

it('čísla 67 a 8 jsou před sgrafitem vpravo od ostění', () => {
  const b = { rec, base: 68.36, top: 84.3, streetHeight: () => 72.8 };
  const numbers = tile.houseNumbers!.filter(a => tile.buildings[a.building] === rec && a.edge === 1);
  const plates = placeHouseNumbers(numbers.map(a => ({ ...a, building: 0 })), [b] as never);
  expect(plates.map(p => p.text)).toEqual(['67','8']);
  for (const {x,z,nx,nz} of plates) {
    const dx = x-(rec.p[2]+rec.p[4])/2, dz = z-(rec.p[3]+rec.p[5])/2;
    expect(dx*nx + dz*nz).toBeCloseTo(.28);
    expect(dx*nz - dz*nx).toBeCloseTo(-.3);
  }
});
