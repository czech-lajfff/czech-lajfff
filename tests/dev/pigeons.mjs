// Staroměstské náměstí, pohled na dlažbu u Husova pomníku. --baseline pouze pořídí stejný pohled na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const baseline = process.argv.includes('--baseline'), out = process.env.SHOT_DIR ?? 'test-results/pigeons';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.player.spawn(-17, 27);
    const y = g.collision.groundAt(-17, 8).y;
    g.rig.update = () => {
      g.camera.position.set(-16, y + 1.5, 16);
      g.camera.lookAt(-17, y + .35, 8);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
    await g.waitSim(1);
  });
  await page.waitForFunction(() => window.game.world.missingAround(-17, 8).missing === 0, null, { timeout: 120000 });
  if (!baseline) console.log(await page.evaluate(() => {
    const g = window.game, sys = g.city.pigeons;
    // Shodný snímek s hejnem a bez něj: samotný počet instancí neodhalí ptáky schované pod dlažbou.
    const r = g.renderer, gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const capture = () => {
      r.render(g.scene, g.camera);
      const pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const withBirds = capture(); sys.mesh.visible = false;
    const empty = capture(); sys.mesh.visible = true;
    let changed = 0;
    for (let i = 0; i < empty.length; i += 4) if (Math.abs(empty[i] - withBirds[i]) > 8) changed++;
    if (changed < 40) throw Error(`Hejno není vidět: ${changed} pixelů, ${sys.mesh.count} instancí`);
    return { changed, count: sys.mesh.count };
  }));
  assert.deepEqual(errors, []);
  await page.screenshot({ path: out + (baseline ? '/main.jpg' : '/hejno.jpg') });
  if (!baseline) {
    const result = await page.evaluate(async () => {
      const g = window.game, m = g.city.pigeons.mesh, arr = m.instanceMatrix.array;
      const n = m.count;
      let slot = 0, nearest = Infinity;
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(arr[i * 16 + 12] + 17, arr[i * 16 + 14] - 8);
        if (d < nearest) { nearest = d; slot = i; }
      }
      const j = slot * 16, x = arr[j + 12], z = arr[j + 14], y = arr[j + 13];
      g.player.spawn(x, z);
      await g.waitSim(.5);
      const rise = arr[j + 13] - y;
      g.player.spawn(-17, 27);
      await g.waitSim(3);
      const travel = Math.hypot(arr[j + 12] - x, arr[j + 14] - z), landed = m.geometry.attributes.aPose.getX(slot) === 0;
      g.time.seconds = 3600;
      await g.waitSim(.25);
      return { n, rise, travel, landed, night: m.count };
    });
    console.log(result);
    assert.ok(result.n >= 4 && result.n <= 96 && result.night < result.n);
    assert.ok(result.rise > .5 && result.travel > 2 && result.landed, 'Vzlet, přesun a usednutí');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
