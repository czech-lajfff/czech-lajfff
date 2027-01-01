import { it, expect } from 'vitest';
import { Group } from 'three';
import { SkateEdges } from '../../src/player/skateEdges';
import { SkateMotion, STEP, edgeContact, type SkateWorld } from '../../src/player/skateMotion';
import type { Collision } from '../../src/world/Collision';
const rail={ax:0,bx:0,az:1,bz:4,top:.42};
const flat:SkateWorld={ground:()=>({y:0,water:false}),blocked:()=>false,edges:()=>[rail]};
const neutral={push:false,brake:false,jump:false,steer:0};
it('z nové pohybové kolize mostního parapetu nevznikne hrana pro grind', () => {
  const curb = { ...rail, id: -1, base: 0 };
  const parapet = { ...curb, top: 1, deckGuard: true, noGrip: true };
  const collision = { segmentsNear: () => [curb, parapet] } as unknown as Collision;
  expect(new SkateEdges(new Group(), collision).near(0, 2)).toEqual([rail]);
});
it.each([30,60,120])('ollie → hrana → jediný čistý dopad (%i Hz)',hz=>{
  const m=new SkateMotion(0,0,0,0); m.speed=4;
  let acc=0,n=0,grind=false,awards=0;
  for(let f=0;f<hz*2;f++){
    acc+=1/hz;
    while(acc+1e-10>=STEP){
      acc-=STEP; m.step({...neutral,jump:n++===0},flat);
      grind ||= m.phase==='grind'; awards+=Number(m.lastAward>0);
    }
  }
  expect(grind).toBe(true); expect(awards).toBe(1); expect(m.total).toBe(500);
});
it('náraz zahodí otevřené kombo, kolmý směr ani konec úsečky nejsou kotva',()=>{
  const m=new SkateMotion(0,0,0,0); m.speed=4;
  for(let i=0;i<60;i++) m.step({...neutral,jump:i===0},{...flat,blocked:(_x,z)=>z>1});
  expect(m.phase).toBe('fall'); expect(m.total+m.pending).toBe(0);
  expect(edgeContact(rail,0,.42,2,Math.PI/2)).toBeNull();
  expect(edgeContact(rail,0,.42,4.2,0)).toBeNull();
});
it('bez dalšího odrazu prkno časem zastaví; zánik hrany nepřipíše nový grind',()=>{
  const m=new SkateMotion(0,0,0,0);
  m.step({...neutral,push:true},flat);
  expect(m.speed).toBeGreaterThan(1);
  for(let i=0;i<600;i++) m.step(neutral,flat);
  expect(m.speed).toBe(0);
  m.phase='grind'; m.y=.42; m.speed=2; m.step(neutral,{...flat,edges:()=>[]});
  expect(m.phase).toBe('air'); expect(m.lastAward).toBe(0);
});
it('na měkké zemi se do pár metrů zastaví, rozjet se nejde a skok z ní taky ne',()=>{
  const grass:SkateWorld={...flat,edges:()=>[],soft:(_x,z)=>z>1};
  const m=new SkateMotion(0,0,0,0); m.speed=4;
  for(let i=0;i<240;i++) m.step({...neutral,push:i<200,jump:i>60},{...grass,soft:(_x,z)=>z>1});
  expect(m.phase).toBe('roll'); expect(m.z).toBeGreaterThan(2); expect(m.z).toBeLessThan(6); expect(m.total).toBe(0);
  for(let i=0;i<120;i++) m.step(neutral,grass);
  expect(m.speed).toBe(0);
  const hard=new SkateMotion(0,0,0,0); hard.speed=4; hard.step({...neutral,jump:true},grass);
  expect(hard.phase).toBe('air');
});
