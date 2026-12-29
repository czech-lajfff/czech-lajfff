// Skutečný přístřešek na Karlově náměstí; stejný chodec před deštěm, pod střechou a zpět.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage({viewport:{width:900,height:600},locale:'cs-CZ'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5176');
  await page.waitForSelector('#start-btn:not(.hidden)', {timeout:180000});
  await startGame(page);
  const at = toLocal(50.0753,14.41915);
  await page.evaluate(([x,z]) => {
    const g=window.game;
    g.time.setDate(2026,6,15); g.time.seconds=13*3600; g.time.paused=true;
    g.city.weather.force('rain',48,true); g.player.spawn(x,z);
  },at);
  await page.waitForFunction(([x,z])=>!window.game.world.missingAround(x,z).missing && window.game.peds.list.some(p=>!p.group),at,{timeout:180000});
  const result = await page.evaluate(([x,z,kind])=>{
    const g=window.game, sys=g.peds;
    let spot, best=40;
    for (const t of g.world.tilesNear(x,z,100)) {
      const f=t.data.furn;
      if(f) for(let i=0;i<f.length;i+=4) if(f[i+2]===kind) {
        const d=Math.hypot(f[i]-x,f[i+1]-z);
        if(d<best){best=d;spot={x:f[i],z:f[i+1],h:f[i+3]};}
      }
    }
    if (!spot) throw Error('Chybí přístřešek u zastávky');
    const fx=Math.sin(spot.h), fz=Math.cos(spot.h), sx=spot.x+2*fx, sz=spot.z+2*fz;
    const y=g.terrain.heightAt(sx,sz);
    g.player.spawn(spot.x+fx*3+fz*6,spot.z+fz*3-fx*6);
    g.rig.update=()=>{g.camera.position.set(g.player.pos.x,y+1.6,g.player.pos.z);g.camera.lookAt(spot.x,y+1.15,spot.z);};
    g.player.avatar.root.visible=false;
    const update=sys.update.bind(sys); sys.update=()=>{}; sys.timer=1e5;
    while(sys.rebuildQueue.length) sys.rebuildStep();
    while(sys.pending.length) sys.prebuild();
    const p=sys.list.find(q=>!q.group);
    p.path={...p.path,src:{key:p.path.key},pts:[sx-4,sz,sx+4,sz],cum:[0,8],len:8,bridge:false,loop:true,xs:[]};
    Object.assign(p,{x:sx,z:sz,y,s:4,dir:1,lat:0,pause:42,xing:null,talkLeft:0,umbrella:false,cover:undefined,coverCheck:0});
    sys.rain=0.8;
    const times=[];
    for(let i=0;i<120;i++){const t=performance.now(); update(1/30); times.push(performance.now()-t);}
    times.sort((a,b)=>a-b);
    window.testDry=()=>{sys.rain=0; for(let i=0;i<120;i++) update(1/30);return !p.cover && Math.hypot(p.x-sx,p.z-sz)<0.05;};
    return {kind:p.cover?.spot.kind, distance:Math.hypot(p.x-spot.x,p.z-spot.z),state:p.state,cpuP95:times[113],count:sys.list.length};
  },[...at,FURN_KINDS.indexOf('shelter')]);
  await waitForSim(page, 0.25, Math.max(30_000, (0.25) * 6000));
  if(process.env.COVER_SHOT) await page.screenshot({path:process.env.COVER_SHOT});
  console.log(result);
  if(!process.env.COVER_BASE) {
    assert.equal(result.kind,'shelter'); assert.ok(result.distance<0.6 && result.state===0);
    assert.ok(await page.evaluate(()=>window.testDry()));
    assert.ok(result.cpuP95<5);
  }
  assert.deepEqual(errors,[]);
} finally { await b.close(); }
