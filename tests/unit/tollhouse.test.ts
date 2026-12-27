import { Mesh, Ray, Vector3, OrthographicCamera, MeshDepthMaterial } from 'three';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { NearFacadeIndex } from '../../src/world/nearFacadeIndex';
import { Buildings } from '../../src/world/Buildings';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { buildTileQuadrants, buildLodGeometry, packWalkableRoofFaces } from '../../src/world/buildingGeometry';
import { COVER } from '../../src/world/roofDetails';
import { PORTAL_STONE } from '../../src/world/passageShape';
import { southRail, landing, quaySteps, southWall, tollhouseOverview, tollhousePart, tollPoint, tollWing } from '../../src/world/tollhousePlan';

const t = decodeTerrain(readFileSync('public/data/terrain.bin'));
const base = decodeBase(readFileSync('public/data/world/base.bin'));
fitStartTerrain(t,base);
levelStreetGround(t);
const heightAt = (x:number,z:number) => sampleHeight(t,x,z);
const data = decodeTile(readFileSync('public/data/world/t_-2_-1.bin'));
const parts = data.buildings.filter(b=>tollhousePart(b.id)).map(rec=>({rec,base:0,top:rec.h}));

it('mýtnice má tři křídla, střízlivý rozpočet a stejné hřebeny v obou vzdálenostech',()=>{
  expect(parts).toHaveLength(3);
  const near=buildTileQuadrants(parts,()=>false,-750,-250).find(Boolean)!;
  const overview=tollhouseOverview([]);
  expect(overview).toHaveLength(3);
  expect(tollhouseOverview(overview)).toHaveLength(0);
  const far=buildLodGeometry(overview.map(b=>({b,base:0,tx:-2,tz:-1})))!;
  const tags=near.extra.filter((_,i)=>i%4===3);
  expect(near.extra.filter((v,i)=>i%4===2 && v===COVER.tile)).toHaveLength(20);
  expect(tags.some(v=>v>=PORTAL_STONE.plain)).toBe(true);
  expect(tags.some(v=>v>=1 && v<6)).toBe(true);
  expect(near.index.length/3).toBeLessThanOrEqual(1500);
  expect(far.index.length/3).toBeLessThanOrEqual(72);
  for(const geo of [near,far]) {
    expect(geo.position.every(Number.isFinite)).toBe(true);
    const ys=geo.position.filter((_,i)=>i%3===1);
    expect(Math.max(...ys)).toBeCloseTo(8.2);
    expect(Math.min(...ys)).toBeLessThan(0);
  }
  expect(packWalkableRoofFaces(parts)?.length).toBe(10*9);
});

it('z Klárova zůstává jen silueta, přiblížení přes řeku vybere všechny tři díly najednou',()=>{
  const quads=buildTileQuadrants(parts,()=>false,-750,-250);
  const g=quads.find(Boolean)!;
  const scene=new Buildings(JSON.parse(readFileSync('public/data/world/index.json','utf8')));
  scene.addTile('-2,-1',-2,-1,[],quads);
  const mesh=scene.group.children.find(m=>m.name.startsWith('btile:')) as Mesh;
  const count=()=>mesh.geometry.drawRange.count;
  expect(g.near).toHaveLength(3);
  const first=g.near![0].fade![0];
  const fade=()=>mesh.geometry.attributes.lodDoor.getX(first);
  for(const cam of [new Vector3(-784,6,-423),new Vector3(-788,34,-425),new Vector3(-725,67,-434)]) {
    scene.updateLod(cam);
    expect(count()/3).toBe(70);
  }
  const bank=new Vector3(-511,6.6,-233);
  scene.updateLod(bank,3500,Buildings.LOD0_DIST,undefined,0,0,6.3);
  expect(count()).toBe(g.index.length);
  expect(fade()).toBe(0);
  scene.updateLod(bank);
  expect(count()/3).toBe(70);
  for(const d of [69,75,82,89,82,75,69,30]) {
    const [x,z]=tollPoint(8,d);
    scene.updateLod(new Vector3(x,4,z));
    expect(count()).toBe(g.index.length);
    expect(fade()).toBe(Math.max(0,Math.round(16*(d-67.5)/22.5)));
  }
  scene.removeTile('-2,-1');
});

