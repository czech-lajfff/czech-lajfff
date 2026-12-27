import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { decodeTile, decodeLod } from '../../src/data/worldCodec.mjs';
import { decodeIprTile } from '../../src/data/ipr3d';
import catalog from '../../src/data/iprBuildingTiles.json';
import { fitIprRoof } from '../../src/world/iprRoof';
import { type GeoArrays, buildLodGeometry, buildTileQuadrants, markShopEdges, packWalkableRoofFaces, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { BURGRAVE, BURGRAVE_RIDGE, burgraveRoof } from '../../src/world/vysehradBurgrave';
import { Collision } from '../../src/world/Collision';
import { isHiddenBuilding } from '../../src/world/landmarkRules';

const file = 't_-1_5.bin';
const tile = decodeTile(readFileSync('public/data/world/'+file));
const lod = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t => t.tx === -1 && t.tz === 5)!;

it('Staré purkrabství nedostane výlohu ani na náhradní stěně', () => {
  const p = tile.buildings.find(b => b.id === BURGRAVE)!.p;
  const check = (pois: Parameters<typeof markShopEdges>[1], label: string, roads = tile.roads) => {
    const placed: PlacedBuilding[] = tile.buildings.map(rec => ({ rec, base: 43, top: 43 + rec.h }));
    markShopEdges(placed, pois, [], roads);
    expect(placed.find(b => b.rec.id === BURGRAVE)!.shopEdges, label).toBeUndefined();
  };
  check(tile.pois, 'podniky z dlaždice');
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    check([{ k: 'restaurant', x: (p[i] + p[j]) / 2, z: (p[i + 1] + p[j + 1]) / 2 }], `stěna ${i / 2}`);
  }
  // Zadní stěnu kryje 486836710. Bez uliční náhrady by se u rohu otevřela boční stěna.
  check([{ k: 'restaurant', x: p[6] + 0.06 * (p[0] - p[6]), z: p[7] + 0.06 * (p[1] - p[7]) }], 'roh u hradby', []);
});

it('za Starým purkrabstvím na Vyšehradě nevzniká dům přes hradbu', () => {
  for (const list of [tile.buildings, lod.buildings]) {
    const wall = list.find(b => b.id === 486836710)!;
    expect(isHiddenBuilding(wall)).toBe(true);
    expect(isHiddenBuilding({ ...wall, p: [0,0,1,1,1,0] })).toBe(false);
    expect(isHiddenBuilding(list.find(b => b.id === BURGRAVE)!)).toBe(false);
  }
});

// Podhled a štíty spojují obrys OSM se šesti body IPR. Každá hrana
// pláště kromě spodní hrany u země musí mít právě jeden protějšek.
function checkShell(mesh: GeoArrays, p: ArrayLike<number>, far: boolean) {
  let index = 0;
  const gables = new Set<number>();
  const edges = new Set<string>();
  const point = (i: number) => new Vector3().fromArray(mesh.position, 3 * mesh.index[i]);
  function shell(count: number) {
    for (let t = 0; t < count; t++, index += 3) {
      for (let k = 0; k < 3; k++) {
        const a = point(index+k), b = point(index+(k+1)%3);
        if (a.y === 40 && b.y === 40) continue;
        const key = (v: Vector3) => v.toArray().join(',');
        const edge = key(a)+'/'+key(b);
        expect(edges.has(edge)).toBe(false);
        edges.add(edge);
      }
    }
  }
  for (const i of [1, 2, 3, 0]) {
    const j = (i+1)%4, x = p[2*i], z = p[2*i+1], dx = p[2*j]-x, dz = p[2*j+1]-z;
    const distance = (v: Vector3) => ((v.x-x)*dz - (v.z-z)*dx) / Math.hypot(dx,dz);
    for (let k=0; k<6; k++) {
      const v = point(index+k);
      expect(distance(v)).toBeCloseTo(0, 4);
      expect([40, Math.fround(50.9)]).toContain(v.y);
    }
    shell(2);
    if (i === 2 || i === 0) {
      // Tři trojúhelníky mezi krátkou stěnou, okapem a koncem hřebene.
      for (let k = index; k < index + 9; k += 3) {
        expect(point(k).y).toBe(Math.fround(50.9));
        expect(point(k + 1).y).toBe(Math.fround(50.9));
        expect(point(k + 2).y).toBe(Math.fround(BURGRAVE_RIDGE));
        gables.add(k);
      }
    }
    shell(i === 2 || i === 0 ? 3 : 2);
    const openings = i === 1 ? 5 : i === 2 ? (far ? 1 : 2) : 0;
    for (let n=0; n<openings; n++) for (const offset of far ? [.07] : [.035, .07]) {
      for (let k=0; k<6; k++) expect(distance(point(index++))).toBeCloseTo(offset, 3);
    }
  }
  shell(4);
  expect(index).toBe(mesh.index.length);
  for (const edge of edges) expect(edges.has(edge.split('/').reverse().join('/')), edge).toBe(true);
  return gables;
}

