// Stíny Ultra za pohybu (docs/ULTRA.md): plynulá chůze a otáčení kamery ve dne a za nízkého Slunce.
// Každý krok se nakreslí dvakrát ze stejné kamery: nejdřív se stínovými mapami z minulého kroku, potom s posunutými.
// Rozdíl obou obrazů je přesně to, co by hráč viděl jako poskočení stínu. Lidé, auta a ostatní pohyb stojí.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-shadow-motion.mjs [složka]; bez GPU PW_GL=mesa pod xvfb-run
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/ultra-shadow-motion', T = soft ? 4 : 1;
mkdirSync(out, { recursive: true });
const b = await launchBrowser(), page = await b.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'ultra');
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page, { buttonTimeout: 60_000 * T });
const [x, z] = toLocal(50.0821, 14.42625), [tx, tz] = toLocal(50.079, 14.4309), yaw = Math.atan2(tx - x, tz - z);
const results = [];
for (const [label, hour] of [['den', 13], ['rano', 8.6]]) {
  await page.evaluate(async ({ x, z, yaw, hour }) => {
    const g = window.game;
    g.renderer.setAnimationLoop((t) => g.frame(t));
    g.time.setDate(2026, 10, 10); g.time.seconds = hour * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true); g.city.weather.wet = 0;
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.05; g.rig.targetDistance = g.rig.distance = 6; g.rig.target.copy(g.player.pos); g.rig.snap();
    document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
    await g.waitSim(2);
  }, { x, z, yaw, hour });
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.view.ultra && g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0; }, null, { timeout: 120_000 * T });
  await page.evaluate(() => { const g = window.game; g.renderer.setAnimationLoop(null); g.player.avatar.root.visible = false; });
  // citlivost: tentýž obraz se Sluncem pootočeným o 0,2° musí měření poznat
  const control = await page.evaluate(() => {
    const g = window.game, gl = g.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const shot = () => { g.view.render(g.scene, g.camera); const p = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; };
    shot();
    const a = shot(), same = shot(), dir = g.sky.lightDir.clone();
    g.sky.lightDir.applyAxisAngle(g.camera.up, 0.2 * Math.PI / 180);
    g.sky.sun.position.copy(g.sky.sun.target.position).addScaledVector(g.sky.lightDir, 300);
    const c = shot();
    g.sky.lightDir.copy(dir);
    const count = (q) => { let n = 0; for (let k = 0; k < q.length; k += 4) if (Math.abs(q[k] - a[k]) > 12) n++; return 100 * n / (w * h); };
    return { still: count(same), turned: count(c) };
  });
  console.log(`${label}: beze změny ${control.still.toFixed(3)} % bodů, Slunce pootočené o 0,2° ${control.turned.toFixed(3)} %`);
  assert.equal(control.still, 0);
  assert.ok(control.turned > 0.01, 'měření posun stínu nepozná');
  // 60 kroků chůze po 9 cm (1,4 m/s při 15 krocích za sekundu), pak 40 kroků otáčení po 1,5°
  for (let i = 0; i < 100; i++) {
    const r = await page.evaluate(({ i, x, z, yaw }) => {
      const g = window.game, gl = g.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, sun = g.sky.sun, map = g.renderer.shadowMap;
      const walk = Math.min(i, 60) * 0.09, a = yaw + Math.max(0, i - 60) * 1.5 * Math.PI / 180;
      const px = x + Math.sin(yaw) * walk, pz = z + Math.cos(yaw) * walk, y = g.terrain.heightAt(px, pz);
      const focus = g.player.pos.clone().set(px, y, pz);
      g.camera.position.set(px - Math.sin(a) * 6, y + 2.4, pz - Math.cos(a) * 6);
      g.camera.lookAt(px + Math.sin(a) * 6, y + 0.6, pz + Math.cos(a) * 6);
      g.camera.updateMatrixWorld(true);
      const read = () => { const p = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; };
      const world = g.view.world, shadows = world.shadows, far = shadows.distant;
      const redraw = far.shadow.needsUpdate, farAt = shadows.farAt, nearAt = shadows.near.shadow.matrix.toArray().join(), midAt = sun.shadow.matrix.toArray().join(), farMat = far.shadow.matrix.toArray().join();
      // mapy z minulého kroku: žádné světlo se neposune a nic se do map nekreslí
      const update = world.update;
      world.update = () => {};
      map.autoUpdate = false;
      if (i) g.view.render(g.scene, g.camera);
      const old = i ? read() : null;
      world.update = update; map.autoUpdate = true;
      g.sky.update(g.time.dayFraction, focus, g.camera.position, g.city.solar(), g.city.moon(), 0);
      sun.shadow.autoUpdate = true;
      g.view.render(g.scene, g.camera);
      const now = read();
      let strong = 0, max = 0, sum = 0;
      if (old) for (let k = 0; k < now.length; k += 4) {
        const d = Math.max(Math.abs(now[k] - old[k]), Math.abs(now[k + 1] - old[k + 1]), Math.abs(now[k + 2] - old[k + 2]));
        sum += d; if (d > 12) strong++; if (d > max) max = d;
      }
      return { i, near: nearAt !== shadows.near.shadow.matrix.toArray().join(), mid: midAt !== sun.shadow.matrix.toArray().join(), farMoved: farMat !== far.shadow.matrix.toArray().join(), farDrawn: shadows.farAt !== farAt || redraw, strong: 100 * strong / (w * h), max, mean: sum / (w * h) };
    }, { i, x, z, yaw });
    if (i) results.push({ label, phase: i <= 60 ? 'chůze' : 'otáčení', ...r });
    if (i % 4 === 0) await page.screenshot({ path: `${out}/${label}-${String(i).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 90 });
  }
}
writeFileSync(`${out}/kroky.json`, JSON.stringify(results, null, 1) + '\n');
for (const label of ['den', 'rano']) for (const phase of ['chůze', 'otáčení']) for (const far of [false, true]) {
  const s = results.filter((r) => r.label === label && r.phase === phase && r.farDrawn === far);
  if (!s.length) continue;
  const top = (k) => Math.max(...s.map((r) => r[k])).toFixed(3);
  const moved = (k) => s.filter((r) => r[k]).length;
  console.log(`posun map: blízká ${moved('near')}×, prostřední ${moved('mid')}×, vzdálená ${moved('farMoved')}×`);
  console.log(`${label} ${phase} ${far ? 's překreslením vzdálené mapy' : 'bez překreslení vzdálené mapy'}: ${s.length} kroků, bodů se změnou > 12/255 nejvýš ${top('strong')} %, největší změna ${top('max')}, průměr nejvýš ${top('mean')}`);
}
assert.ok(results.some((r) => r.near) && results.some((r) => r.mid) && results.some((r) => r.farMoved), 'mapy se mají za chůze posouvat');
assert.ok(Math.max(...results.map((r) => r.strong)) < 0.05, 'posun stínové mapy je v obraze vidět');
assert.deepEqual(errors, []);
await b.close();
