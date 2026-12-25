// Doplněk ipr-petrin-strahov.mjs (#642): noc, smíšené LOD a opačné poruchy.
// MAIN_URL = nezměněná hra, GAME_URL = dočasná dvojice; viz docs/IPR-VALBY-REVIZE.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { checkRenderer, describe, engine, launchBrowser, T } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';

const forced = process.argv.includes('--no-multidraw');
const out = `test-results/ipr-valby-revize/${engine}-${forced ? 'nahrada' : 'auto'}`;
const houses = [
  { tx: -4, name: 'petrin', target: [-1626.735, 90.188, 411], normal: [1, -.00922], blind: 40, eave: 90.115, column: 350,
    facade: [-1626.8, 404, -1626.6, 425.7, 89, 7] },
  { tx: -5, name: 'strahov', target: [-2171.65, 109.85, 161.9], normal: [.78405, -.62070], blind: 36, eave: 109.6, column: 500,
    facade: [-2174.5, 158.3, -2168.8, 165.5, 108.85, 3] },
].map(h => ({ ...h, key: h.tx + ',0', file: tileFile(h.tx, 0) }));

async function visit(page, x, z) {
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, [x, z]);
  await waitForBudgetTiles(page);
}

// BatchedMesh může mít jinde začátek rozsahu. Porovnáváme lokální indexy,
// pozice a barvy včetně příznaku slepých výplní, nikoli rezervu.
async function snapshot(page) {
  return page.evaluate(async ({ keys, issued }) => {
    const b = window.game.buildings, batch = b.lod[0], result = {};
    const sha = async a => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', a)),
      n => n.toString(16).padStart(2, '0')).join('');
    async function read(g, range) {
      const { position, color } = g.attributes;
      const { vertexStart: v, vertexCount: n, indexStart: i, indexCount: k } =
        range ?? { vertexStart: 0, vertexCount: position.count, indexStart: 0, indexCount: g.index.count };
      const indices = Uint32Array.from(g.index.array.subarray(i, i + k), x => x - v);
      const slice = attr => attr.array.slice(v * attr.itemSize, (v + n) * attr.itemSize);
      const rgb = slice(color);
      return { positions: await sha(slice(position)), index: await sha(indices), color: await sha(rgb),
        blind: range ? rgb.filter((x, j) => j % 4 === 3 && x === 0).length : 0 };
    }
    for (const key of [...keys, ...issued]) {
      const entry = b.lodTiles.find(l => l.key === key);
      const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(entry.ids[0]));
      const far = await read(batch.geometry, range);
      const near = keys.includes(key) ? await Promise.all(b.tiles.get(key).meshes.map(m => read(m.geometry))) : null;
      result[key] = { near, far };
    }
    return result;
  }, { keys: houses.map(h => h.key), issued: Object.keys(iprRidges) });
}

function mixed(keys) {
  const g = window.game, b = g.buildings, end = b.doorEnd;
  try {
    return [[-2000, 100], [-1900, 100], [-2100, 100], [-2000, 0]].map(([x, threshold]) => {
      b.updateLod(g.camera.position.clone().set(x, 100, 190), 1800, threshold);
      return keys.map(key => {
        const near = b.tiles.get(key).meshes.some(m => m.visible);
        const far = b.lod[0].getVisibleAt(b.lodTiles.find(l => l.key === key).ids[0]);
        if (near === far) throw new Error('Nejednoznačná vrstva ' + key);
        return Number(far);
      });
    });
  } finally {
    b.updateLod(g.camera.position, 1800, end);
  }
}

