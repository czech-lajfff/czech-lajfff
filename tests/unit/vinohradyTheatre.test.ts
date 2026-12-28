import { MODEL_PANE } from '../../src/world/shopRooms';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import h from '../../src/data/vinohradyTheatreRoof.json';
import { buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport, packWalkableRoofFaces, simplifyLodList } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { isVinohradyTheatre, point, THEATRE, theatreTop } from '../../src/world/vinohradyPlan';

const terrain=decodeTerrain(readFileSync('public/data/terrain.bin'));
const heightAt=(x:number,z:number)=>sampleHeight(terrain,x,z);
const placed=decodeTile(readFileSync('public/data/world/t_2_2.bin')).buildings.filter(b=>isVinohradyTheatre(b.id)).map(rec=>{
  const feet=Array.from({length:rec.p.length/2},(_,i)=>heightAt(rec.p[i*2],rec.p[i*2+1]));
  return {rec,base:Math.min(...feet),top:theatreTop(rec.id,rec.p)!};
});
const lod=decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t=>t.tx===2&&t.tz===2)!;
const distant=lod.buildings.filter(b=>isVinohradyTheatre(b.id)).map(b=>({b,base:placed.find(p=>p.rec.id===b.id)!.base,tx:2,tz:2}));
const near=buildTileGeometry(placed,()=>false)!;
const far=buildLodGeometry(simplifyLodList(distant,500))!;
const ground={bbox:{minX:1000,minZ:1000,maxX:1500,maxZ:1500},heightAt,water:{pool:()=>0,levels:[0]}};
const collision=new Collision(ground as never,{walls:[],deckAt:()=>null} as never);
collision.addTile('vinohrady',placed,[],packWalkableRoofFaces(placed));

it.each([['detail',near],['LOD',far]] as const)('Vinohrady – %s má správné líce, kóty a noční okna',(_,g)=>{
  expect(placed).toHaveLength(9);
  expect(distant).toHaveLength(4);
  const {position:p,normal:n,index,extra}=g;
  expect(index.length/3).toBeLessThanOrEqual(g===near?3000:600);
  const ys=Array.from(p).filter((_,i)=>i%3===1).map(v=>v+terrain.waterLevelAsl);
  for(const height of Object.values(h)) if(typeof height==='number') expect(ys.some(y=>Math.abs(y-height)<.001)).toBe(true);
  const directions=new Set<string>();
  for(let i=0;i<index.length;i+=3) {
    const a=3*index[i],b=3*index[i+1],c=3*index[i+2];
    if(Math.abs(n[a+1])>.001) continue;
    const nx=(p[b+1]-p[a+1])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c+1]-p[a+1]);
    const nz=(p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]);
    expect((nx*n[a]+nz*n[a+2])/Math.hypot(nx,nz)).toBeCloseTo(1);
    const x=p[a]-1122.15,z=p[a+2]-1273.1;
    const front=(-.273*n[a]+n[a+2])/Math.hypot(1,.273);
    if(g===far ? extra[a/3*4+2]===0 : extra[a/3*4+2]>2 || extra[a/3*4+2]===MODEL_PANE) {
      if(Math.abs(front)<.01) directions.add(n[a]<0?'west':'east');
      else if(front<0) directions.add('rear');
      else if(Math.abs(z-.273*x)<.1) directions.add('front');
    }
  }
  expect(directions).toEqual(new Set(['front','rear','west','east']));
});

it('Vinohrady – obvod zastaví chodce a ponechá volný chodník',()=>{
  const {position:p,normal:n,index}=near;
  expect(placed.filter(b=>b.rec.id===29199147).map(b=>b.top+terrain.waterLevelAsl).sort()).toEqual([h.west,h.east]);
  let samples=0;
  for(let i=0;i<index.length;i+=3) {
    const edge=[index[i]*3,index[i+1]*3,index[i+2]*3].filter(k=>p[k+1]+terrain.waterLevelAsl<240);
    if(edge.length!==2) continue;
    const [a,b]=edge,dx=p[b]-p[a],dz=p[b+2]-p[a+2],len=Math.hypot(dx,dz);
    const midX=p[a]+dx/2, midZ=p[a+2]+dz/2;
    expect(collision.buildingSurfaceAt(midX-.1*n[a],midZ-.1*n[a+2])).toBeDefined();
    expect(collision.buildingSurfaceAt(midX+.1*n[a],midZ+.1*n[a+2])).toBeUndefined();
    for(let d=.4;d<len-.4;d+=.15) {
      const probe=(r:number)=>collision.resolve(p[a]+d*dx/len+r*n[a],p[a+2]+d*dz/len+r*n[a+2],.35,59).hit;
      expect(probe(.33)).toBe(true);
      expect(probe(.37)).toBe(false);
      samples++;
    }
  }
  expect(samples).toBeGreaterThan(1100);
});

