// Na skutečném grafu vyměníme vůz IZS mezi ostatními vozy; jejich pořadí i reference musejí vydržet.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await startGame(page, { buttonTimeout: 300_000 });
  await page.waitForFunction(() => window.game?.roads?.traffic.cars.length > 0);
  await checkRenderer(page);
  assert.ok(await page.evaluate(() => {
    const tr = window.game.roads.traffic, cars = tr.cars;
    const { edge, forward, s } = cars[0];
    const at = { edge, forward, s };
    const first = tr.spawnEmergency('ambulance', at);
    const ordinary = tr.spawnAt(edge, forward, s);
    const others = cars.filter(c => c !== first);
    const next = tr.spawnEmergency('police', at);
    return first && ordinary && next && first.id < ordinary.id && ordinary.id < next.id &&
      !first.route.length && !first.res.length && tr.cars === cars &&
      cars.length === others.length + 1 && others.every((c, i) => c === cars[i]) &&
      cars.at(-1) === next && tr.izsCar === next;
  }), 'Výměna IZS změnila identitu či pořadí provozu.');
  assert.deepEqual(errors, []);
  console.log('Výměna IZS v živém provozu: v pořádku, konzole bez chyb.');
} finally { await browser.close(); }
