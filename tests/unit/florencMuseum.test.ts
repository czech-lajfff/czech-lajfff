import { Collision } from '../../src/world/Collision';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import heights from '../../src/data/florencRoof.json';
import { packWalkableRoofFaces, buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport, simplifyLodList } from '../../src/world/buildingGeometry';
import { florencTop, isFlorencMuseum, MUSEUM_CENTRE, MUSEUM_WINGS } from '../../src/world/florencMuseumPlan';
import { sampleHeight } from '../../src/world/heightfield';

const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const parts = decodeTile(readFileSync('public/data/world/t_2_-1.bin')).buildings.filter(b=>isFlorencMuseum(b.id));
const placed = parts.map(rec=>{
  const feet=Array.from({ length:rec.p.length/2 },(_,i)=>sampleHeight(terrain,rec.p[2*i],rec.p[2*i+1]));
  return { rec, base:Math.min(...feet), top:florencTop(rec.id) ?? Math.max(...feet)+rec.h };
});
const overview = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t=>t.tx===2 && t.tz===-1)!;
const distant = overview.buildings.filter(b=>isFlorencMuseum(b.id)).map(b=>({ b, base:placed.find(i=>i.rec.id===b.id)!.base,tx:2,tz:-1 }));
const near = buildTileGeometry(placed,()=>false)!;
const far = buildLodGeometry(simplifyLodList(distant,500))!;

it('Florenc – obě křídla sdílejí atiku, střed a valby dosahují kót IPR',()=>{
  expect(parts).toHaveLength(4);
  expect(distant.map(i=>i.b.id).sort()).toEqual([MUSEUM_CENTRE,MUSEUM_WINGS]);
  expect(near.index.length/3).toBeLessThan(6000);
  expect(far.index.length).toBeLessThan(near.index.length);
  const walk=placed.flatMap(info=>Array.from(buildWalkableRoofSupport(info)??[]));
  for (const p of [near.position,far.position,walk]) {
    const ys=Array.from(p).filter((_,i)=>i%3===1).map(y=>y+terrain.waterLevelAsl);
    expect(Math.max(...ys)).toBeCloseTo(heights.pediment);
    for(const y of [heights.backRidge,heights.centreEave,heights.wingEave,...heights.east,...heights.west])
      expect(ys.some(v=>Math.abs(v-y)<.001)).toBe(true);
  }
  for(const g of [near,far]) for(const sign of [-1,1]) {
    expect(g.position.some((x,i)=>i%3===0 && (x-1226)*sign>20 && Math.abs(g.position[i+1]+terrain.waterLevelAsl-heights.attic)<.001)).toBe(true);
  }
});

it.each([['detail',near],['LOD',far]] as const)('Florenc – %s má vnější líc zdí, štítu a závěru i správné pořadí vrcholů',(_,g)=>{
  const { position:p, normal:n, index }=g;
  const walls = new Set<string>();
  const scale=1/Math.hypot(1,.34);
  for(let i=0;i<index.length;i+=3) {
    const a=3*index[i],b=3*index[i+1],c=3*index[i+2];
    if(Math.abs(n[a+1])>.001) continue;
    const nx=(p[b+1]-p[a+1])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c+1]-p[a+1]);
    const nz=(p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]);
    for(const k of [a,b,c]) expect((nx*n[k]+nz*n[k+2])/Math.hypot(nx,nz)).toBeCloseTo(1);
    // Směr pláště určujeme z polohy stěny nezávisle na její normále.
    const corners=[a,b,c].map(k=>{
      const x=p[k]-1226,z=p[k+2]+288;
      return { s:(-x+.34*z)*scale, d:(-.34*x-z)*scale, y:p[k+1]+terrain.waterLevelAsl };
    });
    const on=(axis:'s'|'d',at:number)=>corners.every(v=>Math.abs(v[axis]-at)<.002);
    const side=(-n[a]+.34*n[a+2])*scale, front=(-.34*n[a]-n[a+2])*scale;
    const s=corners.reduce((sum,v)=>sum+v.s,0)/3;
    const low=Math.min(...corners.map(v=>v.y));
    if (low<188) {
      if(on('d',.45)) { expect(front).toBeCloseTo(1); walls.add('střed'); }
      else if(on('d',-5.6)) { expect(front).toBeCloseTo(1); walls.add('čelo'+Math.sign(s)); }
      else if(on('d',-22.4)) { expect(front).toBeCloseTo(-1); walls.add('dvůr'+Math.sign(s)); }
      else if(corners.every(v=>v.d<=-24.499)) {
        expect(front).toBeLessThan(0);
        expect(side*s).toBeGreaterThan(0);
        walls.add('závěr');
      } else {
        expect(side*Math.sign(s)).toBeCloseTo(1);
        walls.add((Math.abs(s)>20?'konec':'bok')+Math.sign(s));
      }
    } else if(on('d',.45) && low>211) {
      expect(front).toBeCloseTo(1);
      walls.add('štít');
    }
  }
  expect(walls.size).toBe(11);
});

