// Staroměstské náměstí, pohled nad jižní okraj náměstí. --baseline pouze pořídí stejný pohled na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const baseline = process.argv.includes('--baseline'), out = process.env.SHOT_DIR ?? 'test-results/geese';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-11-29T09:13:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 11, 29); g.time.seconds = 10 * 3600 + 13 * 60; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.player.spawn(-17, 8);
    const y = g.collision.groundAt(-17, 8).y;
    g.rig.update = () => {
      g.camera.position.set(-17, y + 1.65, 8);
      g.camera.lookAt(0, 185, -8);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
    await g.waitSim(1);
  });
  await page.waitForFunction(() => window.game.world.missingAround(-17, 8).missing === 0, null, { timeout: 120000 });
  const delta = await page.evaluate(() => {
    const g = window.game, m = g.city.geese?.mesh, r = g.renderer;
    if (!m) return [0, 0];
    if (!m.visible) throw Error('V termínu není hejno aktivní');
    r.render(g.scene, g.camera);
    const {calls, triangles} = r.info.render;
    m.visible = false;
    r.render(g.scene, g.camera); m.visible = true;
    return [calls - r.info.render.calls, triangles - r.info.render.triangles];
  });
  assert.deepEqual(delta, baseline ? [0, 0] : [1, 26]);
  console.log('Klín: draw cally / trojúhelníky', delta);
  await page.screenshot({path: out + (baseline ? '/main.jpg' : '/tah.jpg')});
  if (!baseline) {
    await page.evaluate(async () => {
      const g = window.game;
      g.time.seconds += 15; await g.waitSim(.3);
      if (g.city.geese.mesh.position.z !== 240) throw Error('Hejno nepostupuje na jih');
      g.time.setDate(2026, 7, 29); await g.waitSim(.3);
      if (g.city.geese.mesh.visible) throw Error('Letní průlet');
    });
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
