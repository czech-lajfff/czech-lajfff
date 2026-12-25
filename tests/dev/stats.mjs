// Výkonové měření: doba načtení, FPS, p95 snímku (rAF i CPU práce snímku), draw cally a trojúhelníky
// na trase Staroměstské nám. → Karlův most → Letná → průlet letadlem nad městem. Rozpis trojúhelníků po vrstvách.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/stats.mjs [--shots=test-results] [--json]
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const shots = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').slice(8);
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const t0 = Date.now();
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
const loadS = (Date.now() - t0) / 1000;
const boot = await page.evaluate(() => ({ ...window.game.loadStats, tiles: window.game.world.tiles.size }));
await startGame(page);
await page.evaluate(() => { const g = window.game; g.time.seconds = 12 * 3600; localStorage.clear(); });
// ustálený stav: vzdálený LOD a přehledová textura jsou načtené (to trvá ~2 s po startu)
const tFar = Date.now();
await page.waitForFunction(() => { const g = window.game; return g.world.stats.farMs > 0 && !g.terrain.uploading && +g.buildings.lodRegions.split('/')[0] > 0 && !g.world.lodPending; }, null, { timeout: 60000 });
const farS = (Date.now() - tFar) / 1000;

/** měření snímků po dobu ms: rAF delty a CPU práce snímku (telemetrie hry) */
const measure = (ms) => page.evaluate(async (ms) => {
  const g = window.game;
  const deltas = [];
  let calls = 0, tris = 0, n = 0, maxCalls = 0, maxTris = 0;
  await new Promise((res) => {
    let last = performance.now();
    const t0 = last;
    const f = () => {
      const now = performance.now();
      deltas.push(now - last);
      last = now;
      const i = g.renderer.info.render;
      const mainCalls = i.calls - g.shadowRender.calls, mainTris = i.triangles - g.shadowRender.triangles;
      calls += mainCalls; tris += mainTris; n++;
      maxCalls = Math.max(maxCalls, mainCalls); maxTris = Math.max(maxTris, mainTris);
      if (now - t0 < ms) requestAnimationFrame(f); else res();
    };
    requestAnimationFrame(f);
  });
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0; };
  return {
    fps: +(deltas.length / (ms / 1000)).toFixed(1),
    p50: +q(deltas, 0.5).toFixed(1), p95: +q(deltas, 0.95).toFixed(1), p99: +q(deltas, 0.99).toFixed(1), max: +Math.max(...deltas).toFixed(1),
    cpuP95: +g.telemetry.snapshot().cpuP95Ms.toFixed(2),
    calls: Math.round(calls / n), maxCalls, trisK: Math.round(tris / n / 1000), maxTrisK: Math.round(maxTris / 1000),
    tiles: g.world.tiles.size, lod: g.buildings.lodRegions,
  };
}, ms);

/** cena vrstev: vykreslí scénu s jedinou viditelnou vrstvou (vč. stínového průchodu) a přečte renderer.info */
const breakdown = () => page.evaluate(() => {
  const g = window.game, r = g.renderer, sc = g.scene;
  const out = {};
  const vis = sc.children.map((c) => c.visible);
  const keep = (c) => c.isLight || c.name === '' && c.type === 'Object3D';
  r.info.autoReset = false;
  for (const [ci, c] of sc.children.entries()) {
    if (!vis[ci] || keep(c)) continue;
    sc.children.forEach((o, i) => { o.visible = o === c || keep(o) ? vis[i] : false; });
    r.info.reset();
    r.render(sc, g.camera);
    const k = (c.name || c.type);
    if (r.info.render.calls) out[k] = `${r.info.render.calls}/${Math.round(r.info.render.triangles / 1000)}k`;
  }
  sc.children.forEach((o, i) => { o.visible = vis[i]; });
  r.info.autoReset = true;
  return out;
});

const place = (lat, lon, yaw, pitch, dist) => page.evaluate(([x, z, yaw, pitch, dist]) => {
  const g = window.game;
  g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch; g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
}, [...toLocal(lat, lon), yaw, pitch, dist]);

