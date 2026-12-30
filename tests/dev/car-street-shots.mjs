// Skutečná ulice s provozem a řadou parkujících aut z výšky očí, z obou stran řady, ve 13 h (#1778). Parkující auta jsou
// pro stejné místo vždy stejná, provoz se mezi běhy liší.
// Použití: GAME_URL=… node tests/dev/car-street-shots.mjs --quality=medium --out=složka
import { mkdirSync } from 'node:fs';
import { startGame, checkQuality } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const quality = arg('quality', 'medium'), out = arg('out', 'test-results/car-street');
mkdirSync(out, { recursive: true });
const SPOT = { x: 1123.58, z: 1356.33 }, DAY = [2026, 6, 15];

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await fixClock(page, DAY);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
await startGame(page);
await checkQuality(page, quality);
const settle = () => page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading; }, null, { timeout: 180_000 * T });

await page.evaluate(({ SPOT, DAY }) => {
  const g = window.game;
  g.hud.notify = () => {};
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  g.time.setDate(...DAY); g.time.seconds = 13 * 3600; g.time.paused = true;
  g.city.weather.force('clear', 999, true);
  g.player.spawn(SPOT.x, SPOT.z, 0); g.player.avatar.root.visible = false;
}, { SPOT, DAY });
await settle();

// stání s nejvíc sousedy v okolí = dlouhá řada
const slot = await page.evaluate((s) => {
  const slots = window.game.parking.slotsNear(s.x, s.z, 250);
  const score = (a) => slots.filter((b) => Math.hypot(a.x - b.x, a.z - b.z) < 20).length;
  return slots.sort((a, b) => score(b) - score(a) || a.x - b.x || a.z - b.z)[0];
}, SPOT);
console.log('stání', JSON.stringify(slot));
for (const side of [-1, 1]) {
  await page.evaluate(({ slot, side }) => {
    const g = window.game, fx = Math.sin(slot.heading), fz = Math.cos(slot.heading), sx = fz * side, sz = -fx * side;
    const x = slot.x - fx * 9 + sx * 4, z = slot.z - fz * 9 + sz * 4;
    g.player.spawn(x, z, 0); g.player.avatar.root.visible = false;
    const y = g.collision.standAt(x, z) + 1.65;
    g.rig.update = () => { g.camera.position.set(x, y, z); g.camera.lookAt(slot.x + fx * 6, y - 0.9, slot.z + fz * 6); };
  }, { slot, side });
  await settle();
  await page.evaluate(() => window.game.waitSim(20));
  const file = `ulice-${side < 0 ? 'a' : 'b'}-${quality}.jpg`;
  await page.screenshot({ path: `${out}/${file}`, type: 'jpeg', quality: 92, timeout: 600_000 });
  console.log(file);
}
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 8).join('\n  '));
await browser.close();
process.exit(errors.length ? 1 : 0);