// Kamera kolmo na pás nad okapem. Po normálním záběru měříme ve stejném
// snímku odezvu na 0/100 % oken. Pozitivní kontrola: jen na chvíli povolit
// okna i na výplni a týmž odečtem prokázat citlivost sondy na chybu #676.
function render({ house, mode, control }) {
  const { key, tx, target: [x, y, z], normal: [nx, nz] } = house;
  const g = window.game, b = g.buildings, r = g.renderer, c = g.camera.clone();
  const batch = b.lod[0], entry = b.lodTiles.find(t => t.key === key);
  const end = b.doorEnd, lit = b.lit.value.x;
  const alpha = batch.geometry.attributes.color, marked = [];
  c.position.set(x + 5 * nx, y, z + 5 * nz);
  c.lookAt(x, y, z);
  c.near = .3;
  c.far = 5000;
  c.updateProjectionMatrix();
  const gl = r.getContext(), canvas = r.domElement;
  const draw = value => {
    b.lit.value.x = value;
    r.render(g.scene, c);
  };
  // Na Petříně je blízké okno vlevo od koruny stromu. Slepý pás
  // měříme vždy uprostřed, u běžné fasády zahrneme i toto okno.
  const left = tx === -4 ? 100 : 400, width = 880 - left;
  const pixels = value => {
    draw(value);
    const rgba = new Uint8Array(width * 320 * 4);
    gl.readPixels(left, 40, width, 320, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return rgba;
  };
  const measure = dark => {
    const light = pixels(1);
    let fill = 0, wall = 0;
    const edge = [];
    for (let i = 0; i < dark.length; i += 4) {
      const row = 319 - Math.floor(i / (width * 4)); // shora, 0 = y 360
      if (light[i] - dark[i] > 45 && light[i + 1] - dark[i + 1] > 35) {
        const col = left + (i / 4) % width;
        if (col >= 400 && row < 4) fill++;
        if (col === house.column && row < 150) edge.push(360 + row);
        if (row >= 70) wall++;
      }
    }
    return { fill, wall, edge: edge.length ? [edge.at(-1), edge[0]] : [] };
  };
  try {
    b.updateLod(c.position, 1800, mode === 'mix' ? b.tileDist(tx, 0, c.position) + 14 : mode === 'lod0' ? end : 0);
    const near = b.tiles.get(key).meshes.some(m => m.visible), far = batch.getVisibleAt(entry.ids[0]);
    const blend = b.activeDoors.find(d => d.key === key)?.steps;
    draw(lit);
    const image = canvas.toDataURL('image/png').split(',')[1];
    const camera = [...c.matrixWorld.elements, ...c.projectionMatrix.elements];
    const dark = pixels(0), actual = measure(dark);
    let positive;
    if (control) {
      for (let i = entry.start; i < entry.start + entry.count; i++) {
        if (alpha.getW(i) !== 0) continue;
        marked.push(i);
        alpha.setW(i, 1);
      }
      alpha.needsUpdate = true;
      const glass = pixels(0);
      positive = { ...measure(glass), darkened: 0 };
      for (let i = (320 - 4) * width * 4; i < dark.length; i += 4) {
        if (left + (i / 4) % width < 400) continue;
        if (dark[i] - glass[i] > 15 && dark[i + 1] - glass[i + 1] > 15) positive.darkened++;
      }
    }
    const eaveRow = 360 + (y - house.eave) * 360 * c.projectionMatrix.elements[5] / 5;
    return { image, camera, near, far, blend, actual, positive, eaveRow, size: [canvas.width, canvas.height] };
  } finally {
    for (const i of marked) alpha.setW(i, 0);
    if (marked.length) alpha.needsUpdate = true;
    b.lit.value.x = lit;
    b.updateLod(g.camera.position, 1800, end);
  }
}

// Po snížení okapu může ve svahu zmizet i řádné okno POD ním.
// Měříme skutečný shader z metru (mimo korunu stromu), ne počet pater
// z obrysu. Výška výřezu je v horním patře v A i B, mimo parter.
function windows(houses) {
  const g = window.game, b = g.buildings, c = g.camera.clone(), r = g.renderer;
  const gl = r.getContext(), lit = b.lit.value.x, end = b.doorEnd;
  const result = {};
  const read = value => {
    b.lit.value.x = value;
    r.render(g.scene, c);
    const rgba = new Uint8Array(300 * 160 * 4);
    gl.readPixels(490, 280, 300, 160, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return rgba;
  };
  c.near = .3;
  c.far = 5000;
  c.updateProjectionMatrix();
  try {
    for (const { name, key, normal: [nx, nz], facade: [ax, az, bx, bz, y, count] } of houses) {
      result[name] = Array.from({ length: count }, (_, i) => {
        const t = (i + .5) / count, x = ax + t * (bx - ax), z = az + t * (bz - az);
        c.position.set(x + nx, y, z + nz);
        c.lookAt(x, y, z);
        b.updateLod(c.position, 1800, end);
        if (!b.tiles.get(key).meshes.some(m => m.visible)) throw new Error('Chybí průčelí ' + key);
        const dark = read(0), light = read(1);
        let pixels = 0;
        for (let j = 0; j < light.length; j += 4) {
          if (light[j] - dark[j] > 45 && light[j + 1] - dark[j + 1] > 35) pixels++;
        }
        return pixels;
      });
    }
  } finally {
    b.lit.value.x = lit;
    b.updateLod(g.camera.position, 1800, end);
  }
  return result;
}

async function scene(page, side) {
  const views = {};
  for (const [light, hour] of [['den', 13], ['noc', 22]]) {
    await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
    await page.waitForFunction(night => night ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, light === 'noc');
    for (const house of houses) for (const mode of ['lod0', 'lod1', 'mix']) {
      const label = [light, house.name, mode].join('-');
      const control = light === 'noc' && side === 'B' && mode === 'lod1';
      const { image, ...v } = await page.evaluate(render, { house, mode, control });
      writeFileSync(`${out}/${side}-${label}.png`, Buffer.from(image, 'base64'));
      views[label] = v;
      console.log(side, label, v.actual, v.positive ?? '');
      assert.deepEqual(v.size, [1280, 720]);
      assert.deepEqual([v.near, v.far], [mode !== 'lod1', mode !== 'lod0']);
      if (mode === 'mix') assert.equal(v.blend, 8);
      if (light === 'den') assert.deepEqual(v.actual, { fill: 0, wall: 0, edge: [] });
      if (side === 'B') assert.equal(v.actual.fill, 0, label);
      if (side === 'B' && light === 'noc') assert.ok(v.actual.wall > 1500, 'Chybí okna pod okapem ' + label);
      if (control) {
        // Přibližná projekce okapu z kolmého odstupu 5 m, tolerance jednoho pixelu.
        if (v.actual.edge.length) assert.ok(v.actual.edge[0] >= v.eaveRow - 1, label);
        assert.ok(v.positive.fill > 100, 'Necitlivá sonda ' + label);
        assert.ok(v.positive.darkened > 100, 'Chybí kontrolní tmavá skla ' + label);
        assert.equal(v.positive.wall, v.actual.wall);
      }
    }
  }
  return views;
}

async function run(browser, side, broken) {
  const url = new URL(side === 'A' ? process.env.MAIN_URL : process.env.GAME_URL);
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('title', '0');
  if (forced) url.searchParams.set('multidraw', '0');
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(side === '404' && m.location().url.endsWith('/ipr-3d/' + broken.file) && /404/.test(m.text())))
      errors.push(m.text());
  });
  page.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (path.includes('/ipr-3d/')) requests.push(path.split('/').pop());
  });
  let blocked = 0;
  if (broken) await page.route('**/ipr-3d/' + broken.file, async route => {
    blocked++;
    if (side === '404') return route.fulfill({ status: 404 });
    const response = await route.fetch();
    const body = await response.body();
    assert.equal(body.length, 96);
    body[body.length - 1] ^= 1;
    await route.fulfill({ response, body });
  });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await page.waitForFunction(() => window.game?.started);
  await clearWeather(page);
  const fallback = await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    window.initialWorker = g.world.worker;
    const { active, forced } = g.multiDrawFallback;
    return { active, forced };
  });
  assert.equal(fallback.forced, forced);
  if (forced || engine === 'firefox') assert.ok(fallback.active);
  await visit(page, -1995.5, 187.9);
  const shape = await snapshot(page);
  const keys = houses.map(h => h.key);
  assert.deepEqual(await page.evaluate(mixed, keys), [[0, 0], [0, 1], [1, 0], [1, 1]]);
  for (const h of houses) assert.equal(shape[h.key].far.blind, side !== 'A' && h !== broken ? h.blind : 0);
  const views = broken ? {} : await scene(page, side);
  const axes = broken ? {} : await page.evaluate(windows, houses);
  if (!broken) console.log(side, 'Osy zblízka', JSON.stringify(axes));
  const cold = requests.length;
  await visit(page, 2600, 700);
  await page.waitForFunction(keys => keys.every(k => !window.game.world.tiles.has(k) && !window.game.buildings.tiles.has(k)), keys);
  await visit(page, -1995.5, 187.9);
  assert.ok(await page.evaluate(() => window.initialWorker === window.game.world.worker));
  assert.deepEqual(await snapshot(page), shape);
  assert.equal(requests.length, cold);
  assert.equal(blocked, Number(!!broken));
  for (const h of houses) assert.equal(requests.filter(f => f === h.file).length, side === 'A' ? 0 : 1);
  await page.close();
  assert.deepEqual(errors, []);
  writeFileSync(`${out}/${side}.json`, JSON.stringify({ shape, views, axes, requests, fallback }, null, 2));
  console.log('✓', side, fallback);
  return { shape, views, axes };
}

mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const a = await run(browser, 'A'), b = await run(browser, 'B');
  for (const [label, v] of Object.entries(a.views)) assert.deepEqual(b.views[label].camera, v.camera, label);
  for (const key of Object.keys(iprRidges)) assert.deepEqual(b.shape[key], a.shape[key], key);
  for (const [side, broken] of [['otisk', houses[0]], ['404', houses[1]]]) {
    const { shape } = await run(browser, side, broken);
    for (const key of Object.keys(shape)) assert.deepEqual(shape[key], (key === broken.key ? a : b).shape[key], key);
  }
  for (const { name } of houses) {
    assert.ok(a.axes[name].every(n => n > 1500), 'Neprůkazné výchozí osy ' + name);
    const missing = b.axes[name].flatMap((n, i) => n > 1500 ? [] : [i + 1]);
    if (missing.length) {
      console.error('K REVIZI před vydáním: ztracené osy', name, missing);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
