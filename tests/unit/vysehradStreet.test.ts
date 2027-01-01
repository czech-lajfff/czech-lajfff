import { preparedTest } from '../lib/preparedTest';
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { KIND } from '../../src/roads/roadGeometry';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { decodeBase,decodeTile,decodeTerrain,unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { streetCover } from '../../tools/lib/street-cover';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { cutFloor } from '../../src/roads/cutSkirt';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround,streetHeights } from '../../src/world/streetLevels';
import { portalWalks,tunnelSurface,vysehradWays,withoutTunnelParking } from '../../src/world/vysehradStreet';
import { sampleHeight } from '../../src/world/heightfield';
import { inStreetCut, unpackCut, type PackedCut } from '../../src/world/streetCut';
import { Polyline } from '../../src/core/util';
import { tramTrack } from '../../src/transit/tramTrack';
import type { TransitRoute } from '../../src/data/types';
import data from '../../src/data/streetLevels.json';
import type { GameCtx } from '../../src/core/ctx';
import { TramOverhead } from '../../src/transit/tramOverhead';
import { CONTACT_HEIGHT } from '../../src/transit/tramWireHeight';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import type { LoadedTile } from '../../src/world/WorldStream';
import { readRiver } from '../../tools/lib/river-files.mjs';

const tile=decodeTile(readFileSync('public/data/world/t_-1_5.bin'));
const ways=[...tile.roads,...tile.rails].filter(r=>vysehradWays.has(r.id));
const terrain=decodeTerrain(readFileSync('public/data/terrain.bin'));
const base=decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin')));
fitStartTerrain(terrain,base);
levelStreetGround(terrain);

it('povolí jen čtyři vyšehradské cesty, bez změny dlaždice; data nábřeží z dávky 29, Rašínova a maska pod dlažbou k pěšině',()=>{
  const {vysehrad,...old}=data;
  expect(createHash('sha256').update(JSON.stringify(old)+'\n').digest('hex')).toBe('98ce731b2b742725395db579f26e92d0dcc0576934185dee81e1ebae81dc8d8c');
  expect(vysehradWays).toEqual(new Set([4890563,78879996,462183789,462183790]));
  expect(ways).toHaveLength(4);
  for (const r of ways) {
    expect(tunnelSurface(r).tunnel).toBeUndefined();
    expect(r.tunnel).toBe(1);
    const other={...r,id:r.id+10};
    expect(tunnelSurface(other)).toBe(other);
  }
  expect(vysehrad.cut.at).toEqual([-390,2629,2,3]);
});

it('maska je celá zakrytá, podklad nikde nevyčnívá přes ulici o více než 2 cm',()=>{
  const cut={...terrain.cut!,...unpackCut(data.vysehrad.cut as PackedCut)!};
  const cover=streetCover({...terrain,cut},new RoadIndex(readRoads()));
  expect(cover.area).toBeGreaterThan(700);
  expect(cover.holes).toEqual([]);
  expect(cover.pokes).toEqual([]);
  expect(cover.under.filter(p=>p.over>0.02)).toEqual([]);
},30000);

it('udrží společnou výšku silnice, chodníku, kolejí a plynulý nájezd oběma směry',()=>{
  const street=streetHeights(terrain,{minX:-500,maxX:0,minZ:2500,maxZ:3000})!;
  const check=(path:Polyline,id:number,lo:number,hi:number)=>{
    const y=street(id)!;
    let last=NaN,worst=0,delta=0;
    for(let s=lo;s<hi;s+=0.1){
      const [x,z]=path.sample(s), h=sampleHeight(terrain,x,z);
      if(z>=2651&&z<=2689) {
        expect(h).toBeGreaterThan(6.5);
        expect(h).toBeLessThan(6.7);
      }
      if(Number.isFinite(last)) worst=Math.max(worst,Math.abs(h-last));
      delta=Math.max(delta,Math.abs(h-y(x,z)));
      last=h;
    }
    expect.soft(worst).toBeLessThan(0.06);
    expect.soft(delta).toBeLessThan(0.02);
  };
  for(const r of ways){
    const path=new Polyline(Array.from(r.p));
    check(path,r.id,0,path.length);
  }
  const routes:TransitRoute[]=JSON.parse(readFileSync('public/data/transit.json','utf8')).routes;
  let count=0;
  for(const r of routes) if(r.mode==='tram') for(const v of r.variants){
    const path=new Polyline(tramTrack(r,v)),{d,s}=path.project(-365,2670);
    if(d>6) continue;
    check(path,462183789,s-48,s+48);
    count++;
  }
  expect(count).toBeGreaterThanOrEqual(8);
});


