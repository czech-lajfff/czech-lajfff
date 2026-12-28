// Proti dočasnému serveru z tests/offline/vojtesska-lod.mjs --port=…
// Postup a meze pokusu: docs/IPR-VOJTESSKA-LOD.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';

const url = gameUrl();
url.searchParams.set('quality', 'medium');
const after = !process.argv.includes('--pred');
const forced = url.searchParams.get('multidraw') === '0';
const out = process.argv.find(s => s.startsWith('--out='))?.slice(6)
  ?? 'test-results/vojtesska-lod/' + engine + (forced ? '-0' : '') + (after ? '/B' : '/A');
mkdirSync(out, { recursive: true });
const north = '-1,1', south = '-1,2', start = [-453,1023];

// Z dávky LOD1 jen rozsah dané geometrie, indexy relativní; v LOD0
// bez proměnného konce indexů detailů. Přenést jen okolí paprsku.
async function snapshot(page) {
  const shape = await page.evaluate(async keys => {
    const b = window.game.buildings;
    const hash = async array => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', array)),
      n => n.toString(16).padStart(2, '0')).join('');
    async function inspect(chunks) {
      const hashes = [], local = [];
      const ridges = [[-465.2,40.4,995.5], [-468.6,36.8,1000], [-467.6,33.7,1014.3], [-464.54,37.6,1048.14]];
      const present = ridges.map(() => false);
      for (const [pos,idx] of chunks) {
        hashes.push([await hash(pos), await hash(idx)]);
        for (const [k,[x,y,z]] of ridges.entries()) {
          present[k] ||= idx.some(i => Math.hypot(pos[i*3]-x,pos[i*3+1]-y,pos[i*3+2]-z) < .02);
        }
        for (let i = 0; i < idx.length; i += 3) {
          const a = 3*idx[i], b = 3*idx[i+1], c = 3*idx[i+2];
          if (Math.min(pos[a],pos[b],pos[c]) > -467 || Math.max(pos[a],pos[b],pos[c]) < -467 ||
              Math.min(pos[a+2],pos[b+2],pos[c+2]) > 1000.1 || Math.max(pos[a+2],pos[b+2],pos[c+2]) < 999.9) continue;
          local.push([a,b,c].map(k => [pos[k],pos[k+1],pos[k+2]]));
        }
      }
      return { hashes, present, local };
    }
    const result = {};
    for (const key of keys) {
      const t = b.tiles.get(key);
      const near = await inspect(t.meshes.map(({ geometry: g }) => {
        const end = t.details.find(d => d.geo === g)?.start ?? g.index.count;
        return [g.attributes.position.array, g.index.array.subarray(0,end)];
      }));
      const lod = b.lod[0], id = b.lodTiles.find(l => l.key === key).ids[0];
      const r = lod.getGeometryRangeAt(lod.getGeometryIdAt(id));
      const p = window.iprLodSlice(lod.geometry.attributes.position, r.vertexStart, r.vertexCount);
      const idx = lod.geometry.index.array.subarray(r.indexStart, r.indexStart+r.indexCount);
      result[key] = [near, await inspect([[p, Uint32Array.from(idx, i => i-r.vertexStart)]])];
    }
    return result;
  }, [north,south]);
  for (const levels of Object.values(shape)) for (const level of levels) {
    const { local } = level;
    delete level.local;
    if (!level.present[0]) continue;
    const edges = [[],[]];
    for (const tri of local) {
      const on = tri.filter(p => p[2] === 1000);
      if (on.length !== 2) continue;
      const [[x,y],[u,v]] = on;
      if ((x+467)*(u+467) >= 0) continue;
      const side = Number(tri.some(p => p[2] > 1000));
      edges[side].push(y+(v-y)*(-467-x)/(u-x));
    }
    assert.deepEqual(edges.map(e => e.length), [1,1]);
    level.seam = edges.map(e => e[0]);
    const tris = local.map(t => t.map(p => new Vector3(...p)));
    level.hits = [-.05,0,.05].map(dy => {
      const ray = new Ray(new Vector3(-467,36.4978282+dy,999.9), new Vector3(0,-2,1).normalize());
      return tris.filter(tri => {
        const p = ray.intersectTriangle(...tri,true,new Vector3());
        return p && p.z <= 1000.1;
      }).length;
    });
  }
  return shape;
}

