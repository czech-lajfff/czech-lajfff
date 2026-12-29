// Pevné snímky a kontrola výšek. GAME_URL určuje server. --mode=chybi vrátí 404 pro jednu dlaždici IPR3.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const mode = process.argv.find(a => a.startsWith('--mode='))?.slice(7) ?? 'pilot';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/ipr-hlavkuv';
const prefix = mode + (noMulti ? '-bez-multidraw' : '');
assert.ok(['main', 'pilot', 'chybi', 'main-chybi'].includes(mode));
const missingTile = mode.endsWith('chybi');
const reference = mode.startsWith('main');
mkdirSync(out, { recursive: true });

const date = [2026, 6, 15];
const views = [
  ['mostovka', [1131, 10.1, -751], [1123, 7.9, -884]],
  ['stvanice', [1081, 4.6, -916], [1126, 3.6, -972]],
  ['hladina', [1049, 0.6, -1001], [1128, 2.8, -1040]],
  ['plavebni-rameno', [1092, 1.65, -756], [1139, 2.6, -781]],
];

const url = gameUrl();
url.searchParams.set('quality', 'medium');
if (noMulti) url.searchParams.set('multidraw', '0');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [], tiles = [];
  let missing = false;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(missingTile && /404/.test(m.text()))) errors.push(m.text());
  });
  page.on('response', r => {
    if (r.ok() && /\/ipr-3d\/t_2_-\d\.bin$/.test(r.url())) tiles.push(r.url().split('/').at(-1));
  });
  if (missingTile) await page.route('**/ipr-3d/t_2_-3.bin', route => {
    missing = true;
    return route.fulfill({ status: 404 });
  });
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 * T });
  await until(() => window.game?.started);
  if (noMulti) assert.ok(await page.evaluate(() => window.game.multiDrawFallback.forced));
  await clearWeather(page);
  await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = 12.5 * 3600; g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  }, date);

  const shape = await page.evaluate(async () => {
    const g = window.game, b = g.collision.bridges;
    const points = [[1134, -725], [1128, -780], [1128, -1010], [1131, -1109]];
    const deck = points.map(([x, z]) => b.deckAt(x, z));
    const ground = points.map(([x, z]) => g.terrain.heightAt(x, z));
    const walls = b.walls.filter(w => w.ax >= 1070 && w.ax <= 1170 && w.az >= -1112 && w.az <= -700);
    const geometry = b.cells.map(c => [c.fullId, c.farId].map(id => id < 0 ? 0 : b.batch.mesh.getGeometryRangeAt(id).indexCount));
    const mesh = b.batch.mesh.geometry;
    const digest = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
      n => n.toString(16).padStart(2, '0')).join('');
    const hashes = await Promise.all([mesh.attributes.position.array, mesh.index.array].map(digest));
    return { deck, ground, walls, geometry, hashes };
  });
  if (missingTile) assert.ok(missing, 'Požadavek na chybějící dlaždici nedorazil');
  if (!reference || missingTile) {
    assert.deepEqual(tiles.sort(), missingTile ? ['t_2_-2.bin'] : ['t_2_-2.bin', 't_2_-3.bin']);
  }
  if (!reference) {
    for (const [i, expected] of [192.1, 192.7, 192.75, 192.45].entries()) {
      assert.ok(shape.deck[i] !== null && Math.abs(shape.deck[i] + 185.1 - expected) < .12, `Kóta ${i}: ${shape.deck[i] + 185.1} m Bpv`);
    }
  }

  const counts = {};
  for (const [key, at, aim] of views) {
    await page.evaluate(([at, aim]) => {
      const g = window.game;
      g.player.spawn(at[0], at[2], 0);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      g.rig.update = () => { g.camera.position.set(...at); g.camera.lookAt(...aim); };
      g.player.avatar.root.visible = false;
    }, [at, aim]);
    await until(([x, , z]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone && !g.terrain.uploading;
    }, at);
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    if (!noMulti) await page.screenshot({ path: `${out}/${prefix}-${key}.jpg`, type: 'jpeg', quality: 87 });
    counts[key] = await page.evaluate(() => {
      const g = window.game, r = g.renderer, b = g.collision.bridges.group;
      const auto = r.shadowMap.autoUpdate;
      const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
        g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
      const visibility = animated.map(o => o.visible);
      const render = () => { r.render(g.scene, g.camera); return { calls: r.info.render.calls, tris: r.info.render.triangles }; };
      try {
        r.shadowMap.autoUpdate = false;
        animated.forEach(o => { o.visible = false; });
        const full = render();
        b.visible = false;
        const rest = render();
        return { ...full, bridgeCalls: full.calls - rest.calls, bridgeTris: full.tris - rest.tris };
      } finally {
        animated.forEach((o, i) => { o.visible = visibility[i]; });
        b.visible = true; r.shadowMap.autoUpdate = auto;
      }
    });
  }
  if (!reference && !noMulti) {
    const trips = await page.evaluate(async () => {
      const g = window.game, col = g.collision, vehicles = g.vehicles;
      const { Polyline } = await import('/src/core/util.ts');
      const { TRAM_TYPES } = await import('/src/transit/models.ts');
      const { Object3D } = await import('/node_modules/.vite/deps/three.js');
      const assert = (ok, message) => { if (!ok) throw new Error(message); };
      const sampleRoute = (path, a = 0, b = path.length) => {
        let y = col.groundAt(...path.sample(a).slice(0, 2)).y, step = 0;
        let wet = 0, onBridge = 0, walked = 0;
        const sign = Math.sign(b - a);
        for (let d = 0; d < Math.abs(b - a); d += .2) {
          const [x, z] = path.sample(a + sign * d), next = col.groundAt(x, z, y);
          step = Math.max(step, Math.abs(next.y - y));
          wet += Number(next.water); onBridge += Number(next.bridge);
          y = next.y;
          walked = d;
        }
        return { step, wet, onBridge, walked };
      };
      // Směrové vozovky z OSM včetně obou nájezdů. Vzorkujeme podélně i při návratu z ostrova.
      const roads = [
        [1145,-677,1141.1,-721.8,1140.6,-725.6,1131.9,-795.7,1129.7,-836.7,1132.9,-871.5,1131.3,-902.8,1134.5,-1004.5,1136.5,-1106.9,1137,-1120.2,1139.5,-1136.3,1145.6,-1167.9],
        [1126.8,-1159,1127.6,-1140.5,1125.7,-1124.2,1124.4,-1101.5,1117,-899.6,1114,-875.2,1113.5,-835.4,1118.1,-798.3,1127,-723.9,1128.2,-702.7,1129,-677.4],
      ].map(p => new Polyline(p));
      const roadChecks = roads.map(path => sampleRoute(path));
      const islandPath = new Polyline([1138.9,-781.5,1136.2,-809.2,1134.9,-837.2,1135.9,-849,1146,-848.8]);
      const island = sampleRoute(islandPath);
      for (const result of [...roadChecks, island]) assert(!result.wet && result.step <= .12 && result.onBridge > 20, `Vozovka/pěší nástup: ${JSON.stringify(result)}`);
      const lines = g.transitSys.lines.filter(l => l.route.mode === 'tram').map(l => ({
        l, a: l.track.project(1137, -689), b: l.track.project(1135, -1163),
      })).filter(({ a, b }) => a.d < 6 && b.d < 7 && Math.abs(a.s - b.s) < 510);
      const tramChecks = [-1, 1].map(sign => {
        const trip = lines.find(({ a, b }) => Math.sign(b.s - a.s) === sign);
        assert(trip, 'Chybí průjezdný směr GTFS');
        const { l, a, b } = trip;
        const sh = { line: l, mesh: new Object3D(), s: 0, y: 0 };
        let step = 0;
        for (let s = Math.min(a.s, b.s); s <= Math.max(a.s, b.s); s += .2) {
          sh.s = s + TRAM_TYPES.articulated.length / 2;
          const before = sh.y;
          g.tramDriver.place(sh);
          if (before) step = Math.max(step, Math.abs(sh.y - before));
        }
        return { line: l.route.short, ...sampleRoute(l.track, Math.min(a.s, b.s), Math.max(a.s, b.s)), driverStep: step };
      });
      for (const result of tramChecks) assert(!result.wet && result.step < .4 && result.driverStep < .4 && result.onBridge > 1000, `Poloha tramvaje: ${JSON.stringify(result)}`);

      const player = g.player, savedPlayer = player.pos.clone(), yaw = player.heading, walking = g.input.axis;
      try {
        g.input.axis = (neg, pos) => Number(neg === 'KeyS' && pos === 'KeyW');
        player.spawn(...islandPath.sample(0).slice(0, 2));
        let s = 0;
        for (let k = 0; k < 1600 && s < islandPath.length - .5; k++) {
          const [x, z] = islandPath.sample(s + 1);
          player.update(.05, Math.atan2(x - player.pos.x, z - player.pos.z));
          s = islandPath.project(player.pos.x, player.pos.z).s;
        }
        assert(s >= islandPath.length - .5, `Přechod na Štvanici: ${s}/${islandPath.length}`);
      } finally {
        g.input.axis = walking;
        player.spawn(savedPlayer.x, savedPlayer.z, yaw);
      }

      const drive = (kind, fn) => {
        const v = vehicles.vehicles.find(v => v.kind === kind);
        assert(v, `Chybí vozidlo ${kind}`);
        const saved = { pos: v.pos.clone(), heading: v.heading, speed: v.speed, lean: v.lean,
          steer: v.steerAngle, wind: vehicles.wind.clone(), player: g.player.pos.clone(), yaw: g.player.heading };
        const axis = g.input.axis;
        try {
          vehicles.wind.set(0, 0, 0);
          g.input.axis = (neg, pos) => Number(neg === 'KeyS' && pos === 'KeyW');
          return fn(v);
        } finally {
          g.input.axis = axis;
          v.pos.copy(saved.pos); v.heading = saved.heading; v.speed = saved.speed; v.lean = saved.lean;
          v.steerAngle = saved.steer; vehicles.wind.copy(saved.wind); vehicles.place(v);
          g.player.spawn(saved.player.x, saved.player.z, saved.yaw);
        }
      };
      const car = roads.map(path => drive('car', v => {
        const [x, z] = path.sample(0);
        v.pos.set(x, col.groundAt(x, z).y, z); v.speed = 7; v.steerAngle = 0;
        let s = 0;
        for (let k = 0; k < 3000 && s < path.length - 1; k++) {
          const [tx, tz] = path.sample(s + 2.5);
          v.heading = Math.atan2(tx - v.pos.x, tz - v.pos.z);
          v.speed = Math.min(v.speed, 9);
          vehicles.drive(v, .05);
          s = path.project(v.pos.x, v.pos.z).s;
        }
        assert(s >= path.length - 1, `Auto nedojelo z nájezdu: ${s}/${path.length}, ${v.pos.x}, ${v.pos.z}`);
        return s;
      }));
      const waterChecks = [-750, -1047].map(z => drive('boat', v => {
        const x = 1104, level = g.terrain.waterLevelAt(x, z);
        assert(g.terrain.isWater(x, z), 'Člun musí začínat ve vodě');
        v.pos.set(x, level, z);
        v.heading = Math.PI / 2; v.speed = 8; v.steerAngle = 0;
        for (let k = 0; k < 450 && v.pos.x < 1151; k++) vehicles.drive(v, .05);
        assert(v.pos.x >= 1151, `Volný průjezd pod mostem u z=${z}, x=${v.pos.x}`);
        return { z, start: x, end: v.pos.x };
      }));
      return { roads: roadChecks, car, tram: tramChecks, water: waterChecks, island };
    });
    console.log('Průjezdnost', JSON.stringify(trips));
  }

  const result = { shape, counts };
  writeFileSync(`${out}/${prefix}.json`, JSON.stringify(result, null, 2));
  console.log(prefix, JSON.stringify({ deck: shape.deck, piers: shape.walls.length, counts }));
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
