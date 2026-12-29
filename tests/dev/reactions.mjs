// Jedna existující postava na krátké trase. REACTION_BASE přeskočí aserce na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 900, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13*3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.player.spawn(8, 8);
  });
  await page.waitForFunction(() => window.game.peds.list.some(p => !p.group) && window.game.peds.roads && !window.game.world.missingAround(8, 8).missing, null, {timeout:180000});
  const result = await page.evaluate(() => {
    const g = window.game, sys = g.peds, update = sys.update.bind(sys);
    // Krok přímo nad herní simulací: nezávislé na FPS i na rychlosti pořizování snímku.
    sys.update = () => {}; sys.timer = 1e5;
    // Rozpočet ustálené simulace: dostavět trasy po streamingu ještě před měřením.
    while (sys.rebuildQueue.length) sys.rebuildStep();
    while (sys.pending.length) sys.prebuild();
    for (let i=0; i<5; i++) sys.spawnTick();
    while (sys.pending.length) sys.prebuild();
    const p = sys.list.find(q => !q.group);
    p.path = {...p.path, pts:[10,4,10,12], cum:[0,8], len:8, loop:true, xs:[]};
    Object.assign(p, {x:10,y:g.player.pos.y,z:8,s:4,dir:1,lat:0,pause:42,xing:null,talkLeft:0,nearPlayer:false});
    g.rig.update = () => {
      g.camera.position.set(6, p.y+1.6, 10.7); g.camera.lookAt(10,p.y+1,8);
    };
    g.player.avatar.root.visible = false;
    update(0.1);
    const greet = p.greeting, dodge = Math.abs(p.lat) > 0;
    p.talkLeft = 4;
    update(0.1);
    const talk = p.greeting && p.state === 0;
    window.testSiren = () => {
      g.player.pos.x = 16; p.talkLeft = 0;
      const car = {x:p.x, y:p.y, z:p.z-15, h:0, v:0, spec:{length:4.8, width:1.9}};
      sys.roads.siren = () => car;
      update(0.1);
      return Math.cos(p.h) < -0.95;
    };
    for (let i=0; i<10; i++) update(1/60);
    const ts = [];
    for (let i=0; i<32; i++) {
      const t = performance.now(); update(1/60); ts.push(performance.now()-t);
    }
    ts.sort((a,b)=>a-b);
    return {greet, dodge, talk, count:sys.list.length, cpuP95:ts[30]};
  });
  await waitForSim(page, 0.25, Math.max(30_000, (0.25) * 6000));
  if (process.env.REACTION_SHOT) await page.screenshot({path:process.env.REACTION_SHOT});
  console.log(result);
  if (!process.env.REACTION_BASE) {
    assert.ok(result.cpuP95 < 5, `Pedestrians.update: ${result.cpuP95} ms ≥ 5 ms`);
    assert.ok(result.greet && result.talk && result.dodge);
    assert.ok(await page.evaluate(() => window.testSiren()));
  }
  assert.deepEqual(errors, []);
} finally { await b.close(); }
