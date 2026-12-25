// Pouze proti dočasné kombinaci, viz docs/IPR-STEFANIK-LIC.md.
// Obě varianty vyžadují nulu, i při reprodukci chyby v A.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

async function measure(changed) {
  const T = await import('/node_modules/.vite/deps/three.js');
  const { stefanikAxis: axis, stefanikProfile, stefanikPlan } = await import('/src/world/stefanikProfile.ts');
  const { stefanikDeck, STEFANIK_THICKNESS } = await import('/src/world/stefanikDeck.ts');
  const { stefanikTerrainJoin } = await import('/src/world/stefanikTerrainJoin.ts');
  const { depthSteps, recess, views } = await import('/tools/ipr-3d/stefanik-visibility.mjs');
  const { terrain, renderer, camera, collision: { bridges }, multiDrawFallback } = window.game;
  const { mesh } = terrain, batch = bridges.batch.mesh;
  const profile = stefanikProfile(terrain);
  const base = stefanikTerrainJoin(terrain.data);
  const expected = changed ? recess(base, axis, stefanikPlan, profile.deckAt, STEFANIK_THICKNESS) : base;
  const positions = expected.attributes.position.array;
  if (!positions.every((p, i) => p === terrain.join.attributes.position.array[i])) throw Error('Jiná varianta země.');
  const proposal = stefanikDeck(profile);
  const triangle = (g, i) => [0, 1, 2].map(j =>
    new T.Vector3().fromBufferAttribute(g.attributes.position, g.index.getX(i + j)));
  const key = v => v.map(p => p.toArray().join(',')).join('/');
  const wanted = new Set();
  for (let i = 0; i < proposal.index.count; i += 3) wanted.add(key(triangle(proposal, i)));
  proposal.dispose();
  const levels = new Map();
  function extract(id) {
    const { indexStart, indexCount } = batch.getGeometryRangeAt(id);
    const top = [], seen = new Set();
    for (let i = indexStart; i < indexStart + indexCount; i += 3) {
      const v = triangle(batch.geometry, i), k = key(v);
      if (!wanted.has(k)) continue;
      if (seen.has(k)) throw Error('Dvojí deska.');
      seen.add(k);
      if (new T.Triangle(...v).getNormal(new T.Vector3()).y > 0) top.push(v);
    }
    if (!seen.size) return false;
    if (seen.size !== 4576 || top.length !== 2098) throw Error('Neúplná deska.');
    levels.set(id, { top, geometry: new T.BufferGeometry().setFromPoints(top.flat()) });
    return true;
  }
  const cells = bridges.cells.filter(c => extract(c.fullId));
  if (cells.length !== 1 || !extract(cells[0].farId)) throw Error('Chybí dávka nebo její vzdálená náhrada.');
  const [cell] = cells;
  const path = views(cell.sphere, bridges.constructor.FAR_LOD);
  const scene = new T.Scene(), cam = camera.clone();
  const deck = new T.Mesh(levels.get(cell.fullId).geometry, new T.MeshBasicMaterial({ color: 0xff00ff, toneMapped: false }));
  const land = new T.Mesh(mesh.geometry, mesh.material);
  deck.frustumCulled = land.frustumCulled = false;
  deck.renderOrder = batch.renderOrder;
  land.renderOrder = mesh.renderOrder;
  if (!(deck.renderOrder < land.renderOrder) || [batch, deck, land].some(({ material: m }) =>
    !m.depthTest || !m.depthWrite || m.depthFunc !== T.LessEqualDepth || m.side !== T.FrontSide || m.polygonOffset)) {
    throw Error('Neodpovídá hloubka, orientace nebo pořadí vrstev.');
  }
  scene.add(deck, land);
  const w = 1280, h = 720;
  const target = new T.WebGLRenderTarget(w, h);
  const gl = renderer.getContext(), old = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
  function grab(view, bridge, ground) {
    deck.visible = bridge;
    land.visible = ground;
    renderer.render(scene, view);
    const rgba = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, rgba);
    return rgba;
  }
  const purple = (p, i) => p[i] > 245 && p[i + 1] < 10 && p[i + 2] > 245;
  function overhead(x, z, width) {
    const r = width / 2, t = r * h / w;
    const c = new T.OrthographicCamera(-r, r, t, -t, 1, 120);
    c.position.set(x, 60, z);
    c.up.set(0, 0, -1);
    c.lookAt(x, 0, z);
    const pixels = grab(c, false, true), alone = grab(c, true, false), both = grab(c, true, true);
    let gaps = 0, total = 0, lost = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] !== 255) gaps++;
      if (!purple(alone, i)) continue;
      total++;
      if (!purple(both, i)) lost++;
    }
    return { gaps, total, lost };
  }

  // CPU: drawRange po follow + setViewHeight, včetně průměru přes
  // hranu prstence. Oblast obou břehů, nikoli nová síť z profilu.
  function terrainFaces(scale) {
    const g = mesh.geometry, m = g.attributes.aMorph, result = [];
    for (let i = 0; i < g.drawRange.count; i += 3) {
      const v = triangle(g, i);
      for (const p of v) {
        p.x = p.x * scale + mesh.position.x;
        p.z = p.z * scale + mesh.position.z;
      }
      if (v.every(p => p.x < 260) || v.every(p => p.x > 510)
          || v.every(p => p.z < -960) || v.every(p => p.z > -560)) continue;
      for (const [j, p] of v.entries()) {
        const k = g.index.getX(i + j);
        if (m.getZ(k) < 0) continue;
        const dx = m.getX(k) * scale, dz = m.getY(k) * scale;
        p.y = (terrain.heightAt(p.x + dx, p.z + dz) + terrain.heightAt(p.x - dx, p.z - dz)) / 2;
      }
      result.push(Object.assign(v, { start: i }));
    }
    return result;
  }
  const caster = new T.Raycaster(), point = new T.Vector3();
  function first(faces) {
    let hit, distance = Infinity;
    for (const tri of faces) {
      if (!caster.ray.intersectTriangle(...tri, true, point)) continue;
      const d = point.distanceTo(cam.position);
      if (d >= distance) continue;
      distance = d;
      const { x, z } = point;
      hit = { start: tri.start, distance, xyz: point.toArray(), axial: -point.clone().applyMatrix4(cam.matrixWorldInverse).z,
        s: axis.station(x, z), u: axis.lateral(x, z), triangle: tri.map(v => v.toArray()) };
    }
    return hit;
  }
  // Rasterizátor může pokrýt pixel, i když přesný paprsek středem
  // mine obrys. Změřit vzdálenost v pixelech, nevyřadit ze ztrát.
  function miss(top, x, y) {
    const center = new T.Vector3(x + 0.5, y + 0.5, 0), nearest = new T.Vector3();
    let distance = Infinity;
    for (const tri of top) {
      const t = new T.Triangle(...tri.map(v => {
        const p = v.clone().project(cam);
        return new T.Vector3((1 + p.x) * w / 2, (1 - p.y) * h / 2, 0);
      }));
      if (t.getNormal(nearest).z < 0) {
        distance = Math.min(distance, t.closestPointToPoint(center, nearest).distanceTo(center));
      }
    }
    return distance;
  }
  const rows = [];
  try {
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(target);
    const bits = gl.getParameter(gl.DEPTH_BITS);
    if (bits !== 24 || gl.getParameter(gl.SAMPLES) !== 0) throw Error('Očekávám D24 bez MSAA.');
    let floor, banks;
    for (const view of path) {
      cam.position.set(...view.eye);
      cam.lookAt(...view.target);
      // Stejné nastavení dohledu jako ve snímku hry. Far není
      // konstanta z konstruktoru kamery, závisí i na okolí Prahy.
      window.game.applyViewLighting(cam, 13, 0);
      cam.updateMatrixWorld();
      terrain.follow(cam.position);
      terrain.setViewHeight(cam.position.y - terrain.heightAt(cam.position.x, cam.position.z));
      bridges.updateVisibility(cam.position);
      const id = batch.getGeometryIdAt(cell.id);
      if (!batch.getVisibleAt(cell.id) || !levels.has(id)) throw Error('Chybí aktivní deska.');
      const { top, geometry } = levels.get(id);
      deck.geometry = geometry;
      const scale = terrain.uniforms.uScale.value;
      if (!floor || land.geometry !== mesh.geometry) {
        land.geometry = mesh.geometry;
        land.position.copy(mesh.position);
        floor = terrainFaces(scale);
        banks = [overhead(432, -588, 48), overhead(385, -890, 200)];
      }
      const alone = grab(cam, true, false), both = grab(cam, true, true);
      const lost = [];
      let total = 0;
      for (let i = 0; i < alone.length; i += 4) {
        if (!purple(alone, i)) continue;
        total++;
        if (!purple(both, i)) lost.push(i);
      }
      // Jen diagnostika shod D24: při LEQUAL a stejných fragmentech
      // se pořadím změní vítěz právě při rovnosti. Do výsledku vstupuje
      // výhradně původní průchod, nikdy ten obrácený.
      land.renderOrder = deck.renderOrder - 1;
      const reversed = lost.length ? grab(cam, true, true) : null;
      land.renderOrder = mesh.renderOrder;
      const hits = lost.map(i => {
        const x = i / 4 % w, y = h - 1 - Math.floor(i / (4 * w));
        caster.setFromCamera({ x: (x + 0.5) * 2 / w - 1, y: 1 - (y + 0.5) * 2 / h }, cam);
        const face = first(top), ground = first(floor);
        const steps = face && ground && depthSteps(cam.near, cam.far, face.axial, ground.axial);
        return { x, y, tie: purple(reversed, i), face, ground, steps,
          missPx: face ? undefined : miss(top, x, y) };
      });
      // Důkaz pro referenční pixely: stačí i sám zasažený trojúhelník?
      // Až po změření nekrácené sítě, v samostatném průchodu.
      if (view.t === 0) {
        const g = land.geometry, { start, count } = g.drawRange;
        try {
          for (const [j, hit] of hits.entries()) {
            if (!hit.ground) continue;
            g.setDrawRange(hit.ground.start, 3);
            hit.alone = !purple(grab(cam, true, true), lost[j]);
          }
        } finally {
          g.setDrawRange(start, count);
        }
      }
      rows.push({ ...view, clip: [cam.near, cam.far], distant: id === cell.farId, scale, center: mesh.position.toArray(), total, banks, hits });
    }
    return { bits, fov: cam.fov, fallback: multiDrawFallback.active, rows };
  } finally {
    renderer.setRenderTarget(old);
    renderer.setClearAlpha(alpha);
    target.dispose();
    deck.material.dispose();
    for (const { geometry } of levels.values()) geometry.dispose();
    base.dispose();
    if (changed) expected.dispose();
  }
}