it('Vinohrady – střecha sleduje oba boky, nárožní nástavby, světlík a provaziště',()=>{
  for(const [s,d,y] of [[-13,-21,h.west],[13,-21,h.east],
    [-15.5,-8.5,h.westMansardTop],[15.8,-8.4,h.eastMansardTop],[0,-23,h.lanternRidge],[0,-46,h.stageRidge],[0,-59,h.rearRidge]]) {
    const [x,z]=point(s,d);
    expect(collision.groundAt(x,z,110).y+terrain.waterLevelAsl).toBeCloseTo(y,2);
  }
});

it('Vinohrady – skutečné plochy střech nemají sklon přes 82 stupňů',()=>{
  const roof=buildWalkableRoofSupport(placed.find(p=>p.rec.id===THEATRE)!)!;
  let steepest=0;
  for(let i=0;i<roof.length;i+=9) {
    const ux=roof[i+3]-roof[i], uy=roof[i+4]-roof[i+1], uz=roof[i+5]-roof[i+2];
    const vx=roof[i+6]-roof[i], vy=roof[i+7]-roof[i+1], vz=roof[i+8]-roof[i+2];
    const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
    steepest=Math.max(steepest,Math.atan2(Math.hypot(nx,nz),Math.abs(ny))*180/Math.PI);
  }
  expect(steepest).toBeGreaterThan(70);
  expect(steepest).toBeLessThanOrEqual(82);
});

it('Vinohrady – chodec z nárožní střechy nevstoupí pod nástavbu',()=>{
  const roofY=h.ridge-terrain.waterLevelAsl;
  for(const [s,front] of [[-15.5,-5.4],[15.8,-5.3]]) {
    for(const roofAware of [false,true]) {
      let y=roofY, stopped=false;
      for(let d=front+.6;d>=front-.4;d-=.05) {
        const [x,z]=point(s,d);
        const result=collision.resolve(x,z,.35,y,1.8,undefined,roofAware);
        if(result.hit) { stopped=true; break; }
        y=collision.groundAt(result.x,result.z,y).y;
        expect(y).toBeCloseTo(roofY,2);
      }
      expect(stopped).toBe(true);
    }
    const [x,z]=point(s,front-2);
    expect(collision.groundAt(x,z,roofY).y).toBeLessThan(roofY-.5);
  }
});

it('Vinohrady – svislé kolize končí u okapu i pod nástavci',()=>{
  function ray(s:number,d:number,ds:number,dd:number,asl:number) {
    const [x,z]=point(s-ds,d-dd),[u,v]=point(s+ds,d+dd);
    const y=asl-terrain.waterLevelAsl;
    return collision.rayDistance3d(x,y,z,u,y,v);
  }
  expect.soft(ray(0,-63,0,.5,259)).toBeNull();
  // Krátká sonda ani na vnitřním konci nedosáhne na svah střechy 10 cm nad okapem.
  for(const [s,d,eave] of [[0,0,h.eave],[0,-37,h.stageEave],[0,-42,h.stageUpperEave],
    [0,-16,h.lanternEave],[0,-63,h.rearEave],[7.15,0,263.1],[14,-3.5,h.eave]]) {
    expect(ray(s,d,0,.05,eave-.1)).toBeCloseTo(.05);
    expect.soft(ray(s,d,0,.05,eave+.1),`nad okapem ${s},${d}`).toBeNull();
  }
  for(const s of [-14,14]) {
    expect(ray(s,-4.38,0,.05,h.ridge-.19)).toBeCloseTo(.05);
    expect(ray(s,-4.38,0,.05,h.ridge+.1)).toBeNull();
    expect(ray(s,-4.38,0,.05,h.ridge-.48)).toBeNull();
  }
  for(const [s,eave] of [[-16,h.west],[16,h.east]]) {
    expect(ray(s,-24,.05,0,eave-.1)).toBeCloseTo(.05);
    expect(ray(s,-24,.05,0,eave+.1)).toBeNull();
  }
});

it('Vinohrady – jednotlivé tabule včetně oblouků mají jeden klíč světla, střecha není průchod',()=>{
  const keys=new Set<string>();
  for(let i=0;i<near.index.length;i+=3) {
    const ids=Array.from(near.index.slice(i,i+3));
    const a=ids[0]*4;
    if(near.extra[a+2]===MODEL_PANE) {
      const key=near.extra.slice(a,a+4).join(',');
      for(const id of ids) expect(near.extra.slice(id*4,id*4+4).join(',')).toBe(key);
      keys.add(key);
    }
    if(near.position[ids[0]*3+1]+terrain.waterLevelAsl>h.eave && near.normal[ids[0]*3+1]>.1)
      expect(near.extra[a+1]).toBe(-1);
  }
  expect(keys.size).toBe(10);
});
