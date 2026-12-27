import { inStages } from '../lib/inStages';
// Celá souprava sdílí výšku středu i přes zlomy podélného profilu.
// Trasa GTFS bez přitažení k OSM, stejný 31m vůz na všech trasách.
import { levelStreetGround } from '../../src/world/streetLevels';
import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { afterAll, expect, it, vi } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import type { TransitRoute } from '../../src/data/types';
import { CameraRig } from '../../src/player/CameraRig';
import { tramTrack } from '../../src/transit/tramTrack';
import { railAxis, seatSections, TRAM_SEATS } from '../../src/transit/tramSeat';
import { TramSeat } from '../../src/transit/tramSections';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { vysehradRock } from '../../src/world/vysehradRock';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
afterAll(() => vi.unstubAllGlobals());

inStages('klenba neprotíná články a z vnější kamery je vidět střed tramvaje', 5, function* () {
  const d = decodeTerrain(readFileSync('public/data/terrain.bin'));
  levelStreetGround(d);
  const heightAt = (x: number, z: number) => sampleHeight(d, x, z);
  const collision = new Collision({
    bbox: { minX: -500, minZ: 2000, maxX: 0, maxZ: 3000 }, heightAt, water: { pool: () => 0, levels: [0] },
  } as never, { walls: [], deckAt: () => null } as never);
  const mesh = vysehradRock(collision), ray = new Raycaster();
  const routes: TransitRoute[] = JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes;
  const seen = new Set<string>(), plan = TRAM_SEATS.articulated;
  const fmt = (v: Vector3) => v.toArray().map(n => n.toFixed(2)).join(', ');
  yield;
  for (const r of routes) {
    if (r.mode !== 'tram' || !['3','17','21','92'].includes(r.short)) continue;
    for (const v of r.variants) {
      const path = new Polyline(tramTrack(r,v)), { d: dist, s } = path.project(-365,2670);
      const key = r.short + '/' + v.dir;
      if (dist > 6 || seen.has(key)) continue;
      if (seen.size && seen.size % 2 === 0) yield;
      seen.add(key);
      const clips: string[] = [], driver: string[] = [], passenger: string[] = [];
      for (let j = -12; j <= 12; j += 2) {
        const [tx,tz] = path.sample(s+j), y = heightAt(tx,tz);
        const seat = new TramSeat(plan);
        const pose = seat.set(seatSections(plan, railAxis(t => path.sample(t), path.length, s+j, plan.half, () => [])));
        const center = new Vector3(pose.x, y+1.6, pose.z);
        mesh.updateLod(center, 0);
        for (let dz=-15.5;dz<=15.5;dz+=1) for (const x of [-1.25,1.25]) {
          const q = new Vector3(0,1,0);
          seat.place(x,dz,q);
          ray.far = 30;
          ray.set(q,new Vector3(0,1,0));
          const hit = ray.intersectObject(mesh)[0];
          if (hit && hit.point.y < y+3.9) clips.push('j='+j+' dz='+dz+' zásah '+fmt(hit.point)+' střecha '+(y+3.9).toFixed(2));
        }
        for (const driving of [true,false]) {
          const rig = new CameraRig(new PerspectiveCamera(62,16/9,0.3,500),
            { mouseDX:0, mouseDY:0, wheel:0, uiOpen:false } as never, collision);
          rig.setMode(driving ? 36 : 25.5, driving ? 7 : 1.6, true);
          rig.distance = driving ? 36 : 25.5;
          rig.motionMode = 'other';
          rig.target.set(pose.x,y,pose.z);
          rig.yaw = rig.followYaw = pose.h + (driving ? 0 : 0.24);
          rig.pitch = 0.22;
          rig.snap();
          rig.update(0);
          const cam = rig.camera.position, dir = center.clone().sub(cam);
          ray.far = dir.length();
          ray.set(cam,dir.normalize());
          const hit = ray.intersectObject(mesh)[0];
          if (hit) (driving ? driver : passenger).push('j='+j+' kamera '+fmt(cam)+' zásah '+fmt(hit.point)+' cíl '+fmt(center));
        }
      }
      for (const [label, hits] of [['vůz',clips],['řidič',driver],['cestující',passenger]] as const) {
        expect.soft(hits.length, key+' '+label+' '+(hits.find(h=>h.startsWith('j=0 ')) ?? hits[0] ?? '')).toBe(0);
      }
    }
  }
  expect(seen.size).toBe(8);
  mesh.material.dispose();
});

