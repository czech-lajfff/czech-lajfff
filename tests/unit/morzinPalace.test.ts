import { readFileSync } from 'node:fs';
import { Color, Ray, Triangle, Vector2, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, packWalkableRoofFaces, type GeoArrays } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import { MORZIN } from '../../src/world/morzinPalace';
import { roofTriangleHeight, type RoofPoint } from '../../src/world/roofCollision';

const p = Float32Array.of(-1479.6,-108.6,-1437.3,-112.1,-1434,-64,-1471,-66);
const palace = { id: MORZIN, p, h: 7.6, t: 'yes' };
const neighbour = { id: 2, p: Float32Array.of(-1437,-89,-1422,-89,-1422,-69,-1437,-69), h: 11, t: 'yes' };
const near = (...rec: (typeof palace)[]) => buildTileGeometry(rec.map(rec => ({ rec, base: 24, top: 24+rec.h })), () => false)!;
const distant = (...rec: (typeof palace)[]) => buildLodGeometry(rec.map(b => ({ b, base: 24, tx: -3, tz: -1 })))!;
const color = (value: string) => new Color(value).toArray().map(c => Math.round(c * 255));
const pane = color('#627077'), door = color('#49332a');

function painted(g: GeoArrays, rgb: number[]): number[][] {
  const found: number[][] = [], stride = g.color.length / (g.position.length/3);
  for (let i=0; i<g.position.length/3; i++) {
    if (rgb.every((c,k) => Math.abs(c - g.color[i*stride+k]) <= 1)) found.push(Array.from(g.position.subarray(i*3,i*3+3)));
  }
  return found;
}

function middleRow(g: GeoArrays): number[] {
  return painted(g,pane).filter(([,y]) => y>36.15 && y<38.42).map(([x]) => x).sort((a,b) => a-b);
}

it('drží v přehledu výšky střech a osy oken i portálu a nepřekročí rozpočet', () => {
  const detail = near(palace), lod = distant(palace);
  expect(detail.index.length/3).toBeLessThanOrEqual(2000);
  expect(lod.index.length).toBeLessThan(detail.index.length);
  expect(middleRow(detail)).toHaveLength(52);
  expect(middleRow(lod)).toEqual(middleRow(detail));
  const doors = painted(detail,door);
  expect(doors.length).toBeGreaterThan(0);
  for (const [x,y,z] of painted(lod,door)) {
    const distance = Math.min(...doors.map(([a,b,c]) => Math.hypot(x-a,y-b,z-c)));
    expect(distance).toBeLessThan(.5);
  }
  for (const g of [detail,lod]) {
    expect(g.sphere.every(Number.isFinite)).toBe(true);
    const ys = Array.from(g.position).filter((_,i) => i%3 === 1);
    expect(Math.max(...ys)).toBeCloseTo(49.8,2);
    expect(ys).toContain(Math.fround(39.9));
    expect(ys).toContain(Math.fround(44.25));
  }
});

it('přidá vlastní geometrii do dávky a zachová vrcholy vedlejšího domu', () => {
  for (const build of [near,distant]) {
    const adjacent = build(neighbour), alone = build(palace), together = build(palace,neighbour);
    for (const key of ['position','normal','extra','color'] as const) {
      expect(together[key].subarray(alone[key].length)).toEqual(adjacent[key]);
    }
    const offset = alone.position.length/3;
    expect(Array.from(together.index).filter(i => i >= offset).map(i => i-offset)).toEqual(Array.from(adjacent.index));
  }
});

it('detail ani přehled nekreslí přes sebe plochy v téže rovině', () => {
  const tolerance = 0.0002;
  for (const g of [near(palace),distant(palace)]) {
    const planes = new Map<string, { points: Vector2[]; index: number }[]>();
    for (let i=0; i<g.index.length; i+=3) {
      const read = (j: number) => new Vector3().fromArray(g.position,3*g.index[i+j]);
      const a = read(0), b = read(1), c = read(2);
      const normal = Triangle.getNormal(a,b,c,new Vector3());
      const major = [0,1,2].reduce((j,k) => Math.abs(normal.getComponent(k)) > Math.abs(normal.getComponent(j)) ? k : j);
      if (normal.getComponent(major) < 0) normal.negate();
      const origin = new Vector3(-1458,30,-110);
      const key = [...normal,normal.dot(a.clone().sub(origin))].map(v => Math.round(v/.001)).join(',');
      const points = [a,b,c].map(q => new Vector2(q.getComponent((major+1)%3),q.getComponent((major+2)%3)));
      const others = planes.get(key) ?? [];
      for (const { points: other, index } of others) {
        // Trojúhelníky uvnitř roviny se překrývají, pokud je neoddělí žádná ze šesti hran.
        const separate = [points,other].some(poly => poly.some((q,k) => {
          const edge = poly[(k+1)%3].clone().sub(q).normalize();
          const side = (p: Vector2) => edge.cross(p.clone().sub(q));
          const left = points.map(side), right = other.map(side);
          return Math.max(...left) <= Math.min(...right)+tolerance || Math.max(...right) <= Math.min(...left)+tolerance;
        }));
        expect(separate,`překryv trojúhelníků ${index/3} a ${i/3} v rovině ${key}`).toBe(true);
      }
      others.push({points,index:i});
      planes.set(key,others);
    }
  }
});

