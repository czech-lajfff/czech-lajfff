// Skutečný silniční graf z workeru hry, stejná reprodukce dočasného konce trasy jako v traffic-sim.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 120_000 });
  const result = await page.evaluate(async () => {
    const { routeAfterStreaming } = await import('/tests/dev/lib/trafficRig.ts');
    return routeAfterStreaming(window.game.roads.graph);
  });
  assert.deepEqual(errors, []);
  console.log('✓', result);
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
