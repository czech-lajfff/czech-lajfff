import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const out = process.argv[2] ?? 'test-results';
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await startGame(page);
await checkRenderer(page);
await page.evaluate(() => { const g = window.game; g.time.seconds = 14 * 3600; g.economy.money = 100000; window.__n = []; const n = g.hud.notify.bind(g.hud); g.hud.notify = (t, k, ms) => { window.__n.push(t); n(t, k, ms); }; const v = g.vehicles.vehicles.find((v) => v.kind === 'plane'); g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); v.throttle = 1; });
for (let i = 0; i < 8; i++) {
  if (i === 2) await page.keyboard.down('KeyS');
  if (i === 4) await page.keyboard.up('KeyS');
  await page.waitForTimeout(1000);
  console.log(i, JSON.stringify(await page.evaluate(() => { const v = window.game.vehicles.current; return v ? { air: v.airborne, y: +v.pos.y.toFixed(1), z: Math.round(v.pos.z), spd: +v.speed.toFixed(1) } : 'mimo'; })));
}
await page.screenshot({ path: `${out}/plane-air.png` });
console.log(JSON.stringify(await page.evaluate(() => window.__n)));
await b.close();
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log('bez chyb v konzoli');
