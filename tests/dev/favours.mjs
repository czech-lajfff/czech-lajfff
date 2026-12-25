// Dvě skutečné postavy z dávky. Pevná místa jen pro počáteční setkání a poslední metry trasy.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage({viewport:{width:1280,height:720},locale:'cs-CZ'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium',process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await page.waitForSelector('#start-btn:not(.hidden)',{timeout:180000});
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026,6,15); g.time.seconds = 13*3600;
    g.city.weather.force('clear',999,true); g.player.spawn(8,8);
  });
  await page.waitForFunction(() => window.game.peds.list.filter(p => !p.group).length >= 2 && !window.game.world.missingAround(8,8).missing,null,{timeout:120000});
  await page.evaluate(async () => {
    const g = window.game;
    const p = window.actor = g.peds.list.find(q => !q.group), x = 9.5, z = 8;
    p.path = {...p.path, pts:[x,z-5,x,z+5], cum:[0,10], len:10, loop:true,dead:false,xs:[]};
    Object.assign(p,{x,z,s:5,dir:1,lat:0,pause:300,seed:8,xing:null,side:0});
    const y = g.player.pos.y;
    g.rig.update = () => { g.camera.position.set(13,y+1.9,12); g.camera.lookAt(8,y+.9,8); };
    await g.waitSim(.35);
  });
  const base = !!process.env.FAVOUR_BASE;
  if (!base) await page.evaluate(() => { window.game.input.bindings = { KeyE: 'KeyL' }; });
  if (!base) {
    await page.getByText('Doprovodit turistu k orloji',{exact:false}).first().waitFor();
    await page.getByText('L', { exact: true }).and(page.locator('#hud-prompt kbd')).waitFor();
    await page.keyboard.press('l');
    await page.waitForFunction(() => window.game.favours.job?.kind === 'guide');
  }
  if (process.env.FAVOUR_SHOT) await page.screenshot({path:process.env.FAVOUR_SHOT});
  if (!base) {
    await page.evaluate(async () => {
      const g = window.game, p = window.actor, start = p.x;
      g.player.spawn(5,8); await g.waitSim(.8);
      if (p.x >= start-.1) throw Error('Turista nenásleduje hráče');
      if (!g.maps.waypoint?.keep) throw Error('Chybí cíl');
      const o = g.landmarks.orlojPos;
      g.player.spawn(o.x,o.z); p.x = o.x+1; p.z = o.z; p.y = g.player.pos.y;
    });
    await page.getByText('Tady je!',{exact:false}).waitFor();
    for (const station of [false,true,null]) {
      // po návratu od orloje musí být v okolí zase někdo, kdo jde sám
      await page.evaluate(() => window.game.player.spawn(8,8));
      await page.waitForFunction(() => window.game.peds.list.some(q => q !== window.actor && !q.group),null,{timeout:120000});
      await page.evaluate(async () => {
        const g = window.game; g.player.spawn(8,8);
        const p = g.peds.list.find(q=>q !== window.actor && !q.group);
        p.path = {...p.path, pts:[15,3,15,13],cum:[0,10],len:10,loop:true,dead:false,xs:[]};
        Object.assign(p,{s:5,pause:300,lat:0,x:15,z:8,y:g.player.pos.y,talkLeft:0,xing:null});
        g.favours.scanIn = 0;
        // Stejný snímek: registrace nálezu, změna měřítka není potřeba.
        g.favours.update(.016,false);
        const at = g.favours.prop.position;
        g.player.spawn(at.x,at.z);
      });
      if (station === null) {
        await page.evaluate(() => {
          const g = window.game, f = g.favours;
          if (!f.prop.visible) throw Error('Chybí aktivní nález');
          g.time.setDate(2026,12,31); g.time.seconds = 23.5*3600;
          f.update(.016,false); f.scanIn = 0; f.update(.016,false);
          if (f.job || f.prop.visible) throw Error('Viditelná peněženka v davu');
        });
        break;
      }
      await page.getByText('Zvednout peněženku',{exact:false}).waitFor();
      await page.keyboard.press('l');
      await page.waitForFunction(() => window.game.favours.job?.kind === 'carrying');
      await page.evaluate(station => {
        const g = window.game, dest = station ? g.maps.waypoint : g.favours.job.ped;
        g.player.spawn(dest.x,dest.z);
      },station);
      await page.getByText(station?'Odevzdat nález na policii':'Vrátit peněženku majiteli',{exact:false}).waitFor();
      const before = await page.evaluate(()=>window.game.economy.money);
      await page.keyboard.press('l');
      await page.waitForFunction(()=>!window.game.favours.job);
      assert.equal(await page.evaluate(()=>window.game.economy.money),before);
    }
  }
  assert.deepEqual(errors,[]);
  console.log('✓ Doprovod, cíl, návrat peněženky i policejní podatelna; bez chyb v konzoli.');
} finally { await b.close(); }
