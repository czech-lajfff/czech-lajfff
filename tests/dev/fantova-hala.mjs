// Celá návštěva včetně reloadu; --shots přidá pevné záběry, --baseline pořídí exteriér na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const baseline = process.argv.includes('--baseline');
const shots = baseline || process.argv.includes('--shots');
const dir = 'test-results/fantova-hala';
if (shots) mkdirSync(dir, { recursive: true });

const browser = await launchBrowser({ longRun: true });
console.log('prohlížeč:', describe(browser));
try {
  const page = await browser.newPage({ viewport: shots ? { width: 1280, height: 720 } : { width: 850, height: 520 }, locale: 'cs-CZ' });
  await fixClock(page, [2026, 6, 15]);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  assert.match(await checkRenderer(page), process.env.PW_GL === 'mesa' ? /Mesa|llvmpipe/i : /./);
  const start = () => startGame(page, { buttonTimeout: 240_000 });
  await start();
  await clearWeather(page);
  const ev = (f, a) => page.evaluate(f, a);
  const wait = (f, a) => page.waitForFunction(f, a, { timeout: 15_000 * T });
  const hour = (h) => ev(h => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = h * 3600;
    g.time.paused = true;
  }, h);
  const saveShot = async (name, eye, look, hideHUD = true) => {
    await ev(({ eye, look, hideHUD }) => {
      const g = window.game;
      g.player.avatar.root.visible = false;
      g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...look); };
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = hideHUD ? 'hidden' : ''; });
    }, { eye, look, hideHUD });
    await ev(() => window.game.waitSim(.15));
    await page.screenshot({ path: dir + '/' + name + '.jpg', type: 'jpeg', quality: 87 });
    await ev(() => {
      const g = window.game;
      delete g.rig.update;
      g.player.avatar.root.visible = true;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = ''; });
    });
  };

  const walkToDoor = () => ev(() => {
    const g = window.game;
    // Tatáž poloha (před průčelím) pro main i větev, nezávislá na registraci vchodu.
    const d = g.places.doors.find(d => d.type === 'fanta-hall') ?? { x: 989.0614456, z: 472.8116184 };
    g.player.spawn(d.x, d.z, 1.134);
    g.rig.yaw = 1.134; g.rig.pitch = .08; g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  const visit = () => page.keyboard.press('KeyE');
  const prompt = (msg) => wait(msg => document.querySelector('#hud-prompt.show')?.textContent.includes(msg), msg);
  const notified = (msg) => wait(msg => document.querySelector('#hud-notify')?.textContent.includes(msg), msg);
  const atDoor = () => wait(() => {
    const g = window.game;
    return g.places.doors.some(d => d.type === 'fanta-hall' && g.player.pos.distanceTo({ x: d.x, y: g.player.pos.y, z: d.z }) < .6);
  });
  const inside = () => wait(() => window.game.interiors.current?.type === 'fanta-hall' && !window.game.fading);
  await hour(13);
  await walkToDoor();
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos, w = g.world;
    return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 600) && w.lodPending === 0 && w.pendingApply === 0;
  }, null, { timeout: 180_000 });
  await walkToDoor();
  if (shots) {
    // Pevné oko pod markýzou k hlavnímu vstupu; stejný pohled v obou revizích.
    const y = await ev(() => window.game.player.pos.y);
    await saveShot(baseline ? 'main-pruceli' : 'vysledek-pruceli', [989.9, y + 1.7, 465.6], [990.6, y + 2.45, 473.5], false);
  }
  if (!baseline) {
    await atDoor();
    await hour(2);
    await prompt('Hala je zavřená');
    await visit();
    await notified('Hala je zavřená');
    assert.ok(await ev(() => window.game.canTravel));
    await hour(13);
    await prompt('Vstoupit: Fantova hala');
    await visit();
    await inside();
    assert.ok(await ev(() => !window.game.outdoors && !window.game.canTravel && window.game.player.pos.z > 6));
    const stats = await ev(() => {
      const { calls, triangles } = window.game.renderer.info.render;
      return { calls, triangles };
    });
    console.log('Fantova hala včetně hráče:', stats);
    assert.ok(stats.calls <= 6 && stats.triangles > 2_000 && stats.triangles <= 19_000);
    if (shots) {
      await saveShot('hala-den', [9.6, 1.68, 6.4], [-4, 5.9, -5]);
      await saveShot('okno-den', [-5.7, 1.65, -5.7], [1, 7.2, 8.5]);
    }
    await page.keyboard.down('KeyW');
    await wait(() => window.game.player.pos.z < 5.8);
    await page.keyboard.up('KeyW');

    const move = (spot) => ev(async spot => {
      const { FANTA_VIEW, FANTA_CAFE, FANTA_EXIT } = await import('/src/interiors/fantaPlan.ts');
      const p = { view: FANTA_VIEW, cafe: FANTA_CAFE, exit: FANTA_EXIT }[spot];
      window.game.player.pos.set(p.x, 0, p.z);
    }, spot);
    await move('view');
    await prompt('Prohlédnout si dvoranu');
    await visit();
    await notified('kdysi prodávaly jízdenky');
    const light = () => ev(() => window.game.interiors.scene.children.find(o => o.isDirectionalLight).intensity);
    const day = await light();
    await hour(22);
    await wait(d => window.game.interiors.scene.children.find(o => o.isDirectionalLight).intensity < d * .4, day);
    if (shots) await saveShot('hala-noc', [9.6, 1.68, 6.4], [-4, 5.9, -5]);

    await move('cafe');
    const money = await ev(() => window.game.economy.money);
    await prompt('Kavárna je zavřená');
    await visit();
    await notified('Kavárna je zavřená');
    assert.equal(await ev(() => window.game.economy.money), money);
    await hour(13);
    await prompt('Dát si espresso');
    await visit();
    await wait(m => window.game.economy.money === m - 59, money);
    await move('view');
    const saved = await ev(() => {
      const g = window.game;
      g.player.heading = .7;
      if (!g.save(true)) throw Error('Uložení selhalo');
      const save = JSON.parse(localStorage.getItem('prague-life-save'));
      return { resume: save.fantaHall, pos: save.pos };
    });
    assert.ok(saved.resume && Math.abs(saved.resume.heading - .7) < .01);
    assert.ok(Math.hypot(...saved.pos) > 900);
    await page.reload();
    // Při načtení je jiná provozní doba (simulujeme skutečný čas po pauze), ale hráč už je uvnitř.
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
    await hour(2);
    await start();
    await inside();
    const resumed = await ev(() => window.game.places.saveFanta());
    // Po zatmívačce už mohl proběhnout snímek simulace a nepatrně posunout hráče.
    assert.ok(resumed && Math.hypot(resumed.x - saved.resume.x, resumed.z - saved.resume.z) < .08);
    assert.ok(Math.abs(resumed.heading - saved.resume.heading) < .01);
    await move('exit');
    await prompt('Odejít ven');
    await visit();
    await wait(() => window.game.canTravel);
    await atDoor();
    await prompt('Hala je zavřená');
    assert.equal(await ev(() => window.game.places.saveFanta()), undefined);
  }
  assert.deepEqual(errors, []);
  console.log('✓ bez chyb v konzoli');
} finally {
  await browser.close();
}
