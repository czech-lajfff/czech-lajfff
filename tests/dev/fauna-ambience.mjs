// Skutečný mix ve hře: ve stejném místě měníme jen datum a čas.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  const level = (month, hour) => page.evaluate(async ([m, h]) => {
    const g = window.game;
    g.time.setDate(2026, m, 15);
    g.time.seconds = h * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    await g.waitSim(1.2);
    return g.city.ambience.levels.birds;
  }, [month, hour]);
  const spring = await level(5, 12), winter = await level(1, 12), night = await level(5, 0);
  assert.ok(spring > winter && winter > 0, JSON.stringify({ spring, winter }));
  assert.equal(night, 0);
  assert.deepEqual(errors, []);
  console.log({ spring, winter, night });
} finally {
  await browser.close();
}
