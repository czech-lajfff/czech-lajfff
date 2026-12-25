// Krátký průlet skutečným letadlem přes dlaždici N05 a její jižní hranici.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/p2-n05';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl(); url.searchParams.set('quality', 'medium');
  await page.goto(url.href); await checkRenderer(page);
  await startGame(page, { buttonTimeout: 90_000 * T });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 90_000 * T });
  await page.evaluate(() => {
    const g = window.game, v = g.vehicles.vehicles.find(row => row.kind === 'plane');
    if (!v) throw new Error('Chybí letadlo.');
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = false;
    g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v);
    v.heading = 0; v.pos.set(1750, 145, 1220); v.vel.set(0, 0, 50); v.airborne = true; v.throttle = .8;
    g.rig.target.copy(v.pos); g.rig.snap();
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await page.waitForFunction(() => window.game.buildings.tiles.has('3,2'), null, { timeout: 45_000 * T });
  await page.waitForTimeout(3_000 * T);
  const before = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    if (v?.kind !== 'plane' || !v.airborne) throw new Error('Letadlo nepřešlo do letu.');
    const p = v.pos;
    return { x: p.x, y: p.y, z: p.z, tileLoaded: g.buildings.tiles.has('3,2'), tileMeshes: g.buildings.tiles.get('3,2')?.meshes.length ?? 0 };
  });
  assert.ok(before.tileLoaded && before.tileMeshes > 0);
  await page.screenshot({ path: `${out}/p2-n05-letadlo.png` });
  console.log('Průlet N05:', JSON.stringify(before));
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