const results = { loadS, boot, farS };
const route = [
  ['staromestske', 50.08745, 14.42095, Math.PI / 2, 0.12, 7],
  ['karluv-most', 50.08635, 14.41200, -Math.PI / 2 - 0.15, 0.08, 9],
  ['letna', 50.09600, 14.42100, Math.PI, 0.1, 9],
];
for (const [name, lat, lon, yaw, pitch, dist] of route) {
  await place(lat, lon, yaw, pitch, dist);
  await page.waitForTimeout(3500);
  results[name] = { ...(await measure(4000)), layers: await breakdown() };
  if (shots) await page.screenshot({ path: `${shots}/stats-${name}.png` });
  console.log(name, JSON.stringify(results[name]));
}

// průlet letadlem: Letná → Vítkov → Vinohrady → Vyšehrad (výška 300 m, 70 m/s, ~85 s)
const flight = await page.evaluate(async () => {
  const g = window.game;
  // kamera letí po pevné trajektorii za „letadlem“ (měříme vykreslování a streaming, ne pilotáž)
  g.player.mode = 'cutscene';
  g.player.setVisible(false);
  g.rig.targetDistance = g.rig.distance = 16;
  g.rig.pitch = 0.35;
  const way = [[400, -1300], [2300, -300], [1500, 1500], [0, 2600]];
  const deltas = [];
  let calls = 0, tris = 0, n = 0, maxTris = 0, maxCalls = 0;
  let wi = 1;
  const pos = { x: way[0][0], z: way[0][1] };
  const alt = 300;
  await new Promise((res) => {
    let last = performance.now();
    const f = () => {
      const now = performance.now();
      const dt = Math.min(0.5, (now - last) / 1000);
      deltas.push(now - last);
      last = now;
      const [tx, tz] = way[wi];
      const dx = tx - pos.x, dz = tz - pos.z, d = Math.hypot(dx, dz);
      if (d < 80) { wi++; if (wi >= way.length) { res(); return; } requestAnimationFrame(f); return; }
      if (deltas.length > 1 && deltas.reduce((a, b) => a + b, 0) > 70000) { res(); return; }
      pos.x += (dx / d) * 70 * dt; pos.z += (dz / d) * 70 * dt;
      const h = Math.atan2(dx, dz);
      g.player.pos.set(pos.x, alt, pos.z);
      g.rig.target.set(pos.x, alt, pos.z);
      g.rig.yaw = h;
      const i = g.renderer.info.render;
      const mainCalls = i.calls - g.shadowRender.calls, mainTris = i.triangles - g.shadowRender.triangles;
      calls += mainCalls; tris += mainTris; n++;
      maxTris = Math.max(maxTris, mainTris); maxCalls = Math.max(maxCalls, mainCalls);
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0; };
  window.__flightLayers = null;
  return { seconds: +(deltas.reduce((a, b) => a + b, 0) / 1000).toFixed(1), fps: +(deltas.length / (deltas.reduce((a, b) => a + b, 0) / 1000)).toFixed(1), p50: +q(deltas, 0.5).toFixed(1), p95: +q(deltas, 0.95).toFixed(1), p99: +q(deltas, 0.99).toFixed(1), max: +Math.max(...deltas).toFixed(1), calls: Math.round(calls / n), maxCalls, trisK: Math.round(tris / n / 1000), maxTrisK: Math.round(maxTris / 1000), tilesLoaded: g.world.stats.loaded, lod: g.buildings.lodRegions };
});
results.flight = flight;
flight.layers = await breakdown();
if (shots) await page.screenshot({ path: `${shots}/stats-flight.png` });
console.log('let', JSON.stringify(flight));
const mem = await page.evaluate(() => ({ geometries: window.game.renderer.info.memory.geometries, textures: window.game.renderer.info.memory.textures, stats: window.game.world.stats }));
results.memory = mem;
console.log('načtení', `${loadS.toFixed(1)} s, vzdálený LOD +${farS.toFixed(1)} s (preload ${Math.round(boot.preloadMs)} ms, boot ${Math.round(boot.bootMs)} ms, ${boot.tiles} dlaždic)`, JSON.stringify(mem));
console.log(errors.length ? 'CHYBY: ' + errors.slice(0, 10).join(' | ') : 'bez chyb v konzoli');
if (process.argv.includes('--json')) console.log(JSON.stringify(results));
await browser.close();
