// Snímky mapy (#1348): velká mapa ve třech přiblíženích, minimapa zblízka a trasa ve světě; den i noc, česky i anglicky,
// 1280×720, 1920×1080 a telefon. Měří také dobu překreslení a ověří, že bod pod kurzorem při přiblížení drží.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/map-shots.mjs <složka> [pc|telefon] [--pred = jen snímky]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const args = process.argv.slice(2), before = args.includes('--pred');
const [out = 'test-results/mapa', device = ''] = args.filter(a => !a.startsWith('--'));
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];

async function run(phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, locale: 'cs-CZ' }
    : { viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000 * T);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  if (phone) url.searchParams.set('touch', '1');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  await startGame(page, { input: phone ? 'touch' : 'keyboard' });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const [x, z] = toLocal(50.08642, 14.41200), [tx, tz] = toLocal(50.0909, 14.4005);
  await ev(([x, z, tx, tz]) => {
    const g = window.game;
    g.city.weather.force('clear', 480, true);
    g.player.spawn(x, z, -Math.PI / 2 - .15);
    Object.assign(g.rig, { yaw: -Math.PI / 2 - .15, pitch: .16, targetDistance: 6, distance: 6 }); g.rig.target.copy(g.player.pos); g.rig.snap();
    g.maps.waypoint = { x: tx, z: tz, label: 'Pražský hrad' };
  }, [x, z, tx, tz]);
  await page.waitForFunction(() => window.game.terrain.overview && window.game.roads.graph && window.game.roads.nav.route);
  await page.waitForTimeout(8000);
  const sizes = phone ? [['telefon', 915, 412]] : [['1280', 1280, 720], ['1920', 1920, 1080]];
  for (const [time, hour] of [['den', 13], ['noc', 22.5]]) {
    await ev(h => { window.game.time.seconds = h * 3600; }, hour);
    for (const lang of ['cs', 'en']) {
      await ev(language => { const g = window.game; if (g.settings.language !== language) g.setSettings({ ...g.settings, language }); }, lang);
      for (const [name, width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(3000);
        const shot = n => page.screenshot({ path: `${out}/${n}-${time}-${lang}-${name}.jpg`, type: 'jpeg', quality: 86 });
        if (lang === 'cs') await shot('trasa');
        await ev(() => window.game.toggleMap(true));
        for (const [n, zoom] of [['mesto', 1.4], ['ctvrt', 6], ['ulice', 20]]) {
          if (lang === 'en' && n !== 'ctvrt') continue;
          await ev(([zoom, before]) => { const m = window.game.maps; m.zoom = before ? Math.min(12, zoom) : zoom; m.drawBig(); }, [zoom, before]);
          if (!before) await page.waitForFunction(() => { const t = window.game.maps.tiles; return t.ready && !t.pending.size; });
          await page.waitForTimeout(400);
          await shot(n);
        }
        await ev(() => window.game.toggleMap(false));
      }
    }
  }
  if (!before && !phone) {
    await ev(() => window.game.toggleMap(true));
    const box = await page.locator('#bigmap-canvas').boundingBox();
    const px = box.width * .7, py = box.height * .35;
    const under = () => ev(([px, py]) => { const m = window.game.maps, s = m.cssScale(m.view.zoom); return [m.view.x + (px - innerWidth / 2) / s, m.view.z + (py - innerHeight / 2) / s]; }, [px, py]);
    await page.mouse.move(px, py);
    const a = await under();
    await page.mouse.wheel(0, -200);
    await page.waitForFunction(() => !window.game.maps.frame);
    const b = await under();
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1, `bod pod kurzorem ujel o ${Math.hypot(a[0] - b[0], a[1] - b[1]).toFixed(1)} m`);
    const pan = await ev(() => ({ ...window.game.maps.pan }));
    await page.mouse.down(); await page.mouse.move(px - 120, py - 40, { steps: 4 }); await page.mouse.up();
    const moved = await ev(() => ({ ...window.game.maps.pan, label: window.game.maps.waypoint.label }));
    assert.ok(moved.x > pan.x && moved.z > pan.z && moved.label === 'Pražský hrad', 'tažení myší posune mapu a cíl nezmění');
    const ms = await ev(() => {
      const m = window.game.maps, time = f => { const t = []; for (let i = 0; i < 30; i++) { const t0 = performance.now(); f(); t.push(performance.now() - t0); } return +t.sort((a, b) => a - b)[15].toFixed(2); };
      return { velká: time(() => m.renderBig()), minimapa: time(() => { m.miniStamp = ''; m.drawMini(); }) };
    });
    console.log('medián překreslení (ms):', JSON.stringify(ms));
    await ev(() => window.game.toggleMap(false));
  }
  console.log('✓', phone ? 'telefon' : 'pc');
  await context.close();
}
try {
  if (device !== 'telefon') await run(false);
  if (device !== 'pc') await run(true);
} finally { await browser.close(); }
if (errors.length) { console.error([...new Set(errors)].join('\n')); process.exit(1); }
