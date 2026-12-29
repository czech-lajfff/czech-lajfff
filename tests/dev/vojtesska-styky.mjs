// Nezapisuje do hry ani katalogu. Varianty v samostatných kopiích viz docs/IPR-VOJTESSKA-STYKY.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const opt = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const variant = opt('varianta') ?? 'A', fault = opt('chyba');
const out = opt('out') ?? 'test-results/vojtesska-styky/' + engine;
const name = fault ? variant + '-' + fault : variant;
assert.ok(['A', 'B', 'C', 'D'].includes(variant));
assert.ok(!fault || (variant === 'D' && /^(1|2)-(404|hash|503)$/.test(fault)));
mkdirSync(out, { recursive: true });
const baseline = variant === 'A' ? null : JSON.parse(readFileSync(out + '/A.json'));
const retry = fault?.endsWith('503');
const active = fault && !retry ? 'A' : variant;
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const key = '-1,2', north = '-1,1', start = [-453, 1023];
const views = [
  ['ulice', [-446, null, 1017], [-465, 25, 1024]],
  ['sever', [-474, 43, 982], [-466, 30, 1024]],
  ['jih', [-465, 42, 1056], [-467, 30, 1024]],
  ['dvur', [-503, 51, 1037], [-466, 27, 1023]],
  ['hranice', [-470, 55, 985], [-469, 35, 1002]],
  ['stit240', [-467, 35, 1026], [-468, 34, 1014]],
  ['stit242', [-466, 35, 1018], [-465, 33, 1031]],
];

// Kontrola nahrané geometrie, nikoli jen provozu na síti. Konec indexu LOD0
// za římsami mění výběr detailů podle kamery, pro porovnání bereme stálou část.
async function snapshot(page) {
  return page.evaluate(async ({ key, north }) => {
    const b = window.game.buildings;
    const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      n => n.toString(16).padStart(2, '0')).join('');
    const ridges = [[-467.6, 33.7, 1014.3], [-464.54, 37.6, 1048.14], [-465.2, 40.4, 995.5], [-468.6, 36.8, 1000]];
    const inspect = async chunks => ({
      ...(chunks.some(([p, idx]) => idx.some(i => p[i*3] === Math.fround(-465.2) && p[i*3+1] === Math.fround(40.4))) && { seam: seam(chunks) }),
      hashes: await Promise.all(chunks.map(async ([p, idx]) => [await hash(p), await hash(idx)])),
      ridges: ridges.map(([x, y, z]) => chunks.some(([p, idx]) => idx.some(i =>
        Math.hypot(p[i*3]-x, p[i*3+1]-y, p[i*3+2]-z) < .02))),
    });
    // Kóty obou břehů řezu ze skutečně indexovaných hran, nikoli z JSON.
    function seam(chunks) {
      const ys = [[], []];
      for (const [p, index] of chunks) for (let i = 0; i < index.length; i += 3) {
        const tri = [0, 1, 2].map(j => 3*index[i+j]);
        const edge = tri.filter(j => p[j+2] === 1000);
        if (edge.length !== 2) continue;
        const [a, b] = edge;
        if ((p[a]+467)*(p[b]+467) >= 0) continue;
        const c = tri.find(j => p[j+2] !== 1000);
        const t = (-467-p[a])/(p[b]-p[a]);
        ys[Number(p[c+2] > 1000)].push(p[a+1]+t*(p[b+1]-p[a+1]));
      }
      return ys.map(y => Math.max(...y) + window.game.terrain.waterLevelAsl);
    }
    const tile = async k => {
      const t = b.tiles.get(k);
      const near = await inspect(t.meshes.map(({ geometry: g }) => {
        const end = t.details.find(d => d.geo === g)?.start ?? g.index.count;
        return [g.attributes.position.array, g.index.array.subarray(0, end)];
      }));
      const lod = b.lod[0], id = b.lodTiles.find(l => l.key === k).ids[0];
      const r = lod.getGeometryRangeAt(lod.getGeometryIdAt(id));
      const p = window.iprLodSlice(lod.geometry.attributes.position, r.vertexStart, r.vertexCount);
      const idx = lod.geometry.index.array.subarray(r.indexStart, r.indexStart+r.indexCount);
      return { near, far: await inspect([[p, Uint32Array.from(idx, i => i-r.vertexStart)]]) };
    };
    return { south: await tile(key), north: await tile(north) };
  }, { key, north });
}

