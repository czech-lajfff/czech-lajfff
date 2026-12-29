// Wasps at café tables/bins, moths at lamps, fireflies in dark woodland, and the nutria warning.
// For pre-change comparison, pass --baseline and point GAME_URL at the origin/main server.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, engine } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const out = process.env.SHOT_DIR ?? 'test-results/fauna-insects';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
const petrin = toLocal(50.0821, 14.3972);
const testedFireflySite = { x: -1989.0689527689246, z: 381.6960117376576 };
const riverApproaches = [
  toLocal(50.0846, 14.4091), toLocal(50.0814, 14.4094), toLocal(50.071, 14.411),
];

async function waitWorld(x, z) {
  await page.waitForFunction(([x, z]) => {
    const g = window.game;
    return g.world.missingAround(x, z).missing === 0 && !g.terrain.uploading && g.world.lodPending === 0;
  }, [x, z], { timeout: 120_000 });
  await waitForSim(page, 2.2, Math.max(30_000, (2.2) * 6000));
}

async function setScene({ x, z, month, day, hour, temp = 23, lookX = x, lookZ = z, cameraOffset = [2.4, -3.2] }) {
  await page.evaluate(async ({ x, z, month, day, hour, temp, lookX, lookZ, cameraOffset }) => {
    const g = window.game;
    g.time.setDate(2026, month, day); g.time.seconds = hour * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.climateTemp = () => temp;
    g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    document.querySelectorAll('#hud, #minimap, .hud').forEach((el) => { el.style.visibility = 'hidden'; });
    g.player.avatar.root.visible = false;
    g.player.spawn(x, z);
    g.rig.update = () => {
      const y = g.terrain.heightAt(lookX, lookZ);
      g.camera.position.set(x + cameraOffset[0], y + 1.45, z + cameraOffset[1]);
      g.camera.lookAt(lookX, y + 0.42, lookZ);
    };
    await g.waitSim(0.8);
  }, { x, z, month, day, hour, temp, lookX, lookZ, cameraOffset });
  await waitWorld(x, z);
}

