// Dev server v dočasné kopii s #639. --a původní terén, --b nový.
// Postup sestavení a zkoušky jízd: docs/IPR-STEFANIK-TEREN.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const changed = process.argv.includes('--b');
assert.notEqual(changed, process.argv.includes('--a'), 'Vyber kopii --a nebo --b podle docs/IPR-STEFANIK-TEREN.md');
const out = 'test-results/stefanik-terrain-join/' + engine + (changed ? '-B' : '-A');
mkdirSync(out, { recursive: true });

// Celý líc proti skutečně aktivním trojúhelníkům, ne jen DMR v osách.
async function measure(save) {
  const { terrain, renderer, collision } = window.game;
  const { stefanikAxis, stefanikProfile } = await import('/src/world/stefanikProfile.ts');
  const { stefanikDeck } = await import('/src/world/stefanikDeck.ts');
  const { Vector3, Triangle, Raycaster, Mesh, Scene, MeshBasicMaterial, OrthographicCamera, WebGLRenderTarget, FrontSide,
    BufferGeometry, Float32BufferAttribute }
    = await import('/node_modules/.vite/deps/three.js');
  const { station, lateral } = stefanikAxis;
  const mesh = terrain.mesh, g = mesh.geometry;
  if (mesh.material.side !== FrontSide) throw Error('Oboustranný terén');
  const proposed = stefanikDeck(stefanikProfile(terrain));
  const { batch, cells } = collision.bridges;
  const triangle = (geo, i) => [0, 1, 2].map(j =>
    new Vector3().fromBufferAttribute(geo.attributes.position, geo.index.getX(i + j)));
  const key = v => v.map(p => p.toArray().join(',')).join('/');
  const wanted = new Set();
  for (let i = 0; i < proposed.index.count; i += 3) wanted.add(key(triangle(proposed, i)));

  const face = v => {
    const [a, b, c] = v, n = new Triangle(a, b, c).getNormal(new Vector3());
    if (n.y <= 0) return null;
    return {
      v, x0: Math.min(a.x, b.x, c.x), x1: Math.max(a.x, b.x, c.x),
      z0: Math.min(a.z, b.z, c.z), z1: Math.max(a.z, b.z, c.z),
      y: p => a.y - ((p.x - a.x) * n.x + (p.z - a.z) * n.z) / n.y,
    };
  };
  const top = [], levels = new Set();
  for (const cell of cells) {
    if (!batch.mesh.getVisibleAt(cell.id)) continue;
    const id = batch.mesh.getGeometryIdAt(cell.id);
    const { indexStart, indexCount } = batch.mesh.getGeometryRangeAt(id);
    for (let i = indexStart; i < indexStart + indexCount; i += 3) {
      const v = triangle(batch.mesh.geometry, i);
      if (!wanted.delete(key(v))) continue;
      levels.add(id === cell.fullId ? 'blízko' : 'daleko');
      const f = face(v);
      if (f) top.push(f);
    }
  }
  if (wanted.size || levels.size !== 1 || top.length !== 2098) throw Error('Chybí deska #639 v aktivní dávce.');

  // Stejný přepočet jako ve vertex shaderu; níže nezávislá kontrola na GPU.
  const scale = terrain.uniforms.uScale.value, morph = g.attributes.aMorph;
  const floor = [];
  let fixed = 0;
  for (let i = 0; i < g.drawRange.count; i += 3) {
    const v = triangle(g, i);
    for (const p of v) {
      p.x = p.x * scale + mesh.position.x;
      p.z = p.z * scale + mesh.position.z;
    }
    const f = face(v);
    if (!f || f.x1 < 290 || f.x0 > 480 || f.z1 < -920 || f.z0 > -580) continue;
    for (let j = 0; j < 3; j++) {
      const id = g.index.getX(i + j), p = v[j];
      if (morph.getZ(id) < 0) { fixed++; continue; }
      const dx = morph.getX(id) * scale, dz = morph.getY(id) * scale;
      p.y = (terrain.heightAt(p.x + dx, p.z + dz) + terrain.heightAt(p.x - dx, p.z - dz)) / 2;
    }
    floor.push(face(v));
  }

  // Rozdíl rovin je lineární. Extrémy leží ve vrcholech průniku
  // (včetně průsečíků hran!), přebytečná plocha za řezem v nule.
  function clip(poly, distance) {
    let a = poly.at(-1);
    const result = [];
    for (const b of poly) {
      const da = distance(a), db = distance(b);
      if (da * db < 0) result.push(a.clone().lerp(b, da / (da - db)));
      if (db >= 0) result.push(b);
      a = b;
    }
    return result;
  }
  function area(poly) {
    let sum = 0;
    for (let i = 2; i < poly.length; i++) {
      const a = poly[0], b = poly[i - 1], c = poly[i];
      sum += ((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)) / 2;
    }
    return sum;
  }
  const joins = Array.from({ length: 4 }, () => ({ low: Infinity, high: -Infinity, count: 0 }));
  let peak = -Infinity, where, excess = 0, covered = 0;
  for (const d of top) for (const t of floor) {
    if (d.x1 < t.x0 || t.x1 < d.x0 || d.z1 < t.z0 || t.z1 < d.z0) continue;
    let poly = t.v, a = d.v[2];
    for (const b of d.v) {
      poly = clip(poly, p => (p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x));
      a = b;
    }
    if (!poly.length) continue;
    covered += area(poly);
    const diff = p => p.y - d.y(p);
    excess += area(clip(poly, diff));
    for (const p of poly) {
      const delta = diff(p), s = station(p.x, p.z), u = lateral(p.x, p.z);
      if (delta > peak) { peak = delta; where = [s, u]; }
      [s + 24, s - 0.14 * u - 284, u + 90, u - 90].forEach((distance, i) => {
        if (Math.abs(distance) > 0.00005) return;
        const j = joins[i];
        j.count++;
        j.low = Math.min(j.low, -delta);
        j.high = Math.max(j.high, -delta);
      });
    }
  }

  // Tři průchody bez MSAA: samotný líc, obě vrstvy v pořadí hry,
  // samotná zem. Pravoúhlá projekce, aby se neměřilo zakrytí ze strany.
  const scene = new Scene();
  // Barvit pouze líc skutečně vybrané dávky, ne záměrně zapuštěné svislé boky.
  const surface = new BufferGeometry();
  surface.setAttribute('position', new Float32BufferAttribute(top.flatMap(t => t.v.flatMap(v => v.toArray())), 3));
  const deck = new Mesh(surface, new MeshBasicMaterial({ color: 0xff00ff, toneMapped: false }));
  const land = new Mesh(g, mesh.material);
  land.position.copy(mesh.position);
  land.renderOrder = mesh.renderOrder;
  land.frustumCulled = false;
  scene.add(deck, land);
  const target = new WebGLRenderTarget(1280, 720);
  const old = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
  // Znovu protnout střed každého zbylého zakrytého pixelu s oběma
  // místními sítěmi v plné přesnosti. Perspektiva rozliší na kilometr
  // jiný odstup než kolmý řez. Nejde o toleranci geometrického průniku.
  const caster = new Raycaster(), hit = new Vector3();
  function first(faces) {
    let distance = Infinity;
    const { ray } = caster;
    for (const { v: [a, b, c] } of faces) {
      if (ray.intersectTriangle(a, b, c, true, hit)) distance = Math.min(distance, hit.distanceTo(ray.origin));
    }
    if (!Number.isFinite(distance)) throw Error('Chybí průsečík v předmostí');
    return distance;
  }
  const pixels = [], images = [], residual = [];
  try {
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(target);
    function overhead(x, z, width) {
      const h = width * 9 / 16;
      const camera = new OrthographicCamera(-width / 2, width / 2, h / 2, -h / 2, 1, 120);
      camera.position.set(x, 60, z);
      camera.up.set(0, 0, -1);
      camera.lookAt(x, 0, z);
      return camera;
    }
    for (const camera of [overhead(432, -588, 48), overhead(385, -890, 200), window.game.camera]) {
      function grab(ground, bridge) {
        land.visible = ground;
        deck.visible = bridge;
        renderer.render(scene, camera);
        const rgba = new Uint8Array(1280 * 720 * 4);
        renderer.readRenderTargetPixels(target, 0, 0, 1280, 720, rgba);
        return rgba;
      }
      const a = grab(false, true), b = grab(true, true), c = grab(true, false);
      const purple = (p, i) => p[i] > 245 && p[i + 1] < 10 && p[i + 2] > 245;
      // Ve třetím pohledu navíc měříme i zákryt svahem a přesnost hloubky,
      // proto čistý průnik vyhodnocujeme jen na prvních dvou snímcích.
      const mask = save ? new ImageData(1280, 720) : null;
      let total = 0, lost = 0, gaps = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (c[i + 3] !== 255 || purple(c, i)) gaps++;
        if (!purple(a, i)) continue;
        total++;
        const covered = !purple(b, i);
        if (covered) lost++;
        if (camera.isPerspectiveCamera && covered && fixed) {
          if (lost > 32) throw Error('Příliš mnoho zákrytů pro kontrolu paprsky');
          const x = i / 4 % 1280, y = Math.floor(i / 5120);
          caster.setFromCamera({ x: (x + 0.5) / 640 - 1, y: (y + 0.5) / 360 - 1 }, camera);
          const bridgeHit = first(top), terrainHit = first(floor);
          const depth = d => caster.ray.at(d, hit).project(camera).z;
          residual.push({ x, y: 719 - y, bridgeHit, behind: terrainHit - bridgeHit,
            steps24: (depth(terrainHit) - depth(bridgeHit)) * 2 ** 23 });
        }
        if (mask) {
          const pixel = i / 4, row = 719 - Math.floor(pixel / 1280);
          mask.data.set(covered ? [255, 68, 0, 255] : [41, 106, 157, 255], 4 * (1280 * row + pixel % 1280));
        }
      }
      if (mask) {
        const canvas = document.createElement('canvas');
        canvas.width = mask.width;
        canvas.height = mask.height;
        canvas.getContext('2d').putImageData(mask, 0, 0);
        images.push(canvas.toDataURL().split(',')[1]);
      }
      // V perspektivě zabírá část obrazu obloha.
      pixels.push(camera.isOrthographicCamera ? { total, lost, gaps } : { total, lost });
    }
  } finally {
    renderer.setClearAlpha(alpha);
    renderer.setRenderTarget(old);
    target.dispose();
    surface.dispose();
    deck.material.dispose();
    proposed.dispose();
  }
  return { images, residual, perspective: pixels.pop(), level: [...levels][0], scale, fixed, covered, excess, peak, where, joins, pixels };
}