it('profil štítu má oba konce uzavřené při pohledu ze strany', () => {
  const axis = new Vector3(-42.3,0,3.5).normalize();
  const depth = new Vector3(-axis.z,0,axis.x);
  for (const g of [near(palace),distant(palace)]) for (const sign of [-1,1]) {
    const origin = new Vector3(-1458.45,44.19,-110.35).addScaledVector(axis,sign*5.4).addScaledVector(depth,1.07);
    const ray = new Ray(origin,axis.clone().multiplyScalar(-sign));
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
    let nearest = Infinity;
    for (let i=0; i<g.index.length; i+=3) {
      a.fromArray(g.position,3*g.index[i]);
      b.fromArray(g.position,3*g.index[i+1]);
      c.fromArray(g.position,3*g.index[i+2]);
      if (ray.intersectTriangle(a,b,c,true,hit)) nearest = Math.min(nearest,origin.distanceTo(hit));
    }
    expect(nearest).toBeCloseTo(.2,3);
  }
});

it('kolizní opora kopíruje krytinu všech křídel a stěny končí u okapu', () => {
  const { buildings } = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
  const rec = buildings.find(b => b.id === MORZIN)!;
  const info = { rec, base: 24, top: 24 + rec.h };
  const rendered = buildTileGeometry([info], () => false)!;
  const faces = packWalkableRoofFaces([info], () => true);
  const terrain = { bbox: { minX: -1500, maxX: -1000, minZ: -500, maxZ: 0 }, heightAt: () => 24, water: { pool: () => 0 } };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  collision.addTile('-3,-1', [info], [], faces);

  const roof: [RoofPoint, RoofPoint, RoofPoint][] = [];
  for (let i = 0; i < rendered.index.length; i += 3) {
    const [a, b, c] = rendered.index.subarray(i, i + 3);
    if (![a, b, c].every(v => rendered.extra[v * 4 + 3] <= -1)) continue;
    const at = (v: number): RoofPoint => [rendered.position[v * 3], rendered.position[v * 3 + 1], rendered.position[v * 3 + 2]];
    roof.push([at(a), at(b), at(c)]);
  }
  const visible = (x: number, z: number) => Math.max(...roof.map(tri => roofTriangleHeight(x, z, ...tri) ?? -Infinity));
  // Pás u římsy prochází i pod vyšší valbou. Ve všech osách
  // má stejnou výšku a svislý paprsek najde jeho vlastní krytinu.
  const axis = new Vector2(-42.3, 3.5).normalize();
  for (const s of [-20, -14, -8, 0, 8, 14, 20]) {
    const x = -1458.45 + axis.x * s + axis.y * .05;
    const z = -110.35 + axis.y * s - axis.x * .05;
    expect(roof.some(tri => Math.abs((roofTriangleHeight(x, z, ...tri) ?? -Infinity) - 39.9) < .02)).toBe(true);
  }
  for (const [x, z] of [
    [-1457, -104], [-1462, -103], [-1453, -106], // vyšší valba
    [-1446, -105], [-1442, -101], [-1472, -102], [-1472, -96], // průčelní křídla
    [-1440, -86], [-1439, -80], [-1473, -80], [-1472, -84], // boční křídla
    [-1458, -69], [-1466, -70], [-1477, -58], [-1477, -49], // zadní křídla
  ]) {
    const y = visible(x, z);
    expect(y, `krytina v bodě ${x}, ${z}`).toBeGreaterThan(30);
    expect(Math.abs(collision.buildingSurfaceAt(x, z)! - y)).toBeLessThan(.02);
  }
  for (const [x, z] of [[-1455, -82], [-1460, -88]]) {
    expect(visible(x, z)).toBe(-Infinity);
    expect(collision.buildingSurfaceAt(x, z)).toBeUndefined();
    expect(collision.inside(x, z, 30)).toBe(false);
  }
  for (const [edge, frontEave] of [[0, 0], [14, 0], [55, 0], [33, 44.25], [52, 39.9]]) {
    const i = edge * 2, j = (i + 2) % rec.p.length;
    const [ax, az] = rec.p.subarray(i, i + 2), [bx, bz] = rec.p.subarray(j, j + 2);
    const x = (ax + bx) / 2, z = (az + bz) / 2;
    const wall = collision.segmentsNear(x, z, .1).find(s => s.id === MORZIN && s.ax === ax && s.az === az && s.bx === bx && s.bz === bz)!;
    expect(wall, `stěna ${edge}`).toBeDefined();
    expect(Math.abs((wall.top + wall.topB!) / 2 - (frontEave || visible(x, z)))).toBeLessThan(.02);
  }
  // Jedna dlouhá hrana vede z rizalitu až k nároží. Rozdělení
  // drží dvě vodorovné koruny místo šikmé neviditelné stěny.
  const [ax, az, bx, bz] = rec.p.subarray(102, 106);
  const frontWalls = collision.segmentsNear((ax + bx) / 2, (az + bz) / 2, 7).filter(s => s.id === MORZIN);
  const raised = frontWalls.find(s => s.ax === ax && s.az === az)!;
  const lower = frontWalls.find(s => s.bx === bx && s.bz === bz)!;
  expect([raised.top, raised.topB, lower.top, lower.topB]).toEqual([44.25, 44.25, 39.9, 39.9]);
  expect([raised.bx, raised.bz]).toEqual([lower.ax, lower.az]);
  // Klesající zadní stěna mezi okapem 38,73 a 32,67 m.
  expect(collision.resolve(-1473.005, -48.930, .2, 33.25).hit).toBe(true);
  expect(collision.resolve(-1473.005, -48.930, .2, 34.179).hit).toBe(false);
  expect(collision.inside(-1457, -104, 43)).toBe(true);
  expect(collision.inside(-1457, -104, 45)).toBe(false);
});