const changed = process.argv.includes('--b');
assert.notEqual(changed, process.argv.includes('--a'), 'Vyber kopii --a nebo --b.');
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const forced = url.searchParams.get('multidraw') === '0';
const out = 'test-results/stefanik-visibility/' + engine + (forced ? '0' : '') + (changed ? '-B' : '-A');
mkdirSync(out, { recursive: true });

async function run(browser, outage) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  let failed = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(outage && /404/.test(m.text()) && m.location().url.includes('/data/ipr-3d/'))) errors.push(m.text());
  });
  if (outage) await page.route('**/data/ipr-3d/**', route => {
    failed++;
    return route.fulfill({ status: 404 });
  });
  await fixClock(page, [2026, 6, 15]);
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
  });
  await page.waitForFunction(() => !window.game.world.missingAround(406, -753).missing &&
    window.game.scene.getObjectByName('stefanik-surface'), null, { timeout: 120000 });
  await page.evaluate(() => window.game.airport.region.ensure());
  const result = await page.evaluate(measure, changed);
  writeFileSync(out + (outage ? '/404.json' : '/mereni.json'), JSON.stringify(result, null, 2));
  await page.close();
  assert.deepEqual(errors, []);
  console.log({ outage, failed });
  if (outage) assert.ok(failed > 0);
  return result;
}

