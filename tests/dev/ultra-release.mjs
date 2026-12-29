// Auta, vozy MHD, podrobné památky, vánoční trh a statická MHD po uvolnění geometrie z paměti (render/releaseBatch.ts, docs/perf/pamet-ultra.md):
// pole jsou pryč, modely se dál kreslí po vypnutí Ultra, na střední kvalitě i po návratu, a ztráta grafiky skončí
// uloženým postupem a normálním startem po obnovení stránky.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-release.mjs [složka na snímky] [--jen=vozidla|pamatky|ztrata]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2]?.startsWith('--') ? undefined : process.argv[2], lossOnly = process.argv.includes('--jen=ztrata'), sceneryOnly = process.argv.includes('--jen=pamatky'), vehiclesOnly = process.argv.includes('--jen=vozidla'), results = [];
if (out) mkdirSync(out, { recursive: true });
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? '✓' : '✗'} ${name}${info === '' ? '' : `: ${typeof info === 'string' ? info : JSON.stringify(info)}`}`); };
const browser = await launchBrowser({ allowContextLoss: true }), page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
await fixClock(page, [2026, 12, 10]);
const url = gameUrl();
url.searchParams.set('quality', 'ultra');
const boot = async () => {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { buttonTimeout: 60_000 * T });
  const missing = await waitForUltra(page, { timeoutMs: 180_000 * T });
  await page.waitForFunction(() => window.game.scene.getObjectByName('ultra-mhd'), null, { timeout: 180_000 * T });
  await clearWeather(page);
  return missing;
};
/** která pole dávek jsou ještě v paměti a kolik vozů se kreslí */
const state = () => page.evaluate(() => {
  const held = [], shown = {};
  for (const name of ['ultra-cars', 'ultra-mhd']) for (const mesh of window.game.scene.getObjectByName(name)?.children.filter((m) => m.isBatchedMesh) ?? []) {
    for (const [key, a] of [...Object.entries(mesh.geometry.attributes), ['index', mesh.geometry.index]]) try { held.push(`${mesh.name}.${key} ${a.array.length}`); } catch { /* uvolněno */ }
    shown[mesh.name] = mesh._instanceInfo.filter((i) => i.active && i.visible).length;
  }
  return { held, shown, error: window.game.renderer.getContext().getError() };
});
/** podrobné památky, trh a statická MHD: kolik objektů má pole jen na kartě, kolik ještě čeká na první kreslení (MB) */
const scenery = () => page.evaluate(() => {
  const out = {};
  for (const name of ['ultra-landmarks', 'ultra-market', 'transit-static']) {
    const sum = out[name] = { free: 0, waiting: 0, mb: 0 };
    window.game.scene.getObjectByName(name)?.traverse((o) => {
      if (!o.geometry || o.isPoints) return;
      let held = 0;
      for (const a of [...Object.values(o.geometry.attributes), o.geometry.index]) if (a) try { held += a.array.byteLength; } catch { /* uvolněno */ }
      if (held) { sum.waiting++; sum.mb += held / 1e6; } else sum.free++;
    });
    sum.mb = Math.round(sum.mb * 10) / 10;
  }
  return out;
});
/** přesune postavu a počká na okolí i podrobné památky */
const travel = async (x, z, seconds = 3) => {
  await page.evaluate(async ([x, z]) => { const g = window.game; g.player.spawn(x, z, 0); while (!g.world.isAreaLoaded(x, z, 250)) await new Promise((r) => setTimeout(r, 100)); }, [x, z]);
  await waitForUltra(page, { timeoutMs: 180_000 * T });
  await waitForSim(page, seconds, Math.max(30_000, (seconds) * 6000));
};
const quality = async (q) => {
  await page.evaluate((q) => { const g = window.game; g.setSettings({ ...g.settings, quality: q, ultraEffects: q === 'ultra' }); }, q);
  await runInPage(page, ({ id }) => {
    window.__pageJob.start(id);
    window.game.view.ready.then(() => window.__pageJob.ok(id, true), (error) => window.__pageJob.fail(id, error));
  }, undefined, 180_000 * T);
  await waitForSim(page, 1, 60_000 * T);
};
const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92, timeout: 120_000 }); };

try {
  await page.goto(url.href);
  await checkRenderer(page);
  const missing = await boot();
  check('Ultra je kompletní', missing.length === 0, missing);
  if (!lossOnly) {
    if (!vehiclesOnly) {
    // Staroměstské náměstí s trhem, pak tak daleko, že se podrobné památky zahodí, a zpět: postaví se znovu
    await travel(10, 20);
    const square = await scenery();
    check('památky, trh i koleje uvolnily geometrii', Object.values(square).every((s) => s.free > 0), square);
    await shot('namesti');
    await travel(2600, 2100);
    const away = await scenery();
    check('vzdálené památky jsou zahozené', away['ultra-landmarks'].free + away['ultra-landmarks'].waiting < square['ultra-landmarks'].free + square['ultra-landmarks'].waiting, away);
    await travel(10, 20);
    const back = await scenery();
    check('po návratu stojí památky znovu', back['ultra-landmarks'].free >= square['ultra-landmarks'].free * 0.8 && back['ultra-market'].free > 0, back);
    await shot('namesti-navrat');
    await quality('medium');
    await shot('namesti-stredni');
    await quality('ultra');
    await travel(10, 20);
    await shot('namesti-ultra-znovu');
    check('náměstí bez chyb v konzoli', errors.length === 0, errors.slice(0, 4));
    }
    if (!sceneryOnly) {
    // auto u řady zaparkovaných na Vinohradech, kamera za ním
    await page.evaluate(async () => {
      const g = window.game, x = 1480, z = 1090;
      g.player.spawn(x, z, 0);
      while (!g.world.isAreaLoaded(x, z, 250)) await new Promise((r) => setTimeout(r, 100));
      await g.waitSim(1);
      const s = g.parking.slotsNear(x, z, 120).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      g.player.spawn(s.x + 3, s.z + 3, 0);
      const from = [s.x + Math.cos(s.heading) * 4 + Math.sin(s.heading) * 6, g.collision.groundAt(s.x, s.z).y + 1.7, s.z - Math.sin(s.heading) * 4 + Math.cos(s.heading) * 6];
      g.rig.update = () => { g.camera.position.set(...from); g.camera.lookAt(s.x, from[1] - 1, s.z); };
      g.player.setVisible(false);
      await g.waitSim(2);
    });
    const first = await state();
    check('geometrie aut i MHD je jen na kartě', first.held.length === 0, first.held.slice(0, 4));
    check('auta se kreslí', first.shown['ultra-cars'] > 3, first.shown);
    await shot('ultra');
    await quality('medium');
    check('střední kvalita bez dávek Ultra', !(await page.evaluate(() => !!window.game.scene.getObjectByName('ultra-cars'))));
    await shot('stredni');
    await quality('ultra');
    await page.waitForFunction(() => window.game.scene.getObjectByName('ultra-cars'), null, { timeout: 60_000 * T });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    const again = await state();
    check('po návratu do Ultra se auta kreslí dál', again.shown['ultra-cars'] > 3 && again.held.length === 0 && !again.error, again);
    await shot('ultra-znovu');
    check('bez chyb v konzoli', errors.length === 0, errors.slice(0, 4));
    }
  }

  if (!sceneryOnly) {
  await page.evaluate(() => { window.game.economy.money = 777; window.game.renderer.forceContextLoss(); });
  await page.waitForSelector('#crash:not(.hidden)', { timeout: 30_000 * T });
  const crash = await page.textContent('#crash');
  check('ztráta grafiky: vysvětlení a uložený postup', /přišel o grafickou kartu/.test(crash) && /Postup je uložený/.test(crash), crash);
  errors.length = 0;
  await Promise.all([page.waitForNavigation({ timeout: 60_000 * T }), page.click('#crash-reload')]);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { buttonTimeout: 60_000 * T });
  // po ztrátě grafiky smí stránka začít na nižší úrovni (settings/startGuard.ts)
  check('po obnovení stránky simulace pokračuje z uložení', await page.evaluate(() => window.game.started && window.game.economy.money === 777), await page.evaluate(() => window.game.settings.quality));
  await quality('ultra');
  await waitForUltra(page, { timeoutMs: 180_000 * T });
  await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
  const after = await state();
  check('Ultra po obnovení naběhne', after.shown['ultra-cars'] !== undefined && !after.error && errors.length === 0, { ...after, errors: errors.slice(0, 4) });
  await shot('po-obnoveni');
  }
} finally { await browser.close(); }
if (results.includes(false)) process.exit(1);
