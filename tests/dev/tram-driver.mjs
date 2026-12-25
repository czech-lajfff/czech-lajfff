// Jedna obsluha v každém směru; mezilehlou jízdu k obratišti zkrátí přesun čela vozu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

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
  await wait(() => window.game.canTravel && window.game.roads.traffic.signalStops.length);
  // Odemykání linek podle kariéry ověřuje tram-shift-rating; tady je potřeba konkrétní linka 2.
  await page.evaluate(() => { window.game.tramDriver.rank = () => 99; window.game.tramDriver.openMenu(); });
  await page.locator('.opts button').filter({hasText:/Osmihodinová služba · linka 2 ·/}).click();
  await wait(() => window.game.tramDriver.active && !window.game.fading);
  const money = await page.evaluate(() => window.game.economy.money);
  assert.ok(await page.evaluate(() => window.game.tramDriver.shift.signals.length));
  async function serve() {
    await wait(() => window.game.offers.some(o => o.label.includes('Otevřít dveře')));
    await page.keyboard.press('KeyE');
    await wait(() => window.game.tramDriver.shift.doors);
    await page.evaluate(() => { window.game.tramDriver.shift.doorsOpenFor = 6; });
    await wait(() => window.game.offers.some(o => o.label.includes('Zavřít dveře')));
    await page.keyboard.press('KeyE');
    await wait(() => !window.game.tramDriver.shift.doors);
  }
  await serve();
  // klávesa V: oči v kabině pod čelem vozu, displej na pultu, druhé stisknutí vrátí pohled zvenku
  await page.keyboard.press('KeyV');
  await wait(() => window.game.rig.firstPerson);
  const cab = await page.evaluate(() => {
    const g = window.game, m = g.tramDriver.shift.mesh, eye = m.worldToLocal(g.camera.position.clone()), display = m.parent.getObjectByName('tram:driver-display');
    return { x: eye.x, y: eye.y, z: eye.z, display: !!display?.visible };
  });
  assert.ok(Math.abs(cab.x) < 0.6 && cab.y > 1.3 && cab.y < 2.1 && cab.z > 13 && cab.z < 15.5 && cab.display, JSON.stringify(cab));
  await page.keyboard.press('KeyV');
  await wait(() => !window.game.rig.firstPerson);
  await page.keyboard.down('KeyW');
  await wait(() => window.game.tramDriver.shift.speed > .5);
  await page.keyboard.up('KeyW');
  const expected = await page.evaluate(() => {
    const sh = window.game.tramDriver.shift;
    sh.s = sh.line.stopS[1]; sh.speed = 0; sh.t = sh.timetable[1];
    return sh.line.variant.stops[1].t - sh.line.variant.stops[0].t;
  });
  await serve();
  assert.equal(await page.evaluate(() => window.game.tramDriver.shift.credited), expected);
  const terminal = await page.evaluate(() => {
    const sh = window.game.tramDriver.shift;
    sh.next = sh.line.stopS.length-1; sh.s = sh.line.stopS[sh.next]; sh.speed = 0;
    return sh.line.variant.stops[sh.next].name;
  });
  await serve();
  await wait(() => window.game.tramDriver.shift.next === 0);
  assert.equal(await page.evaluate(() => window.game.tramDriver.shift.line.variant.stops[0].name),terminal);
  // Přistavíme čelo těsně před skutečnou stopčáru a řadič nastavíme do červené fáze.
  const penalty = await page.evaluate(() => {
    const g = window.game, job = g.tramDriver, sh = job.shift, traffic = g.roads.traffic;
    const hit = sh.signals[0], savedTime = traffic.t;
    for (let i = 0; i < 44 && traffic.colorOf(hit.stop) !== 'red'; i++) traffic.t++;
    sh.s = hit.s - 0.02; sh.speed = 2;
    // Přeskoč odjetou část služby: i po odečtu pokuty musí zbýt kladná výplata.
    sh.credited = sh.t = 4 * 3600;
    const before = sh.penalties;
    const stop = job.status(sh).includes('Stůj');
    job.update(0.05);
    traffic.t = savedTime;
    sh.speed = 0;
    return {stop, passed: sh.signalIndex > 0, fine: sh.penalties - before};
  });
  assert.ok(penalty.stop && penalty.passed && penalty.fine >= 100);
  await wait(() => window.game.offers.some(o => o.key === 'KeyF' && o.label.includes('Ukončit směnu')));
  await page.keyboard.press('KeyF');
  await wait(() => !window.game.tramDriver.active);
  assert.equal(await page.evaluate(() => window.game.economy.money)-money,4*269.50 - await page.evaluate(() => window.game.tramDriver.last.penalties));
  assert.deepEqual(errors,[]);
  console.log('Ověřen jízdní řád, obsluha dveří, obrácení linky a poměrná mzda.');
} finally { await browser.close(); }
