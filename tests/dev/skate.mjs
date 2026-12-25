// Skutečný vstup a kolize načteného města. Jednotlivé jízdy krokované v prohlížeči kvůli opakovatelnosti.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
const b=await launchBrowser({longRun:true});
try {
  const page=await b.newPage({viewport:{width:900,height:600}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  await page.goto(process.env.GAME_URL??'http://localhost:5173/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  for(const [name,lat,lon] of [['ulice',50.082,14.424],['park',50.09256,14.4739]]){
    const loc=toLocal(lat,lon);
    await page.evaluate(([x,z])=>window.game.player.spawn(x,z),loc);
    await page.waitForFunction(()=>{const g=window.game,p=g.player.pos;return !g.world.missingAround(p.x,p.z).missing && !g.world.pendingApply;},null,{timeout:180000});
    const result=await page.evaluate(({name,loc})=>{
      const g=window.game,p=g.player,board=g.skateboard,i=g.input;
      function mount(x,z,h){
        board.stop(); i.endFrame(); i.setVirtual('KeyW',0);
        p.spawn(x,z,h); p.onGround=true; i.press('KeyB'); board.update(1/60); i.endFrame();
        if(!board.motion) throw Error('Nelze nastoupit');
      }
      function ride(n,opts={}){
        let grind=false,air=false,fall=false,award=0;
        for(let k=0;k<n;k++){
          i.setVirtual('KeyW',opts.push?1:0);
          if(opts.jump && k===0)i.press('Space');
          board.update(1/60); i.endFrame();
          const m=board.motion;
          if(!m){fall=true;break;}
          air ||= m.phase==='air'; grind ||= m.phase==='grind'; award+=m.lastAward;
        }
        return {grind,air,fall,award};
      }
      // Každý pokus začíná z klidu, žádné podstrčení rychlosti ani hrany.
      const edges=[];
      if(name==='park'){
        const park=g.scene.getObjectByName('skatepark');
        if(!park) return {separate:true};
        const {x,z}=park.parent.position;
        edges.push({x:x+3,z:z-2,h:0});
      } else {
        for(const m of g.roads.meshes.group.children){
          const pos=m.geometry.attributes.position,road=m.geometry.attributes.aRoad,idx=m.geometry.index;
          for(let k=0;k<idx.count;k+=3){
            const a=idx.getX(k);
            if((road.getW(a)>>8)!==2)continue;
            const c=idx.getX(k+2);k+=3;
            const x=pos.getX(a),z=pos.getZ(a),dx=pos.getX(c)-x,dz=pos.getZ(c)-z;
            if(Math.hypot(dx,dz)>2.5 && Math.hypot(x-loc[0],z-loc[1])<550) edges.push({x,z,h:Math.atan2(dx,dz)});
          }
        }
      }
      edges.sort((a,b)=>Math.hypot(a.x-loc[0],a.z-loc[1])-Math.hypot(b.x-loc[0],b.z-loc[1]));
      let trick=null;
      for(const {x,z,h} of edges.slice(0,120)){
        mount(x-1.95*Math.sin(h),z-1.95*Math.cos(h),h);
        if(ride(45,{push:true}).fall) continue;
        const r=ride(380,{jump:true});
        // Dlouhý obrubník: opustit hranu dobrzděním.
        if(r.grind && !r.award && board.motion){i.setVirtual('KeyS',1);r.award+=ride(160).award;i.setVirtual('KeyS',0);}
        if(r.air && r.grind && r.award===500){trick=r;break;}
      }
      let fall=false;
      const obstacles=name==='park'?edges.map(e=>({ax:e.x,az:e.z,bx:e.x,bz:e.z+4})):
        g.collision.segmentsNear(...loc,35).filter(s=>Math.hypot(s.bx-s.ax,s.bz-s.az)>2);
      for(const s of obstacles.slice(0,100)){
        for(const side of [-1,1]){
          const h=Math.atan2(s.bz-s.az,s.ax-s.bx)+(side===1?Math.PI:0);
          mount((s.ax+s.bx)/2-4*Math.sin(h),(s.az+s.bz)/2-4*Math.cos(h),h);
          if(ride(175,{push:true}).fall){fall=true;break;}
        }
        if(fall)break;
      }
      board.stop();i.setVirtual('KeyW',0);
      return {edges:edges.length,trick,fall};
    },{name,loc});
    console.log(name,result);
    if(result.separate){
      assert.ok(!process.env.SKATE_REQUIRE_PARK,'Chybí vybavený areál z #401'); continue;
    }
    assert.ok(result.trick && result.fall,name);
  }
  assert.deepEqual(errors,[]);
} finally { await b.close(); }
