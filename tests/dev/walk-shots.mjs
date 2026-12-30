// Snímky míst, kde trasy chodců vedou za stěnou, zábradlím nebo nad vodou (walk-behind.ts), z výšky očí v poledne.
// Každý pohled dvakrát: čistý a s body trasy promítnutými do obrazu (červeně; bod schovaný za zdí se vykreslí také).
// Použití: GAME_URL=… node tests/dev/walk-shots.mjs --spots=spots.json --out=složka [--only=jméno,…]
import { mkdirSync, readFileSync } from 'node:fs';
import { startGame, checkQuality } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = arg('out', 'test-results/walk-shots'), only = arg('only', ''), quality = 'medium', DAY = [2026, 6, 15];
const spots = JSON.parse(readFileSync(arg('spots', 'spots.json'), 'utf8')).filter((s) => !only || only.split(',').includes(s.name));
mkdirSync(out, { recursive: true });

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
await page.evaluate((DAY) => {
  const g = window.game;
  g.hud.notify = () => {};
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  g.time.setDate(...DAY); g.time.seconds = 13 * 3600; g.time.paused = true;
  g.city.weather.force('clear', 999, true);
}, DAY);
const settle = () => page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading; }, null, { timeout: 240_000 * T });

for (const spot of spots) {
  // „podél“ stojí na trase 10 m před místem, „bok“ 9 m stranou (k ose ulice, jinak kolmo na trasu)
  for (const view of ['podel', 'bok']) {
    await page.evaluate(({ spot, view }) => {
      const g = window.game, [ax, az] = spot.at, [fx, fz] = spot.from, [tx, tz] = spot.to;
      let x, z, lx, lz;
      if (view === 'podel') { [x, z] = [fx, fz]; [lx, lz] = [tx, tz]; }
      else {
        let dx = spot.axis[0] - ax, dz = spot.axis[1] - az;
        if (Math.hypot(dx, dz) < 1) { dx = tz - fz; dz = fx - tx; }
        const l = Math.hypot(dx, dz) || 1;
        [x, z] = [ax + (dx / l) * 9, az + (dz / l) * 9]; [lx, lz] = [ax, az];
      }
      g.player.spawn(x, z, 0); g.player.avatar.root.visible = false;
      g.rig.update = () => {
        const y = g.collision.standAt(x, z) + 1.65;
        g.camera.position.set(x, y, z); g.camera.lookAt(lx, g.collision.standAt(lx, lz) + 0.9, lz);
      };
    }, { spot, view });
    await settle();
    await page.evaluate(() => window.game.waitSim(30));
    await settle();
    const file = `${spot.name}-${view}`;
    await page.screenshot({ path: `${out}/${file}.jpg`, type: 'jpeg', quality: 90, timeout: 600_000 });
    const info = await page.evaluate((spot) => {
      const g = window.game, box = document.createElement('div');
      box.id = 'trail'; box.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999';
      g.camera.updateMatrixWorld();
      for (const [x, z] of spot.pts) {
        const v = g.camera.position.clone().set(x, g.collision.feetAt(x, z, g.terrain.heightAt(x, z) + 0.5) + 0.1, z).project(g.camera);
        if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
        const d = document.createElement('i');
        d.style.cssText = `position:absolute;left:${(v.x + 1) * 640 - 3}px;top:${(1 - v.y) * 360 - 3}px;width:6px;height:6px;border-radius:3px;background:#f00`;
        box.append(d);
      }
      document.body.append(box);
      const near = g.peds.peds?.filter((p) => spot.pts.some(([x, z]) => Math.hypot(p.x - x, p.z - z) < 1)) ?? [];
      return { chodci: near.length, y: near.map((p) => +p.y.toFixed(1)), kamera: +g.camera.position.y.toFixed(1) };
    }, spot);
    await page.screenshot({ path: `${out}/${file}-trasa.jpg`, type: 'jpeg', quality: 90, timeout: 600_000 });
    await page.evaluate(() => document.getElementById('trail')?.remove());
    console.log(file, JSON.stringify(info));
  }
}
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 8).join('\n  '));
await browser.close();
process.exit(errors.length ? 1 : 0);
