import { florencTop } from '../../src/world/florencMuseumPlan';
import { expect, it } from 'vitest';
import { buildTileGeometry, buildTileQuadrants } from '../../src/world/buildingGeometry';
import { readFileSync } from 'node:fs';
import { roofFile } from '../lib/ipr-catalog.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile,decodeBase,decodeTerrain } from '../../src/data/worldCodec.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { sampleHeight } from '../../src/world/heightfield';
import { Collision } from '../../src/world/Collision';
import { museumPoint, MUSEUM_CENTRE, MUSEUM_WINGS } from '../../src/world/florencMuseumPlan';
import { ANTONIN_NAVE, portalPoint } from '../../src/world/antoninPlan';
import { iprCollisionTop } from '../../src/world/iprRoof';
import { WIEHL } from '../../src/world/wiehl';
import { KORUNA } from '../../src/world/koruna';
import museum from '../../src/data/florencRoof.json';
import church from '../../src/data/antoninRoof.json';
import palace from '../../src/data/korunaRoof.json';

const read=p=>Uint8Array.from(readFileSync('public/data/'+p)).buffer;
const terrain=decodeTerrain(read('terrain.bin')),height=(x,z)=>sampleHeight(terrain,x,z);
const passage=passagePlanner(decodeBase(read('world/base.bin')).passages.filter(isBuildingPassage),height);

// Krátké paprsky protínají pouze zkoušenou zeď. Kóty vycházejí z kresby,
// včetně zvýšeného pásu do náměstí, obou štítů lodi a stupňů Wiehlových štítů.
function model(tile,id,ipr=false) {
  const file='t_'+tile+'.bin';
  const rec=decodeTile(read('world/'+file)).buildings.find(b=>b.id===id);
  const feet=Array.from({length:rec.p.length/2},(_,i)=>height(rec.p[2*i],rec.p[2*i+1]));
  const base=Math.min(...feet), top=florencTop(id)??Math.max(...feet)+rec.h;
  const rings=[rec.p,...rec.holes??[]];
  const info={rec,base,top,passage:passage(rings)};
  if(ipr) {
    const roof=fitIprRoof(rec,decodeIprTile(read('ipr-3d/'+roofFile(file)),0,1).get(1235),base);
    info.iprRoof=roof;
    info.collisionTop=iprCollisionTop(roof,top);
    expect(roof.eave).toBeCloseTo(35.83436,4);
  }
  const collision=new Collision({bbox:{minX:0,minZ:-1500,maxX:1500,maxZ:1000},heightAt:height,water:{pool:()=>0,levels:[0]}},{walls:[],deckAt:()=>null});
  collision.addTile(tile,[info],[]);
  const geometry=id===WIEHL ? buildTileQuadrants([{...info}],()=>false,250,750) : [buildTileGeometry([{...info}],()=>false)];
  collision.syncWiehl(tile,geometry);
  const {position,normal,index}=geometry.find(Boolean);
  function edge([x,z],[u,v],expected,at=.5,depth=.1) {
    const dx=u-x,dz=v-z,len=Math.hypot(dx,dz),cx=x+dx*at,cz=z+dz*at;
    // Řez skutečnou sítí v místě sondy. Pouze svislé plochy rovnoběžné se zdí.
    let drawn=-Infinity;
    for(let i=0;i<index.length;i+=3) {
      const a=3*index[i];
      if(Math.abs(normal[a+1])>.001 || Math.abs(normal[a]*dx+normal[a+2]*dz)>.001*len) continue;
      if(Math.abs((position[a]-cx)*dz-(position[a+2]-cz)*dx)>depth*len) continue;
      for(let j=0;j<3;j++) {
        const b=3*index[i+j],c=3*index[i+(j+1)%3];
        const from=(position[b]-cx)*dx+(position[b+2]-cz)*dz;
        const to=(position[c]-cx)*dx+(position[c+2]-cz)*dz;
        if(from===to || from*to>0) continue;
        drawn=Math.max(drawn,position[b+1]+(position[c+1]-position[b+1])*from/(from-to));
      }
    }
    const radius=Math.min(.11,depth+.005);
    const ray=y=>collision.rayDistance3d(cx-radius*dz/len,y,cz+radius*dx/len,cx+radius*dz/len,y,cz-radius*dx/len);
    expect(Number.isFinite(drawn)).toBe(true);

    const msg=id+' '+cx.toFixed(2)+','+cz.toFixed(2)+' y='+expected;
    if(!ipr) expect.soft(Math.abs(drawn-expected),msg+" kresba "+drawn).toBeLessThan(.15);
    expect.soft(ray(drawn-.29),msg+' pod').not.toBeNull();
    expect.soft(ray(drawn+.29),msg+' nad').toBeNull();
  }
  return {edge,base,rings,info,collision,geometry};
}