async function insectState() {
  return page.evaluate(() => {
    const g = window.game, sys = g.city.insects, count = sys.mesh.geometry.drawRange.count;
    const kinds = sys.kinds.array.slice(0, count), out = {};
    for (const k of kinds) out[k] = (out[k] ?? 0) + 1;
    g.camera.updateMatrixWorld(true);
    const camera = g.camera.position, pos = sys.positions.array;
    let maxDistance = 0;
    const screenDots = [];
    const view = g.camera.matrixWorldInverse.elements, proj = g.camera.projectionMatrix.elements;
    const project = (x, y, z) => {
      const vx = view[0] * x + view[4] * y + view[8] * z + view[12];
      const vy = view[1] * x + view[5] * y + view[9] * z + view[13];
      const vz = view[2] * x + view[6] * y + view[10] * z + view[14];
      const w = proj[3] * vx + proj[7] * vy + proj[11] * vz + proj[15];
      return { x: (proj[0] * vx + proj[4] * vy + proj[8] * vz + proj[12]) / w,
        y: (proj[1] * vx + proj[5] * vy + proj[9] * vz + proj[13]) / w, w };
    };
    for (let i = 0; i < count; i++) maxDistance = Math.max(maxDistance,
      Math.hypot(pos[i * 3] - camera.x, pos[i * 3 + 1] - camera.y, pos[i * 3 + 2] - camera.z));
    for (let i = 0; i < count; i++) if (kinds[i] === 5) {
      const p = project(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      if (p.w > 0 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) screenDots.push(p);
    }
    const firefliesNearCamera = sys.fireflySites?.query(camera.x, camera.z, 30).map((s) => {
      const d = sys.lamps.nearbyHeads(s.x, s.z).map((l) => Math.hypot(l.x - s.x, l.z - s.z));
      return { x: s.x, z: s.z, nearestLamp: d.length ? Math.min(...d) : null };
    }) ?? [];
    function cost(mesh) {
      const r = g.renderer;
      r.render(g.scene, g.camera);
      const full = { calls: r.info.render.calls, triangles: r.info.render.triangles, points: r.info.render.points };
      mesh.visible = false; r.render(g.scene, g.camera);
      const hidden = { calls: r.info.render.calls, triangles: r.info.render.triangles, points: r.info.render.points };
      mesh.visible = true;
      r.render(g.scene, g.camera);
      return [full.calls - hidden.calls, full.triangles - hidden.triangles, full.points - hidden.points];
    }
    return { visible: sys.mesh.visible, count, kinds: out, maxDistance, screenDots, firefliesNearCamera, cost: sys.mesh.visible ? cost(sys.mesh) : [0, 0, 0], activity: g.city.activity };
  });
}

try {
  await page.clock.setFixedTime(new Date('2026-06-25T18:00:00Z'));
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page);
  await checkRenderer(page);
  await setScene({ x: petrin[0], z: petrin[1], month: 6, day: 25, hour: 21.75, temp: 22 });

  let firefly = baseline ? testedFireflySite : await page.evaluate(({ center: [cx, cz], fallback }) => {
    const sys = window.game.city.insects;
    const candidates = sys.fireflySites.query(cx, cz, 650).map((s) => {
      const lights = sys.lamps.nearbyHeads(s.x, s.z);
      return { x: s.x, z: s.z, nearestLamp: Math.min(Infinity, ...lights.map((l) => Math.hypot(l.x - s.x, l.z - s.z))) };
    }).filter((s) => s.nearestLamp >= 14).sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
    return candidates[0] ?? fallback;
  }, { center: petrin, fallback: testedFireflySite });
  if (baseline) await setScene({ x: firefly.x, z: firefly.z, month: 6, day: 25, hour: 21.75, temp: 22 });
  else for (let attempt = 0; attempt < 4; attempt++) {
    await setScene({ x: firefly.x, z: firefly.z, month: 6, day: 25, hour: 21.75, temp: 22 });
    const darkSite = await page.evaluate(({ x, z }) => {
      const sys = window.game.city.insects;
      const options = sys.fireflySites.query(x, z, 650).map((s) => {
        const lights = sys.lamps.nearbyHeads(s.x, s.z);
        return { x: s.x, z: s.z, nearestLamp: Math.min(Infinity, ...lights.map((l) => Math.hypot(l.x - s.x, l.z - s.z))) };
      }).filter((s) => s.nearestLamp >= 14).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      return options[0] ?? null;
    }, firefly);
    if (!darkSite) break;
    if (Math.hypot(darkSite.x - firefly.x, darkSite.z - firefly.z) < 1) break;
    firefly = darkSite;
  }
  const woodland = await insectState();
  await page.screenshot({ path: `${out}/${baseline ? 'main' : 'branch'}-woodland.jpg` });
  if (!baseline) {
    assert.ok(woodland.kinds[4] > 0, `fireflies visible at dark park site: ${JSON.stringify(woodland)}`);
    assert.ok(woodland.kinds[3] > 0, 'moths remain at lit heads during warm summer nights');
    assert.equal(woodland.cost[0], 1, 'all insects share one Points draw call');
    assert.ok(woodland.maxDistance <= 30.001, 'all submitted particles are within 30 m');
  }
  console.log('woodland:', JSON.stringify(woodland));

  const furnitureSites = await page.evaluate(async ([x, z]) => {
    const { FURN } = await import('/src/city/furnitureModels.ts');
    const cafe = [], bins = [], parasols = [];
    for (const tile of window.game.world.tiles.values()) {
      const f = tile.data.furn;
      if (!f) continue;
      for (let i = 0; i < f.length; i += 4) {
        const kind = FURN[f[i + 2]], item = { x: f[i], z: f[i + 1] };
        if (kind === 'cafe_table') cafe.push(item);
        if (kind === 'waste_basket') bins.push(item);
        if (kind === 'parasol') parasols.push(item);
      }
    }
    const near = (a) => a.sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))[0];
    const open = cafe.map((p) => ({ ...p, umbrella: Math.min(Infinity, ...parasols.map((q) => Math.hypot(p.x - q.x, p.z - q.z))) }))
      .filter((p) => p.umbrella > 2.5).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    return { cafe: open[0] ?? near(cafe), bin: near(bins) };
  }, petrin);
  assert.ok(furnitureSites.cafe && furnitureSites.bin, 'loaded OSM furniture has café tables and public bins');
  await setScene({ ...furnitureSites.cafe, month: 9, day: 2, hour: 15, temp: 25 });
  const cafeWasps = await insectState();
  await page.screenshot({ path: `${out}/${baseline ? 'main' : 'branch'}-cafe.jpg` });
  if (!baseline) {
    assert.ok(cafeWasps.kinds[5] > 0, 'late-summer wasps gather at outdoor café tables');
    assert.ok(cafeWasps.screenDots.length > 0, 'wasp sprites project into the camera view');
    assert.equal(cafeWasps.cost[0], 1, 'wasps reuse the existing particle draw call');
  }
  console.log('cafe:', JSON.stringify(cafeWasps));

  await setScene({ ...furnitureSites.bin, month: 9, day: 2, hour: 15, temp: 25 });
  const binWasps = await insectState();
  if (!baseline) assert.ok(binWasps.kinds[5] > 0, 'late-summer wasps gather at public waste baskets');
  console.log('bin:', JSON.stringify(binWasps));

  const bank = await page.evaluate((approaches) => {
    const g = window.game;
    for (const [cx, z] of approaches) for (let d = 0; d < 100; d++) {
      const x = [cx + d, cx - d].find((px) => !g.terrain.isWater(px, z) && (g.terrain.isWater(px + 1, z) || g.terrain.isWater(px - 1, z)));
      if (x !== undefined) {
        const eastWater = g.terrain.isWater(x + 1, z), westWater = g.terrain.isWater(x - 1, z);
        return { x, z, inlandX: eastWater && !westWater ? -1 : 1 };
      }
    }
    return null;
  }, riverApproaches);
  assert.ok(bank, 'find a modeled nutria riverbank');
  const signX = bank.x + bank.inlandX * 1.25, signZ = bank.z + 1.25;
  await setScene({ x: signX + bank.inlandX * 3, z: signZ, lookX: signX, lookZ: signZ, cameraOffset: [0, 0], month: 6, day: 25, hour: 18 });
  const signState = await page.evaluate(async () => {
    const g = window.game, signs = g.furniture.nutriaWarning;
    let english = null, canvasChanges = null, cost = [0, 0];
    if (signs) {
      g.setSettings({ ...g.settings, language: 'en' }); english = g.furniture.nutriaWarningLabel;
      const map = signs.material.map, englishCanvas = map.image.toDataURL();
      g.setSettings({ ...g.settings, language: 'cs' });
      canvasChanges = englishCanvas !== map.image.toDataURL();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      g.renderer.render(g.scene, g.camera);
      const full = { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
      signs.visible = false; g.renderer.render(g.scene, g.camera);
      const hidden = { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
      cost = [full.calls - hidden.calls, full.triangles - hidden.triangles];
      signs.visible = true; g.renderer.render(g.scene, g.camera);
    }
    return { hasMesh: !!signs, visible: !!signs?.visible, label: g.furniture.nutriaWarningLabel,
      english, canvasChanges, cost, vertices: signs?.geometry.attributes.position.count ?? 0, message: signs?.userData.label };
  });
  await page.screenshot({ path: `${out}/${baseline ? 'main' : 'branch'}-nutria.jpg` });
  if (!baseline) {
    assert.equal(signState.hasMesh, true);
    assert.equal(signState.visible, true);
    assert.equal(signState.label, 'Nekrmit');
    assert.equal(signState.message, 'Nekrmit');
    assert.equal(signState.english, 'Do not feed');
    assert.equal(signState.canvasChanges, true, 'localized sign texture is repainted when language changes');
    assert.deepEqual(signState.cost, [1, 48], 'the three placards share one unshadowed mesh');
    assert.ok(signState.vertices > 0);
  }
  console.log('nutria sign:', JSON.stringify(signState));

  await setScene({ x: firefly.x, z: firefly.z, month: 1, day: 15, hour: 12, temp: -2 });
  const winter = await insectState();
  if (!baseline) {
    assert.equal(winter.visible, false, 'no particles are rendered in winter');
    assert.equal(winter.count, 0);
    assert.deepEqual(winter.cost, [0, 0, 0]);
  }
  console.log('winter:', JSON.stringify(winter));
  assert.deepEqual(errors, [], `browser console: ${errors.join('; ')}`);
  console.log(`PASS ${baseline ? 'baseline' : 'branch'} (${engine}): fauna seasonal visuals and localization`);
} finally {
  await browser.close();
}
