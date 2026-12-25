// Samotné plátno mapy, shodný výřez centra, stav fotopasu i cíl na obou revizích.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await clearWeather(page);
  await page.waitForFunction(() => !!window.game.terrain.overview);
  await page.evaluate(() => {
    const gm = window.game, m = gm.maps;
    gm.time.seconds = 43200;
    gm.photo.taken.add('orloj');
    m.toggleBig(true);
    m.pan = { x: 0, z: 0 }; m.zoom = 8;
    m.waypoint = { x: 240, z: -130, label: '', ownMission: true };
    m.drawBig();
  });
  // Legenda neleží na plátně; výstup má zobrazit značky bez závislosti na jazyce.
  await page.locator('#bigmap-legend').evaluate(el => el.style.visibility = 'hidden');
  const path = process.argv[2] ?? 'test-results/map-access/mapa.png';
  mkdirSync(dirname(path), { recursive: true });
  await page.locator('#bigmap-canvas').screenshot({ path });
  assert.deepEqual(errors, []);
  console.log('✓ snímek mapy, bez chyb v konzoli');
} finally { await browser.close(); }