it('zábradlí a schody prodlouží jen stávající stín do 30 m, bez kamenů a říms',()=>{
  const quads=buildTileQuadrants(parts,()=>false,-750,-250),g=quads.find(Boolean)!;
  const scene=new Buildings(JSON.parse(readFileSync('public/data/world/index.json','utf8')));
  scene.addTile('-2,-1',-2,-1,[],quads);
  const mesh=scene.group.children.find(m=>m.name.startsWith('btile:')) as Mesh;
  const light=new OrthographicCamera(-20,20,20,-20,1,600), depth=new MeshDepthMaterial();
  light.position.set(-662,244,-138);
  light.lookAt(-662,4,-318);
  light.updateMatrixWorld();
  const expected=g.near!.flatMap(r=>Array.from(g.index.slice(r.start,r.start+(r.shadowCount??0))));
  expect(expected.length/3).toBe(80+30+210);
  for(const d of [15,26,31,75,95,26,15]) {
    const [x,z]=tollPoint(8,d);
    scene.updateLod(new Vector3(x,4,z));
    const {drawRange,index,attributes}=mesh.geometry, visible=drawRange.count;
    expect(visible).toBe(d<90 ? g.index.length : g.detail!.start);
    expect(!!mesh.customDepthMaterial).toBe(d===26);
    if(d===26) {
      expect(mesh.material).toBe(scene.material);
      const warmup=scene.shadowWarmup();
      expect(warmup.depthMaterial).toBe(mesh.customDepthMaterial);
      expect(warmup.geometry).toBe(mesh.geometry);
      expect(warmup.material).toBe(mesh.material);
      for(const r of g.near!) if(r.shadowCount) expect(attributes.lodDoor.getX(r.fade![0])).toBe(8);
    }
    const args=[null,mesh,light,light,mesh.geometry,depth,null] as unknown as Parameters<Mesh['onBeforeShadow']>;
    mesh.onBeforeShadow(...args);
    expect(drawRange.count).toBe(g.detail!.start+(d<30?expected.length:0));
    if(d<30) expect(Array.from(index!.array.slice(g.detail!.start,drawRange.count))).toEqual(expected);
    mesh.onAfterShadow(...args);
    expect(drawRange.count).toBe(visible);
  }
  scene.removeTile('-2,-1');
});

