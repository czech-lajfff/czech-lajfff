// Výhradně proti zkušební kopii #639, viz docs/IPR-STEFANIK-POVRCHY.md.
// A reprodukuje překrytí, --integrace kontroluje skutečný povrch B.
// --prisne navíc nepovolí ani průnik kresleného terénu (úkol 479).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const trial = process.argv.includes('--integrace');
const out = 'test-results/stefanik-road-surface/' + engine + (trial ? '-B' : '-A');
mkdirSync(out, { recursive: true });

async function measure(trial) {
  const { stefanikAxis: axis, stefanikProfile } = await import('/src/world/stefanikProfile.ts');
  const { stefanikDeck } = await import('/src/world/stefanikDeck.ts');
  const { stefanikSurfaceFaces } = await import('/src/world/stefanikRoadSurface.ts');
  const { bounds, intersects, cross, partition } = await import('/src/roads/platformProfile.ts');
  const { terrainSurface, KIND } = await import('/src/roads/roadGeometry.ts');
  const { Color } = await import('/node_modules/three/build/three.core.js');
  const { terrain, bridges, roads, scene } = window.game;
  const deck = stefanikDeck(stefanikProfile(terrain));
  const top = stefanikSurfaceFaces(deck);
  const surface = scene.getObjectByName('stefanik-surface');
  const vertices = surface?.geometry.attributes.position.array;
  if (!!vertices !== trial) throw Error('Nesouhlasí varianta serveru.');
  const point = (p, j) => [p[j], p[j + 2], p[j + 1]];
  const faces = [], stats = {};
  const register = (name, delta, at) => {
    const row = stats[name] ??= { n: 0, min: Infinity, max: -Infinity, below: 0 };
    row.n++;
    if (delta < row.min && at) row.at = at;
    row.min = Math.min(row.min, delta);
    row.max = Math.max(row.max, delta);
    if (delta <= 0) row.below++;
  };
  if (trial && vertices.length !== top.position.length) throw Error('Neúplný líc.');
  let area = 0;
  for (let i = 0; i < top.position.length; i += 9) {
    const p = [0, 3, 6].map(k => point(top.position, i + k));
    faces.push({ p, box: bounds(p), first: i / 3 });
    area -= cross(...p) / 2;
    if (!trial) continue;
    // Shodný půdorys i dělení: extrémy rozdílu rovin jsou ve vrcholech.
    for (let k = i; k < i + 9; k += 3) {
      const [x, z, y] = point(vertices, k);
      if (x !== top.position[k] || z !== top.position[k + 2]) throw Error('Jiný půdorys.');
      const j = deck.index.getX(2 * i / 3 + (k - i) / 3);
      if (deck.attributes.position.getX(j) !== x || deck.attributes.position.getZ(j) !== z) throw Error('Jiný líc #639.');
      register('povrch', y - deck.attributes.position.getY(j));
    }
  }

  // A: všechny vrcholy průniků s trojúhelníky desky, nejen osy pásů.
  function compare(g, i, name) {
    const p = [0, 1, 2].map(j => point(g.attributes.position.array, 3 * g.index.getX(i + j)));
    const box = bounds(p);
    for (const f of faces) {
      if (!intersects(box, f.box)) continue;
      const { inside } = partition(p, f.p, v => v, (a, b, t) => a.map((v, k) => v + t * (b[k] - v)));
      const [a, b, c] = f.p;
      for (const v of inside) {
        const y = a[2] + ((b[2] - a[2]) * cross(a, v, c) + (c[2] - a[2]) * cross(a, b, v)) / cross(a, b, c);
        register(name, v[2] - (y - 0.04), v.slice(0, 2));
      }
    }
  }
  const batch = bridges.batch.mesh;
  for (const lod of ['fullId', 'farId']) for (const cell of bridges.cells) {
    if (cell[lod] < 0) continue;
    const { indexStart, indexCount } = batch.getGeometryRangeAt(cell[lod]);
    const g = batch.geometry, { position, color } = g.attributes;
    for (let i = indexStart; i < indexStart + indexCount; i += 3) {
      const j = g.index.getX(i);
      if (Math.abs(position.getX(j) - 406) > 125 || Math.abs(position.getZ(j) + 753) > 200) continue;
      const rgb = new Color().fromBufferAttribute(color, j).getHex();
      if (rgb === 0x48484a || rgb === 0x77767a) compare(g, i, lod + (rgb === 0x48484a ? '-asfalt' : '-kolej'));
    }
  }
  for (const { geometry: g } of roads.meshes.tiles.get('0,-2')) {
    for (let i = 0; i < g.index.count; i += 3) {
      const k = g.attributes.aRoad.getW(g.index.getX(i)) >> 8;
      if ([KIND.zebra, KIND.tram, KIND.stopline, KIND.arrow].includes(k)) compare(g, i, 'worker-' + k);
    }
  }

  if (trial) {
    // Tentýž obraz, jaký používá GPU, včetně spojů polí atlasu.
    const texture = surface.material.map.image;
    const { width, height } = texture;
    const bytes = texture.getContext('2d').getImageData(0, 0, width, height).data;
    const uv = surface.geometry.attributes.uv;
    function inspect(x, z, name) {
      const v = [x, z];
      for (const { p: [a, b, c], box, first: j } of faces) {
        if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1) continue;
        const d = cross(a, b, c), u = cross(a, v, c) / d, w = cross(a, b, v) / d;
        if (Math.min(u, w, 1-u-w) < -1e-8) continue;
        const lerp = (a, b, c) => a + u * (b - a) + w * (c - a);
        const col = Math.floor(width * lerp(uv.getX(j), uv.getX(j+1), uv.getX(j+2)));
        const row = Math.floor(height * (1 - lerp(uv.getY(j), uv.getY(j+1), uv.getY(j+2))));
        const pixel = 4 * (row * width + col);
        register(name + '-alfa', bytes[pixel + 3]);
        if (name === 'kolej') register('hlava', bytes[pixel]);
        if (name === 'značení' || name === 'zebra') register(name + '-bílá', bytes[pixel]);
        register(name + '-terén', lerp(a[2], b[2], c[2]) - terrainSurface(terrain.data, x, z), [x, z]);
        return;
      }
    }
    for (let s = -23.9; s < 262; s += 0.25) {
      for (let i = -36; i <= 36; i++) inspect(...axis.point(s, i / 4), 'vozovka');
    }
    for (const line of surface.userData.paint.rails) for (let i = 1; i < line.length; i++) {
      const [x, z] = line[i-1], dx = line[i][0] - x, dz = line[i][1] - z;
      const n = Math.ceil(Math.hypot(dx, dz) * 20);
      for (let j = 0; j <= n; j++) inspect(x + dx*j/n, z + dz*j/n, 'kolej');
    }
    for (const [a, b, c] of surface.userData.paint.paint) {
      inspect((a[0]+b[0]+c[0])/3, (a[1]+b[1]+c[1])/3, 'značení');
    }
    for (const [a, b] of surface.userData.paint.zebras) {
      const t = 0.25 / Math.hypot(b[0]-a[0], b[1]-a[1]);
      inspect(a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t, 'zebra');
    }
    for (let i = -1800; i <= 1800; i++) {
      const u = i / 20;
      for (const r of [262, 284]) for (const e of [-0.01, 0.01]) inspect(...axis.point(r + 0.14*u + e, u), 'řez' + r);
    }
  }
  return { area, stats, fallback: window.game.multiDrawFallback.active };
}

