// Taxi v Real life (#198): průkaz, zápis vozu, nálepka zblízka a z 5 m, směna a oba rozpisy v telefonu.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/taxi-duty.mjs [VÝSTUP] [--quality=medium|ultra]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { checkQuality, clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { fullShot, setBlind } from '../lib/blind-run.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/taxi-duty';
const quality = process.argv.find(a => a.startsWith('--quality='))?.split('=')[1] ?? 'medium';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true }), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(120_000); // v Ultra na procesoru trvá jeden snímek i desítky sekund
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 12, 10, 10]); // čtvrtek 11 h, úřad má otevřeno
  await page.goto(new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
  const ready = async () => {
    await startGame(page, { buttonTimeout: 240_000 });
    await page.waitForFunction(() => window.game.roads.graph && window.game.places.doors.length > 10, null, { timeout: 180_000 });
    await clearWeather(page);
    await setBlind(page, true); // kreslí se jen snímky, simulace běží dál
  };
  await ready(); await checkRenderer(page); await checkQuality(page, quality);
  const run = (fn, a) => page.evaluate(fn, a);
  const loaded = () => page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.pendingApply === 0; }, null, { timeout: 240_000 });
  const shot = name => fullShot(page, `${out}/${quality}-${name}.jpg`, true);
  const duty = value => page.locator(`#phone [data-a="jobs:taxiDuty"][data-v="${value}"]`);
  const work = async () => {
    await run(() => window.game.togglePhone(false));
    await run(() => { window.game.togglePhone(true); });
    await page.locator('#phone [data-a="mission-work"]').first().click();
    await page.waitForTimeout(300);
  };
  const text = () => page.locator('#phone').innerText();
  const money = () => run(() => window.game.economy.money);
  const heading = title => page.locator('#phone h3', { hasText: title }).first().evaluate(e => e.scrollIntoView({ block: 'start' }));
  const show = async (value, name) => {
    await duty(value).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot(name);
  };

  // ---------- 1. průkaz řidiče: mimo úřední hodiny nejde, v úředních hodinách hned ----------
  await run(() => { const g = window.game; g.economy.money = 200_000; g.time.seconds = 17 * 3600; });
  await work(); await duty('permit').click();
  assert.match(await text(), /má zavřeno\. Otevírá/);
  assert.equal(await duty('pay').count(), 0, 'mimo úřední hodiny nejde zaplatit');
  await show('back', 'zadost-zavreno');
  await run(() => { window.game.time.seconds = 11 * 3600; });
  await work();
  if (await duty('permit').count()) await duty('permit').click();
  await show('pay', 'zadost-prukaz');
  await duty('pay').click();
  assert.equal(await money(), 199_000); assert.ok(await run(() => window.game.taxi.duty.permitted));

  // ---------- 2. vlastní vůz a jeho zápis ----------
  await run(() => { const g = window.game; g.togglePhone(false); g.ownCar.act('ownBuy', 'estate'); g.ownCar.act('ownConfirm'); });
  assert.ok(await run(() => !!window.game.ownCar.car), 'vlastní vůz je dodaný');
  const bought = await money();
  await work(); await duty('car').click();
  await show('pay', 'zapis-vozu');
  await duty('pay').click();
  assert.equal(await money(), bought - 800); assert.ok(await run(() => window.game.ownCar.taxi && window.game.ownCar.car.hasSticker));
  await run(() => window.game.togglePhone(false));
  await loaded();

  // ---------- 3. nálepka na čelním skle ----------
  const sticker = async (name, distance, fov) => {
    await run(([distance, fov]) => {
      const g = window.game, root = g.ownCar.car.model.root, V = root.position.constructor;
      const at = root.localToWorld(new V(-0.6, 1.02, 0.95)), front = root.localToWorld(new V(-0.5, 1.5, 0.95 + distance));
      g.camera.fov = fov;
      g.rig.update = () => { g.camera.position.copy(front); g.camera.lookAt(at); g.camera.fov = fov; g.camera.updateProjectionMatrix(); };
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    }, [distance, fov]);
    await run(() => window.game.waitSim(1));
    await shot(name);
  };
  // hráč stojí pár metrů stranou, aby se vůz kreslil podrobně a postava nebyla v záběru
  await run(() => { const g = window.game, v = g.ownCar.car, s = g.collision.freeSpot(v.pos.x - Math.sin(v.heading) * 7, v.pos.z - Math.cos(v.heading) * 7, 0.4, 6); if (s) g.player.spawn(s.x, s.z); });
  await loaded();
  await sticker('nalepka-zblizka', 1.1, 40);
  await sticker('nalepka-5m', 5, 45);

  // ---------- 4. jízda vlastním vozem: celá tržba bez paliva a opotřebení ----------
  const ride = () => run(async () => {
    const g = window.game, v = g.vehicles.current;
    g.taxi.rnd = () => 0.1;
    const offer = g.taxi.makeOffer(v, { x: v.pos.x, z: v.pos.z });
    if (!offer) throw Error('Zakázka se nenašla');
    g.taxi.accept(offer, v);
    if (g.missions.current?.kind !== 'taxi') throw Error('Jízda nezačala');
    for (let i = 0; i < 400 && !g.taxi.dest; i++) await g.waitSim(0.05);
    if (!g.taxi.dest) throw Error('Cestující nenastoupil');
    // cestu nahradí přesun na cíl, kilometry se připíšou podle plánu
    g.taxi.duty.shift.fareM += offer.metres; g.taxi.duty.shift.emptyM += 1200;
    const before = g.economy.money;
    for (let i = 0; i < 600 && g.missions.current?.kind === 'taxi'; i++) {
      const d = g.taxi.dest;
      if (d) { v.pos.set(d.x, g.collision.groundAt(d.x, d.z, v.pos.y).y, d.z); v.speed = 0; }
      await g.waitSim(0.05);
    }
    if (g.missions.current) throw Error('Jízda neskončila');
    return { delta: g.economy.money - before, bill: g.taxi.duty.bill, tips: g.taxi.duty.shift.tips, metres: offer.metres };
  });
  await run(() => { const g = window.game; g.vehicles.enter(g.ownCar.car); });
  await work(); await duty('start').click();
  await run(() => window.game.togglePhone(false));
  await run(() => window.game.waitSim(0.2));
  assert.ok(await run(() => window.game.taxi.active), 'vlastní zapsaný vůz přijímá zakázky');
  const own = await ride();
  assert.equal(own.bill.kind, 'own');
  assert.equal(own.delta, own.bill.net, 'do peněženky přišel čistý výdělek');
  assert.ok(own.bill.cost > 0 && own.bill.fare > 100);
  await work(); await show('end', 'rozpis-vlastni');
  await heading('Poslední vyúčtování'); await page.waitForTimeout(400); await shot('rozpis-vlastni-dole');
  await duty('end').click();

  // ---------- 5. směna ve služebním voze ----------
  await run(async () => {
    const g = window.game;
    g.togglePhone(false); g.vehicles.current.speed = 0; g.vehicles.tryExit(); await g.waitSim(0.3);
    g.player.spawn(0, 0); await g.waitSim(0.3);
    const taxi = g.vehicles.vehicles.filter(v => v.kind === 'taxi' && !v.occupied && !v.queueOnly).sort((a, b) => a.pos.lengthSq() - b.pos.lengthSq())[0];
    g.vehicles.enter(taxi); await g.waitSim(0.2);
  });
  await loaded();
  assert.equal(await run(() => window.game.taxi.duty.shift?.kind), 'firm', 'směna začíná nástupem');
  const firm = await ride();
  assert.equal(firm.delta, firm.tips, 'jízdné patří firmě, řidiči zůstane spropitné');
  await run(() => { window.game.taxi.duty.shift.worked = 2.5 * 3600; }); // dlouhou směnu nahradí zapsaný čas
  // načtení uprostřed směny ji neukončí ani nevyplatí
  const saved = await run(() => { const g = window.game; if (!g.save()) throw Error('Uložení selhalo'); return g.economy.money; });
  await page.reload(); await ready();
  assert.equal(await money(), saved);
  assert.ok(await run(() => window.game.taxi.duty.shift?.worked >= 9000 && window.game.taxi.duty.permitted && window.game.ownCar.taxi && window.game.ownCar.car.hasSticker), 'směna, průkaz i zápis vozu přežily načtení');
  await work(); await duty('end').click();
  await heading('Poslední směna'); await page.waitForTimeout(400);
  await shot('rozpis-sluzebni');
  const wage = await money() - saved;
  assert.ok(wage >= 485 && wage <= 487, `mzda za 2,5 hodiny je ${wage} Kč`);
  assert.equal(await run(() => window.game.taxi.duty.shift), null);
  await page.reload(); await ready();
  assert.equal(await money(), saved + wage, 'mzda se podruhé nevyplatí');

  await run(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'en' }); });
  await work(); await heading('Taxi'); await page.waitForTimeout(400); await shot('smena-en');
  assert.deepEqual(errors, []);
  console.log('✓ průkaz, zápis vozu, nálepka, oba rozpisy a načtení', JSON.stringify({ own: own.bill, tips: firm.tips, wage }));
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
