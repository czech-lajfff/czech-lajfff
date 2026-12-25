// Nábřeží: záběry z ulice a schod povrchu na koncích mostů. node tests/dev/street-level-shots.mjs [složka] [seznam] --quality=
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { captureScreenshot } from '../lib/screenshot.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--')), quality = process.argv.find((a) => a.startsWith('--quality='))?.slice(10) ?? 'medium';
const out = args[0] ?? 'test-results/street-levels'; mkdirSync(out, { recursive: true });
/** kamera x, z, cíl x, z, sklon pohledu, výška nad zemí navíc */
const VIEWS = {
  cech: [-440, -670, -380, -700, 0.03], jaros: [440, -906, 390, -895, 0.03], benes: [-20, -791, -110, -772, 0.03], manes: [-492, -190, -530, -200, 0.05],
  masaryk: [-528, 905, -548, 822, 0.04], alsovo: [-541, -55, -515, -76, 0.04], cechbreh: [-262, -552, -312, -706, 0.01, 7], jarosbreh: [330, -645, 400, -880, 0.01, 7],
  spodni: [395, -850, 470, -905, 0, 3], zidka: [-400, -668, -340, -690, -0.05, 2], pruh: [440, -881, 466, -893, 0.06],
  klarov: [-400, -628, -412, -668, -0.05, 0, 11.5], klarov2: [-385, -640, -425, -665, -0.05, 0, 12.5],
  predpoli: [383, -868, 398, -835, -0.12],
};
/** cesty přes konce mostů: ze mostu na ulici */
const JOINS = {
  'Mánesův vozovka': [-530, -202.8, -495, -192.7], 'Mánesův kolej': [-530, -200.8, -495, -190.6],
  'Čechův západ': [-341, -690, -338.5, -712], 'Čechův východ': [-333.5, -688, -331, -714],
  'Štefánikův západ': [385, -852, 381, -882], 'Štefánikův východ': [397, -855, 394.5, -882],
};
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }), errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await fixClock(page, [2026, 7, 10]);
await page.goto((process.env.GAME_URL ?? 'http://localhost:5173/') + '?quality=' + quality);
await checkRenderer(page);
await startGame(page, { buttonTimeout: 300000, timeout: 600000 });
await clearWeather(page);
await page.evaluate(() => { const g = window.game; g.time.setDate(2026, 7, 10); g.time.seconds = 14 * 3600; g.time.paused = true; g.city.realWeather = false; g.player.avatar.root.visible = false; document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => { e.style.visibility = 'hidden'; }); });
const settle = async (x, z) => {
  await page.evaluate(([px, pz]) => window.game.player.spawn(px, pz), [x, z]);
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return !g.world.missingAround(p.x, p.z).missing && !g.terrain.uploading && g.world.pendingApply === 0; }, null, { timeout: 240000 });
};
for (const name of (args[1] ?? Object.keys(VIEWS).join()).split(',')) {
  const v = VIEWS[name];
  await settle(v[0], v[1]);
  await page.evaluate(async ([x, z, tx, tz, pitch, up = 0, abs]) => {
    const g = window.game;
    g.rig.update = () => {
      const y = abs ?? g.collision.groundAt(x, z).y + 1.65 + up, d = Math.hypot(tx - x, tz - z);
      g.camera.up.set(0, 1, 0); g.camera.position.set(x, y, z); g.camera.lookAt(tx, y + Math.tan(pitch) * d, tz); g.roads.updateCull(g.camera.position);
    };
    const { ultraMode } = await import('/src/render/ultraMode.ts'); if (ultraMode.active) await ultraMode.settled();
    await g.waitSim(1);
  }, v);
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => { const g = window.game, t = g.telemetry.snapshot(); return { kvalita: g.settings.quality, calls: t.calls, tris: t.triangles }; });
  await captureScreenshot(page, { path: `${out}/${name}.png` });
  console.log(name, JSON.stringify(r));
}
if (!process.argv.includes('--bez-mostu')) for (const [name, line] of Object.entries(JOINS)) {
  await settle(line[2], line[3]);
  // schod = rozdíl výšky na 0,2 m proti sklonu okolí
  const r = await page.evaluate(([ax, az, bx, bz]) => {
    const n = Math.round(Math.hypot(bx - ax, bz - az) / 0.2), ys = [], b = []; let hint;
    for (let i = 0; i <= n; i++) { const q = window.game.collision.groundAt(ax + (bx - ax) * i / n, az + (bz - az) * i / n, hint === undefined ? Infinity : hint + 1); hint = q.y; ys.push(q.y); b.push(q.bridge); }
    let step = 0, at = 0;
    for (let i = 3; i + 3 < n; i++) { const d = Math.abs(ys[i + 1] - ys[i] - (ys[i + 3] - ys[i + 1] + ys[i] - ys[i - 2]) / 4); if (d > step) { step = d; at = i; } }
    return { schodCm: +(step * 100).toFixed(1), kde: [+(ax + (bx - ax) * at / n).toFixed(1), +(az + (bz - az) * at / n).toFixed(1)], konecMostu: b.lastIndexOf(true) * 0.2, okoli: ys.slice(Math.max(0, at - 5), at + 8).map((y) => +y.toFixed(3)), vysky: ys.filter((_, i) => i % 10 === 0).map((y) => +y.toFixed(2)) };
  }, line);
  console.log(name, JSON.stringify(r));
}
console.log(errors.length ? `CHYBY V KONZOLI:\n${errors.join('\n')}` : 'bez chyb v konzoli');
await browser.close();
process.exit(errors.length ? 1 : 0);
