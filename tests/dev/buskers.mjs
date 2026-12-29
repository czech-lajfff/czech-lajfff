// BUSKER_SHOT=/tmp/most.jpg uloží pevný pohled na kapelu. --reference přeskočí funkční kontroly na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026,6,15); g.time.seconds = 13*3600; g.time.paused = true;
    g.city.weather.force('clear',999,true);
    g.player.spawn(-682,119);
  });
  await page.waitForFunction(() => window.game.world.missingAround(-684,115).missing === 0, null, {timeout: 180000});
  await page.evaluate(async () => {
    const g = window.game;
    g.player.spawn(-682,119);
    g.player.avatar.root.visible = false;
    g.rig.update = () => {
      const y = g.collision.groundAt(-684,114.6).y;
      g.camera.position.set(-682,y+1.65,119);
      g.camera.lookAt(-684,y+.90,114.6);
    };
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => e.style.visibility = 'hidden');
    await g.waitSim(2);
  });
  if (process.env.BUSKER_SHOT) await page.screenshot({path:process.env.BUSKER_SHOT, type:'jpeg', quality:92});
  console.log('Pohled na most:', await page.evaluate(() => {
    const r = window.game.renderer.info.render;
    return { calls:r.calls, tris:r.triangles };
  }));
  if (!process.argv.includes('--reference')) {
    assert.equal(await page.evaluate(() => window.game.buskers.count),3);
    // Stejný snímek bez pohybu chodců: odděl skutečný příspěvek postav a nástrojů od šumu celé scény.
    const delta = await page.evaluate(() => {
      const g = window.game, r = g.renderer, people = g.people.mesh;
      const render = () => { r.render(g.scene,g.camera); return [r.info.render.calls,r.info.render.triangles]; };
      const a = render();
      const mesh = g.buskers.props, ids = g.buskers.group.list.map(p => p.id);
      const visible = ids.map(id => people.getVisibleAt(id));
      mesh.visible = false; ids.forEach(id => people.setVisibleAt(id,false));
      const b = render();
      mesh.visible = true; ids.forEach((id,i) => people.setVisibleAt(id,visible[i]));
      return { calls:a[0]-b[0], tris:a[1]-b[1] };
    });
    console.log('Samotné trio s rekvizitami:',delta);
    assert.ok(delta.calls > 0 && delta.calls <= 2 && delta.tris > 0);
    assert.ok(await page.evaluate(() => window.game.buskers.beat > 0), 'Zblízka zní syntetická hudba');
    assert.ok(await page.evaluate(async () => {
      const g = window.game; g.player.spawn(-660, 122);
      const n = g.buskers.beat; await g.waitSim(.8);
      return g.buskers.count === 3 && g.buskers.beat === n;
    }), 'Za hranicí doslechu nevznikají nové tóny');
    const before = await page.evaluate(async () => {
      const g = window.game; g.player.spawn(-684.18,115.65);
      await g.waitSim(.5); return g.economy.money;
    });
    await page.keyboard.press('KeyE');
    await page.waitForFunction(n => window.game.economy.money === n-50,before);
    await page.evaluate(() => { window.game.economy.money = 9; });
    await page.keyboard.press('KeyE');
    await waitForSim(page, .3, Math.max(30_000, (.3) * 6000));
    assert.equal(await page.evaluate(() => window.game.economy.money), 9, 'Poslední peníze nelze přečerpat');
    await page.evaluate(() => window.game.city.weather.force('rain',99,true));
    await page.waitForFunction(() => !window.game.buskers.count);
    await page.evaluate(() => { const g = window.game; g.time.seconds = 23*3600; g.city.weather.force('clear',99,true); });
    await waitForSim(page, .6, Math.max(30_000, (.6) * 6000));
    assert.equal(await page.evaluate(() => window.game.buskers.count),0);
    for (const [x,z] of [[-888,73.4],[10,16],[-118.5,-183]]) {
      await page.evaluate(([x,z]) => { const g = window.game; g.time.seconds = 13*3600; g.player.spawn(x,z); },[x,z]);
      await page.waitForFunction(() => window.game.buskers.count === 1,null,{timeout:60000});
      assert.ok(await page.evaluate(async ([x,z]) => {
        await window.game.waitSim(.5);
        const s = window.game.buskers.stand;
        return s?.x === x && s.z === z;
      },[x,z]));
    }
    console.log('✓ Trio na mostě, mince 50 Kč, konec vystoupení v dešti a v noci');
  }
  assert.deepEqual(errors,[]);
} finally { await b.close(); }
