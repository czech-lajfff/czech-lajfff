// Čtyři běžná auta (hatchback, SUV, sedan, dodávka) z téže dávky jako provoz, ze 3 a 10 m, ve 13 a 22 h (#1778). Stejný
// skript se pouští proti verzi před a po, takže záběry jdou porovnat po dvojicích.
// Použití: GAME_URL=… node tests/dev/car-shape-shots.mjs --quality=low --out=složka
import { mkdirSync } from 'node:fs';
import { startGame, checkQuality } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const quality = arg('quality', 'medium'), out = arg('out', 'test-results/car-shape'), ultra = quality === 'ultra';
mkdirSync(out, { recursive: true });
// volné místo u náměstí Míru (people-shape-shots.mjs)
const SPOT = { x: 1123.58, z: 1356.33, yaw: 0.2618 };
const DAY = [2026, 6, 15];

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
const browser = await launchBrowser({ longRun: !ultra });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await fixClock(page, DAY);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
await startGame(page);
await checkQuality(page, quality);

await page.evaluate(({ SPOT, DAY }) => {
  const g = window.game;
  g.hud.notify = () => {};
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  g.city.peds.update = () => {};
  g.roads.traffic.update = () => {};
  g.time.setDate(...DAY); g.time.seconds = 13 * 3600; g.time.paused = true;
  g.city.weather.force('clear', 999, true);
  g.player.spawn(SPOT.x + Math.sin(SPOT.yaw) * 10, SPOT.z + Math.cos(SPOT.yaw) * 10, 0); g.player.avatar.root.visible = false;
}, { SPOT, DAY });
const settle = async () => {
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading; }, null, { timeout: 180_000 * T });
  await page.waitForFunction(() => { const l = window.game.city.lamps; l.pump(Infinity); return l.pending === 0; }, null, { timeout: 180_000 * T }).catch(() => {});
};
await settle();
if (ultra) await page.waitForFunction(() => window.game.view.ultra, null, { timeout: 600_000 * T });
await page.evaluate(() => window.game.waitSim(4));

// řada aut bokem ke kameře natočená o 3/4; lak a kola jako v provozu
const ground = await page.evaluate(async (s) => {
  const g = window.game;
  const { CarBatch } = await import('/src/vehicles/carBatch.ts');
  const batch = new CarBatch('shot-cars', 4, true);
  g.scene.add(batch.mesh, batch.glassMesh);
  const sx = Math.cos(s.yaw), sz = -Math.sin(s.yaw), Matrix4 = g.camera.matrixWorld.constructor, Color = g.scene.fog.color.constructor;
  const cars = [['hatchback', '#1e3f8b'], ['suv', '#b81f24'], ['sedan', '#d9d9d6'], ['van', '#e8e8e8']].map(([body, paint], k) => {
    const x = s.x + sx * (k - 1.5) * 3.2, z = s.z + sz * (k - 1.5) * 3.2, y = g.collision.standAt(x, z);
    const matrix = new Matrix4().makeRotationY(s.yaw + 0.8).setPosition(x, y, z);
    return { body, matrix, color: new Color(paint), y };
  });
  const fill = () => { batch.begin(); for (const c of cars) batch.add(c.body, 0, c.matrix, c.color); batch.end(); requestAnimationFrame(fill); };
  fill();
  return cars[1].y;
}, SPOT);

for (const hour of [13, 22]) {
  await page.evaluate((h) => { window.game.time.seconds = h * 3600; }, hour);
  await settle();
  // ze 3 m je vidět detail prostředního auta, z 10 m celá řada
  for (const dist of [3, 10]) {
    await page.evaluate(async ({ s, dist, y }) => {
      const g = window.game, shift = dist === 3 ? -1.6 : 0;
      const tx = s.x + Math.cos(s.yaw) * shift, tz = s.z - Math.sin(s.yaw) * shift, far = dist === 3 ? 4.2 : 11;
      g.rig.update = () => { g.camera.position.set(tx + Math.sin(s.yaw) * far, y + 1.6, tz + Math.cos(s.yaw) * far); g.camera.lookAt(tx, y + 0.7, tz); };
      await g.waitSim(1.5);
    }, { s: SPOT, dist, y: ground });
    await settle();
    await page.evaluate(() => window.game.waitSim(0.6));
    const file = `${hour}h-${dist}m-${quality}.jpg`;
    await page.screenshot({ path: `${out}/${file}`, type: 'jpeg', quality: 92, timeout: 600_000 });
    console.log(file);
  }
}
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 8).join('\n  '));
await browser.close();
process.exit(errors.length ? 1 : 0);