it('okna středu i obou křídel používají noční osvětlení z ulice, z boku i zezadu',()=>{
  for (const g of [near,far]) {
    const walls=new Set<string>();
    for(let i=0;i<g.position.length;i+=3) {
      const x=g.position[i]-1226, z=g.position[i+2]+288;
      const s=(-x+.34*z)/Math.hypot(1,.34);
      const width=g.extra[i/3*4+2];
      if (g===near ? width<2.4 : width!==0) continue;
      const d=(-.34*g.normal[i]-g.normal[i+2])/Math.hypot(1,.34);
      walls.add((Math.abs(s)<7 && (-.34*x-z)>0 ? 0 : Math.sign(s))+':'+Math.round(d));
    }
    expect(walls).toEqual(new Set(['0:1','-1:1','-1:0','-1:-1','1:1','1:0','1:-1']));
  }
});

function museumCollision() {
  const heightAt = (x:number,z:number) => sampleHeight(terrain,x,z);
  const ground = { bbox:{minX:1000,minZ:-500,maxX:1500,maxZ:0}, heightAt, water:{pool:()=>0,levels:[0]} };
  const collision = new Collision(ground as never,{walls:[],deckAt:()=>null} as never);
  collision.addTile('florenc',placed,[],packWalkableRoofFaces(placed));
  return collision;
}

it('Florenc – kamera narazí do obou křídel ve 206 m a do středu ve 210 m',()=>{
  const collision=museumCollision();
  for(const {rec,top} of placed) {
    const expected=rec.id===MUSEUM_CENTRE ? heights.pediment : Math.max(...(rec.id===521153305 ? heights.east : heights.west));
    expect(top+terrain.waterLevelAsl).toBeCloseTo(expected);
  }
  for(const [x,z,asl] of [[1210,-279,206],[1241,-290,206],[1226,-288,210]]) {
    const y=asl-terrain.waterLevelAsl;
    expect.soft(collision.rayDistance3d(x-4,y,z-12,x+4,y,z+12)).not.toBeNull();
    expect(collision.rayDistance3d(x-4,30,z-12,x+4,30,z+12)).toBeNull();
  }
});

it('Florenc – kolize odpovídá celému vnějšímu obvodu kreslených stěn',()=>{
  const collision=museumCollision();
  const { position:p, normal:n, index }=near;
  let samples=0;
  const edges:number[][]=[];
  for(let i=0;i<index.length;i+=3) {
    const ids=[index[i]*3,index[i+1]*3,index[i+2]*3].filter(k=>p[k+1]<3);
    if(ids.length===2) edges.push(ids);
  }
  for(const ids of edges) {
    const [a,b]=ids, dx=p[b]-p[a], dz=p[b+2]-p[a+2], len=Math.hypot(dx,dz);
    for(let j=0;j<=Math.ceil(len/.15);j++) {
      const t=j/Math.ceil(len/.15), x=p[a]+t*dx, z=p[a+2]+t*dz;
      const at=(d:number)=>[x+d*n[a],z+d*n[a+2]] as const;
      // U vnitřních koutů je pro vzdálenější sondu rozhodující nejbližší kreslená stěna.
      const [u,v]=at(.37);
      const touches=edges.some(([j,k])=>{
        const sx=p[k]-p[j], sz=p[k+2]-p[j+2];
        const f=Math.min(1,Math.max(0,((u-p[j])*sx+(v-p[j+2])*sz)/(sx*sx+sz*sz)));
        return Math.hypot(u-p[j]-sx*f,v-p[j+2]-sz*f)<.35;
      });
      expect(collision.resolve(...at(.33),.35,7).hit,`zeď ${x},${z}`).toBe(true);
      expect(collision.resolve(u,v,.35,7).hit,`ulice ${x},${z}`).toBe(touches);
      samples++;
    }
  }
  expect(samples).toBeGreaterThan(900);
  expect(collision.resolve(1229.052,-261.069,.35,7).hit).toBe(true);
  const t=1/Math.hypot(1,.34);
  expect(collision.resolve(1226+(29.78+.34*16.77)*t,-288+(16.77-.34*29.78)*t,.35,7).hit).toBe(false);
});

it('Florenc – dopad a následná chůze sledují sklon střechy pod hřebenem',()=>{
  const collision=museumCollision();
  for(const s of [-14,0,14]) {
    let y=40;
    for(let i=0;i<12;i++) {
      const d=-9-i*.12, t=1/Math.hypot(1,.34);
      const x=1226-(s+.34*d)*t,z=-288+(.34*s-d)*t;
      const next=collision.groundAt(x,z,y).y;
      expect(next).toBeCloseTo(collision.buildingSurfaceAt(x,z)!,4);
      expect(next+terrain.waterLevelAsl).toBeGreaterThan(s ? heights.wingEave : heights.centreEave);
      if(s) expect(next+terrain.waterLevelAsl).toBeLessThan(heights.east[0]);
      expect(collision.resolve(x,z,.35,next,1.8,undefined,true).hit).toBe(false);
      y=next;
    }
  }
});