const browser = await launchBrowser({ longRun: true });
console.log(describe(browser));
try {
  const live = await run(browser, false);
  assert.deepEqual(await run(browser, true), live);
  assert.equal(live.fallback, engine === 'firefox' || forced);
  assert.deepEqual([live.bits, live.fov], [24, 62]);
  for (const { name, t, hits, total, distant, scale, banks, far } of live.rows) {
    console.log(JSON.stringify({ name, t, distant, scale, total, banks, lost: hits.length,
      ties: hits.filter(h => h.tie).length, behind: hits.filter(h => h.steps > 0).length }));
    assert.ok(total > 0);
    for (const bank of banks) {
      assert.ok(bank.total > 50000);
      assert.equal(bank.gaps, 0);
      assert.equal(bank.lost, 0);
    }
    assert.equal(distant, far ?? name === 'dálka');
  }
  for (const name of ['jih-let', 'dálka-let']) {
    const path = live.rows.filter(r => r.name === name);
    for (const key of ['distant', 'scale']) {
      const changes = path.slice(1).filter((r, i) => r[key] !== path[i][key]);
      assert.equal(changes.length, 2, name + ': ' + key);
    }
  }
  const lost = live.rows.reduce((n, r) => n + r.hits.length, 0);
  assert.equal(lost, 0, 'Terén zakryl líc. Paprsky: ' + out);
} finally {
  await browser.close();
}
