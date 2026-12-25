import assert from 'node:assert/strict';
import { shootViews, arg } from './lib/fixed-views.mjs';
import { toLatLon,toLocal } from '../../tools/lib/proj.mjs';

const OSM = toLocal(50.0974269, 14.4366884);
const anchor = [OSM[0] + 28, OSM[1] - 21];
const latlon = (x,z) => toLatLon(x,z);
const [frontLat,frontLon] = latlon(anchor[0]-5,anchor[1]+8);
const [sideLat,sideLon] = latlon(anchor[0]+5,anchor[1]+8);
const [targetLat,targetLon] = latlon(...anchor);
const allStates = [
  { label:'den', date:'2026-06-15', hour:14, snow:0, wet:0 },
  { label:'noc', date:'2026-06-15', hour:22, snow:0, wet:0 },
  { label:'snih', date:'2026-12-15', hour:12, snow:1, wet:0.9 },
];
const states=process.argv.includes('--day-only')?[allStates[0]]:allStates;

await shootViews({
  views: [
    ['prazacka',50.092438,14.474006,50.092595,14.473896,.19,3],
    ['vltavska-predek',frontLat,frontLon,targetLat,targetLon,.05,8,3.15],
    ['vltavska-bok',sideLat,sideLon,targetLat,targetLon,.05,8,3.15],
  ],
  states,
  cols:3,
  only:process.argv.includes('--front-only')?['vltavska-predek']:
    process.argv.includes('--side-only')?['vltavska-bok']:
    process.argv.includes('--vltavska-only')?['vltavska']:undefined,
  out:arg('out','test-results/skatepark'),
  async prepareView(page,name,state) {
    if(name==='prazacka') {
      const result=await page.evaluate(async()=>{
        const {anchor:[x,z]}=await import('/src/world/skatepark.ts');
        const g=window.game,group=g.scene.getObjectByName('skatepark');
        return {instances:group?.children.map(m=>m.count),top:g.collision.sportSurface?.(x,z+8),base:g.terrain.heightAt(x,z+6),
          rail:g.collision.segmentsNear(x+3,z,1).some(s=>s.ax===x+3&&Math.abs(s.bz-s.az)===4)};
      });
      assert.deepEqual(result.instances,[2,3]);
      assert.ok(result.rail&&Math.abs(result.top-result.base-1)<1e-5);
      return;
    }

    if(state.label==='snih') await page.evaluate(()=>{
      const w=window.game.city.weather;
      // Záběr zpod střechy: sníh na zemi a mokro venku, bez vloček prolétajících deskou.
      w.force('clear',999,true); w.snowCover=1; w.wet=.9;
    });
    const result=await page.evaluate(async({viewName})=>{
      const {vltavskaAnchor,vltavskaLayout}=await import('/src/world/skatepark.ts');
      const {SkateMotion}=await import('/src/player/skateMotion.ts');
      const g=window.game,[x,z]=vltavskaAnchor,layout=vltavskaLayout(x,z,(px,pz)=>g.terrain.heightAt(px,pz));
      // Výšková nápověda drží hráče na podlaze pod mostovkou, ne na její horní ploše.
      g.player.spawn(x,z,0,g.terrain.heightAt(x,z)-1);
      g.player.avatar.root.visible=false;
      const floor=g.terrain.heightAt(x,z),cx=viewName==='vltavska-predek'?x-5:x+5,cz=z+8;
      g.rig.update=()=>{g.camera.position.set(cx,floor+1.65,cz);g.camera.lookAt(x,floor+.8,z);}; g.rig.update();
      const group=g.scene.getObjectByName('skatepark-vltavska'),set=group?.children[0];
      if(!group||group.children.length!==1||!set?.isMesh||set.geometry.groups.length) return {viewName,valid:false,reason:'geometry',group:!!group,
        pos:g.player.pos.toArray(),anchor:[x,z],tiles:[...g.world.tiles.values()].map(t=>[t.tx,t.tz,t.key]),
        children:group?.children.map(m=>({name:m.name,mesh:(m).isMesh,groups:(m).geometry?.groups?.length}))};

      const samples=[];
      for(const dx of [-8.1,-4,0,4,8.72]) for(const dz of [-2.4,0,2.4]) samples.push([dx,dz]);
      const cover=samples.map(([dx,dz])=>{
        const px=x+dx,pz=z+dz,ground=g.terrain.heightAt(px,pz),deck=g.collision.bridges.deckAt(px,pz);
        return {clearance:deck===null?null:deck-ground,deck};
      });
      const supportDistance=(e)=>{
        const dx=e.bx-e.ax,dz=e.bz-e.az,l2=dx*dx+dz*dz||1,t=Math.max(0,Math.min(1,((x-e.ax)*dx+(z-e.az)*dz)/l2));
        return Math.hypot(x-(e.ax+dx*t),z-(e.az+dz*t));
      };
      const bridgeSupports=g.collision.segmentsNear(x,z,32).filter(s=>s.id<0&&s.top-s.base>2.0);
      const nearestPillar=Math.min(...bridgeSupports.map(supportDistance));
      const rect={x0:x-9,x1:x+9,z0:z-3,z1:z+3};
      const distToRect=(px,pz)=>Math.hypot(Math.max(rect.x0-px,0,px-rect.x1),Math.max(rect.z0-pz,0,pz-rect.z1));
      let nearestPath={distance:Infinity,id:null};
      const walkKinds=new Set(['footway','path','pedestrian','steps','platform','cycleway']);
      for(const tile of g.world.tiles.values()) for(const r of tile.data.roads){
        if(!walkKinds.has(r.t)||r.bridge) continue;
        for(let i=0;i<r.p.length-2;i+=2) for(let j=0;j<=20;j++){
          const t=j/20,px=r.p[i]+(r.p[i+2]-r.p[i])*t,pz=r.p[i+1]+(r.p[i+3]-r.p[i+1])*t,d=distToRect(px,pz);
          if(d<nearestPath.distance)nearestPath={distance:d,id:r.id};
        }
      }
      const stops=g.transitSys?.stops??[];
      const nearestStop=Math.min(Infinity,...stops.map(s=>distToRect(s.x,s.z)));
      const clearance=cover.map(c=>c.clearance??-Infinity),covered=cover.every(c=>c.deck!==null)&&Math.min(...clearance)>=4.2;
      if(!covered||nearestPillar>18||nearestPath.distance<2.5||nearestStop<10)
        return {viewName,valid:false,covered,minDeckClearance:Math.min(...clearance),cover,nearestPillar,nearestPath,nearestStop};

      const pick=(i)=>layout.edges[i];
      const grindEdges=[pick(7),pick(31),pick(32)];
      const outcomes=[];
      for(const expected of grindEdges){
        const registered=g.collision.segmentsNear(expected.ax,expected.az,.3).find(s=>s.id<0&&
          Math.hypot(s.ax-expected.ax,s.az-expected.az,s.bx-expected.bx,s.bz-expected.bz)<.01);
        if(!registered){outcomes.push({grind:false,land:false,reason:'missing edge'});continue;}
        const a=registered.ax<=registered.bx?registered:{...registered,ax:registered.bx,az:registered.bz,bx:registered.ax,bz:registered.az,top:registered.topB??registered.top,topB:registered.top};
        const h=Math.PI/2,z0=(a.az+a.bz)/2-.12,edgeGround=g.terrain.heightAt(a.ax,z0),rise=a.top-edgeGround;
        const root=Math.sqrt(Math.max(0,3.45*3.45-2*9.81*rise)),contactTime=(3.45+root)/9.81,speed=2.8;
        const startX=a.ax+.35-speed*contactTime;
        const ground=g.terrain.heightAt(startX,z0);
        const motion=new SkateMotion(startX,ground,z0,h); motion.speed=speed;
        const world={
          ground:(px,pz,y)=>g.collision.groundAt(px,pz,y),
          blocked:(px,pz,y)=>g.collision.resolve(px,pz,.19,y).hit,
          edges:(px,pz)=>g.collision.segmentsNear(px,pz,.4).filter(s=>s.id<0&&Math.max(s.top,s.topB??s.top)-s.base<1.6)
            .map(s=>({ax:s.ax,az:s.az,bx:s.bx,bz:s.bz,top:s.top,endTop:s.topB})),
        };
        motion.step({push:false,brake:false,steer:0,jump:true},world);
        const takeoff=motion.phase==='air'&&motion.y>ground;
        let grind=false,land=false;
        for(let frame=0;frame<120;frame++){
          motion.step({push:false,brake:false,steer:0,jump:false},world);
          grind ||= motion.phase==='grind';
          if(grind&&motion.phase==='roll'&&motion.total>0){land=true;break;}
          if(motion.phase==='fall')break;
        }
        outcomes.push({takeoff,grind,land,score:motion.total});
      }
      const snow={cover:g.city.weather.snowCover,wet:g.city.weather.wet};
      return {viewName,valid:true,covered,minDeckClearance:Math.min(...clearance),nearestPillar,nearestPath,nearestStop,
        obstacleEdges:layout.edges.length,meshCount:group.children.length,draws:set.material?1:0,outcomes,snow};
    },{stateLabel:state.label,viewName:name});
    if(!result.valid) throw new Error(`Vltavská není v odpovídajícím krytém prostoru: ${JSON.stringify(result)}`);
    if(state.label==='den'&&name==='vltavska-predek'){
      assert.equal(result.covered,true);
      assert.equal(result.meshCount,1);
      assert.equal(result.obstacleEdges,39);
      assert.equal(result.outcomes.length,3);
      for(const trick of result.outcomes) assert.ok(trick.takeoff&&trick.grind&&trick.land&&trick.score>0,JSON.stringify(trick));
      console.log('Vltavská – odraz, grind a dopad:',JSON.stringify(result.outcomes));
      console.log('Vltavská – deska, pilíře a odstup od pěších tras:',JSON.stringify({clearance:result.minDeckClearance,pillar:result.nearestPillar,path:result.nearestPath,stop:result.nearestStop}));
    }
  },
});
