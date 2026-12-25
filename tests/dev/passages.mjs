// Kolize, pěší trasa a noční světlo skutečného průchodu v datech. Simulace hráče pevným krokem (bez závislosti na FPS).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await fixClock(page, [2026, 6, 15]);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 23 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(207, -59.6);
    g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(217, -60, 120) && g.world.pendingApply === 0;
  }, null, { timeout: 60_000 * T });

  await page.waitForFunction(() => {
    const lights = window.game.city.lamps.index.query(219, -60.1, 10);
    return lights.some((l) => l.ceiling && l.light.fan && Math.hypot(l.x - 219, l.z + 60.1) < 10);
  }, null, { timeout: 20_000 * T });
  const gate = await page.evaluate(() => {
    const { collision: col, player: p, input, city } = window.game;
    const a = [208, -59.63], b = [229, -60.59], yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
    const ground = (x, z) => col.groundAt(x, z).y;
    const clear = (x, z) => !col.inside(x, z, ground(x, z) + 0.3);
    const y = ground(219, -60.1);
    const wall = col.rayDistance(219, -60.1, 219, -65, y + 1);
    const lintel = col.rayDistance(a[0], a[1], b[0], b[1], y + 5);
    const open = col.rayDistance(a[0], a[1], b[0], b[1], y + 1);
    let travelled = 0;
    p.spawn(...a, yaw);
    input.setVirtual('KeyW', 1);
    try {
      for (let k = 0; k < 620; k++) {
        p.update(1 / 60, yaw);
        if (p.pos.x >= b[0]) break;
      }
      travelled = p.pos.x - a[0];
    } finally { input.setVirtual('KeyW', 0); }
    return { open, lintel, wall, midFree: clear(219, -60.1), travelled, insideAbove: col.inside(219, -60.1, y + 4),
      lights: city.lamps.index.query(219, -60.1, 10).filter((l) => l.ceiling && l.light.fan && Math.hypot(l.x - 219, l.z + 60.1) < 10).length };
  });
  assert(gate.travelled >= 21, `Hráč neprošel Týnem: ${JSON.stringify(gate)}`);
  assert(gate.open >= 21 && gate.lintel < 20 && gate.wall < 4 && gate.midFree && gate.insideAbove, `Nesedí stěny nebo nadpraží: ${JSON.stringify(gate)}`);
  assert(gate.lights > 0, 'V noci chybí světlo průchodu v lampové mapě');
  console.log('✓ hráč prošel Týnem; vedle úzkého otvoru i nad ním zůstává dům');

  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(378, 648.8); g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await page.waitForFunction(() => {
    const g = window.game; return g.world.isAreaLoaded(373, 654, 150) && g.world.pendingApply === 0;
  }, null, { timeout: 60_000 * T });
  const path = await page.evaluate(() => {
    const g = window.game;
    const src = g.peds.sources.query(372, 655, 40).find((s) => s.road?.id === 28115121);
    const paths = src && g.peds.build(src);
    const col = g.collision, x = 363, z = 664.4;
    return { metres: Math.max(0, ...(paths ?? []).map((p) => p.len)), bodyFree: !col.inside(x, z, col.groundAt(x, z).y + 0.3) };
  });
  assert(path.metres > 40 && path.bodyFree, `Pěší trasa nevede do pasáže: ${JSON.stringify(path)}`);
  assert.deepEqual(errors, [], 'Chyby prohlížeče');
  console.log('✓ přes 40 m pěší trasy pasáží u Václavského náměstí; bez chyb v konzoli');
} finally { await browser.close(); }
