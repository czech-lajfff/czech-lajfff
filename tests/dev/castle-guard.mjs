// Stejná kamera pro hlavní větev (--reference) a polední přehlídku.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const reference = process.argv.includes('--reference');
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-07-12T09:59:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173').href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.evaluate(([x,z]) => {
    const g = window.game;
    g.time.setDate(2026,7,12); g.time.seconds = 43140; g.time.paused = true;
    g.city.weather.force('clear',999,true);
    g.player.spawn(x-6,z+4,0);
    g.rig.update = () => {
      const y = g.collision.groundAt(x-6,z+4).y;
      g.camera.position.set(x-6,y+2,z+4); g.camera.lookAt(x+7,y+1,z-1);
    };
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e=>e.style.visibility='hidden');
  }, [-1645.45,-245.22]);
  await page.waitForFunction(()=>{ const g=window.game,p=g.player.pos; return !g.world.missingAround(p.x,p.z).missing && !g.world.lodPending; },null,{timeout:180000});
  if (!reference) assert.equal(await page.evaluate(()=>window.game.castleGuard.phase),'watch');
  await page.evaluate(()=>window.game.time.advance(60));
  await waitForSim(page, .3, Math.max(30_000, (.3) * 6000));
  if (!reference) {
    const state = await page.evaluate(()=>{ const c=window.game.castleGuard; return [c.phase,c.ids.length,c.flag.visible,c.sounded===window.game.time.day]; });
    assert.deepEqual(state,['noon',15,true,true]);
  }
  await page.evaluate(()=>window.game.time.advance(12));
  await waitForSim(page, .4, Math.max(30_000, (.4) * 6000));
  const counts = await page.evaluate(reference=>{
    const g=window.game,r=g.renderer;
    r.shadowMap.autoUpdate=false; r.info.autoReset=true; r.render(g.scene,g.camera);
    const full = { calls:r.info.render.calls, triangles:r.info.render.triangles };
    if (reference) return full;
    // Stejný snímek i s totožným okolním provozem, jen bez našich instancí.
    const c=g.castleGuard, mesh=g.people.mesh;
    const visible=c.ids.filter(id=>mesh.getVisibleAt(id));
    for (const id of visible) mesh.setVisibleAt(id,false);
    c.flag.visible=false;
    r.render(g.scene,g.camera);
    const extraCalls=full.calls-r.info.render.calls;
    for (const id of visible) mesh.setVisibleAt(id,true);
    c.flag.visible=true;
    r.render(g.scene,g.camera);
    return {...full,extraCalls};
  },reference);
  console.log(counts);
  if (!reference) assert.ok(counts.extraCalls<=3, 'Stráž smí přidat nejvýše tři volání kreslení.');
  if (process.env.GUARD_SHOT) await page.screenshot({path:process.env.GUARD_SHOT});
  assert.deepEqual(errors,[]);
} finally { await b.close(); }