async function shoot(page) {
  const counts = {};
  await page.evaluate(() => {
    const g = window.game, b = g.buildings;
    const distance = b.tileDist.bind(b);
    b.tileDist = (x, z, p) => x === -1 && z === 2 && window.forceFar ? b.doorEnd + 30 : distance(x, z, p);
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  for (const hour of [13, 23]) for (const far of [false, true]) {
    for (const [view, eye, look] of views) {
      if (hour === 23 && !view.startsWith('stit')) continue;
      const label = view + '-' + hour + '-' + Number(far);
      await page.evaluate(([hour, far, [x, y, z], look]) => {
        const g = window.game;
        g.time.seconds = hour * 3600;
        window.forceFar = far;
        g.rig.update = () => {
          g.camera.position.set(x, y ?? g.terrain.heightAt(x, z) + 1.65, z);
          g.camera.lookAt(...look);
        };
        g.rig.update();
        g.buildings.updateLod(g.camera.position, 1800, g.buildings.doorEnd);
      }, [hour, far, eye, look]);
      await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
      counts[label] = await page.evaluate(([key, far]) => {
        const g = window.game, r = g.renderer, b = g.buildings, lod = b.lod[0];
        const id = b.lodTiles.find(l => l.key === key).ids[0];
        const meshes = b.tiles.get(key).meshes;
        if (meshes.some(m => m.visible === far) || lod.getVisibleAt(id) !== far) throw Error('Neodpovídá LOD');
        const render = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
        const shadows = r.shadowMap.autoUpdate;
        try {
          r.shadowMap.autoUpdate = false;
          const all = render();
          meshes.forEach(m => { m.visible = false; });
          lod.setVisibleAt(id, false);
          const rest = render();
          return { all, tile: all.map((v, i) => v - rest[i]) };
        } finally {
          meshes.forEach(m => { m.visible = !far; });
          lod.setVisibleAt(id, far);
          r.shadowMap.autoUpdate = shadows;
          render();
        }
      }, [key, far]);
      await page.screenshot({ path: out + '/' + name + '-' + label + '.jpg', quality: 90 });
    }
  }
  await page.evaluate(() => {
    const g = window.game;
    delete g.buildings.tileDist;
    delete g.rig.update;
    g.player.avatar.root.visible = true;
    g.rig.snap();
    g.time.seconds = 13 * 3600;
  });
  return counts;
}

const browser = await launchBrowser({ longRun: true });
console.log(describe(browser), name);
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [], expected = new Set(), requests = [0, 0];
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 55_000*T });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !expected.has(m.location().url)) errors.push(m.text());
  });
  // Viz ipr-cache.mjs. Při zkoušce obnovy sonda pouze pozdrží časovač dalšího pokusu.
  await page.addInitScript(({ retry, start }) => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      if (message.t === 'init') {
        window.worldWorker = this;
        if (retry) send.call(this, { t: 'iprProbe', action: 'hold' });
      }
      return send.call(this, message, ...args);
    };
    Object.defineProperty(window, 'game', { configurable: true, set(g) {
      Object.defineProperty(window, 'game', { value: g, configurable: true, writable: true });
      const preload = g.preload.bind(g), begin = g.start.bind(g);
      g.preload = (_x, _z, progress) => preload(...start, progress);
      g.start = save => {
        begin(save);
        g.player.spawn(...start, 0);
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
      };
    } });
  }, { retry, start });
  await page.route(/\/ipr-3d\/t_-1_[12]\.bin$/, async route => {
    const path = route.request().url(), tz = Number(path.at(-5));
    const count = ++requests[tz-1];
    if (!fault || Number(fault[0]) !== tz || count > 1) return route.continue();
    if (fault.endsWith('hash')) {
      const response = await route.fetch(), body = await response.body();
      body[body.length-1] ^= 1;
      return route.fulfill({ response, body });
    }
    expected.add(path);
    return route.fulfill({ status: retry ? 503 : 404 });
  });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000*T });
  const ready = () => until(([x, z]) => {
    const g = window.game;
    return g.started && g.world.measurementStatus(x, z, 600).ready && !g.terrain.uploading;
  }, start);
  await ready();
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13*3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
  });
  if (retry) {
    assert.deepEqual(await snapshot(page), baseline.shape);
    await page.evaluate(() => window.worldWorker.postMessage({ t: 'iprProbe', action: 'release' }));
    await until(key => window.game.buildings.tiles.get(key).meshes.some(m => {
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i)+465.2, p.getY(i)-40.4, p.getZ(i)-995.5) < .02) return true;
      return false;
    }), key);
  }
  const shape = await snapshot(page);
  console.log('Hřebeny LOD0/1', shape.south.near.ridges, shape.south.far.ridges, requests);
  for (const level of ['near', 'far']) {
    assert.deepEqual(shape.south[level].ridges, [active !== 'A', active === 'C' || active === 'D', active === 'D', active === 'D']);
    if (active === 'D') {
      const [n, s] = shape.south[level].seam;
      console.log('Řez −467/1000 Bpv', level, n, s);
      assert.ok(Math.abs(n - 221.36842) < .001);
      assert.ok(Math.abs(s - 221.36842) < .001);
    }
    if (baseline && active !== 'A') assert.notDeepEqual(shape.south[level].hashes, baseline.shape.south[level].hashes);
  }
  if (baseline) assert.deepEqual(shape.north, baseline.shape.north);
  if (fault && !retry) assert.deepEqual(shape, baseline.shape);
  if (retry) assert.deepEqual(shape, JSON.parse(readFileSync(out + '/D.json')).shape);
  const collision = await page.evaluate(async key => {
    const g = window.game, c = g.collision;
    const { hash01 } = await import('/src/core/util.ts');
    return {
      street: [[-455.5,999],[-453,1023],[-451,1040]].map(([x,z]) => [c.groundAt(x,z), c.freeSpot(x,z,.35,0)]),
      walls: [997, 1006, 1023, 1040].map(z => c.rayDistance(-451, z, -470, z, 11)),
      doors: [4317684396, 5282284258].map(osm => {
        const d = g.places.doors.find(d => d.tile === key && d.seed === 1 + Math.floor(hash01(osm)*1e6));
        return d && { osm, type: d.type, x: d.x, z: d.z, spot: c.freeSpot(d.x, d.z, .35, 2.15) };
      }),
    };
  }, key);
  console.log('Kolize', JSON.stringify(collision));
  assert.ok(collision.street.every(([g, spot]) => !g.water && spot));
  assert.ok(collision.walls.every(d => d > 0 && d < 19));
  if (baseline) assert.deepEqual(collision, baseline.collision);
  const counts = fault ? {} : await shoot(page);
  if (baseline) for (const [view, m] of Object.entries(counts)) {
    assert.equal(m.tile[0], baseline.counts[view].tile[0], view);
    assert.ok(m.tile[1] - baseline.counts[view].tile[1] <= 2000, view);
  }
  const fade = await page.evaluate(key => {
    const g = window.game, b = g.buildings, { rect } = g.world.tiles.get(key);
    b.updateLod(g.camera.position.clone().set(rect.minX - b.doorEnd + 14, 32, (rect.minZ + rect.maxZ)/2), 1800, b.doorEnd);
    const d = b.activeDoors.find(l => l.key === key);
    return d && d.steps > 0 && d.steps < 16 && b.tiles.get(key).meshes.some(m => m.visible) && b.lod[0].getVisibleAt(d.id);
  }, key);
  assert.ok(fade);
  await page.setViewportSize({ width: 800, height: 450 });
  const spawn = p => page.evaluate(([x,z]) => {
    const g = window.game;
    g.player.spawn(x,z,0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, p);
  if (!fault) {
    const path = [[-455.5,999], start, [-451,1040]];
    await spawn(path[0]);
    for (const end of [start, path[2], start, path[0]]) {
      await page.keyboard.down('ShiftLeft');
      await page.keyboard.down('KeyW');
      try {
        await until(([x,z]) => {
          const g = window.game, p = g.player.pos;
          g.rig.yaw = Math.atan2(x-p.x,z-p.z);
          return Math.hypot(x-p.x,z-p.z) < 1 && Math.abs(g.collision.groundAt(p.x,p.z,p.y+.5).y-p.y) < .3;
        }, end);
      } finally {
        await page.keyboard.up('KeyW');
        await page.keyboard.up('ShiftLeft');
      }
    }
    console.log('✓ Pěšky přes hranici tam i zpět');
    for (const d of collision.doors) {
      assert.ok(d?.spot);
      await spawn([d.spot.x,d.spot.z]);
      await until(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'));
      await page.keyboard.press('KeyE');
      await until(type => window.game.interiors.current?.type === type && !window.game.fading, d.type);
      await page.evaluate(() => window.game.interiors.exit());
      await until(d => {
        const g = window.game;
        return g.outdoors && g.canTravel && Math.hypot(g.player.pos.x-d.x, g.player.pos.z-d.z) < 4;
      }, d);
      console.log('✓ Vstup a návrat', d.osm);
    }
  }
  await spawn([2600,700]);
  await until(keys => keys.every(k => !window.game.world.tiles.has(k) && !window.game.buildings.tiles.has(k)), [north, key]);
  await spawn(start);
  await ready();
  assert.deepEqual(await snapshot(page), shape);
  const expectedRequests = { A: [0,0], B: [0,1], C: [0,1], D: [1,1] }[variant];
  if (fault?.startsWith('2-')) expectedRequests[0] = retry ? 1 : 0;
  if (retry) expectedRequests[1] = 2;
  if (fault === '1-503') expectedRequests[0] = 2;
  assert.deepEqual(requests, expectedRequests);
  assert.deepEqual(errors, []);
  writeFileSync(out + '/' + name + '.json', JSON.stringify({ shape, collision, counts, requests }, null, 2));
  console.log('✓ Odchod a návrat', requests);
} finally {
  await browser.close();
}
