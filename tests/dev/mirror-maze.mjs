// MAZE_QUALITY=ultra projde bludiště s podrobnou postavou. Na main stačí pořídit shodný venkovní záběr: MAZE_BASE=1 GAME_URL=… node tests/dev/mirror-maze.mjs
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const base = !!process.env.MAZE_BASE, quality = process.env.MAZE_QUALITY ?? 'medium', out = quality === 'medium' ? 'test-results/maze' : `test-results/maze-${quality}`;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  assert.equal(await page.evaluate(() => window.game.settings.quality), quality);
  if (quality === 'ultra') await page.waitForFunction(() => window.game.player.avatar.root.getObjectByName('avatar-ultra'), null, { timeout: 180000 });
  const door = toLocal(50.0834272, 14.3962439);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z + 8); g.economy.money = 500;
  }, door);
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.world.isAreaLoaded(p.x, p.z, 60) && !g.world.lodPending && !g.terrain.uploading;
  }, null, { timeout: 120000 });
  const shot = async (name, coords) => {
    await page.evaluate(([x, y, z, tx, ty, tz]) => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.set(x, y, z); g.camera.lookAt(tx, ty, tz); };
      document.querySelector('#hud').style.visibility = 'hidden';
    }, coords);
    await waitForSim(page, .25, Math.max(30_000, (.25) * 6000));
    await page.screenshot({ path: out + '/' + name + '.jpg', quality: 90 });
    console.log(name, await page.evaluate(() => {
      const g = window.game; delete g.rig.update;
      document.querySelector('#hud').style.visibility = '';
      const { calls, triangles } = g.renderer.info.render; return { calls, triangles };
    }));
  };
  await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000));
  const [x, z] = door;
  const y = await page.evaluate(() => window.game.player.pos.y);
  await shot(base ? 'pred' : 'po', [x + 3, y + 1.9, z + 11, x, y + 2.7, z]);
  if (!base) {
    await page.evaluate(([x, z]) => {
      const g = window.game, [dx, dz] = g.attractions.snapToWall(x, z);
      g.player.spawn(dx, dz); g.time.seconds = 20 * 3600;
    }, door);
    const prompt = (s) => page.waitForFunction(s => document.querySelector('#hud-prompt.show')?.textContent.includes(s), s);
    await prompt('bludiště'); await page.keyboard.press('KeyE');
    await page.locator('#dialog:not(.hidden)').waitFor();
    assert.equal(await page.locator('#dialog button').count(), 1, 'po zavření nelze koupit vstup');
    await page.locator('#dialog button').click();
    await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
    await prompt('bludiště'); await page.keyboard.press('KeyE');
    await page.locator('#dialog:not(.hidden) button').first().click();
    await page.waitForFunction(() => window.game.interiors.current?.type === 'maze');
    assert.equal(await page.evaluate(() => window.game.economy.money), 350);
    // Průchod oběma zatáčkami skutečnou chůzí a kolizemi, bez teleportu.
    const walk = async (x, z) => {
      await page.evaluate(([x, z]) => {
        const g = window.game, p = g.player;
        g.input.setVirtual('KeyW', 1);
        try {
          for (let i = 0; i < 600; i++) {
            const dx = x - p.pos.x, dz = z - p.pos.z;
            if (Math.hypot(dx, dz) < .12) return;
            p.update(1 / 60, Math.atan2(dx, dz));
          }
          throw Error('Neprůchodná cesta k ' + [x, z]);
        } finally { g.input.setVirtual('KeyW', 0); p.vel.set(0, 0, 0); }
      }, [x, z]);
      await waitForSim(page, .18, Math.max(30_000, (.18) * 6000));
    };
    // poloviční kosti obrazu (jen Ultra) musí sledovat jeho vlastní kostru, i když se hráč hýbe
    const reflection = () => page.evaluate(() => {
      const g = window.game, image = g.interiors.scene.getObjectByName('maze-reflection'), bones = g.player.avatar.bones, seen = {};
      image.traverse((o) => { if (o.name === 'ultra-L_KNEE_HALF' || o.name === 'ultra-R_ELBOW_HALF') seen[o.name] = o.quaternion.angleTo(o.quaternion.clone().identity()); });
      const angle = (i) => 2 * Math.acos(Math.min(1, Math.abs(bones[i].quaternion.w)));
      return { detailed: !!image.getObjectByName('avatar-ultra'), knee: [seen['ultra-L_KNEE_HALF'], angle(9) / 2], elbow: [seen['ultra-R_ELBOW_HALF'], angle(7) / 2], crashed: !!document.querySelector('#crash-reload') };
    });
    const checkReflection = async (where) => {
      const r = await reflection();
      console.log(where, JSON.stringify(r));
      assert.equal(r.crashed, false);
      assert.equal(r.detailed, quality === 'ultra', `${where}: v zrcadle je jiná úroveň postavy`);
      if (quality === 'ultra') for (const [got, want] of [r.knee, r.elbow]) assert.ok(Math.abs(got - want) < .02, `${where}: obraz neodpovídá póze`);
    };
    await shot('chodba', [2.7, 1.66, 8.5, 1.3, 1.48, 2]);
    await checkReflection('vstup');
    await walk(2, 2); await walk(-2.2, 2); await walk(-2.2, -2.5);
    await walk(-1.7, -7.8); await prompt('reliéfní panel'); await page.keyboard.press('KeyE');
    await page.getByText('Na Karlově mostě brání', { exact: false }).first().waitFor();
    await shot('diorama', [-2, 1.7, -5.7, -1.7, 1.7, -8.7]);
    if (quality === 'ultra') {
      // postava v půli kroku před několika tabulemi chodby
      for (const [name, z] of [['krok-1', -3], ['krok-2', -4.5], ['krok-3', -6.5]]) {
        await walk(1.6, z);
        await page.evaluate(() => { const g = window.game; g.player.heading = 0; g.input.setVirtual('KeyW', 1); });
        await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
        await checkReflection(name);
        const p = await page.evaluate(() => { const g = window.game, { x, z } = g.player.pos; g.input.setVirtual('KeyW', 0); return [x, z]; });
        await shot(name, [p[0] - 2.4, 1.6, p[1] - 1.6, 3.4, 1.05, p[1] + .4]);
      }
    }
    await walk(2, -6.5);
    await page.evaluate(() => { window.game.player.heading = Math.PI / 2; window.game.player.sync(); });
    await shot('sin', [-.7, 1.53, -3.3, 4, 1.45, -7.4]);
    if (quality === 'ultra') {
      await shot('odraz-zblizka', [2.4, 1.6, -6.0, 5.2, 1.3, -6.6]);
      // z první osoby hráč nevidí svou hlavu ani trup, v zrcadle ale zůstanou
      await page.evaluate(() => { window.game.rig.firstPerson = true; });
      await shot('odraz-prvni-osoba', [2.05, 1.62, -6.5, 6, 1.35, -6.5]);
      await page.evaluate(() => { window.game.rig.firstPerson = false; });
      await checkReflection('po první osobě');
    }
    assert.ok(await page.evaluate(() => {
      const g = window.game, image = g.interiors.scene.getObjectByName('maze-reflection');
      return Math.abs(image.position.x + g.player.pos.x - 8) < .01 && image.scale.y < g.player.avatar.root.scale.y * .85;
    }), 'v Síni smíchu musí být postava zrcadlená a zkrácená');
    await walk(2.6, -8); await prompt('Odejít ven'); await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.interiors.current === null);
    assert.ok(await page.evaluate(([x, z]) => Math.hypot(window.game.player.pos.x - x, window.game.player.pos.z - z) < 4, door));
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
