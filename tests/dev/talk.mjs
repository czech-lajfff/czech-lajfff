// Oslovení přes E, opravný snímek a společná fotka přes C. TALK_SHOT = cesta k JPG;
// TALK_BASE=1 pořídí stejný pohled bez interakce na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Ne page.clock: při pomalých snímcích se jeho performance.now() vrací a oznámení ve frontě nedoběhnou.
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13*3600;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(8, 8);
  });
  // count zahrnuje i organizované skupiny; oslovit lze jen jednotlivce v list.
  await page.waitForFunction(() => window.game.peds.list.filter((p) => !p.group).length >= 2 && !window.game.world.missingAround(8, 8).missing, null, { timeout: 120000 });
  const money = await page.evaluate(async () => {
    const g = window.game;
    // Krátká testovací trasa dvou stávajících chodců, aby prosba nezávisela na náhodném shluku.
    const pp = g.peds.list.filter((p) => !p.group).slice(0, 2);
    for (const [i, p] of pp.entries()) {
      const x = 10.2, z = 8 + i*1.6;
      p.path = { ...p.path, pts: [x,z-5,x,z+5], cum: [0,10], len: 10, loop: true, dead: false, xs: [] };
      Object.assign(p, { x, z, s: 5, lat: 0, dir: 1, xing: null, pause: 40, seed: i, side: 0 });
    }
    const y = g.player.pos.y;
    g.rig.update = () => {
      g.camera.position.set(5, y+1.7, 8.8); g.camera.lookAt(10.2, y+0.9, 8.8);
    };
    g.player.avatar.root.visible = false;
    await g.waitSim(0.35);
    return g.economy.money;
  });
  if (!process.env.TALK_BASE) {
    await page.locator('#hud-prompt.show').filter({ hasText: 'Oslovit chodce' }).waitFor();
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.photo.cameraMode && window.game.talk.group?.length === 2);
    await waitForSim(page, 0.4, Math.max(30_000, (0.4) * 6000));
  }
  if (process.env.TALK_SHOT) await page.screenshot({path: process.env.TALK_SHOT});
  if (!process.env.TALK_BASE) {
    await page.evaluate(() => { const g = window.game; window.goodView = g.rig.update; g.rig.update = () => g.camera.lookAt(-200, 30, 8); });
    await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
    await page.keyboard.press('KeyC');
    await page.getByText('Ještě jednu prosím', {exact:false}).waitFor();
    await page.evaluate(() => { window.game.rig.update = window.goodView; });
    await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
    await page.keyboard.press('KeyC');
    await page.getByText('Konečně máme z výletu', {exact:false}).waitFor();
    assert.equal(await page.evaluate(() => window.game.photo.cameraMode), false);
    assert.equal(await page.evaluate(() => window.game.economy.money), money);
    // Tatáž postava podruhé o fotku nežádá.
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => [...document.querySelectorAll('.notify')].some(e => e.textContent.includes(' – ')));
  }
  assert.deepEqual(errors, []);
  console.log('✓ Oslovení, skupina, záběr a odměna; bez chyb v konzoli.');
} finally { await b.close(); }
