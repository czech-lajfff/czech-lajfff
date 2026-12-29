// Srovnávací rozpočet scény u mostů Prahy 2, doplněk k tests/e2e/budget.mjs.
// GAME_URL=http://localhost:5174/ node tests/e2e/p2B01Budget.mjs [--json=path]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { prepareBudget, waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { capsFor, checkScene, formatCheck } from '../e2e/sceneBudget.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const points = [
  ['palackeho-east-bank', 'Palackého most – východní nástup', -574, 1634],
  ['vysehrad-rail-east', 'Železniční most – východní nástup', -406, 2256],
  ['nusle-valley', 'Nuselský most – P2', 658, 2422],
  ['folimanka-botic', 'Na Folimance / Botič', 891, 2428],
  ['rail-crossing-east', 'Železniční přechod – východ', 1107, 2194],
];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const rows = [];
try {
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page, { buttonTimeout: 60_000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 12 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.snowCover = 0; g.city.weather.wet = 0;
  });
  const sample = await prepareBudget(page);
  for (const [id, name, x, z] of points) {
    await page.evaluate(({ x, z }) => {
      const g = window.game;
      g.player.spawn(x, z, 0); g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
    }, { x, z });
    await waitForBudgetTiles(page);
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    const metrics = await sample(12);
    const checked = checkScene(metrics, capsFor('center', `p2:${id}`));
    console.log(`${id}: ${formatCheck(checked)}; dlaždic ${metrics.tiles.length}`);
    rows.push({ id, name, x, z, ...metrics, ok: checked.ok });
    assert.ok(checked.ok, `${name}: rozpočet scény překročen`);
  }
  assert.deepEqual(errors, []);
  const out = process.argv.find(x => x.startsWith('--json='))?.slice(7);
  if (out) writeFileSync(out, JSON.stringify({ points: rows, errors }, null, 2) + '\n');
  console.log('P2 budget: bez překročení a bez chyb prohlížeče.');
} finally {
  await browser.close();
}