// Izolovaný hloubkový průchod na GPU. Barvu zapisuje jen kryt s mapou
// a parametry hloubky ze hry. Porovnat se stejnou kamerou bez desky,
// pak přidat zvlášť trojúhelníky nejbližšího terénu (nikoli bilineární DMR).
async function visibility() {
  const T = await import('/node_modules/three/build/three.module.js');
  const { stefanikProfile } = await import('/src/world/stefanikProfile.ts');
  const { stefanikDeck } = await import('/src/world/stefanikDeck.ts');
  const { terrainSurface } = await import('/src/roads/roadGeometry.ts');
  const { renderer, terrain, scene } = window.game;
  const mesh = scene.getObjectByName('stefanik-surface');
  const { map, alphaTest, polygonOffset, polygonOffsetFactor, polygonOffsetUnits } = mesh.material;
  const material = new T.MeshBasicMaterial({ map, alphaTest, polygonOffset, polygonOffsetFactor, polygonOffsetUnits });
  const layer = new T.Mesh(mesh.geometry, material);
  layer.renderOrder = 1;
  const depth = new T.MeshBasicMaterial({ colorWrite: false });
  const deck = new T.Mesh(stefanikDeck(stefanikProfile(terrain)), depth);
  const pts = [];
  const add = (x, z) => pts.push(x, terrainSurface(terrain.data, x, z), z);
  for (let x = 270; x < 510; x += 10) for (let z = -940; z < -540; z += 10) {
    add(x,z); add(x,z+10); add(x+10,z+10);
    add(x,z); add(x+10,z+10); add(x+10,z);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
  const ground = new T.Mesh(geo, depth);
  const test = new T.Scene();
  test.background = new T.Color(0);
  test.add(ground, deck, layer);
  const target = new T.WebGLRenderTarget(960, 540);
  const cam = new T.PerspectiveCamera(62, 16/9, 0.3, 5000);
  const old = renderer.getRenderTarget();
  function mask(slab, land) {
    deck.visible = slab;
    ground.visible = land;
    renderer.render(test, cam);
    const pixels = new Uint8Array(960 * 540 * 4);
    renderer.readRenderTargetPixels(target, 0, 0, 960, 540, pixels);
    return pixels;
  }
  try {
    renderer.setRenderTarget(target);
    const rows = [];
    for (const [x, y, z, tx, ty, tz] of [
      [430, 25, -628, 430, 7, -600], [386, 40, -850, 386, 13, -882],
      [406, 13, -750, 390, 10, -855], [386, 320, -750, 406, 10, -750],
    ]) {
      let total = 0, hidden = 0, terrainLoss = 0;
      for (const shift of [-0.08, 0, 0.08]) {
        cam.position.set(x + shift, y, z);
        cam.lookAt(tx, ty, tz);
        const a = mask(false, false), b = mask(true, false), c = mask(true, true);
        for (let i = 0; i < a.length; i += 4) if (a[i]) {
          total++;
          if (!b[i]) hidden++;
          else if (!c[i]) terrainLoss++;
        }
      }
      rows.push({ total, hidden, terrainLoss });
    }
    return rows;
  } finally {
    renderer.setRenderTarget(old);
    target.dispose();
    geo.dispose();
    deck.geometry.dispose();
    depth.dispose();
    material.dispose();
  }
}

// A/B stejná oka, bez vazby na kolizní výšku hráče.
const views = [
  ['jih', 432, 9.3, -604, 400, -795, 0.03],
  ['sever', 384, 16.3, -901, 409, -750, 0.15],
  ['reka', 311, 4.5, -753, 416, -742, 0.02],
  ['podjezd', 357, 6.6, -863, 425, -874, 0.01],
  ['vyhybka', 386, 27, -845, 386, -898, 0.53],
  ['najezd', 430, 20, -630, 430, -590, 0.62],
];

async function run(browser, outage) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  let failed = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(outage && /404/.test(m.text()) && m.location().url.includes('/ipr-3d/'))) errors.push(m.text());
  });
  if (outage) await page.route('**/ipr-3d/**', route => {
    failed++;
    return route.fulfill({ status: 404 });
  });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game?.started);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(406, -753);
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await page.waitForFunction(() => !window.game.world.missingAround(406, -753).missing &&
    window.game.roads.meshes.tiles.has('0,-2'), null, { timeout: 120000 });
  const result = await page.evaluate(measure, trial);
  if (trial) result.gpu = await page.evaluate(visibility);
  console.log(JSON.stringify({ outage, failed, ...result }));
  if (!outage && !process.argv.includes('--prisne')) for (const view of views) {
    await page.evaluate(async ([, x, y, z, tx, tz, pitch]) => {
      const g = window.game;
      g.player.spawn(x, z);
      g.player.avatar.root.visible = false;
      g.rig.update = () => {
        g.camera.position.set(x, y, z);
        g.camera.lookAt(tx, y - Math.tan(pitch) * Math.hypot(tx-x, tz-z), tz);
      };
      await g.waitSim(0.7);
    }, view);
    await page.screenshot({ path: out + '/' + view[0] + '.png' });
  }
  await page.close();
  assert.deepEqual(errors, []);
  if (outage) assert.ok(failed > 0);
  return result;
}