const browser = await launchBrowser({ longRun: true });
console.log(describe(browser));
async function run(outage) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [], results = [];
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
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await page.waitForFunction(() => !window.game.world.missingAround(406, -753).missing, null, { timeout: 120000 });
  for (const [name, ...view] of [
    ['jih', 432, 10, -580, 431, 6, -595],
    ['sever', 357, 20, -891, 357, 12, -882],
    ['vychod', 449, 20, -918, 441, 14, -904],
    ['dalky', -640, 290, -800, 405, 9, -755],
  ]) {
    await page.evaluate(([x, y, z, a, b, c]) => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.set(x, y, z); g.camera.lookAt(a, b, c); };
    }, view);
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
    if (!outage) await page.screenshot({ path: out + '/' + name + '.png' });
    const { images, ...m } = await page.evaluate(measure, !outage);
    images.forEach((data, i) => writeFileSync(out + '/' + name + '-' + ['jih', 'sever', 'kamera'][i] + '.png', Buffer.from(data, 'base64')));
    console.log(JSON.stringify({ outage, name, ...m }));
    assert.equal(m.level, name === 'dalky' ? 'daleko' : 'blízko');
    assert.equal(m.scale, name === 'dalky' ? 2 : 1);
    assert.equal(m.fixed > 0, changed);
    assert.ok(m.perspective.total > 0);
    assert.ok(Math.abs(m.covered - 10861) < 0.01);
    for (const p of m.pixels) assert.ok(p.total > 50000 && !p.gaps);
    if (changed) {
      assert.ok(m.peak < 0 && !m.excess);
      assert.equal(m.residual.length, m.perspective.lost);
      for (const r of m.residual) assert.ok(r.bridgeHit > 300 && r.behind > 0 && r.steps24 < 2);
      for (const j of m.joins) assert.ok(j.count && j.low > 0 && j.high < 0.02);
      for (const p of m.pixels) assert.equal(p.lost, 0);
    } else {
      assert.ok(m.peak > 0.1 && m.excess > 0 && m.pixels[1].lost > 0);
    }
    results.push(m);
  }
  await page.close();
  assert.deepEqual(errors, []);
  console.log({ failed });
  if (outage) assert.ok(failed > 0);
  return results;
}
try {
  const live = await run(false);
  assert.deepEqual(await run(true), live);
} finally {
  await browser.close();
}