async function views(page) {
  const result = {};
  await page.evaluate(key => {
    const g = window.game, b = g.buildings, distance = b.tileDist.bind(b);
    b.tileDist = (x,z,p) => x + ',' + z === key && window.far ? b.doorEnd+30 : distance(x,z,p);
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  }, south);
  for (const [name, hour, eye, target] of [
    ['rez', 13, [-467,37.4978282,999.4], [-467,36.2978282,1000]],
    ['hranice', 13, [-470,55,985], [-469,35,1002]],
    ['ulice', 13, [-446,null,1017], [-465,25,1024]],
    ['stit240', 23, [-467,35,1026], [-468,34,1014]],
    ['stit242', 23, [-466,35,1018], [-465,33,1031]],
  ]) for (const far of [0,1]) {
    const label = name + '-' + far;
    result[label] = await page.evaluate(async ({ key, hour, eye: [x,y,z], target, far }) => {
      const g = window.game, b = g.buildings;
      window.far = far;
      g.time.seconds = hour*3600;
      g.rig.update = () => {
        g.camera.position.set(x, y ?? g.terrain.heightAt(x,z)+1.65, z);
        g.camera.lookAt(...target);
      };
      g.rig.update();
      b.updateLod(g.camera.position,1800,b.doorEnd);
      await g.waitSim(.35);
      const id = b.lodTiles.find(l => l.key === key).ids[0];
      if (b.tiles.get(key).meshes.some(m => m.visible === !!far) || b.lod[0].getVisibleAt(id) !== !!far)
        throw Error('Neodpovídá LOD');
      return { camera: g.camera.matrixWorld.toArray(), projection: g.camera.projectionMatrix.toArray() };
    }, { key: south, hour, eye, target, far });
    await page.screenshot({ path: out + '/' + label + '.png' });
  }
  await page.evaluate(() => {
    const g = window.game;
    delete g.buildings.tileDist;
    delete g.rig.update;
    g.rig.snap();
  });
  return result;
}

