// Riegrovy sady, pohled do trávy. --baseline pouze pořídí stejný pohled na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const baseline = process.argv.includes('--baseline'), out = process.env.SHOT_DIR ?? 'test-results/park-birds';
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
    g.time.setDate(2026, 6, 15); g.time.seconds = 7 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.player.spawn(1331, 827);
    const y = g.collision.groundAt(1335.34, 807.39).y;
    g.rig.update = () => {
      g.camera.position.set(1335.34, y + .62, 809.1);
      g.camera.lookAt(1335.34, y + .08, 807.39);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
    await g.waitSim(1);
  });
  await page.waitForFunction(() => window.game.world.missingAround(1331, 813).missing === 0, null, { timeout: 120000 });
  const tally = () => page.evaluate(() => {
    const m = window.game.city.pigeons.mesh, a = m.geometry.getAttribute('aPose');
    return Array.from({length: m.count}, (_, i) => a.itemSize >= 3 ? a.getZ(i) : 0).filter(Boolean);
  });
  const kinds = await tally();
  console.log({ kinds, draw: kinds.length ? 1 : 0, tris: kinds.length * 136 });
  if (!baseline) {
    assert.equal(new Set(kinds).size, 3);
    assert.ok(await page.evaluate(() => window.game.city.ambience.levels.birds > .1), 'Ráno je park slyšet');
    const changed = await page.evaluate(() => {
      const g = window.game, m = g.city.pigeons.mesh, r = g.renderer, gl = r.getContext();
      const capture = () => {
        r.render(g.scene, g.camera);
        const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      };
      const a = capture(); m.visible = false;
      const b = capture(); m.visible = true;
      let changed = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 5) changed++;
      return changed;
    });
    assert.ok(changed > 30, `Pěvci musejí být vidět i v obraze: ${changed} px`);
  }
  await page.screenshot({path: out + (baseline ? '/main.jpg' : '/park.jpg')});
  if (!baseline) {
    const dogEscape = await page.evaluate(() => {
      const g = window.game, sys = g.city.pigeons, m = sys.mesh, a = m.instanceMatrix.array;
      const dog = { x: a[12], y: a[13], z: a[14] };
      const before = [a[12], a[13], a[14]];
      sys.update(2, g.city.activity, [], [dog]);
      sys.update(0.12, g.city.activity, [], [dog]);
      const b = m.instanceMatrix.array;
      return Math.hypot(b[12] - before[0], b[13] - before[1], b[14] - before[2]);
    });
    assert.ok(dogEscape > 0.02, 'pěvci při přiblížení psa vzlétnou');
    await page.evaluate(async () => {
      const g = window.game;
      g.rig.update = () => g.camera.position.set(1331, g.player.pos.y + 40, 820);
      await g.waitSim(.5);
    });
    assert.deepEqual(await tally(), [], 'Z výšky se pěvci nekreslí');
    await page.evaluate(async () => {
      const g = window.game; g.time.seconds = 3600; await g.waitSim(1);
    });
    assert.equal(await page.evaluate(() => window.game.city.ambience.levels.birds), 0, 'V noci zpěv ustane');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
