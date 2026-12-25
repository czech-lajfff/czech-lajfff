// Nabídky i přehled skutečné zakázky v zaparkovaném taxi.
import { startGame } from '../lib/start-game.mjs';
import { giveTaxiPermit } from '../lib/taxi-permit.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(120000); // softwarové vykreslování: 4 s simulace do nabídky trvají i přes půl minuty
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game.started && window.game.vehicles.vehicles.some(v => v.kind === 'taxi'));
  await giveTaxiPermit(page);
  await page.evaluate(async () => {
    const g = window.game;
    await g.roads.ready;
    g.time.setDate(2026, 12, 10); g.time.seconds = 43200; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    const taxi = g.vehicles.vehicles.filter(v => v.kind === 'taxi' && !v.queueOnly).sort((a,b) => a.pos.lengthSq() - b.pos.lengthSq())[0];
    if (g.taxi.stands) {
      const edge = g.roads.graph.nearest(taxi.pos.x + 120, taxi.pos.z, 'car', 300);
      if (!edge) throw Error('Chybí volná silnice pro taxi mimo stanoviště.');
      taxi.pos.set(edge.x, g.collision.groundAt(edge.x, edge.z, 1e9).y, edge.z);
      taxi.model.root.position.copy(taxi.pos);
    }
    g.vehicles.randomRoadPoint = () => ({ x: taxi.pos.x + 120, z: taxi.pos.z });
    g.vehicles.enter(taxi);
    g.rig.pitch = 0.3; g.rig.snap();
  });
  if (!process.env.WORK_BASELINE) {
    await page.waitForFunction(() => window.game.taxi.offer);
    await page.keyboard.press('KeyN');
    await page.waitForFunction(() => !window.game.taxi.offer);
    assert.ok(await page.evaluate(() => !window.game.missions.current && !window.game.taxi.customer));
    await page.evaluate(() => {
      const job = window.game.taxi, rnd = job.rnd;
      job.rnd = () => { job.rnd = rnd; return 0.25; };
    });
    await page.waitForFunction(() => window.game.taxi.offer);
    await page.keyboard.press('KeyE');
  }
  await page.waitForFunction(() => window.game.taxi.customer);
  await page.keyboard.press('p');
  const phone = page.locator('#phone');
  await phone.waitFor();
  if (!process.env.WORK_BASELINE) {
    await phone.getByRole('button', { name: 'Práce', exact: true }).click();
    assert.match(await phone.innerText(), /Taxi.*1\/2.*Zákazník/);
    assert.ok(await phone.getByRole('heading', { name: 'Výdělky' }).isVisible());
  }
  mkdirSync('test-results/jobs', { recursive: true });
  await phone.screenshot({ path: 'test-results/jobs/' + (process.env.WORK_BASELINE ? 'pred' : 'po') + '.jpg' });
  if (!process.env.WORK_BASELINE) {
    await phone.locator('[data-a="courier"]').click();
    // Při aktivní jízdě taxi zůstává telefon přístupný, ale převod na sdílené kolo je dostupný až pěšky venku.
    assert.equal(await phone.locator('[data-a="ap:courier:bike"]').count(), 0);
    assert.equal(await page.evaluate(() => window.game.missions.current.kind), 'taxi');
    await page.evaluate(async () => {
      const g = window.game;
      await g.roads.ready;
      g.vehicles.tryExit();
      const bike = g.vehicles.vehicles.find(v => v.kind === 'ebike');
      g.vehicles.enter(bike);
      g.togglePhone(true);
    });
    await phone.getByRole('button', { name: 'Práce', exact: true }).click();
    const jobs = await phone.innerText();
    assert.match(jobs, /Nabídky práce/);
    assert.doesNotMatch(jobs, /Rozdělaná mise/, 'bez rozdělané práce se sekce neukazuje');
    await phone.locator('[data-a="courier"]').click();
    await phone.locator('[data-a="ap:courier:accept"]').first().click();
    assert.equal(await page.evaluate(() => window.game.missions.current.kind), 'courier');
  }
  assert.deepEqual(errors, []);
} finally { await b.close(); }