it('na celé dlaždici Klárova se stín řídí obalem mýtnice i po ořezu vzdálených pásů',()=>{
  const placed=data.buildings.map(rec=>({rec,base:0,top:rec.h}));
  const quads=buildTileQuadrants(placed,isHiddenBuilding,-750,-250,t);
  const q=quads.findIndex(g=>g?.near?.some(r=>r.shadowCount)),g=quads[q]!;
  expect(g.strips!.length).toBeGreaterThan(1);
  const scene=new Buildings(JSON.parse(readFileSync('public/data/world/index.json','utf8')));
  scene.addTile('-2,-1',-2,-1,[],quads);
  const mesh=scene.group.children.find(m=>m.name==='btile:-2,-1:'+q) as Mesh;
  const depth=new MeshDepthMaterial(),end=g.detail!.start;
  let trimmed=false;
  for(const size of [20,45]) for(const [dx,dz] of [[0,180],[180,0],[-120,-120]]) {
    const light=new OrthographicCamera(-size,size,size,-size,1,600);
    const shadow=(distance:number,x:number,z:number)=>{
      const [cx,cz]=tollPoint(8,distance);
      scene.updateLod(new Vector3(cx,4,cz));
      light.position.set(x+dx,244,z+dz);
      light.lookAt(x,4,z);
      light.updateMatrixWorld();
      const args=[null,mesh,light,light,mesh.geometry,depth,null] as unknown as Parameters<Mesh['onBeforeShadow']>;
      mesh.onBeforeShadow(...args);
      const {start,count}=mesh.geometry.drawRange;
      const tris=Array.from(mesh.geometry.index!.array.slice(start,start+count));
      mesh.onAfterShadow(...args);
      return {end:start+count,tris};
    };
    const far=shadow(31,-662,-318), close=shadow(10,-662,-318);
    if(far.end<end) trimmed=true;
    const extra=Array.from(mesh.geometry.index!.array.slice(end,end+320*3));
    expect(close.tris.length).toBe(far.tris.length+320*3);
    const triangles=(a:number[])=>{
      const result:string[]=[];
      for(let i=0;i<a.length;i+=3) result.push(a.slice(i,i+3).join(','));
      return result.sort();
    };
    expect(triangles(close.tris)).toEqual(triangles(far.tris.concat(extra)));
    expect(shadow(10,-585,-483)).toEqual(shadow(31,-585,-483));
  }
  expect(trimmed).toBe(true);
  scene.removeTile('-2,-1');
});

it('přiblížení nepřitáhne sousední římsy a u běžné dlaždice nemění dosah ani index',()=>{
  const cam={x:170,y:0,z:0},at={x:0,y:0,z:0,start:6,count:3};
  for(const zoom of [true,false]) {
    const index=Uint16Array.of(0,1,2,3,4,5,6,7,8);
    const near=new NearFacadeIndex([zoom ? {...at,fade:[6,3]} : at],index,3);
    const draw=(x:number,radius:number)=>{
      const close=x<60;
      near.select({...cam,x},60,index,false,radius,close);
      return Array.from(index.slice(0,close || near.count ? near.start+near.count : 3));
    };
    expect(draw(170,240)).toEqual(zoom ? [0,1,2,6,7,8] : [0,1,2]);
    expect(draw(20,240)).toEqual([0,1,2,3,4,5,6,7,8]);
    expect(draw(170,60)).toEqual([0,1,2]);
    expect(draw(20,60)).toEqual([0,1,2,3,4,5,6,7,8]);
  }
});

it('kameny jižní zdi a terasy mají od malty odstup i pro pohled přes řeku',()=>{
  const {position}=buildTileQuadrants(parts,()=>false,-750,-250).find(Boolean)!;
  const [x,z]=tollPoint(0,0),[u,v]=tollPoint(1,0);
  for(const {l,r,f,y} of [southWall,landing]) {
    const depths=new Set<number>();
    for(let i=0;i<position.length;i+=3) {
      const dx=position[i]-x,dz=position[i+2]-z,s=dx*(u-x)+dz*(v-z),d=dz*(u-x)-dx*(v-z)-f;
      if(s>l-.001 && s<r-.001 && position[i+1]<=y && d>=-.001 && d<.1) depths.add(Math.round(d*1000));
    }
    expect([...depths].sort((a,b)=>a-b)).toEqual([0,60]);
  }
});