it('Florenc – obě křídla, atiky, střed, šikmý štít a osm hran apsidy',()=>{
  const {edge}=model('2_-1',MUSEUM_CENTRE);
  const wing=model('2_-1',MUSEUM_WINGS);
  const y=museum.centreEave-terrain.waterLevelAsl, w=museum.wingEave-terrain.waterLevelAsl;
  for(const sign of [-1,1]) {
    const p=(s,d)=>museumPoint(sign*s,d);
    for(const f of [.1,.3,.5,.7,.9]) edge(p(0,.45),p(6.45,.45),y+(1-f)*(museum.pediment-museum.centreEave),f);
    edge(p(6.45,.45),p(6.45,-24.5),y);
    wing.edge(p(6.45,-5.6),p(29.2,-5.6),museum.attic-terrain.waterLevelAsl,.5,.24);
    wing.edge(p(6.45,-22.4),p(29.2,-22.4),w);
    wing.edge(p(29.2,-5.6),p(29.2,-22.4),w);
  }
  const apse=i=>museumPoint(6.45*Math.cos(i*Math.PI/8),-24.5-5.4*Math.sin(i*Math.PI/8));
  for(let i=0;i<8;i++) edge(apse(i),apse(i+1),y);
});

it('Antonín – osm stěn věží, boční zdi a oba šikmé štíty',()=>{
  const {base,edge}=model('1_-3',ANTONIN_NAVE);
  for(const sign of [-1,1]) {
    const tower=model('1_-3',sign<0?456174860:456174863);
    const p=(s,d)=>portalPoint(sign*7.65+s,d),y=tower.base+church.towerEave;
    for(const x of [-3.04,3.04]) tower.edge(p(x,-.12),p(x,6.12),y);
    for(const d of [-.12,6.12]) tower.edge(p(-3.04,d),p(3.04,d),y);
    edge(portalPoint(sign*10.4,0),portalPoint(sign*10.4,-35.6),base+church.naveEave);
    for(const d of [.04,-35.6]) for(const f of [.1,.3,.5,.7,.9])
      edge(portalPoint(0,d),portalPoint(sign*10.4,d),base+church.naveRidge-f*(church.naveRidge-church.naveEave),f);
  }
});

it.each([[KORUNA,false],[WIEHL,false],[WIEHL,true]])('obvod a otevřený průchod %i, IPR %s',(id,ipr)=>{
  const {base,edge,rings,info,collision}=model(id===KORUNA?'0_0':'0_1',id,ipr);
  const y=id===KORUNA?base+palace.prikopy-palace.foot:35.83436;
  for(const ring of rings) for(let i=0;i<ring.length;i+=2) {
    const j=(i+2)%ring.length,a=[ring[i],ring[i+1]],b=[ring[j],ring[j+1]];
    if(id===WIEHL && ring===rings[0] && (i===0||i===6)) {
      const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const centres=i===6?[len/2]:[2.8,len-3.1];
      for(const s of centres) for(const offset of [-2,-1,0,1,2]) {
        const rise=Math.abs(offset)>1.65?1.8:5.7-Math.abs(offset)*1.9/1.65;
        edge(a,b,y+rise,(s+offset)/len);
      }
      edge(a,b,y,i===0?.5:.1);
    } else edge(a,b,id===KORUNA && i>=34 && i<48?base+palace.square-palace.foot:y);
  }
  if(id===KORUNA) {
    const [x,z,drum]=palace.tower;
    const at=(i,r)=>[x+r*Math.cos(i*Math.PI/16),z+r*Math.sin(i*Math.PI/16)];
    for(let i=0;i<32;i++) {
      edge(at(i,3.8),at(i+1,3.8),base+drum-palace.foot,.5,.01);
      edge(at(i,3.62),at(i+1,3.62),base+palace.peak-1.6-palace.foot,.5,.01);
    }
  }
  const openings=Object.entries(info.passage.opens[0]);
  expect(openings.length).toBe(id===KORUNA?2:1);
  for(const [index,[[from,to]]] of openings) {
    const i=2*Number(index),p=rings[0],dx=p[i+2]-p[i],dz=p[i+3]-p[i+1],len=Math.hypot(dx,dz);
    const x=p[i]+dx*(from+to)/(2*len),z=p[i+1]+dz*(from+to)/(2*len);
    expect(collision.resolve(x,z,.35,height(x,z)).hit).toBe(false);
  }
});

it('Wiehl – pozdní příchod IPR, snížení detailu, návrat a uvolnění dlaždice',()=>{
  const key='0_1', plain=model(key,WIEHL), detailed=model(key,WIEHL,true);
  const {collision,rings:[p]}=plain;
  const x=(p[4]+p[6])/2,z=(p[5]+p[7])/2;
  const hit=()=>collision.rayDistance3d(x-.06,42.06,z-.06,x+.06,42.06,z+.06)!==null;
  expect(hit()).toBe(false);
  collision.syncWiehl(key,detailed.geometry);
  expect(hit()).toBe(true);
  collision.syncWiehl(key,undefined); // Pouhá výměna vzdálené sítě.
  expect(hit()).toBe(true);
  collision.syncWiehl(key,plain.geometry);
  expect(hit()).toBe(false);
  collision.syncWiehl(key,detailed.geometry);
  expect(hit()).toBe(true);
  collision.removeTile(key);
  expect(hit()).toBe(false);
});