it('trolej vede souvisle nad oběma kolejemi a hráč i auto projdou v obou směrech',()=>{
  const land=new Terrain(terrain,base.bbox,new RiverMask(base.water,readRiver(),base.bbox),1);
  const collision=new Collision(land,new Bridges({...base,bridges:[],bridgeRails:[]},land));
  const geo=new RoadIndex(readRoads()).build(tile,terrain);
  collision.setRaisedRoads('-1,5',raisedOf(geo),{minX:-500,maxX:0,minZ:2500,maxZ:3000});
  const listeners:((t:LoadedTile)=>void)[]=[];
  const overhead=new TramOverhead({terrain:land,collision,world:{onTileLoaded:listeners,onTileUnloaded:[],tilesNear:()=>[],forEachTile:()=>{}}} as unknown as GameCtx);
  for(const f of listeners)f({key:'-1,5',tx:-1,tz:5,data:tile} as LoadedTile);
  const wires=overhead['tiles'].get('-1,5')!;
  for(const r of ways){
    const path=new Polyline(Array.from(r.p));
    for(const dir of [1,-1]){
      let last=NaN;
      for(let m=0;m<path.length;m+=0.2){
        const [x,z]=path.sample(dir<0?path.length-m:m), y=collision.groundAt(x,z).y;
        expect(Math.abs(y-land.heightAt(x,z))).toBeLessThan(0.05);
        if(Number.isFinite(last))expect(Math.abs(y-last)).toBeLessThan(0.05);
        last=y;
        if(r.t==='tram'){
          const wire=wires.find(({a,b})=>Math.abs(Math.hypot(x-a[0],z-a[2])+Math.hypot(x-b[0],z-b[2])-Math.hypot(a[0]-b[0],a[2]-b[2]))<0.0001)!;
          const {a,b}=wire;
          const h=a[1]+(b[1]-a[1])*(z-a[2])/(b[2]-a[2]);
          expect(Math.abs(h-y-CONTACT_HEIGHT)).toBeLessThan(0.05);
        } else expect(collision.resolve(x,z,r.t==='footway'?0.35:1.1,y).hit).toBe(false);
      }
    }
  }
  expect(ways.every(r=>r.tunnel===1)).toBe(true);
},30000);

it('odstraní parkování v opěrných zdech i v předpolí obou portálů bez změny zdrojové dlaždice',()=>{
  const original=tile.cars!.slice(), kept=withoutTunnelParking(tile.cars!);
  expect(tile.cars).toEqual(original);
  const removed=[];
  for(let i=0;i<original.length;i+=3) {
    if (!kept.some((x,j)=>j%3===0 && x===original[i] && kept[j+1]===original[i+1])) removed.push(Math.round(original[i+1]*10));
  }
  expect(removed.sort()).toEqual([26316,26321,26371,26935,26935]);
  // I když střed leží za koncem výřezu, příď vozu do něj ještě zasahuje.
  expect(withoutTunnelParking(new Float32Array([-361,2712,0,-361,2712,Math.PI/2]))).toEqual(new Float32Array([-361,2712,Math.PI/2]));
});

it('podlaha u nábřeží nevyčnívá z výřezu k řece ani nad ulici',()=>{
  const cut=terrain.cut!;
  const floor=cutFloor(terrain,{minX:-500,maxX:0,minZ:2500,maxZ:3000});
  let count=0, high=-Infinity;
  for (const t of floor) {
    if(t[2]<2620 || t[2]>2720 || t[0]<-410 || t[0]>-340) continue;
    count++;
    for (let k=0;k<9;k+=3) {
      const [x,y,z]=t.slice(k,k+3);
      high=Math.max(high,y);
      const near=[-0.5,0.5].some(dx=>[-0.5,0.5].some(dz=>inStreetCut(cut,x+dx,z+dz)));
      expect(near,[x,y,z].join(',')).toBe(true);
    }
  }
  expect(count).toBeGreaterThan(0);
  expect(high).toBeLessThan(6.6);
});

preparedTest('na obou předpolích spojuje dlažbu a vozovku průběžná obruba', 2, function* () {
  const material=new MeshBasicMaterial();
  const index=new RoadIndex(readRoads());
  yield;
  const surfaces=index.build(tile,terrain).flatMap(g=>{
    if(!g) return [];
    const geometry=new BufferGeometry();
    geometry.setAttribute('position',new BufferAttribute(g.position,3));
    geometry.setAttribute('road',new BufferAttribute(g.road,4));
    geometry.setIndex(new BufferAttribute(g.index,1));
    return [new Mesh(geometry,material)];
  });
  yield;
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0));
  const sample=(x:number,z:number)=>{
    ray.ray.origin.set(x,15,z);
    const hit=ray.intersectObjects(surfaces,false)[0];
    const road=(hit.object as Mesh).geometry.attributes.road;
    return {y:hit.point.y,kind:(road.getW(hit.face!.a)>>8)&15};
  };
  for (const rows of portalWalks) for (let i=1;i<rows.length;i++) {
    const a=rows[i-1], b=rows[i];
    for(const f of [0.2,0.5,0.8]){
      const x=a[2]+(b[2]-a[2])*f, z=a[0]+(b[0]-a[0])*f;
      const walk=sample(x-0.4,z),edge=sample(x-0.08,z),lane=sample(x+0.12,z);
      expect([walk.kind,edge.kind],String(z)).toEqual([KIND.sidewalk,KIND.curb]);
      expect(Math.abs(walk.y-edge.y)).toBeLessThan(0.01);
      expect(walk.y-lane.y,String(z)).toBeGreaterThan(0.04);
      expect(walk.y-lane.y,String(z)).toBeLessThan(0.18);
    }
  }
  for(const mesh of surfaces) mesh.geometry.dispose();
  material.dispose();
});
