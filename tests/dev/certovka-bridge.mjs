// Můstek V-018. A/B průchodnosti, pochozího povrchu, kolizí a hladiny.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const opt = (k, fallback) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? fallback;
const mode = opt('mode', 'branch'), out = opt('out', 'test-results/certovka-bridge');
const missing = mode === 'missing', baseline = mode === 'main';
assert.ok(['main', 'branch', 'missing'].includes(mode));
mkdirSync(out, { recursive: true });

const points = [[-1006.9, 148], [-998.8, 148.12], [-989.5, 148.35], [-983.79, 148.52],
  [-978.9, 148.59], [-973.99, 148.66], [-970.45, 148.30], [-967.3, 147.4], [-963.3, 145.15]];
const views = [
  ['zapad', [-987.7, 5.2, 148.3], [-974, 3.6, 148.8]],
  ['vychod', [-968.8, 4.65, 148.65], [-983, 3.65, 148.4]],
  ['od-vody', [-977.2, 1.65, 157.9], [-978.2, 3.1, 148.6]],
];

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [], intercepted = new Set();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(missing && /404/.test(m.text()))) errors.push(m.text());
  });
  if (missing) await page.route('**/ipr-3d/*.bin', route => {
    intercepted.add(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 404 });
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  if (process.argv.includes('--no-multidraw')) url.searchParams.set('multidraw', '0');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg, sec = 45) => page.waitForFunction(fn, arg, { timeout: sec * 1000 * T });
  await until(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.player.spawn(x, z, Math.PI / 2);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, points[0]);
  await until(() => {
    const g = window.game;
    return g.world.isAreaLoaded(-978, 149, 600) && g.world.pendingApply === 0 && g.world.lodDone && !g.terrain.uploading;
  });
  if (process.argv.includes('--no-multidraw')) assert.equal(await page.evaluate(() => window.game.multiDrawFallback.forced), true);
  const sections = await page.evaluate(async path => {
    const { Box3, Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
    const g = window.game, col = g.collision, br = col.bridges, terrain = g.terrain;
    const datum = terrain.waterLevelAsl, surface = (x, z) => col.groundAt(x, z);
    const round = x => +x.toFixed(3);
    const heights = path.map(([x, z]) => {
      const ground = surface(x, z), deck = br.deckAt(x, z);
      return { x, z, terrain: round(terrain.heightAt(x, z) + datum),
        deck: deck === null ? null : round(deck + datum), floor: round(ground.y + datum), water: ground.water };
    });
    const trace = [];
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / .1);
      for (let k = 0; k < n; k++) trace.push(surface(ax + (bx - ax) * k / n, az + (bz - az) * k / n));
    }
    const maxStep = Math.max(...trace.slice(1).map((p, i) => Math.abs(p.y - trace[i].y)));
    br.updateVisibility(new Vector3(-978.9, 4, 148.6));
    let holes = 0, rayError = 0, railHits = 0, laneClear = true;
    for (const x of [-982.5, -978.9, -975.2]) {
      const h = br.deckAt(x, 148.6);
      if (h === null) { holes++; continue; }
      for (const o of [-1.25, 0, 1.25]) {
        const z = 148.6 + o, y = br.deckAt(x, z);
        const ray = new Raycaster(new Vector3(x, h + 3, z), new Vector3(0, -1, 0), 0, 6.5);
        const hit = ray.intersectObject(br.group, true)[0];
        if (y === null || !hit || !col.groundAt(x, z, h).bridge) holes++;
        else rayError = Math.max(rayError, Math.abs(hit.point.y - y));
      }
      laneClear &&= !col.resolve(x, 148.6, 0.30, h).hit;
      for (const side of [-1, 1]) {
        const hit = [1.50, 1.60, 1.70, 1.80].some(o => col.resolve(x, 148.6 + side * o, 0.25, h).hit);
        railHits += Number(hit);
      }
    }
    const water = Array.from({ length: 11 }, (_, i) => {
      const z = 144 + i, under = col.groundAt(-977, z, -Infinity);
      return { z, wet: under.water, level: under.water ? round(under.level + datum) : null,
        bridge: under.bridge, hit: under.water && col.resolve(-977, z, 0.65, under.level, 1.25).hit };
    });
    const boat = g.vehicles.vehicles.find(v => v.kind === 'boat');
    const boatTop = boat ? new Box3().setFromObject(boat.model.root, true).max.y - boat.model.root.position.y : 0;
    const clearance = [-978.8, -977, -975.2].flatMap(x => [147, 148.6, 150].map(z => {
      const level = terrain.waterLevelAt(x, z);
      const ray = new Raycaster(new Vector3(x, level, z), new Vector3(0, 1, 0), 0, 8);
      return ray.intersectObject(br.group, true)[0]?.distance;
    }));
    const soffitHits = clearance.filter(distance => distance !== undefined);
    const minClearance = soffitHits.length === clearance.length ? round(Math.min(...soffitHits)) : null;
    const boatTrips = [];
    if (boat && water.every(p => p.wet && !p.hit)) {
      const saved = { position: boat.pos.clone(), heading: boat.heading, speed: boat.speed, steer: boat.steerAngle };
      const axis = g.input.axis, player = g.player.pos.clone(), yaw = g.player.heading;
      try {
        g.input.axis = (neg, pos) => Number(neg === 'KeyS' && pos === 'KeyW');
        for (const [from, to, heading] of [[144, 154, 0], [154, 144, Math.PI]]) {
          const direction = Math.sign(to - from);
          boat.pos.set(-977, terrain.waterLevelAt(-977, from), from);
          boat.heading = heading; boat.speed = 3; boat.steerAngle = 0;
          for (let k = 0; k < 150 && (boat.pos.z - to) * direction < 0; k++) g.vehicles.drive(boat, .05);
          boatTrips.push({ to, reached: (boat.pos.z - to) * direction >= 0, end: round(boat.pos.z) });
        }
      } finally {
        g.input.axis = axis;
        boat.pos.copy(saved.position); boat.heading = saved.heading; boat.speed = saved.speed;
        boat.steerAngle = saved.steer; g.vehicles.place(boat);
        g.player.spawn(player.x, player.z, yaw);
      }
    }
    const outsideHeads = [[-984.12, 150.38], [-973.60, 150.64]].map(([x, z]) => br.deckAt(x, z));
    return { heights, outsideHeads, maxStep: round(maxStep), wetSteps: trace.filter(p => p.water).length,
      holes, rayError: round(rayError), railHits, laneClear, water, boatTrips,
      boatTop: round(boatTop), minClearance };
  }, points);

  console.log('Řezy', JSON.stringify(sections));
  if (baseline) assert.ok(sections.maxStep > 5, 'Main musí dokládat původní schod přes 5 m.');
  else {
    assert.ok(sections.maxStep <= 0.08 && sections.wetSteps === 0, 'Spojité suché nástupy v krocích 0,1 m.');
    assert.equal(sections.heights[4].deck, 188.5);
    assert.deepEqual(sections.outsideHeads, [null, null], 'Deska přes užší nástup nepřesahuje do vody.');
    assert.ok(sections.holes === 0 && sections.rayError <= 0.12, 'Geometrie, deckAt a kolize se shodují v příčných řezech.');
    assert.ok(sections.laneClear && sections.railHits === 6, 'Pěší pás je volný a z obou stran je kolizní zábradlí.');
    assert.ok(sections.boatTop > 0 && sections.minClearance !== null && sections.minClearance >= sections.boatTop + .05,
      'Člun i s anténou a rezervou na houpání se pod kreslenou desku vejde.');
  }

  const walking = [];
  if (!baseline && !process.argv.includes('--skip-walk')) {
    // Po jediném nastavení výchozí pozice řídí pohyb běžná klávesa W v obou směrech.
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, Math.PI / 2);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      window.certovkaWalk = { wet: 0, maxLift: 0, frames: 0, deckFrames: 0 };
    }, points[0]);
    for (const end of [...points.slice(1), ...points.slice(0, -1).reverse()]) {
      await page.keyboard.down('KeyW');
      try {
        await until(([x, z]) => {
          const g = window.game, p = g.player.pos, stats = window.certovkaWalk;
          const ground = g.collision.groundAt(p.x, p.z, p.y + .5);
          g.rig.yaw = Math.atan2(x - p.x, z - p.z);
          stats.frames++;
          stats.wet += Number(ground.water);
          stats.deckFrames += Number(ground.bridge);
          stats.maxLift = Math.max(stats.maxLift, Math.abs(ground.y - p.y));
          return Math.hypot(p.x - x, p.z - z) < .44 && Math.abs(ground.y - p.y) < .20;
        }, end, 25).catch(async cause => {
          throw new Error(`Nedošlo se k ${end}, stav ${JSON.stringify(await page.evaluate(() => window.game.player.pos.toArray()))}.`, { cause });
        });
      } finally {
        await page.keyboard.up('KeyW');
      }
      walking.push(await page.evaluate(() => window.game.player.pos.toArray()));
    }
    const stats = await page.evaluate(() => window.certovkaWalk);
    assert.ok(stats.wet === 0 && stats.deckFrames > 20 && stats.maxLift < .35, JSON.stringify(stats));
    console.log('Chůze oběma směry', JSON.stringify(stats));
  }

  const counts = {};
  if (!missing && !process.argv.includes('--skip-shots')) for (const [view, eye, look] of views) {
    await page.evaluate(([eye, look]) => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...look); };
      g.player.avatar.root.visible = false;
      document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
    }, [eye, look]);
    await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
    counts[view] = await page.evaluate(() => {
      const g = window.game, r = g.renderer, bridge = g.collision.bridges.group, auto = r.shadowMap.autoUpdate;
      const moving = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
        g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
      const visibility = moving.map(o => o.visible);
      const render = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
      r.shadowMap.autoUpdate = false;
      try {
        moving.forEach(o => { o.visible = false; });
        const [calls, tris] = render();
        bridge.visible = false;
        const [restCalls, restTris] = render();
        return { calls, tris, bridgeCalls: calls - restCalls, bridgeTris: tris - restTris };
      } finally {
        bridge.visible = true;
        moving.forEach((o, i) => { o.visible = visibility[i]; });
        r.shadowMap.autoUpdate = auto;
      }
    });
    if (!process.argv.includes('--no-multidraw')) await page.screenshot({ path: `${out}/${view}.jpg`, type: 'jpeg', quality: 87 });
  }
  if (missing) assert.ok([...intercepted].some(url => url.endsWith('/t_-2_0.bin')), 'Výpadek musí zastihnout dlaždici IPR u Čertovky.');
  const compare = opt('against');
  if (compare) {
    const before = JSON.parse(readFileSync(compare, 'utf8'));
    if (missing) assert.deepEqual(sections, before.sections, 'Profil a kolize bez doplňku jsou stejné.');
    else {
      assert.deepEqual(sections.water, before.sections.water, 'Hladina a volná voda pod deskou jsou stejné.');
      assert.ok(before.sections.boatTrips.length === 2 && before.sections.boatTrips.every(t => t.reached),
        'Main dokládá oba směry plavby.');
      assert.ok(sections.boatTrips.length === 2 && sections.boatTrips.every(t => t.reached), 'Zachovaný průjezd člunu.');
      for (const [view, now] of Object.entries(counts)) {
        const old = before.counts[view];
        assert.equal(now.bridgeCalls, old.bridgeCalls, view + ': počet volání dávky mostů');
        assert.ok(now.bridgeTris - old.bridgeTris <= 1_500, view + ': rozpočet trojúhelníků můstku');
      }
    }
  }
  const result = { sections, walking, counts };
  writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 2));
  console.log('Rozpočet', JSON.stringify(counts));
  assert.deepEqual(errors, [], 'Chyby prohlížeče');
} finally {
  await browser.close();
}
