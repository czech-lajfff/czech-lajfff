// Jediná venkovní kamera je stejná i na main (--reference); sál tam dosud není.
// CASEMATES_SHOT=/tmp/nazev uloží vstup a na větvi také interiér.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = fn => page.waitForFunction(fn, null, { timeout: 90000 * T });
  const interact = async () => { await page.keyboard.down('KeyE'); await ev(() => game.waitSim(0.15)); await page.keyboard.up('KeyE'); };
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await checkRenderer(page);
  await ev(([x, z]) => {
    game.time.setDate(2026, 6, 15); game.time.seconds = 13 * 3600; game.time.paused = true;
    game.city.weather.force('clear', 999, true);
    game.city.weather.snowCover = 0; game.city.weather.wet = 0;
    game.player.spawn(x - 5, z + 10, Math.PI);
    game.rig.yaw = Math.atan2(5, -10); game.rig.pitch = 0.02;
    game.rig.firstPerson = true; game.player.avatar.root.visible = false;
    game.rig.setMode(0.5, 1.65, false); game.rig.target.copy(game.player.pos); game.rig.snap();
  }, toLocal(50.0651598, 14.4191723));
  await wait(() => !game.world.missingAround(game.player.pos.x, game.player.pos.z).missing && !game.world.lodPending);
  await ev(() => game.waitSim(1.5));
  const shot = process.env.CASEMATES_SHOT;
  if (shot) await page.screenshot({ path: shot + '-vstup.jpg' });
  if (!process.argv.includes('--reference')) {
    const balance = await ev(() => {
      const doors = game.attractions.doorMarkers.wanted;
      if (doors.length !== 1) throw Error('Chybí označený vstup');
      game.player.spawn(doors[0].x, doors[0].z, 0);
      game.time.setDate(2026, 11, 1); game.time.seconds = 17 * 3600;
      return game.economy.money;
    });
    const door = async () => {
      await wait(() => game.offers.some(o => o.label.includes('kasematy')));
      await interact();
      await page.waitForSelector('#dialog:not(.hidden) h2');
      assert.match(await page.locator('#dialog h2').innerText(), /kasematy/);
    };
    await door();
    assert.equal(await page.locator('#dialog .opts button:not(.secondary)').count(), 0);
    await page.click('#dialog button.secondary');
    await ev(() => { game.time.setDate(2026, 6, 15); game.time.seconds = 12 * 3600; });
    await door();
    assert.match(await page.locator('#dialog').innerText(), /13:00/);
    assert.equal(await page.locator('#dialog .opts button:not(.secondary)').count(), 0);
    await page.click('#dialog button.secondary');
    await ev(() => { game.time.seconds = 13 * 3600; });
    await door();
    // Dialog zůstal otevřený po odchodu skupiny: bez platného termínu nelze strhnout peníze.
    await ev(() => { game.time.seconds += 300; });
    await page.click('#dialog button:not(.secondary)');
    assert.deepEqual(await ev(() => [game.outdoors, game.economy.money]), [true, balance]);
    await ev(() => { game.time.seconds = 13 * 3600; });
    await door();
    await page.click('#dialog button:not(.secondary)');
    await wait(() => game.interiors.current?.type === 'casemates' && !game.fading);
    assert.equal(await ev(() => game.economy.money), balance - 330);
    await ev(() => { game.player.pos.set(0.9, 0, -2); game.player.sync(); });
    await wait(() => game.offers.some(o => o.label.includes('průvodce')));
    await interact();
    assert.match(await page.locator('#dialog').innerText(), /šest originálů/);
    await page.click('#dialog button.secondary');
    await ev(() => { game.player.pos.set(-2.6, 0, -7); game.player.sync(); });
    await wait(() => game.offers.some(o => o.label.includes('Bernardem')));
    await interact();
    assert.match(await page.locator('#dialog').innerText(), /Madona se sv. Bernardem/);
    await page.click('#dialog button.secondary');
    if (shot) {
      await ev(() => {
        game.player.avatar.root.visible = false;
        game.rig.update = () => { game.camera.position.set(-0.25, 2.0, -0.5); game.camera.lookAt(0.35, 3.2, -16); };
        document.querySelectorAll('#hud,#minimap').forEach(e => e.style.visibility = 'hidden');
      });
      await ev(() => game.waitSim(0.4));
      await page.screenshot({ path: shot + '-sal.jpg' });
      console.log('Gorlice, hlavní průchod:', await ev(() => {
        const r = game.renderer;
        r.render(game.interiors.scene, game.camera);
        return { calls: r.info.render.calls, triangles: r.info.render.triangles };
      }));
    }
    await ev(() => { game.player.pos.set(0, 0, 15); game.player.sync(); });
    await interact();
    await wait(() => game.outdoors && !game.fading);
  }
  assert.deepEqual(errors, []);
  console.log('Kasematy: ověřeno bez chyb v konzoli.');
} finally { await browser.close(); }
