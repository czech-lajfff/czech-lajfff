// Vstup do OSM kavárny na dlaždici 3/2 a návrat ke dveřím.
import { startGame } from '../lib/start-game.mjs';
import { estimatedOpenings, fixClock } from '../lib/fixed-scene.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const OSM_POI = 296508369;
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/p2-n05';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await estimatedOpenings(page);
  await page.goto(gameUrl().href); await checkRenderer(page);
  await startGame(page, { buttonTimeout: 90_000 * T });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 90_000 * T });
  const door = await page.evaluate(async osm => {
    const { hash01 } = await import('/src/core/util.ts');
    const g = window.game;
    g.player.spawn(1755, 1250, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    const until = Date.now() + 60_000;
    while ((!g.world.tiles.has('3,2') || !g.places.doors.some(d => d.tile === '3,2')) && Date.now() < until)
      await new Promise(r => setTimeout(r, 50));
    const d = g.places.doors.find(d => d.tile === '3,2' && d.type === 'cafe' && d.seed === 1 + Math.floor(hash01(osm) * 1e6));
    if (!d) throw new Error(`Chybí vstup OSM POI ${osm}.`);
    for (const radius of [.5, 1, 1.5, 2, 2.15]) for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16, x = d.x + radius * Math.cos(a), z = d.z + radius * Math.sin(a);
      const dist = Math.hypot(d.x - x, d.z - z);
      if (g.places.doors.some(other => other !== d && Math.hypot(other.x - x, other.z - z) < dist)) continue;
      const spot = g.collision.freeSpot(x, z, .35, 0);
      if (spot) return { osm, type: d.type, x: d.x, z: d.z, spot };
    }
    throw new Error(`Vstup OSM POI ${osm} nemá průchozí místo.`);
  }, OSM_POI);
  await page.evaluate(({ x, z }) => {
    const g = window.game; g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
  }, door.spot);
  await page.waitForFunction(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'), null,
    { timeout: 20_000 * T });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(type => window.game.interiors.current?.type === type && !window.game.fading, door.type,
    { timeout: 30_000 * T });
  await page.evaluate(() => window.game.interiors.exit());
  await page.waitForFunction(({ x, z }) => {
    const g = window.game, p = g.player.pos;
    return g.outdoors && g.canTravel && Math.hypot(p.x - x, p.z - z) < 4;
  }, door, { timeout: 30_000 * T });
  console.log('Vstup a návrat:', JSON.stringify({ osm: OSM_POI, type: door.type, door: [door.x, door.z], spot: door.spot }));
  await page.screenshot({ path: `${out}/p2-n05-vstup-navrat.png` });
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
