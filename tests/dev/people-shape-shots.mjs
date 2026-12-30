// Čtyři pevné postavy (tričko, sukně, bunda, kabát) vestoje a v chůzi, ze 3 a 10 m, ve 13 a 22 h (#1778). Stejný skript
// se pouští proti verzi před a po, takže záběry jdou porovnat po dvojicích.
// Použití: GAME_URL=… node tests/dev/people-shape-shots.mjs --quality=low --out=složka
import { mkdirSync } from 'node:fs';
import { startGame, checkQuality } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const quality = arg('quality', 'medium'), out = arg('out', 'test-results/people-shape'), ultra = quality === 'ultra';
mkdirSync(out, { recursive: true });
// volné místo u náměstí Míru (category-shots.mjs)
const SPOT = { x: 1123.58, y: 60.53, z: 1356.33, yaw: 0.2618 };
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

await page.evaluate(async ({ SPOT, DAY }) => {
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

await page.evaluate(async (s) => {
  const g = window.game;
  const { generatePerson } = await import('/src/people/generator.ts');
  const { archetypeIndex, CUT } = await import('/src/people/archetypes.ts');
  const sx = Math.cos(s.yaw), sz = -Math.sin(s.yaw);
  window.__ids = [[12345, CUT.CASUAL], [7, CUT.SKIRT], [99, CUT.JACKET], [3, CUT.COAT]].map(([seed, cut], k) => {
    const look = generatePerson(seed, { temp: 22 }), arch = archetypeIndex(look.body, cut);
    const x = s.x + sx * (k - 1.5) * 0.9, z = s.z + sz * (k - 1.5) * 0.9;
    // každý stojí na zemi pod sebou: terén se tu přes řadu svažuje o 11 cm
    const y = g.collision.feetAt(x, z, s.y + 0.5);
    return { id: g.people.add(arch < 0 ? look : { ...look, arch, cut }, x, y, z, s.yaw), x, y, z };
  });
}, SPOT);

for (const hour of [13, 22]) {
  await page.evaluate((h) => { window.game.time.seconds = h * 3600; }, hour);
  await settle();
  for (const pose of ['stoj', 'chuze']) {
    await page.evaluate(async ({ pose, s }) => {
      const g = window.game, { STATE } = await import('/src/people/rig.ts');
      for (const { id } of window.__ids) {
        g.people.setState(id, pose === 'chuze' ? STATE.WALK : STATE.STAND, 0);
        // v chůzi stojí postavy ve stejné fázi kroku natočené o 3/4, ať je vidět noha i paže
        g.people.setGait(id, 1.2, pose === 'chuze' ? 1 : 0);
        const p = window.__ids.find((q) => q.id === id);
        g.people.setTransform(id, p.x, p.y, p.z, s.yaw + (pose === 'chuze' ? 0.8 : 0));
      }
    }, { pose, s: SPOT });
    for (const dist of [3, 10]) {
      await page.evaluate(async ({ s, dist }) => {
        const g = window.game, cam = [s.x + Math.sin(s.yaw) * dist, s.y + 1.5, s.z + Math.cos(s.yaw) * dist];
        g.rig.update = () => { g.camera.position.set(...cam); g.camera.lookAt(s.x, s.y + 0.95, s.z); };
        await g.waitSim(1.5);
      }, { s: SPOT, dist });
      await settle();
      await page.evaluate(() => window.game.waitSim(0.6));
      const file = `${hour}h-${pose}-${dist}m-${quality}.jpg`;
      await page.screenshot({ path: `${out}/${file}`, type: 'jpeg', quality: 92, timeout: 600_000 });
      console.log(file);
    }
  }
}
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 8).join('\n  '));
await browser.close();
process.exit(errors.length ? 1 : 0);