it('všechny čtyři plochy sedla Starého purkrabství mají sklon podle IPR', () => {
  const rec = tile.buildings.find(b => b.id === BURGRAVE)!;
  const roof = packWalkableRoofFaces([{ rec, base: 43, top: BURGRAVE_RIDGE }], () => false)!;
  expect(roof).toHaveLength(4 * 9);
  expect(roof).toEqual(burgraveRoof());
  // IPR Praha p2-11, objekt 124150. Z okapu 50,9 m na hřeben 55,8 m
  // vycházejí podle šířky obou stran sklony 41,03–42,10°.
  for (let i = 0; i < roof.length; i += 9) {
    const [a, b, c] = [i, i + 3, i + 6].map(j => new Vector3().fromArray(roof, j));
    const slope = Math.acos(b.sub(a).cross(c.sub(a)).normalize().y) * 180 / Math.PI;
    expect(slope).toBeGreaterThanOrEqual(41);
    expect(slope).toBeLessThanOrEqual(42.2);
  }
});

it('střecha podle IPR má stejné čtyři plochy při výměně detailu i pro chůzi', () => {
  const rec = tile.buildings.find(b => b.id === BURGRAVE)!;
  const b = lod.buildings.find(b => b.id === BURGRAVE)!;
  const slot = catalog[file].find(row => row.id === BURGRAVE)!.slot;
  const faces = decodeIprTile(Uint8Array.from(readFileSync('public/data/ipr-3d/'+file)).buffer,-1,5).get(slot)!;
  const info = { rec, base: 43, top: BURGRAVE_RIDGE };
  const loaded = { ...info, iprRoof: fitIprRoof(rec,faces,info.base)! };
  expect(loaded.iprRoof).toBeTruthy();
  const expected = burgraveRoof();
  const points = faces.flatMap(f => f.points);
  for (let i=0; i<expected.length; i+=3) {
    expect(points.some(p => p.every((v,k) => Math.abs(v-expected[i+k]) < .001))).toBe(true);
  }
  expect(packWalkableRoofFaces([loaded],()=>true)).toEqual(expected);
  for (const current of [info,loaded]) {
    const near = buildTileQuadrants([current],()=>false,-250,2750).find(Boolean)!;
    const far = buildLodGeometry([{ b, base: info.base, tx:-1, tz:5 }],undefined,true,
      current === loaded ? new Map([[BURGRAVE,loaded]]) : undefined)!;
    for (const mesh of [near, far]) {
      const gables = checkShell(mesh, mesh === far ? b.p : rec.p, mesh === far);
      const roof: number[] = [];
      for (let i=0;i<mesh.index.length;i+=3) {
        const [a,b,c] = Array.from(mesh.index.subarray(i,i+3), j => new Vector3().fromArray(mesh.position,j*3));
        const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        expect(n.dot(new Vector3().fromArray(mesh.normal,mesh.index[i]*3))).toBeGreaterThan(.99);
        // Stejná mez jako v roofTop. Svislé zdi se sklonu střechy neúčastní.
        if (Math.abs(n.y) > 1e-3 && Math.abs(n.y) < Math.cos(82 * Math.PI / 180)) {
          expect(gables.has(i)).toBe(true);
        }
        if (n.y > .5) roof.push(...a.toArray(),...b.toArray(),...c.toArray());
      }
      expect(Float32Array.from(roof)).toEqual(expected);
    }
  }
});

it('při příchodu ke každému průčelí zůstane hráč před vykreslenou zdí', () => {
  const rec = tile.buildings.find(b => b.id === BURGRAVE)!;
  const info = { rec, base: 43, top: BURGRAVE_RIDGE };
  const collision = new Collision({ bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt: () => 43,
    water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
  collision.addTile('hrad', [info as never]);
  const near = buildTileQuadrants([info],()=>false,-250,2750).find(Boolean)!;
  const far = buildLodGeometry([{ b: lod.buildings.find(b => b.id === BURGRAVE)!, base: 43, tx:-1, tz:5 }])!;
  for (let i=0; i<8; i+=2) {
    const j = (i+2)%8, p = rec.p, dx = p[j]-p[i], dz = p[j+1]-p[i+1], len = Math.hypot(dx,dz);
    const x = (p[i]+p[j])/2, z = (p[i+1]+p[j+1])/2, nx = dz/len, nz = -dx/len;
    const stop = collision.resolve(x+.1*nx,z+.1*nz,.35,44);
    expect(stop.hit).toBe(true);
    for (const mesh of [near, far]) {
      const wall = [];
      for (let a=0;a<mesh.position.length;a+=3) {
        if (mesh.position[a+1] > 43 || nx*mesh.normal[a]+nz*mesh.normal[a+2] < .99) continue;
        wall.push((stop.x-mesh.position[a])*nx+(stop.z-mesh.position[a+2])*nz);
      }
      expect(wall).toHaveLength(2);
      for (const d of wall) expect(d).toBeCloseTo(.35, 3);
    }
  }
});
