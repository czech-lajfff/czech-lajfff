// Společná příprava testů Matějské pouti (carousel.mjs, fair-wheel.mjs): stránka na pouti 14. 3. 2026 ve 13 h, kamera
// na zadaném místě přepsaná těsně před vykreslením, snímky a kontroly.
import { mkdirSync } from 'node:fs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../../lib/browser.mjs';
import { startGame } from '../../lib/start-game.mjs';

/** @param {string} name výchozí složka výstupu v `test-results/` @param {[number, number]} at místo hráče */
export async function openFair(name, at) {
  const args = process.argv.slice(2), quality = args.find((a) => a.startsWith('--quality='))?.slice(10) ?? 'medium';
  const out = args.find((a) => !a.startsWith('--')) ?? `test-results/${name}`;
  mkdirSync(out, { recursive: true });
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [], failures = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const check = (label, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${label}${info ? ` – ${info}` : ''}`); if (!ok) failures.push(label); };
  const url = gameUrl();
  url.searchParams.set('lang', 'cs'); url.searchParams.set('quality', quality);
  console.log(`prohlížeč: ${describe(browser)}, kvalita ${quality}`);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page);
  const until = (fn, arg = null, ms = 120_000) => page.waitForFunction(fn, arg, { timeout: ms * T, polling: 200 });
  await until(() => window.game?.started);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 3, 14); g.time.seconds = 13 * 3600; g.economy.money = 5000;
    g.city.weather.force('clear', 48, true); g.city.weather.snowCover = 0;
    g.player.spawn(x, z, Math.PI); g.rig.target.copy(g.player.pos); g.rig.snap();
    window.shotCam = null;
    const update = g.rig.update.bind(g.rig);
    g.rig.update = (...a) => { const v = update(...a), s = typeof window.shotCam === 'function' ? window.shotCam() : window.shotCam; if (s) { g.camera.position.set(...s[0]); g.camera.lookAt(...s[1]); g.camera.updateMatrixWorld(true); } return v; };
  }, at);
  await until(() => window.game.attractions.fair.built, null, 240_000);
  await page.addStyleTag({ content: '#hud, #hud *, #dialog, #minimap { visibility: hidden !important }' });
  const shot = async (label) => { await page.screenshot({ path: `${out}/${label}-${quality}.png` }); console.log('snímek', label); };
  /** počká na okolí a v Ultra i na podrobné postavy: na softwarovém vykreslovači se jinak staví déle než snímek */
  const settle = async () => {
    await page.waitForTimeout(quality === 'ultra' ? 3000 : 2500);
    await until(() => { const s = document.querySelector('#stream-status'); return !s || !s.textContent; });
    if (quality !== 'ultra') return;
    let plain = 1;
    // kolotoč mezitím přiveze další lidi a nové postavy se teprve prolínají, proto několik pokusů
    for (let i = 0; i < 5 && plain; i++) {
      // dav přepíná úrovně po 0,2 s herního času a varianty peče po 2,5 ms na snímek, tady je dožene hned
      await page.evaluate(async () => {
        const g = window.game, crowd = g.attractions.fair.crowd;
        for (let k = 0; k < 5000 && (k < 2 || crowd.queue.length); k++) crowd.update(g.camera, 0.25);
        await g.people.settle(g.camera, 60_000);
      });
      await page.waitForTimeout(1200);
      plain = await page.evaluate(() => {
        const g = window.game, s = g.people.slots, cam = g.camera.position, f = g.camera.getWorldDirection(cam.clone());
        let n = 0;
        for (let i = 0; i < s.n; i++) { const id = s.ids[i], x = s.x[id] - cam.x, y = s.y[id] - cam.y, z = s.z[id] - cam.z; if (y > -20 && Math.hypot(x, y, z) < 10 && x * f.x + z * f.z > 0 && !g.people.crowd?.covers(id)) n++; }
        // diváci, které dav ještě nepředal živým postavám
        const c = g.attractions.fair.crowd, p = c.pos;
        for (let i = 0; i < c.liveId.length; i++) { const x = p[i * 3] - cam.x, z = p[i * 3 + 2] - cam.z; if (c.liveId[i] < 0 && Math.hypot(x, p[i * 3 + 1] - cam.y, z) < 10 && x * f.x + z * f.z > 0) n++; }
        return n;
      });
    }
    check('do 10 m jsou lidé podrobní', plain === 0, plain ? `${plain} jednoduchých` : '');
  };
  /** kamera a cíl posunuté o `origin` */
  const cam = (origin, from, to) => page.evaluate((s) => { window.shotCam = s; }, [from.map((v, i) => v + origin[i]), to.map((v, i) => v + origin[i])]);
  /** posune pouť i rozjetou jízdu o `s` sekund bez čekání na snímky (softwarové Ultra kreslí snímek i přes sekundu) */
  const run = (s) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.game.attractions.fair.update(0.05); }, Math.round(s / 0.05));
  const finish = async () => {
    check('bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await browser.close();
    if (failures.length) { console.error(`SELHALO: ${failures.join(', ')}`); process.exit(1); }
  };
  return { page, quality, check, until, shot, settle, cam, run, finish };
}
