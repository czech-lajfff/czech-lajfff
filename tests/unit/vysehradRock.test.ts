import { preparedTest } from '../lib/preparedTest';
import { buildLodGeometry, buildTileQuadrants, packWalkableRoofFaces } from '../../src/world/buildingGeometry';
import { lodRoofs, lodWings, nearRoofs } from '../../src/world/roofDetail';
import { fitIprRoof } from '../../src/world/iprRoof';
import { decodeIprTile } from '../../src/data/ipr3d';
import catalog from '../../src/data/iprBuildingTiles.json';
import { Collision } from '../../src/world/Collision';
import type { Terrain } from '../../src/world/Terrain';
import type { Bridges } from '../../src/world/Bridges';
import { sampleHeight } from '../../src/world/heightfield';
import { Polyline } from '../../src/core/util';
import { tramTrack } from '../../src/transit/tramTrack';
import { CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';
import type { TransitRoute } from '../../src/data/types';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readFileSync } from 'node:fs';
import { decodeLod, decodeTile, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { buildClipmapGeometry } from '../../src/world/Terrain';
import { stefanikTerrainJoin, stefanikClipmap } from '../../src/world/stefanikTerrainJoin';
import { Raycaster, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { bankHeight, bankPart, terraceHeight, lawn } from '../../src/world/vysehradBank';
import { POWDER_RIDGE, PRACHARNA, powderRoof, pracharna } from '../../src/world/pracharna';
import { rockGeometry, vysehradRock } from '../../src/world/vysehradRock';

describe('Vyšehrad od řeky', () => {
  it('ponechá při výměně střech IPR jedinou Prachárnu v LOD0 i LOD1', () => {
    const file = 't_-1_5.bin';
    const rec = decodeTile(readFileSync('public/data/world/'+file)).buildings.find(b => b.id === PRACHARNA)!;
    const block = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t => t.tx === -1 && t.tz === 5)!;
    const b = block.buildings.find(b => b.id === PRACHARNA)!;
    const slot = catalog[file].find(row => row.id === PRACHARNA)!.slot;
    const faces = decodeIprTile(Uint8Array.from(readFileSync('public/data/ipr-3d/'+file)).buffer,-1,5).get(slot)!;
    const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
    const base = Math.min(...Array.from({ length: rec.p.length/2 }, (_,i) => sampleHeight(terrain,rec.p[2*i],rec.p[2*i+1])));
    const info = { rec, base, top: POWDER_RIDGE };
    const iprRoof = fitIprRoof(rec,faces,base)!;
    expect(iprRoof).toBeTruthy();
    const loaded = { ...info, iprRoof };
    const roofs = new Map([[PRACHARNA,loaded]]);
    const list = [{ b,base,tx:-1,tz:5 }];
    const near = buildTileQuadrants([info],()=>false,-250,2750).find(g => g)!;
    const far = buildLodGeometry(list,undefined,true)!;
    for (const level of ['medium','high'] as const) {
      // I v případě, že se do mapy výměny dostane celý katalog včetně vlastního modelu.
      const close = buildTileQuadrants([nearRoofs(level,0) ? loaded : info],()=>false,-250,2750).find(g => g)!;
      const distant = buildLodGeometry(list,undefined,true,lodRoofs(level) ? roofs : undefined,undefined,lodWings(level))!;
      for (const [actual,original] of [[close,near],[distant,far]]) {
        expect(actual.position).toEqual(original.position);
        expect(actual.index).toEqual(original.index);
        expect(actual.normal).toEqual(original.normal);
        expect(actual.color).toEqual(original.color);
        expect(actual.extra).toEqual(original.extra);
      }
    }
    expect(packWalkableRoofFaces([loaded],()=>true)).toEqual(powderRoof());

    // Půdorys určují čtyři okapy měřeného sedla, obrys OSM je vůči nim posunutý.
    const corners = faces.flatMap(f => f.points).filter(p => p[1] === 47.3);
    const centre = corners.reduce((sum,p) => sum.add(new Vector3(...p)),new Vector3()).divideScalar(corners.length);
    for (const g of [near,far]) {
      const roof:number[] = [];
      let walls = 0;
      for (let i=0;i<g.index.length;i+=3) {
        const ids = Array.from(g.index.subarray(i,i+3));
        const points = ids.map(j => new Vector3().fromArray(g.position,3*j));
        const [a,b,c] = points;
        const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        if (normal.y > 0.5) { roof.push(...a.toArray(),...b.toArray(),...c.toArray()); continue; }
        if (!points.some(p => Math.abs(p.y-41.6)<0.001 || Math.abs(p.y-47.3)<0.001)) continue;
        walls++;
        expect(normal.dot(a.clone().sub(centre))).toBeGreaterThan(0);
        for (const j of ids) expect(new Vector3().fromArray(g.normal,3*j).dot(normal)).toBeGreaterThan(0.999);
        for (const p of points) if (p.y < 48) {
          expect(corners.some(([x,,z]) => Math.hypot(p.x-x,p.z-z)<0.001)).toBe(true);
        }
      }
      expect(walls).toBe(18); // dvě patra po čtyřech stěnách a dva štíty
      expect(Float32Array.from(roof)).toEqual(powderRoof());
    }
  });

  it('napojí cyklostezku na korunu břehu a nechá místo pro výběžek', () => {
    for (const [x,z] of [[-432,2510],[-399,2630],[-373,2710],[-343,2770]]) {
      expect(bankHeight(x+2,z,3.92)).toBeCloseTo(6.4);
      expect(bankHeight(x-1.2,z,2)).toBeCloseTo(-0.5);
      expect(bankHeight(x+20,z,11)).toBe(11);
    }
    expect(bankHeight(-386,2670,1.3)).toBe(1.3);
  });

  it('zachová stejné sedlo pro blízkou, vzdálenou i pochozí střechu', () => {
    for (const tile of [undefined, [1,2] as [number,number]]) {
      const points:number[][] = [], roof:number[] = [];
      pracharna({
        setColor() {},
        vert(x,y,z) { return points.push([x,y,z])-1; },
        tri(a,b,c) {
          if ([a,b,c].every(i => points[i][1]>=47.3) && [a,b,c].some(i => points[i][1]>51)) {
            const [p,q,r] = [points[a],points[b],points[c]];
            const ny = (q[2]-p[2])*(r[0]-p[0])-(q[0]-p[0])*(r[2]-p[2]);
            if (Math.abs(ny)>2) { expect(ny).toBeGreaterThan(0); roof.push(...p,...q,...r); }
          }
        },
      },23,tile);
      expect(roof).toHaveLength(36);
      expect(Float32Array.from(roof)).toEqual(powderRoof());
      for (let i=0;i<roof.length;i+=9) {
        const a=new Vector3().fromArray(roof,i);
        const u=new Vector3().fromArray(roof,i+3).sub(a);
        const v=new Vector3().fromArray(roof,i+6).sub(a);
        const slope=Math.acos(u.cross(v).normalize().y)*180/Math.PI;
        expect(slope).toBeGreaterThan(32);
        expect(slope).toBeLessThan(35);
      }
    }
  });

  it('dodrží rozpočty všech úrovní a výšku vyhlídky', () => {
    for (const [level,budget] of [7500,1800,450].entries()) {
      const g = rockGeometry(level);
      expect(g.attributes.position.count/3).toBeLessThanOrEqual(budget);
      expect(g.attributes.position.count).toBe(g.attributes.kind.count);
      g.dispose();
    }
    expect(terraceHeight(-334,2680,37)).toBe(lawn);
    expect(terraceHeight(-332.1,2680.6,39.93)).toBe(39.93);
  });

  preparedTest('vejde se i s dělením terénu do 450 trojúhelníků navíc v každém prstenci', 7, function* () {
    const d = decodeTerrain(readFileSync('public/data/terrain.bin'));
    const grid = buildClipmapGeometry(10,8), original = stefanikTerrainJoin(d);
    yield;
    const north = stefanikTerrainJoin(d,d,'north'), south = stefanikTerrainJoin(d,d,'south');
    yield;
    const banks = { north, south, both: stefanikTerrainJoin(d,d,'both') };
    yield;
    const far = rockGeometry(2).attributes.position.count/3;
    for (let x=-640;x<=-160;x+=160) for (let z=2240;z<=3040;z+=160) {
      if (z === 2240) yield;
      const part = bankPart(x,z,1)!;
      const before = stefanikClipmap(grid,original,x,z,1);
      const after = stefanikClipmap(grid,banks[part],x,z,1);
      for (let i=4;i<8;i++) {
        const extra = (after.userData.levelEnd[i]-before.userData.levelEnd[i])/3;
        expect(extra+far).toBeLessThanOrEqual(450);
      }
    }
    expect(bankPart(-320,2720,2)).toBeUndefined();
  });

  it('od konce parkové cesty je přes zídku vidět hladinu, přes patu zídky ne', () => {
    const mesh = vysehradRock({ addSeg:vi.fn(), addNavigationObstacle:vi.fn() });
    const eye = new Vector3(-332.1,41.63,2680.6);
    for (const level of [0,1,2]) {
      mesh.updateLod(eye,level);
      const river = new Vector3(-640,0,2680.6);
      const ray = new Raycaster(eye,river.sub(eye).normalize());
      expect(ray.intersectObject(mesh)).toHaveLength(0);
      ray.set(eye,new Vector3(-1,-0.5,0).normalize());
      const hit = ray.intersectObject(mesh)[0];
      expect(hit.distance).toBeLessThan(4);
      expect(hit.point.y).toBeGreaterThan(lawn);
    }
    mesh.material.dispose();
  });

  it('přidá pro lodě jen úsek skály sahající do Vltavy', () => {
    const addNavigationObstacle = vi.fn();
    const mesh = vysehradRock({ addSeg:vi.fn(), addNavigationObstacle });
    expect(mesh.geometry.attributes.position.count/3).toBeLessThanOrEqual(7500);
    expect(addNavigationObstacle).toHaveBeenCalled();
    for (const [seg] of addNavigationObstacle.mock.calls) {
      expect(seg.az).toBeGreaterThan(2655);
      expect(seg.bz).toBeLessThan(2686);
      expect(seg.base).toBeLessThan(0);
    }
  });
});

describe('Vyšehradský tunel', () => {
  it('ponechá průjezd i chodník a obklopí obě koleje souvislým ostěním', () => {
    const d = decodeTerrain(readFileSync('public/data/terrain.bin'));
    levelStreetGround(d);
    const tile = decodeTile(readFileSync('public/data/world/t_-1_5.bin'));
    const routes:TransitRoute[] = JSON.parse(readFileSync('public/data/transit.json','utf8')).routes;
    const collision = new Collision({bbox:{minX:-500,minZ:2000,maxX:0,maxZ:3000}} as Terrain,{walls:[]} as unknown as Bridges);
    const mesh = vysehradRock(collision);
    for (const id of [4890563,78879996]) {
      const road = tile.roads.find(r=>r.id===id)!;
      const path = new Polyline(Array.from(road.p));
      for (let s=0;s<path.length;s+=0.25) {
        const [x,z]=path.sample(s);
        expect(collision.resolve(x,z,id===4890563?1.1:0.35,sampleHeight(d,x,z)).hit).toBe(false);
      }
    }
    const seen=new Set<string>(), ray=new Raycaster();
    for (const r of routes) {
      if (r.mode!=='tram' || !['3','17','21','92'].includes(r.short)) continue;
      for (const v of r.variants) {
        const path=new Polyline(tramTrack(r,v)), {d:dist,s}=path.project(-365,2670);
        if (dist>6) continue;
        const key=r.short+'/'+v.dir;
        if (seen.has(key)) continue;
        seen.add(key);
        for (let m=-24;m<=24;m+=2) {
          const [x,z]=path.sample(s+m), y=sampleHeight(d,x,z);
          expect(collision.resolve(x,z,1.5,y,4).hit).toBe(false);
          const origin=new Vector3(x,y+1.7,z);
          for (const lod of [0,1,2]) {
            mesh.updateLod(origin,lod);
            ray.set(origin,new Vector3(0,1,0));
            const roof=ray.intersectObject(mesh)[0];
            expect(roof?.point.y ?? Infinity).toBeGreaterThan(y+CONTACT_HEIGHT+0.4);
            if (z<=2652 || z>=2688) continue;
            expect(roof.point.y).toBeLessThan(y+12);
            expect(mesh.geometry.attributes.kind.getX(roof.face!.a)).toBe(5);
            for (const side of [-1,1]) {
              ray.set(origin,new Vector3(side,0,0));
              const hit=ray.intersectObject(mesh)[0];
              expect(hit.distance).toBeGreaterThan(1.5);
              expect(hit.distance).toBeLessThan(12);
              expect(mesh.geometry.attributes.kind.getX(hit.face!.a)).toBe(5);
            }
          }
        }
      }
    }
    expect(seen.size).toBe(8);
    mesh.material.dispose();
  });
});

it('přepnutí Ultra zapojí sdílená pole kamene jen do podrobné varianty',()=>{
  const { material }=vysehradRock({addSeg:vi.fn(),addNavigationObstacle:vi.fn()});
  const compile=()=>{
    const shader={uniforms:{},vertexShader:'',fragmentShader:'#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>'};
    material.onBeforeCompile(shader as never,undefined as never);
    return shader;
  };
  const key=material.customProgramCacheKey();
  expect(compile().fragmentShader).not.toContain('vyDetail');
  const layers={color:{},detail:{},means:[new Vector3(1,1,1)]};
  material.setStone(layers as never);
  const ultra=compile();
  expect(ultra.uniforms).toMatchObject({vyColor:{value:layers.color},vyDetail:{value:layers.detail}});
  expect(ultra.fragmentShader).toContain('roughnessFactor=mix');
  expect(ultra.fragmentShader.match(/texture\(vy/g)).toHaveLength(2);
  expect(ultra.fragmentShader).toContain('abs(fract(across)-axis)');
  expect(ultra.fragmentShader).not.toContain('abs(vyNoise(');
  expect(material.customProgramCacheKey()).not.toBe(key);
  material.setStone();
  expect(material.customProgramCacheKey()).toBe(key);
  expect(compile().fragmentShader).not.toContain('vyDetail');
  material.dispose();
});

it('vede stejné řady kamenů od portálu k portálu bez zlomu ve vrcholu klenby',()=>{
  for (const level of [0,1,2]) {
    const g=rockGeometry(level), {position,kind,uv}=g.attributes;
    const rings=new Map<number,Set<number>>();
    for (let i=0;i<position.count;i++) {
      if (kind.getX(i)!==5 || position.getY(i)===0) continue;
      const s=uv.getX(i);
      if (!rings.has(s)) rings.set(s,new Set());
      rings.get(s)!.add(uv.getY(i));
    }
    expect(rings.size).toBe(6);
    const rows=[...rings.values()].map(set=>[...set].sort((a,b)=>a-b));
    expect(rows[0]).toHaveLength([21,13,11][level]);
    expect(rows[0][rows[0].length-1]).toBeGreaterThan(11);
    for(const row of rows) expect(row).toEqual(rows[0]);
    g.dispose();
  }
});
