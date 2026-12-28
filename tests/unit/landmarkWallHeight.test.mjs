import { THEATRE, blocks, upperStage, lantern, pylons, point } from '../../src/world/vinohradyPlan';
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
import { WIEHL, wiehlGableProfile, wiehlGableSpecs } from '../../src/world/wiehl';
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
  const collision=new Collision({bbox:{minX:0,minZ:-1500,maxX:1500,maxZ:1500},heightAt:height,water:{pool:()=>0,levels:[0]}},{walls:[],deckAt:()=>null});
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
    if(id===WIEHL && ring===rings[0] && (i===0||i===4||i===6)) {
      const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      for(const {centre,width,hs} of wiehlGableSpecs(i,len)) {
        // `wiehlGableSpecs` počítá od `b` k `a`; tady osa běží od `a` k `b`.
        const s=len-centre,{u2,u3,y1,y2,y3,yArch,rArch}=wiehlGableProfile(width,hs);
        const riseAt=d=>{
          const k=Math.abs(d);
          if(k<=rArch) return yArch+Math.sqrt(Math.max(0,rArch*rArch-k*k));
          if(k<=u3) return y3+0.08;
          if(k<=u2*0.88) return y2+0.80*hs-(k-u3)/(u2*0.88-u3)*(0.80*hs-0.17);
          if(k<=u2) return y2+0.17;
          const sm=(u2+width/2*0.90)/2;
          if(k<=sm) return y1+1.15*hs-(k-u2)/(sm-u2)*(0.63*hs);
          if(k<=width/2*0.90) return y1+0.52*hs-(k-sm)/(width/2*0.90-sm)*(0.52*hs);
          return y1;
        };
        for(const offset of [-u2-.3,-u3-.3,-rArch*Math.cos(Math.PI/8),-rArch*.5,0,rArch*.5,rArch*Math.cos(Math.PI/8),u3+.3,u2+.3])
          edge(a,b,y+riseAt(offset),(s+offset)/len);
      }
      // Místo, odkud se štít přesunul z hrany 0 na nárožní hranu 2, zůstává na okapu.
      if(i===0) { edge(a,b,y,(len-3.1)/len); edge(a,b,y,.5); }
      if(i===6) edge(a,b,y,.1);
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
  const {collision}=plain;
  const joins=detailed.geometry.find(g=>g?.wiehlJoins)?.wiehlJoins??[];
  const eave=detailed.info.iprRoof.eave;
  // Vyber skutečný výplňový díl `wiehlFills` mimo trojici štítů `wiehlGables`.
  let probe=null;
  for(const j of joins) {
    const x=(j.a[0]+j.b[0])/2,z=(j.a[2]+j.b[2])/2,top=(j.a[1]+j.b[1])/2;
    if(top<=eave+0.3) continue;
    const y=Math.min(top-0.15,eave+0.5);
    const dx=j.b[0]-j.a[0],dz=j.b[2]-j.a[2],len=Math.hypot(dx,dz);
    if(len<0.2) continue;
    const nx=-dz/len*0.08,nz=dx/len*0.08;
    const ray=c=>c.rayDistance3d(x-nx,y,z-nz,x+nx,y,z+nz)!==null;
    if(!ray(collision) && ray(detailed.collision)) { probe={x,y,z,nx,nz}; break; }
  }
  expect(probe,'výplň wiehlFills mimo štíty').toBeTruthy();
  const {x,y,z,nx,nz}=probe;
  const hit=()=>collision.rayDistance3d(x-nx,y,z-nz,x+nx,y,z+nz)!==null;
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

it('Divadlo na Vinohradech – okraje zdí a nástavců podle svislých ploch',()=>{
  const {edge}=model('2_2',THEATRE);
  for(const p of [...blocks,upperStage,lantern,...pylons]) {
    const {l,r,front,back,eave}=p;
    const ring=[[l,front],[r,front],[r,back],[l,back]];
    for(let i=0;i<4;i++) {
      const [x,z]=ring[i],[u,v]=ring[(i+1)%4];
      for(const f of [.2,.5,.8]) {
        const s=x+(u-x)*f,d=z+(v-z)*f;
        // Na styku traktů se zvenku kreslí jen vyšší stěna.
        if(blocks.includes(p) && blocks.some(q=>q!==p && q.eave>=eave &&
          s>=q.l && s<=q.r && d>=q.back && d<=q.front)) continue;
        if(front===0 && eave<263 && pylons.some(q=>s>=q.l && s<=q.r && d===0)) continue;
        edge(point(x,z),point(u,v),eave-terrain.waterLevelAsl,f,.01);
      }
    }
  }
});