function fixture() {
  const d=decodeTerrain(readFileSync('public/data/terrain.bin'));
  levelStreetGround(d);
  const heightAt=(x:number,z:number)=>sampleHeight(d,x,z);
  const collision=new Collision({
    bbox:{minX:-6200,minZ:-5600,maxX:6300,maxZ:5700},heightAt,water:{pool:()=>0,levels:[0]},
  } as never,{walls:[],deckAt:(x:number,z:number)=>Math.hypot(x-420,z+840)<20?15:null} as never);
  const mesh=vysehradRock(collision);
  const rig=(driver:boolean)=>{
    const r=new CameraRig(new PerspectiveCamera(62,16/9,0.3,500),
      {mouseDX:0,mouseDY:0,wheel:0,uiOpen:false} as never,collision);
    r.distance=driver?36:25.5;
    r.setMode(r.distance,driver?7:1.6,true);
    r.motionMode='other';
    return r;
  };
  return {mesh,collision,rig,heightAt};
}

it('na ostatních místech i v podjezdu má kamera přesně původní polohu',()=>{
  const {collision,rig}=fixture(), view=collision.tramView;
  for(const [x,y,z] of [[420,6,-840],[-500,7,2650],[120,8,221],[-365,6,2800]]) for(const driver of [true,false]){
    const pose=()=>{
      const r=rig(driver);
      r.target.set(x,y,z);r.snap();r.update(0);
      return [...r.camera.position.toArray(),...r.camera.quaternion.toArray()];
    };
    collision.tramView=undefined;
    const before=pose();
    collision.tramView=view;
    expect(pose()).toEqual(before);
  }
});

it('při 60 snímcích za sekundu má řidič i cestující plynulý výhled přes obě ústí',()=>{
  const {mesh,rig,heightAt}=fixture(),ray=new Raycaster(),center=new Vector3(),dir=new Vector3();
  const routes:TransitRoute[]=JSON.parse(readFileSync('public/data/transit.json','utf8')).routes;
  const route=routes.find(r=>r.mode==='tram'&&r.short==='17')!;
  const plan=TRAM_SEATS.articulated,seat=new TramSeat(plan);
  let count=0;
  for(const v of route.variants){
    const path=new Polyline(tramTrack(route,v)),{d,s}=path.project(-365,2670);
    if(d>6)continue;
    count++;
    for(const driving of [true,false]){
      const r=rig(driving),prev=new Vector3();
      let worst=0,at=0;
      for(let j=0;j<=960;j++){
        const u=s-80+j*10/60,[x,z]=path.sample(u),y=heightAt(x,z);
        const pose=seat.set(seatSections(plan,railAxis(t=>path.sample(t),path.length,u,plan.half,()=>[])));
        r.target.set(pose.x,y,pose.z);
        r.followYaw=pose.h+(driving?0:0.24);
        if(!j){r.yaw=r.followYaw;r.pitch=0.22;r.snap();}
        r.update(1/60);
        const cam=r.camera.position,step=cam.distanceTo(prev);
        if(j && step>worst){worst=step;at=z;}
        prev.copy(cam);
        if(z<2630||z>2710)continue;
        center.set(pose.x,y+1.6,pose.z);
        mesh.updateLod(center,0);
        dir.copy(center).sub(cam);ray.far=dir.length();ray.set(cam,dir.normalize());
        expect(ray.intersectObject(mesh).length,'z='+z).toBe(0);
      }
      expect.soft(worst,'z='+at).toBeLessThan(0.4);
    }
  }
  expect(count).toBe(2);
},30000);