it('kamenná pata je pevná a po obou schodištích lze sestoupit i vystoupat',()=>{
  const water={pool:()=>1,levels:[0,0],levelAt:()=>0};
  const c=new Collision({bbox:base.bbox,heightAt,water} as never,{walls:[],deckAt:()=>null} as never);
  c.addTile('-2,-1',parts,[],packWalkableRoofFaces(parts));
  for (const {rec} of parts) {
    const {l,r,b}=tollWing(rec.id);
    expect(c.inside(...tollPoint((l+r)/2,b/2),.2)).toBe(true);
  }
  const mid=(southRail.l+southRail.r)/2;
  expect(c.resolve(...tollPoint(mid,southRail.b-.12),.3,southWall.y).hit).toBe(true);
  expect(c.resolve(...tollPoint(mid,southRail.b-.7),.3,southWall.y).hit).toBe(false);
  // Výška nástupu pochází ze svahu, nikoli z prvního stupně.
  const path = [
    ...Array.from({length:86},(_,i)=>[21.6,-11+i/10]),
    ...Array.from({length:42},(_,i)=>[21.7+i/10,-2.5]),
  ];
  let y=heightAt(...tollPoint(21.6,-11));
  for (const [s,d] of [...path,...path.reverse()]) {
    const [x,z]=tollPoint(s,d);
    const ground=c.groundAt(x,z,y);
    const step=[landing,...quaySteps].find(t=>s>t.l+.01 && s<t.r-.01 && d>t.b+.01 && d<t.f-.01);
    expect(ground.water).toBe(false);
    expect(Math.abs(ground.y-y),JSON.stringify({s,d,y,actual:ground.y})).toBeLessThan(.2);
    if(step) expect(ground.y,JSON.stringify({s,d,y})).toBeCloseTo(Math.max(heightAt(x,z),step.y),2);
    expect(c.resolve(x,z,.3,ground.y).hit).toBe(false);
    y=ground.y;
  }
  c.removeTile('-2,-1');
  expect(c.segmentCount).toBe(0);
});

it('obě příčky a stojina zábradlí mají líc z ulice i od vody',()=>{
  const {index,position}=buildTileQuadrants(parts,()=>false,-750,-250).find(Boolean)!;
  const vertex=(i:number)=>new Vector3().fromArray(position,index[i]*3);
  for(const [s,y] of [[-3,5],[-3,4.54],[-3.46,4.7]]) for(const sign of [-1,1]) {
    const [x,z]=tollPoint(s,sign),[u,v]=tollPoint(s,0);
    const ray=new Ray(new Vector3(x,y,z),new Vector3(u-x,0,v-z).normalize());
    const hit=new Vector3();
    let found=false;
    for(let i=0;i<index.length;i+=3) {
      if(ray.intersectTriangle(vertex(i),vertex(i+1),vertex(i+2),true,hit) && hit.distanceTo(new Vector3(u,y,v))<.21) {
        found=true;
        break;
      }
    }
    expect(found,JSON.stringify({s,y,sign})).toBe(true);
  }
});

it('odkryté boky podesty i jižní zdi jsou uzavřené až ke koruně',()=>{
  const {index,position}=buildTileQuadrants(parts,()=>false,-750,-250).find(Boolean)!;
  const vertex=(i:number)=>new Vector3().fromArray(position,index[i]*3);
  for (const body of [landing,southWall]) {
    const {l,r,b,f,y}=body;
    const ring=[[l,b],[r,b],[r,f],[l,f]];
    for(let i=0;i<4;i++) {
      if(body===landing ? i===3 : i===1) continue; // styk s domkem
      const [a,u]=ring[i], [c,v]=ring[(i+1)%4];
      for(let j=0;j<20;j++) {
        const t=(j+.5)/20;
        const [x,z]=tollPoint(a+(c-a)*t,u+(v-u)*t);
        const [px,pz]=tollPoint(a+(c-a)*t+(v-u),u+(v-u)*t-(c-a));
        const dir=new Vector3(x-px,0,z-pz).normalize();
        for(let h=y-.04;h>Math.max(0,heightAt(x,z));h-=.25) {
          const point=new Vector3(x,h,z);
          const ray=new Ray(point.clone().addScaledVector(dir,-.1),dir);
          const hit=new Vector3();
          let found=false;
          for(let k=0;k<index.length;k+=3) {
            if(ray.intersectTriangle(vertex(k),vertex(k+1),vertex(k+2),true,hit) && hit.distanceTo(point)<.002) {
              found=true;
              break;
            }
          }
          expect(found,JSON.stringify({x,z,h})).toBe(true);
        }
      }
    }
  }
});