const browser = await launchBrowser({ longRun: true });
console.log(describe(browser));
try {
  const live = await run(browser, false);
  assert.deepEqual(await run(browser, true), live);
  assert.ok(Math.abs(live.area - 10861) < 0.1);
  const s = live.stats;
  if (!trial) {
    for (const name of ['fullId-asfalt', 'farId-asfalt', 'fullId-kolej', 'worker-5', 'worker-6', 'worker-9'])
      assert.ok(s[name].below > 0, name);
  } else {
    for (const row of live.gpu) assert.ok(row.total > 10000 && row.hidden === 0, JSON.stringify(row));
    assert.equal(s.povrch.n, 2098 * 3);
    assert.ok(s.povrch.min > 0.03999 && s.povrch.max < 0.04001);
    assert.ok(!s['fullId-asfalt'] && !s['fullId-kolej'] && !s['farId-asfalt']);
    for (const [k, row] of Object.entries(s)) if (k.startsWith('worker-')) assert.ok(row.min > 0, k);
    assert.ok(s['zebra-bílá'].min > 180 && s['značení-bílá'].max > 200);
    assert.ok(s.hlava.n > 30000 && s.hlava.min > 75);
    assert.ok(s['vozovka-alfa'].n > 83000 && s['vozovka-alfa'].min >= 128);
    assert.ok(s['značení-alfa'].n >= 38 && s['zebra-alfa'].n >= 7);
    for (const name of ['kolej', 'značení', 'zebra']) assert.ok(s[name + '-alfa'].min >= 128);
    for (const name of ['řez262', 'řez284']) assert.ok(s[name + '-terén'].n > 2000);
    if (process.argv.includes('--prisne')) {
      const lost = Object.entries(s).filter(([k, row]) => k.endsWith('-terén') && row.min <= 0);
      assert.deepEqual(lost, [], 'Průnik kresleného terénu: ' + JSON.stringify(lost));
      for (const row of live.gpu) assert.equal(row.terrainLoss, 0);
    }
  }
} finally {
  await browser.close();
}
