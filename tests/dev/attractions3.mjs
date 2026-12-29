// Katalog 38 a 61. MUSEUM_REFERENCE=1: pouze stejné venkovní pohledy na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const reference = !!process.env.MUSEUM_REFERENCE;
const out = 'test-results/attractions3';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 16]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 * T });
  await checkRenderer(page);
  for (const [id, name, lat, lon, dx, dz, fee] of [
    ['florenc', 'Muzeum Prahy', 50.09012, 14.43843, -8, -23, 0],
    ['veletrzni', 'Veletržní palác', 50.10126, 14.43281, 24, 8, 250],
  ]) {
    const [x, z] = toLocal(lat, lon);
    await page.evaluate(([x, z, dx, dz]) => {
      game.time.setDate(2026, 6, 16); game.time.seconds = 13 * 3600; game.time.paused = true;
      game.city.weather.force('clear', 999, true);
      game.player.spawn(x, z, 0);
      game.rig.update = () => {
        const y = game.terrain.heightAt(x,z);
        game.camera.position.set(x + dx, y + 5, z + dz); game.camera.lookAt(x, y + 5, z);
      };
    }, [x, z, dx, dz]);
    await page.waitForFunction(() => !game.world.missingAround(game.player.pos.x, game.player.pos.z).missing && !game.world.lodPending);
    await waitForSim(page, 1, 60_000 * T);
    await page.screenshot({path: out + '/' + id + (reference ? '-main.jpg' : '-vchod.jpg')});
    if (reference) {
      assert.equal(await runInPage(page, ({ id, landmarkId }) => {
        window.__pageJob.start(id);
        import('/src/data/landmarks.ts').then(({ LANDMARKS }) => window.__pageJob.ok(id, LANDMARKS.some(l => l.id === landmarkId)), (error) => window.__pageJob.fail(id, error));
      }, { landmarkId: id }), false);
      continue;
    }
    const pass = await page.evaluate(([x,z,id]) => {
      game.camera.lookAt(x, game.collision.groundAt(x,z).y + 12, z);
      game.photo.shoot();
      const p = game.attractions.snapToWall(x,z);
      game.player.spawn(...p, 0);
      delete game.rig.update;
      game.time.setDate(2026, 6, 15); // pondělí
      return game.photo.taken.has(id);
    }, [x,z,id]);
    assert.ok(pass);
    assert.ok(await page.evaluate(name => game.phone.extraApps.find(a => a.id === 'attractions').open()[1].includes(name), name));
    const desk = async () => {
      await page.waitForFunction(name => document.querySelector('#hud-prompt.show')?.textContent.includes(name), name);
      await page.keyboard.down('KeyE');
      await page.locator('#dialog:not(.hidden)').waitFor();
      await page.keyboard.up('KeyE');
    };
    const dialog = page.locator('#dialog');
    await desk();
    assert.equal(await dialog.locator('button').count(), 1);
    await dialog.locator('button').last().click();
    const before = await page.evaluate(() => { game.time.setDate(2026, 6, 16); return game.economy.money; });
    await desk();
    if (fee) {
      const buy = dialog.getByRole('button', { name: /250/ });
      await page.evaluate(() => { game.economy.money = 0; });
      await buy.click();
      assert.equal(await page.evaluate(() => game.interiors.current), null);
      await page.evaluate(before => { game.economy.money = before; }, before);
      await desk();
    }
    await dialog.locator('button').first().click();
    await page.waitForFunction(id => game.interiors.current?.type === id && !game.fading, id);
    assert.equal(await page.evaluate(() => game.economy.money), before - fee);
    await page.evaluate(id => {
      game.rig.update = () => {
        if (id === 'florenc') { game.camera.position.set(1.7, 2.4, 2.4); game.camera.lookAt(0, 1, 0); }
        else { game.camera.position.set(0, 1.65, -1.6); game.camera.lookAt(0, 1.65, -4); }
      };
    }, id);
    await waitForSim(page, 1, 60_000 * T);
    await page.screenshot({path: out + '/' + id + '-sal.jpg'});
    await page.evaluate(() => { delete game.rig.update; return game.interiors.exit(); });
    await page.waitForFunction(() => !game.interiors.current && !game.fading);
    if (fee) {
      await desk(); // Po odchodu nevzniká celodenní průkaz.
      assert.equal(await dialog.getByRole('button', {name: /250/}).count(), 1);
      await dialog.locator('button').last().click();
      await page.evaluate(() => { game.time.setDate(2026, 6, 7); });
      await desk();
      assert.equal(await dialog.getByRole('button', {name: /Vstoupit/}).count(), 1);
      await dialog.locator('button').last().click();
    }
  }
  assert.deepEqual(errors, []);
  console.log('✓ Oba pohledy bez chyb.' + (reference ? '' : ' Ověřené pokladny, vstup, návrat, telefon i fotopas.'));
} finally { await browser.close(); }