const browser = await launchBrowser({ longRun: true });
console.log(describe(browser), after ? 'B' : 'A', forced ? 'náhrada' : 'auto');
const results = {};
async function check(mode) {
  const full = mode === 'spojeno', retry = mode.endsWith('503');
  const active = full || retry;
  const small = { width: 480, height: 270 };
  const page = await browser.newPage({ viewport: full ? { width: 1280, height: 720 } : small, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [], expected = new Set(), requests = [0,0];
  const until = (fn,arg) => page.waitForFunction(fn,arg,{ timeout: 55_000*T });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !expected.has(m.location().url)) errors.push(m.text());
  });
  await page.route(/\/ipr-3d\/t_-1_[12]\.bin$/, async route => {
    const path = route.request().url(), tz = Number(path.at(-5));
    const count = ++requests[tz-1];
    if (full || (mode !== 'oba' && Number(mode[0]) !== tz) || count > 1) return route.continue();
    if (mode.endsWith('hash')) {
      const response = await route.fetch(), body = await response.body();
      body[body.length-1] ^= 1;
      return route.fulfill({ response, body });
    }
    expected.add(path);
    return route.fulfill({ status: retry ? 503 : 404 });
  });
  await page.addInitScript(({ retry,start }) => {
    const send = Worker.prototype.postMessage;
    window.starts = 0;
    Worker.prototype.postMessage = function (message,...args) {
      if (message.t === 'init' && message.dataUrl) {
        window.starts++;
        window.worldWorker = this;
        if (retry) send.call(this,{ t: 'iprProbe',action: 'hold' });
      }
      return send.call(this,message,...args);
    };
    Object.defineProperty(window,'game',{ configurable: true, set(g) {
      Object.defineProperty(window,'game',{ value: g, configurable: true, writable: true });
      const preload = g.preload.bind(g), begin = g.start.bind(g);
      g.preload = (_x,_z,progress) => preload(...start,progress);
      g.start = save => {
        begin(save);
        g.player.spawn(...start,0);
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
      };
    } });
  }, { retry,start });
  await fixClock(page,[2026,6,15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000*T });
  const ready = () => until(([x,z]) => {
    const g = window.game;
    return g.started && g.world.measurementStatus(x,z,600).ready && !g.terrain.uploading;
  },start);
  await ready();
  await clearWeather(page);
  const fallback = await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026,6,15);
    g.time.seconds = 13*3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    return g.multiDrawFallback.active;
  });
  if (forced || engine === 'firefox') assert.equal(fallback,true);
  if (retry) {
    assert.deepEqual(await snapshot(page),results.oba.shape);
    await page.evaluate(() => window.worldWorker.postMessage({ t: 'iprProbe',action: 'release' }));
    await until(key => window.game.buildings.tiles.get(key).meshes.some(m => {
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i)+465.2,p.getY(i)-40.4,p.getZ(i)-995.5) < .02) return true;
      return false;
    }),south);
  }
  const shape = await snapshot(page);
  for (const [i,level] of shape[south].entries()) {
    assert.deepEqual(level.present, Array(4).fill(active));
    assert.deepEqual(shape[north][i].present, Array(4).fill(false));
    if (active) {
      console.log(mode,i,level.seam,level.hits);
      const gap = !after && i === 1;
      assert.ok(Math.abs(level.seam[0]-36.26841834) < .000001);
      assert.ok(Math.abs(level.seam[1]-(gap ? 36.32723807 : 36.26841834)) < .000001);
      assert.deepEqual(level.hits,[1,gap ? 0 : 1,1]);
      assert.notDeepEqual(level.hashes,results.oba.shape[south][i].hashes);
    }
  }
  if (mode !== 'oba') assert.deepEqual(shape[north],results.oba.shape[north]);
  if (!full && mode !== 'oba') assert.deepEqual(shape,results[retry ? 'spojeno' : 'oba'].shape);
  const cameras = full ? await views(page) : undefined;
  const walls = await page.evaluate(key => {
    const g = window.game, b = g.buildings, { rect } = g.world.tiles.get(key);
    b.updateLod(g.camera.position.clone().set(rect.minX-b.doorEnd+14,32,(rect.minZ+rect.maxZ)/2),1800,b.doorEnd);
    const d = b.activeDoors.find(l => l.key === key);
    if (!d || d.steps <= 0 || d.steps >= 16 || !b.tiles.get(key).meshes.some(m => m.visible) || !b.lod[0].getVisibleAt(d.id))
      throw Error('Chybí prolnutí');
    return [997,1006,1023,1040].map(z => g.collision.rayDistance(-451,z,-470,z,11));
  },south);
  assert.ok(walls.every(d => d > 0 && d < 19));
  if (mode !== 'oba') assert.deepEqual(walls,results.oba.walls);
  if (full) await page.setViewportSize(small);
  const spawn = p => page.evaluate(([x,z]) => {
    const g = window.game;
    g.player.spawn(x,z,0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  },p);
  await spawn([2600,700]);
  await until(keys => keys.every(k => !window.game.world.tiles.has(k) && !window.game.buildings.tiles.has(k)),[north,south]);
  await spawn(start);
  await ready();
  assert.deepEqual(await snapshot(page),shape);
  assert.equal(await page.evaluate(() => window.starts),1);
  assert.deepEqual(requests, full ? [1,1] : retry ? (mode[0] === '1' ? [2,2] : [1,2]) : (mode[0] === '1' ? [1,1] : [0,1]));
  assert.deepEqual(errors,[]);
  results[mode] = { fallback, requests, shape, cameras, walls };
  writeFileSync(out + '/' + mode + '.json',JSON.stringify(results[mode],null,2));
  console.log('✓',mode,requests,'náhrada',fallback);
  await page.close();
}

try {
  await check('oba');
  await check('spojeno');
  if (!process.argv.includes('--kratce')) {
    for (const tz of [1,2]) for (const fault of ['404','hash','503']) await check(tz+'-'+fault);
  }
} finally {
  await browser.close();
}
