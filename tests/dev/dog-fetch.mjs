// OSM dog run: route to the area, off-lead play, fetch, and leash restoration outside its boundary.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T05:00:00Z'));
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game.peds.count > 0 && window.game.world.manifest.dogPlaces?.parks?.length > 0, null, { timeout: 120000 });
  const location = await page.evaluate(async () => {
    const g = window.game;
    const { inDogRun } = await import('/src/city/dogLogic.ts');
    const { DogWalks } = await import('/src/city/dogWalks.ts');
    const runs = g.world.manifest.dogPlaces.parks;
    const target = { x: 2987, z: 154 }; // OSM way 1136706506, Psí hřiště Vrch svatého Kříže.
    const run = runs.reduce((best, item) => {
      const xs = Array.from({ length: item.p.length / 2 }, (_, i) => item.p[i * 2]);
      const zs = Array.from({ length: item.p.length / 2 }, (_, i) => item.p[i * 2 + 1]);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
      const d = Math.hypot(x - target.x, z - target.z);
      return !best || d < best.d ? { run: item, d, west: Math.min(...xs), east: Math.max(...xs), north: Math.min(...zs), south: Math.max(...zs) } : best;
    }, null).run;
    const xs = Array.from({ length: run.p.length / 2 }, (_, i) => run.p[i * 2]);
    const zs = Array.from({ length: run.p.length / 2 }, (_, i) => run.p[i * 2 + 1]);
    const west = Math.min(...xs), east = Math.max(...xs), north = Math.min(...zs), south = Math.max(...zs);
    let point, clearance = -1;
    const edgeDistance = (x, z, ring) => {
      let best = Infinity;
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length, ax = ring[i], az = ring[i + 1], dx = ring[j] - ax, dz = ring[j + 1] - az;
        const raw = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
        const t = Math.max(0, Math.min(1, raw));
        best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
      }
      return best;
    };
    for (let iz = 1; iz < 20; iz++) for (let ix = 1; ix < 20; ix++) {
      const x = west + (east - west) * ix / 20, z = north + (south - north) * iz / 20;
      if (!inDogRun(x, z, run)) continue;
      const gap = Math.min(edgeDistance(x, z, run.p), ...(run.holes ?? []).map((ring) => edgeDistance(x, z, ring)));
      if (gap > clearance) { clearance = gap; point = { x, z }; }
    }
    if (!point) throw new Error('Could not find an interior point in the OSM polygon.');

    const route = [west - 5, point.z, east + 5, point.z];
    const walkerX = point.x - 20;
    const walker = { x: walkerX, z: point.z, s: walkerX - (west - 5), dir: -1, pause: 0, xing: null,
      path: { pts: route, cum: [0, east - west + 10], len: east - west + 10, bridge: false, loop: false }, dog: { bag: false } };
    const walks = new DogWalks(g.world.manifest);
    walks.steer(walker);
    if (walker.dir !== 1) throw new Error('The pair was not routed towards the OSM dog run.');

    const y = g.terrain.heightAt(point.x, point.z);
    g.player.spawn(point.x + 4, point.z + 5);
    g.player.avatar.root.visible = false;
    g.rig.update = () => {
      g.camera.position.set(point.x + 5, y + 3.2, point.z + 6);
      g.camera.lookAt(point.x, y + 0.55, point.z);
    };
    const owner = g.peds.list.find((q) => !q.group);
    if (!owner) throw new Error('No pedestrian NPC is available for the test.');
    const { dogProfile: profile } = await import('/src/city/dogLogic.ts');
    owner.path = { ...owner.path, pts: [point.x - 8, point.z, point.x + 8, point.z], cum: [0, 16], len: 16,
      bridge: false, loop: true, dead: false, xs: [] };
    Object.assign(owner, { x: point.x, z: point.z, y, s: 8, dir: 1, pause: 120, xing: null, lat: 0, side: 0, h: 0 });
    owner.dog = profile(17, 1);
    owner.dog.rnd = () => 0;
    owner.dog.timer = 120;
    window.__dogRunTest = { owner, run, point, phases: new Set() };
    const dogs = g.peds.dogs, original = dogs.update.bind(dogs);
    dogs.update = function (peds, dt, rain, temp) {
      original(peds, dt, rain, temp);
      for (const p of peds) if (p === window.__dogRunTest.owner && p.dog?.play) window.__dogRunTest.phases.add(p.dog.play.phase);
    };
    return { point, parks: runs.length };
  });

  await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing, location.point, { timeout: 120000 });
  await page.evaluate(() => {
    const g = window.game, { owner, point, phases } = window.__dogRunTest;
    if (!g.peds.peds.includes(owner)) g.peds.peds.push(owner);
    Object.assign(owner, { x: point.x, z: point.z, y: g.terrain.heightAt(point.x, point.z), pause: 120, xing: null });
    owner.dog.x = Number.NaN;
    owner.dog.play = undefined;
    owner.dog.rnd = () => 0;
    phases.clear();
  });
  await page.waitForFunction(() => {
    const observed = window.__dogRunTest?.phases;
    return observed && ['throw', 'fetch', 'return'].every((phase) => observed.has(phase));
  }, null, { timeout: 30000 });
  if (process.env.DOG_SHOT) {
    await page.evaluate(async () => {
      const g = window.game, { owner, point } = window.__dogRunTest, dogs = g.peds.dogs;
      const { dogFetchTarget } = await import('/src/city/dogLogic.ts');
      const run = dogs['runAt'](point.x, point.z);
      if (!run) throw new Error('The dog is not inside the OSM run polygon.');
      const target = dogFetchTarget(point.x, point.z, run, () => 0.5);
      if (!target) throw new Error('Could not prepare a short fetch inside the OSM polygon.');
      Object.assign(owner, { x: point.x, z: point.z, pause: 120 });
      Object.assign(owner.dog, { x: point.x, z: point.z, play: {
        run, phase: 'fetch', timer: 0, elapsed: 0, startX: point.x, startZ: point.z, targetX: target.x, targetZ: target.z,
      } });
      const y = g.terrain.heightAt(point.x, point.z);
      g.camera.position.set(point.x + 5, y + 3.2, point.z + 6);
      g.camera.lookAt(point.x, y + 0.55, point.z);
      dogs.update([owner], 0.016, 0, 15);
    });
    await page.waitForTimeout(100);
    await page.screenshot({ path: process.env.DOG_SHOT });
  }
  const result = await page.evaluate(async () => {
    const g = window.game, { owner, run, point, phases } = window.__dogRunTest, dogs = g.peds.dogs;
    const { inDogRun } = await import('/src/city/dogLogic.ts');
    if (!Number.isFinite(owner.y)) throw new Error('The dog owner must stay at a finite height.');
    const dogInside = inDogRun(owner.dog.x, owner.dog.z, run);
    if (!dogInside) throw new Error('The dog left the OSM polygon during fetch.');
    const leash = dogs.batch.leash.bind(dogs.batch);
    let leashCalls = 0;
    dogs.batch.leash = (...args) => { leashCalls++; leash(...args); };
    dogs.update([owner], 0.016, 0, 15);
    const insideLeashCalls = leashCalls;
    owner.x = Math.max(...Array.from({ length: run.p.length / 2 }, (_, i) => run.p[i * 2])) + 2;
    owner.z = point.z;
    g.camera.position.set(owner.x + 4, owner.y + 3.2, owner.z + 6);
    g.camera.lookAt(owner.x, owner.y + 0.55, owner.z);
    owner.dog.timer = 120;
    dogs.update([owner], 0.016, 0, 15);
    const outsideLeashCalls = leashCalls - insideLeashCalls;
    dogs.batch.leash = leash;
    return { phases: [...phases], dogInside, insideLeashCalls, outsideLeashCalls, parks: g.world.manifest.dogPlaces.parks.length };
  });
  assert.ok(result.parks >= 20, `Expected mapped OSM areas in the manifest, found ${result.parks}.`);
  assert.equal(result.dogInside, true);
  assert.equal(result.insideLeashCalls, 0);
  assert.equal(result.outsideLeashCalls, 1);
  assert.ok(result.phases.includes('throw') && result.phases.includes('fetch') && result.phases.includes('return'));
  const delta = await page.evaluate(() => {
    const g = window.game, mesh = g.peds.dogs.batch.mesh;
    const render = () => {
      g.renderer.info.reset(); g.renderer.render(g.scene, g.camera);
      const { calls, triangles } = g.renderer.info.render;
      return { calls, triangles };
    };
    mesh.visible = false; const before = render();
    mesh.visible = true; const after = render();
    return { calls: after.calls - before.calls, triangles: after.triangles - before.triangles };
  });
  assert.equal(delta.calls, 1);
  assert.ok(delta.triangles > 0 && delta.triangles < 15000, `The batch has ${delta.triangles} triangles.`);
  assert.deepEqual(errors, []);
  console.log(`OSM runs: ${result.parks}; fetch phases: ${result.phases.join(', ')}; one leash outside the area; +${delta.calls} draw call / +${delta.triangles} triangles; no console errors.`);
} finally {
  await browser.close();
}
