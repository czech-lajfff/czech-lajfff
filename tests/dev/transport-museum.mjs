// Vstup přes Places, pokladna, denní platnost a informační JŘ. MHD_MUSEUM_BASE=1: pevný venkovní záběr na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const base = process.env.MHD_MUSEUM_BASE === '1';
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('quality', 'medium');
const out = process.env.MHD_MUSEUM_OUT ?? 'test-results/transport-museum';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 9, 5]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 });
  await clearWeather(page);
  const position = toLocal(50.094079, 14.389733);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 9, 5); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.player.spawn(x + 2.4, z + 4.5, 0);
    g.rig.update = () => {
      const y = g.terrain.heightAt(x, z);
      g.camera.position.set(x + 11.5, y + 4, z + 13.5);
      g.camera.lookAt(x - 1.5, y + 2, z - 4.5);
    };
  }, position);
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.world.isAreaLoaded(p.x, p.z, 450) && !g.world.lodPending && !g.world.pendingApply;
  }, null, { timeout: 120_000 });
  await waitForSim(page, 0.7, Math.max(30_000, (0.7) * 6000));
  const shot = (name) => page.screenshot({ path: `${out}/${name}.jpg`, quality: 92 });
  await shot(base ? 'main' : 'vchod');

  const shotInterior = async (name) => {
    await page.evaluate(() => {
      const g = window.game, z = g.player.pos.z;
      // Stejný odstup a směr vůči místu, kde hráč stojí po vstupu.
      g.rig.update = () => {
        g.camera.position.set(-0.2, 2.25, z + 0.75);
        g.camera.lookAt(0, 2.25, z - 10.3);
      };
    });
    await waitForSim(page, 0.7, Math.max(30_000, (0.7) * 6000));
    await shot(name);
  };
  if (!base) {
    await page.evaluate(() => {
      const g = window.game;
      delete g.rig.update;
      const d = g.places.doors.find(d => d.venue?.name() === 'Muzeum MHD');
      if (!d) throw new Error('Dveře v Places se nenačetly');
      g.player.spawn(d.x, d.z, 0);
      g.economy.money = 1000;
    });
    const date = (m, d, h) => page.evaluate(([m, d, h]) => {
      const g = window.game;
      g.time.setDate(2026, m, d);
      g.time.seconds = h * 3600;
    }, [m, d, h]);

    const dialog = page.locator('#dialog');
    const offer = async (label = 'Muzeum MHD') => {
      await page.waitForFunction(s => !window.game.fading && document.querySelector('#hud-prompt.show')?.textContent.includes(s), label);
      await page.keyboard.press('e');
    };
    const openDesk = async () => { await offer(); await dialog.waitFor({ state: 'visible' }); };
    const close = async () => { await dialog.locator('button').last().click(); };

    await date(1, 1, 10); // doložená novoroční výjimka: otevřeno až od 11:00
    await openDesk();
    assert.match(await dialog.innerText(), /11:00/);
    assert.equal(await dialog.getByRole('button', { name: /Koupit/ }).count(), 0);
    await close();

    await date(12, 11, 12); // v zimě je v pátek muzeum zavřené, linka je mimo sezónu
    await openDesk();
    assert.match(await dialog.innerText(), /zavřeno/i);
    assert.match(await dialog.innerText(), /Linka 41 je v zimní přestávce/);
    assert.equal(await dialog.locator('button').count(), 1);
    await close();

    await date(12, 12, 12); // doložená běžná zimní sobota
    await openDesk();
    assert.match(await dialog.innerText(), /Linka 41 je v zimní přestávce/);
    assert.equal(await dialog.getByRole('button', { name: /Koupit/ }).count(), 1);
    await close();

    await date(9, 5, 13);
    await openDesk();
    assert.match(await dialog.innerText(), /13:30/);
    // Mezi otevřením dialogu a potvrzením začal jiný přechod.
    await dialog.getByRole('button', { name: /Koupit/ }).evaluate(button => {
      const g = window.game;
      g.fading = true;
      try { button.click(); } finally { g.fading = false; }
    });
    assert.equal(await page.evaluate(() => window.game.economy.money), 1000);
    assert.equal(await page.evaluate(() => window.game.interiors.scene), null);
    await openDesk();
    await dialog.getByRole('button', { name: /Koupit/ }).click();
    await page.waitForFunction(() => window.game.interiors.current?.type === 'transportMuseum' && !window.game.fading);
    assert.equal(await page.evaluate(() => window.game.economy.money), 850);
    console.log('Hala: ' + JSON.stringify(await page.evaluate(() => {
      const { calls, triangles } = window.game.renderer.info.render;
      return { calls, triangles };
    })));
    await shotInterior('hala');
    const saved = await page.evaluate(() => {
      const g = window.game;
      const d = g.places.doors.find(d => d.venue?.name() === 'Muzeum MHD');
      d.venue.open(d);
      if (g.hud.dialogOpen) throw new Error('Pokladna se otevřela z interiéru');
      if (!g.save()) throw new Error('Uložení v hale selhalo');
      const save = g.constructor.loadSave();
      g.attractions.tickets.delete('transportMuseum');
      g.attractions.load(save.attractions);
      return {
        ticket: g.attractions.tickets.get('transportMuseum'),
        money: save.money,
        distance: Math.hypot(save.pos[0] - d.x, save.pos[1] - d.z),
      };
    });
    assert.equal(saved.ticket, 20260905);
    assert.equal(saved.money, 850);
    assert.ok(saved.distance < 2.2, 'Uložená poloha má být u vchodu, ne v souřadnicích haly');
    await page.evaluate(() => {
      const g = window.game;
      delete g.rig.update;
      g.player.pos.set(0, 0, 9.2); g.player.sync();
    });
    await offer('Odejít');
    await page.waitForFunction(() => !window.game.interiors.scene && !window.game.fading);
    await openDesk();
    assert.match(await dialog.innerText(), /Vstupenku na dnešek už máš/);
    assert.equal(await dialog.getByRole('button', { name: /Koupit/ }).count(), 0);
    await close();

    await date(9, 6, 13);
    await openDesk();
    assert.equal(await dialog.getByRole('button', { name: /Koupit/ }).count(), 1);
    await date(9, 6, 17); // zavřelo se před potvrzením koupě
    await dialog.getByRole('button', { name: /Koupit/ }).click();
    assert.equal(await page.evaluate(() => window.game.economy.money), 850);
    assert.equal(await page.evaluate(() => window.game.interiors.scene), null);
  }
  assert.deepEqual(errors, []);
  console.log('✓ Muzeum MHD: bez chyb v konzoli.');
} finally {
  await browser.close();
}
