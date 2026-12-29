// Pod velkou mapou se 3D scéna nekreslí, svět běží dál a po zavření je hned správný obraz (i po změně okna
// a ztrátě grafiky). `TIMING_ONLY=1` jen vypíše časy snímků a zavření (pro srovnání s verzí bez vynechání).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const url = process.env.GAME_URL ?? 'http://localhost:5173/';
const out = 'test-results/covered-scene';
const timingOnly = !!process.env.TIMING_ONLY;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true, allowContextLoss: true });
try {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'cs-CZ' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/api\.open-meteo\.com/, (r) => r.abort());
  await page.goto(`${url}?quality=low&lang=cs`);
  await startGame(page, { input: 'touch', buttonTimeout: 600_000, timeout: 600_000 });
  await waitForSim(page, 6, Math.max(30_000, (6) * 6000));
  const frames = () => page.evaluate(() => window.game.renderer.info.render.frame);
  /** medián intervalu 40 snímků prohlížeče */
  const interval = () => page.evaluate(() => new Promise((resolve) => {
    const t = [];
    const f = (now) => { t.push(now); if (t.length < 41) requestAnimationFrame(f); else resolve(Math.round(t.slice(1).map((v, i) => v - t[i]).sort((a, b) => a - b)[20])); };
    requestAnimationFrame(f);
  }));
  /** klepne na zavření mapy a vrátí, kolik snímků hry se nakreslilo do prvního snímku prohlížeče a za jak dlouho */
  const close = async () => {
    await page.evaluate(() => {
      window.__close = new Promise((resolve) => addEventListener('pointerdown', (e) => {
        const before = window.game.renderer.info.render.frame;
        const wait = () => {
          if (window.game.maps.bigOpen) return requestAnimationFrame(wait);
          // tenhle callback může běžet před smyčkou hry v témž snímku, proto se kontroluje po něm
          setTimeout(() => resolve({ drawn: window.game.renderer.info.render.frame - before, ms: Math.round(performance.now() - e.timeStamp) }), 0);
        };
        requestAnimationFrame(wait);
      }, { capture: true, once: true }));
    });
    await page.tap('[data-map=close]');
    return page.evaluate(() => window.__close);
  };
  const open = async () => { await page.tap('[data-touch=map]'); await page.waitForFunction(() => window.game.maps.bigOpen); await page.waitForTimeout(600); };
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const times = { bezMapy: await interval(), sMapou: [], zavreni: [] };
  for (let i = 0; i < 5; i++) {
    await open();
    times.sMapou.push(await interval());
    times.zavreni.push((await close()).ms);
    await page.waitForTimeout(600);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log('CASY', JSON.stringify(times));
  if (!timingOnly) {
    await open();
    const [f0, s0] = await page.evaluate(() => [window.game.renderer.info.render.frame, window.game.simTime]);
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    const [f1, s1] = await page.evaluate(() => [window.game.renderer.info.render.frame, window.game.simTime]);
    assert.equal(f1, f0, 'pod mapou se kreslilo');
    assert.ok(s1 - s0 >= 1, 'pod mapou stojí simulace');
    const r = await close();
    assert.ok(r.drawn > 0, `po zavření se hned nekreslilo: ${JSON.stringify(r)}`);
    await page.screenshot({ path: `${out}/po-zavreni.png` });
    console.log('OK zakrytá scéna: nekreslí, simulace běží, po zavření hned obraz');

    await page.evaluate(() => window.game.setSettings({ ...window.game.settings, fpsLimit: 30 }));
    await page.waitForTimeout(1000);
    await open();
    assert.ok((await close()).drawn > 0, 's mezí 30 snímků se po zavření hned nekreslilo');
    await page.evaluate(() => window.game.setSettings({ ...window.game.settings, fpsLimit: 0 }));
    console.log('OK mez snímků');

    await open();
    await page.setViewportSize({ width: 800, height: 360 });
    await page.waitForTimeout(1000);
    assert.ok((await close()).drawn > 0, 'po otočení se nekreslilo');
    await page.waitForTimeout(500);
    const size = await page.evaluate(() => { const c = window.game.renderer.domElement; return [c.clientWidth, c.clientHeight, window.game.camera.aspect]; });
    assert.deepEqual(size.slice(0, 2), [800, 360]);
    assert.ok(Math.abs(size[2] - 800 / 360) < 0.01);
    await page.screenshot({ path: `${out}/po-otoceni.png` });
    console.log('OK otočení a změna okna');

    await open();
    await page.evaluate(() => window.game.renderer.forceContextLoss());
    await page.waitForFunction(() => window.game.crashed, null, { timeout: 30_000 });
    await page.screenshot({ path: `${out}/ztrata-grafiky.png` });
    console.log('OK ztráta grafiky pod mapou ukáže obrazovku pádu');
    assert.deepEqual(errors, []);
  }
  console.log('HOTOVO');
} finally { await browser.close(); }
