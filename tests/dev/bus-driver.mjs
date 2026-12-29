// Jedna služba od nabídky na konečné po výstup. Dlouhé přejezdy mezi zastávkami zkrátí přesun čela vozu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser({longRun:true});
try {
  const page = await browser.newPage({viewport:{width:800,height:500}, locale:'cs-CZ'});
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page);
  await page.goto(process.env.GAME_URL);
  await startGame(page, { buttonTimeout:180000 });
  await checkRenderer(page);
  const wait = fn => page.waitForFunction(fn, null, {timeout:90000});
  const bindings = { KeyE: 'KeyJ', KeyF: 'KeyK', KeyW: 'ArrowUp' };
  const press = key => page.keyboard.press(bindings[key] ?? key);
  await page.evaluate(bindings => { window.game.input.bindings = bindings; }, bindings);
  await page.evaluate(() => {
    const g = window.game, job = g.busDriver;
    const run = job.runs.find(r => r.line.route.short === '112');
    if (!run) throw Error('Chybí kloubová linka 112: '+job.runs.map(r=>r.line.route.short));
    job.start(run,false);
    if (job.shift) throw Error('Nástup mimo konečnou');
    g.player.spawn(run.x,run.z);
    g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await wait(() => window.game.offers.some(o => o.key === 'KeyF' && o.label.includes('112')));
  await press('KeyF');
  await page.locator('.opts button').filter({hasText:'Jedna jízda'}).click();
  await wait(() => !!window.game.busDriver.shift);
  assert.equal(await page.evaluate(() => window.game.transitSys.controlledRoadVehicle.length),17.8);
  const initialMoney = await page.evaluate(() => window.game.economy.money);
  const stops = await page.evaluate(() => window.game.busDriver.shift.run.times.length);
  for (let i=0;i<stops;i++) {
    await wait(() => window.game.offers.some(o => o.label.includes('Otevřít dveře')));
    await press('KeyE');
    await wait(() => window.game.transitSys.controlledRoadVehicle?.dwell > 0);
    if (!i) {
      // Nejen stav dveří: nástupiště připojené na game.people detekovalo tento konkrétní spoj.
      await wait(() => {
        const g = window.game;
        return [...g.stopPeople.active.values()].some(a => a.car === g.transitSys.controlledRoadVehicle);
      });
      await page.keyboard.down(bindings.KeyW);
      await waitForSim(page, .3, Math.max(30_000, (.3) * 6000));
      await page.keyboard.up(bindings.KeyW);
      assert.equal(await page.evaluate(() => window.game.transitSys.controlledRoadVehicle.speed),0);
    }
    await page.evaluate(() => { window.game.busDriver.shift.doorTime = 6; });
    await wait(() => window.game.offers.some(o => o.label.includes('Zavřít dveře')));
    await press('KeyE');
    if (i+1 === stops) break;
    await page.waitForFunction(i => window.game.busDriver.shift.car.next === i+1, i);
    await page.keyboard.down(bindings.KeyW);
    await wait(() => window.game.transitSys.controlledRoadVehicle.speed > .4);
    await page.keyboard.up(bindings.KeyW);
    await page.evaluate(() => {
      const sh = window.game.busDriver.shift;
      sh.car.s = sh.run.line.stopS[sh.car.next]; sh.car.speed = 0;
      sh.elapsed = sh.worked = sh.run.times[sh.car.next];
    });
  }
  await wait(() => !window.game.busDriver.shift);
  assert.equal(await page.evaluate(() => window.game.player.mode),'foot');
  assert.equal(await page.evaluate(() => window.game.transitSys.controlledRoadVehicle),null);
  assert.ok(await page.evaluate(() => window.game.economy.money) > initialMoney);
  // Na úplné službě se na konečné nepřipíše výplata, nýbrž se vystaví zpáteční spoj.
  await page.evaluate(() => {
    const g = window.game;
    g.hud.closeDialog();
    const run = g.busDriver.runs.find(r => r.kind === 'bus' && !['112','200'].includes(r.line.route.short));
    g.player.spawn(run.x,run.z);
    g.busDriver.start(run,true);
    const sh = g.busDriver.shift;
    if (sh.car.length !== 12) throw Error('Chybí standardní vůz');
    sh.car.next = run.times.length-1;
    sh.car.s = run.line.stopS.at(-1);
  });
  await wait(() => window.game.offers.some(o => o.label.includes('Otevřít dveře')));
  await press('KeyE');
  await wait(() => window.game.transitSys.controlledRoadVehicle?.dwell > 0);
  await page.evaluate(() => { window.game.busDriver.shift.doorTime = 6; });
  await wait(() => window.game.offers.some(o => o.label.includes('Zavřít dveře')));
  await press('KeyE');
  await wait(() => window.game.busDriver.shift?.car.next === 0);
  await press('KeyF');
  await wait(() => !window.game.busDriver.shift);
  assert.deepEqual(errors,[]);
  console.log('Směna dokončena, zastávky:',stops);
} finally { await browser.close(); }
