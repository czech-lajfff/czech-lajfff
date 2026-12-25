// Snímky HUD ve všech podobách (#1348): chůze, chůze k cíli, auto, MHD a let; ve dne a v noci, česky a anglicky,
// 1280×720, 1920×1080 a telefon na šířku. Srovnání před a po: spustit proti oběma verzím.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/hud-shots.mjs <složka> [scéna,scéna] [pc|telefon]
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const [out = 'test-results/hud', only = '', device = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const want = (n) => !only || only.split(',').includes(n);
const browser = await launchBrowser();
const errors = [];

async function run(phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, locale: 'cs-CZ' }
    : { viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000 * T);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  if (phone) url.searchParams.set('touch', '1');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  await startGame(page, { input: phone ? 'touch' : 'keyboard' });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await ev(() => { const g = window.game; g.economy.money = 12450; g.city.weather.force('clear', 48, true); g.city.weather.force('clear', 480, true); });
  // úvodní představení údajů (14 s) a nápověda (45 s) doběhnou dřív než první snímek
  await page.waitForTimeout(46_000);
  const sizes = phone ? [['telefon', 915, 412]] : [['1280', 1280, 720], ['1920', 1920, 1080]];
  const shots = async (scene) => {
    for (const [time, hour] of [['den', 13], ['noc', 22.5]]) {
      await ev((h) => { const g = window.game; g.time.seconds = h * 3600; g.city.weather.force('clear', 480, true); }, hour);
      for (const lang of ['cs', 'en']) {
        await ev((language) => { const g = window.game; if (g.settings.language !== language) g.setSettings({ ...g.settings, language }); }, lang);
        for (const [name, width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(2500);
          await page.screenshot({ path: `${out}/${scene}-${time}-${lang}-${name}.jpg`, type: 'jpeg', quality: 84 });
        }
      }
    }
    console.log('✓', phone ? 'telefon' : 'pc', scene);
  };
  const spawn = async (lat, lon, yaw, pitch = 0.05, dist = 6) => {
    const [x, z] = toLocal(lat, lon);
    await ev(([x, z, yaw, pitch, dist]) => {
      const g = window.game; g.player.spawn(x, z, yaw); Object.assign(g.rig, { yaw, pitch, targetDistance: dist, distance: dist }); g.rig.target.copy(g.player.pos); g.rig.snap();
    }, [x, z, yaw, pitch, dist]);
    await page.waitForTimeout(12_000);
  };
  if (want('chuze')) { await spawn(50.08745, 14.42095, Math.PI / 2 + 0.3, 0.02); await shots('chuze'); }
  if (want('cil')) {
    await spawn(50.08642, 14.41200, -Math.PI / 2 - 0.15, 0.08);
    const [x, z] = toLocal(50.0909, 14.4005);
    await ev(([x, z]) => {
      const g = window.game;
      g.maps.waypoint = { x, z, label: 'Pražský hrad' };
      g.economy.buyTicket('90');
      g.hud.notify('Pražský orloj: 200 Kč', 'good', 600_000);
      g.hud.notify('Zastávka je mimo provoz.', 'bad', 600_000);
    }, [x, z]);
    await page.waitForTimeout(4000);
    await shots('cil');
    await ev(() => { window.game.maps.waypoint = null; document.getElementById('hud-notify').replaceChildren(); });
  }
  if (want('plny')) {
    // nejdelší horní řada: jízdenka, energie i peníze; na telefonu nesmí ležet pod tlačítky uprostřed
    await spawn(50.08745, 14.42095, Math.PI / 2 + 0.3, 0.02);
    await ev(() => { const g = window.game; g.setSettings({ ...g.settings, hudFull: true }); g.economy.buyTicket('90'); g.economy.money = 112_454; });
    await page.waitForTimeout(3000);
    await shots('plny');
    const hit = await ev(() => {
      const box = s => document.querySelector(s)?.getBoundingClientRect(), a = box('#hud-vitals');
      return [box('.touch-top'), box('#minimap'), box('#hud-now')].filter(b => b?.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top).length;
    });
    if (hit) errors.push(`horní řada: údaje vpravo se překrývají (${hit})`);
    await ev(() => { const g = window.game; g.setSettings({ ...g.settings, hudFull: false }); });
  }
  if (want('auto')) {
    await page.waitForFunction(() => window.game.vehicles.vehicles.some((v) => v.kind === 'car' && !v.occupied), null, { timeout: 120_000 * T });
    await ev(() => { const g = window.game, v = g.vehicles.vehicles.find((v) => v.kind === 'car' && !v.occupied); g.player.spawn(v.pos.x + 2, v.pos.z); g.vehicles.enter(v); });
    await page.waitForTimeout(15_000);
    await ev(() => { const g = window.game, set = g.hud.setSpeed.bind(g.hud); g.__setSpeed = set; g.hud.setSpeed = () => set(43, 50); });
    await shots('auto');
    await ev(() => { const g = window.game; delete g.hud.setSpeed; g.vehicles.current.speed = 0; g.vehicles.tryExit(); });
    await page.waitForTimeout(1500);
  }
  if (want('mhd')) {
    await spawn(50.0879, 14.4042, 0);
    await page.waitForFunction(() => window.game.transitSys.cars.some((c) => c.kind === 'tram' && c.dwell > 3), null, { timeout: 120_000 * T });
    await ev(() => { const g = window.game, car = g.transitSys.cars.find((c) => c.kind === 'tram' && c.dwell > 3); g.player.spawn(car.mesh.position.x, car.mesh.position.z); g.transitSys.board(car); });
    await page.waitForTimeout(18_000);
    await shots('mhd');
    await ev(() => { const g = window.game; if (g.transitSys.riding) g.transitSys.exit(g.transitSys.riding); });
  }
  if (want('let')) {
    await ev(() => {
      const g = window.game, v = g.vehicles.vehicles.find((v) => v.kind === 'plane');
      g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); v.throttle = 1;
      v.pos.y += 320; v.vel.set(Math.sin(v.heading) * 58, 0, Math.cos(v.heading) * 58); v.airborne = true;
    });
    await page.waitForTimeout(6000);
    await shots('let');
  }
  await context.close();
}
try {
  if (device !== 'telefon') await run(false);
  if (device !== 'pc') await run(true);
} finally { await browser.close(); }
if (errors.length) { console.error([...new Set(errors)].join('\n')); process.exit(1); }
