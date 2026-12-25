// Prohlídka: denní screenshoty klíčových míst + test vozidel a MHD.
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';
const out = process.argv[2] ?? 'test-results';
const only = process.argv[3];
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await startGame(page);
await page.evaluate(() => { window.game.time.seconds = 12.5 * 3600; });
await page.waitForTimeout(1500);
const spots = [
  ['oldtown', 50.08745, 14.42095, Math.PI / 2 + 0.3, 0.12, 9],
  ['charles', 50.08635, 14.41200, -Math.PI / 2 - 0.15, 0.08, 9],
  ['castle', 50.08700, 14.40400, -Math.PI / 2 - 0.6, -0.05, 10],
  ['tyn', 50.08770, 14.42000, Math.PI / 2 + 0.15, -0.1, 7],
  ['aerial', 50.08500, 14.41500, -Math.PI / 2, 0.75, 400],
  ['petrin', 50.08250, 14.39700, -Math.PI / 2 + 0.6, 0.1, 12],
  ['wenceslas', 50.08100, 14.42700, Math.PI * 0.75, 0.15, 10],
  // rozšířená mapa (streaming dlaždic): Troja se Zoo, Vítkov, Výstaviště, Vyšehrad z Dvoreckého mostu
  ['troja', 50.11500, 14.41200, Math.PI, 0.35, 120],
  ['vitkov', 50.08800, 14.44400, Math.PI / 2, 0.25, 60],
  ['vystaviste', 50.10450, 14.42900, Math.PI, 0.3, 80],
  ['dvorecky', 50.05030, 14.41230, Math.PI, 0.2, 40],
];
for (const [name, lat, lon, yaw, pitch, dist] of spots) {
  if (only && !name.startsWith(only)) continue;
  const [x, z] = toLocal(lat, lon);
  await page.evaluate(([x, z, yaw, pitch, dist]) => {
    const g = window.game; g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch; g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [x, z, yaw, pitch, dist]);
  // počkat na načtení dlaždic v okolí (streaming)
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 30000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/tour-${name}.png` });
  const info = await page.evaluate(() => { const g = window.game; return { y: +g.player.pos.y.toFixed(1), calls: g.renderer.info.render.calls, tris: Math.round(g.renderer.info.render.triangles / 1000) + 'k', tiles: g.world.tiles.size }; });
  console.log(name, JSON.stringify(info));
}
console.log(errs.length ? 'CHYBY: ' + errs.slice(0, 10).join(' | ') : 'bez chyb');
await b.close();
