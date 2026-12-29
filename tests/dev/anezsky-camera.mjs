// #550 · reprodukce A/B a původ dat: docs/ANEZSKY-KAMERA.md. Bez parametrů jen základ.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const opt = (k, fallback) => process.argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3) ?? fallback;
const mode = opt('mode', 'a'), out = opt('out', 'test-results/anezsky-camera');
assert.ok(['a', 'b', 'chybi'].includes(mode));
mkdirSync(out, { recursive: true });
const prefix = out + '/' + engine + '-' + mode;

async function measure() {
  const { ExtrudeGeometry, Mesh, Raycaster, Shape, Vector3 } = await import('/node_modules/.vite/deps/three.js');
  const { cameraBuildingRay } = await import('/src/player/cameraBuildingRay.ts');
  const { GridIndex, bboxOf } = await import('/src/city/spatial.ts');
  const g = window.game, c = g.collision, key = '0,-2';
  const tile = g.buildings.tiles.get(key);
  // Jen lokální dotaz do živého indexu #638. V testu nic nezapisujeme do Collision.
  const local = c.footprints.query(135, -575, 64);
  const target = local.find(f => f.info.rec.id === 142216485);
  const { info: { rec, top }, bottom } = target;
  if (target.cuts || target.wall || target.info.arcades?.length || target.info.passage || rec.holes?.length)
    throw Error('Nároží už není jednoduchý objem');

  // Nezávislá reference pro starý hranol: triangulace obrysu a vysunutí ve Three.
  const shape = new Shape();
  const [x0, z0, x1, z1] = bboxOf(rec.p);
  shape.moveTo(rec.p[0], -rec.p[1]);
  for (let i = 2; i < rec.p.length; i += 2) shape.lineTo(rec.p[i], -rec.p[i + 1]);
  const solid = new Mesh(new ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false })
    .rotateX(-Math.PI / 2).translate(0, bottom, 0));

  // Pouze test: nosný objem pod každým horním trojúhelníkem LOD0.
  // U izolovaného nároží (#662) jsou přesahy v detailu jen římsy:
  // k vrcholům krytu najdeme odpovídající body podhledu v témže x,z.
  const parts = [];
  let triangles = 0, peak = -Infinity;
  function plane([a, b, d]) {
    const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(d, a));
    if (n.y <= 0) throw Error('Obrácená krytina');
    return { x: a.x, y: a.y, z: a.z, dx: -n.x / n.y, dz: -n.z / n.y };
  }
  for (const { geometry } of tile.meshes) {
    const { index, attributes: { position, normal } } = geometry;
    const start = tile.details.find(d => d.geo === geometry)?.start ?? index.count;
    const count = Math.min(index.count, geometry.drawRange.count);
    const lower = new Map(), caps = [];
    const keyOf = p => [p.x, p.z].join();
    for (let i = 0; i < count; i += 3) {
      const points = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(position, index.getX(i + j)));
      if (!points.every(({ x, z }) => x >= x0 - 1 && x <= x1 + 1 && z >= z0 - 1 && z <= z1 + 1)) continue;
      const detail = i >= start;
      if (!detail) {
        triangles++;
        peak = Math.max(peak, ...points.map(p => p.y));
      }
      const ny = normal.getY(index.getX(i));
      if (ny > 0) caps.push({ points, detail });
      if (detail && ny < 0) for (const p of points) lower.set(keyOf(p), p);
    }
    for (const { points, detail } of caps) {
      const base = detail ? plane(points.map(p => lower.get(keyOf(p)))) : bottom;
      parts.push({ p: points.flatMap(p => [p.x, p.z]), bottom: base, top: plane(points) });
    }
  }

  function build(replacement) {
    const index = new GridIndex(16);
    const add = v => index.add(key, v, ...bboxOf(v.p));
    for (const f of local) {
      if (f === target) {
        replacement.forEach(add);
        continue;
      }
      const { rec, top, passage, arcades } = f.info;
      // Speciální průchody a hradby nelze zaplnit hranolem. Na měřeném řezu
      // x = 135 nesmí být takový ani jiný dům.
      const [l, t, r, b] = bboxOf(rec.p);
      if (l <= 135 && r >= 135 && t <= -543 && b >= -607) throw Error('Další dům na trase: ' + rec.id);
      if (!passage && !arcades?.length && !f.cuts && !f.wall)
        add({ p: rec.p, holes: rec.holes, bottom: f.bottom, top });
    }
    return index;
  }
  const prism = { p: rec.p, bottom, top };
  const indices = { flat: build([prism]), ridge: build([{ ...prism, top: peak }]), fitted: build(parts) };

  // Stejný CameraRig jako ve hře, jen bez následného zvednutí polohy nad terén.
  // Záporný sklon tedy hodnotíme na rameni, nikoli na povrchu terénu.
  const noFloor = { rayDistance: c.rayDistance.bind(c), groundAt: () => ({ y: -Infinity }) };
  const rig = new g.rig.constructor(g.camera.clone(false), { uiOpen: true }, noFloor);
  const rows = [], rays = [];
  for (const [side, z, yaw] of [['dvur', -561, 0], ['ulice', -589, Math.PI]]) {
    for (const airborne of [false, true]) {
      const eye = new Vector3(135, airborne ? 21 : c.groundAt(135, z).y + rig.height, z);
      rig.target.copy(eye);
      rig.target.y -= rig.height;
      rig.snap();
      rig.yaw = yaw;
      for (const length of [6, 27, 46]) {
        rig.distance = rig.targetDistance = length;
        for (let i = airborne ? -90 : 0; i <= (airborne ? 0 : 135); i++) {
          const pitch = rig.pitch = i / 100;
          const dir = new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
          const end = eye.clone().addScaledVector(dir, length);
          rig.update(1 / 60);
          const old = rig.camera.position.distanceTo(eye);
          if (side === 'dvur' && !airborne && pitch === (length === 6 ? .25 : .78)) {
            rig.collision = c;
            rig.update(1 / 60);
            if (Math.abs(old - rig.camera.position.distanceTo(eye)) > .001) throw Error('Vliv terénu na kotvu #662');
            rig.collision = noFloor;
          }
          const y = (eye.y + end.y) / 2;
          const horizontal = c.rayDistance(eye.x, eye.z, end.x, end.z, y);
          const span = Math.hypot(end.x - eye.x, end.z - eye.z);
          // Kontrolní mezikrok: opravit jen jednotky a prázdný paprsek, ne výšku vzorku.
          const units = horizontal < span ? Math.max(0, length * horizontal / span - .4) : length;
          const reference = new Raycaster(eye, dir, 0, length);
          const box = reference.intersectObject(solid, false)[0]?.distance ?? null;
          const surface = reference.intersectObjects(tile.meshes, false)[0]?.distance ?? null;
          const flat = cameraBuildingRay(eye, end, indices.flat);
          const ridge = cameraBuildingRay(eye, end, indices.ridge);
          const fitted = cameraBuildingRay(eye, end, indices.fitted);
          rows.push({ side, airborne, length, pitch, eye: eye.toArray(), end: end.toArray(), y, old, units,
            box, surface, flat, ridge, fitted });
          rays.push([eye, end]);
        }
      }
    }
  }
  solid.geometry.dispose();
  solid.material.dispose();

  // Zahřátí, pak medián sedmi sérií včetně dotazu do mřížky, bez stavby a reference.
  function cost(index) {
    let sum = 0;
    const times = [];
    for (let i = 0; i < 9; i++) {
      const start = performance.now();
      for (let k = 0; k < 4; k++)
        for (const [eye, end] of rays) sum += cameraBuildingRay(eye, end, index).distance;
      if (i >= 2) times.push((performance.now() - start) * 1000 / (4 * rays.length));
    }
    return { us: times.sort((a, b) => a - b)[3], sum };
  }
  return { rows, top, peak, triangles, parts: parts.length, local: local.length,
    inside: [14, 20].map(y => c.inside(135, -575, y)), flat: cost(indices.flat), fitted: cost(indices.fitted) };
}

function check(result) {
  const { rows, top, peak, triangles, parts, inside } = result;
  assert.equal(rows.length, 2 * 3 * (136 + 91));
  assert.deepEqual(inside, [true, false]);
  assert.ok(Math.abs(top - 18.722) < .001);
  assert.ok(Math.abs(peak - (mode === 'b' ? 12.3 : 19.322)) < .001);
  assert.equal(triangles, mode === 'b' ? 52 : 56);
  assert.equal(parts, mode === 'b' ? 22 : 36);
  if (mode !== 'a') {
    // Tentýž prohlížeč, stejná stará fyzika. Při výpadku navíc stejný povrch i sonda.
    const base = JSON.parse(readFileSync(out + '/' + engine + '-a.json', 'utf8'));
    for (const [i, r] of rows.entries()) {
      if (mode === 'chybi') assert.deepEqual(r, base.rows[i]);
      else for (const k of ['eye', 'end', 'old', 'units', 'box', 'flat']) assert.deepEqual(r[k], base.rows[i][k]);
    }
  }
  const anchors = rows.filter(r => r.side === 'dvur' && !r.airborne && r.pitch === (r.length === 6 ? .25 : .78));
  console.table(anchors.map(r => ({ d: r.length, pitch: r.pitch, y: r.y, old: r.old, units: r.units,
    flat: r.flat.distance, surface: r.surface, fitted: r.fitted.distance })));
  assert.ok(Math.abs(anchors[1].old - 10.389) < .001 && Math.abs(anchors[2].old - 32.302) < .001);
  for (const r of anchors.slice(1)) {
    assert.ok(Math.abs(r.flat.hit - 15.176) < .001);
    if (mode === 'b') assert.equal(r.surface, null);
    else assert.ok(Math.abs(r.surface - 15.176) < .001);
  }
  const agrees = (a, b) => a === b || (a !== null && b !== null && Math.abs(a - b) < .001);
  for (const r of rows) {
    assert.ok(agrees(r.flat.hit, r.box), 'Neshoda s hranolem: ' + JSON.stringify(r));
    assert.ok(agrees(r.fitted.hit, r.surface), 'Neshoda s LOD0: ' + JSON.stringify(r));
    for (const [ray, ref] of [[r.flat, r.box], [r.fitted, r.surface]]) {
      const expected = ref === null ? r.length : Math.max(0, ref - .4);
      assert.ok(Math.abs(ray.distance - expected) < .001, 'Nedodržený odstup');
    }
  }
}

function summary(rows, ref) {
  const stats = {};
  for (const name of ref === 'box' ? ['old', 'units', 'flat'] : ['old', 'units', 'flat', 'ridge', 'fitted']) {
    const d = r => r[name].distance ?? r[name];
    const count = fn => rows.filter(fn).length;
    stats[name] = {
      freeShort: count(r => r[ref] === null && d(r) < r.length - .001),
      penetration: count(r => r[ref] !== null && d(r) > r[ref] + .001),
      shortGap: count(r => r[ref] !== null && d(r) > r[ref] - .399),
      excess: count(r => r[ref] !== null && d(r) < r[ref] - .401),
    };
    if (name === 'flat' || name === 'fitted') {
      const counts = rows.map(r => r[name].candidates);
      stats[name].mean = counts.reduce((a, b) => a + b) / counts.length;
      stats[name].max = Math.max(...counts);
    }
  }
  return { total: rows.length, free: rows.filter(r => r[ref] === null).length, stats };
}

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  let missing = false;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(mode === 'chybi' && /404/.test(m.text()))) errors.push(m.text());
  });
  if (mode === 'chybi') await page.route('**/ipr-3d/t_0_-2.bin', route => {
    missing = true;
    return route.fulfill({ status: 404 });
  });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  console.log(describe(browser));
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60000 * T });
  const wait = fn => page.waitForFunction(fn, null, { timeout: 60000 * T });
  await wait(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.player.spawn(135, -561, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await wait(() => {
    const g = window.game;
    return g.world.isAreaLoaded(135, -561, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      g.buildings.tiles.get('0,-2')?.meshes.some(m => m.visible) && !g.terrain.uploading;
  });
  await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
  const result = await page.evaluate(measure);
  const report = { box: summary(result.rows, 'box'), surface: summary(result.rows, 'surface') };
  console.log({ ...result, rows: result.rows.length });
  for (const [ref, { free, stats }] of Object.entries(report)) {
    console.log(ref, 'volno:', free);
    console.table(stats);
  }
  writeFileSync(prefix + '.json', JSON.stringify({ ...result, report }, null, 2));
  assert.equal(missing, mode === 'chybi');
  check(result);

  // Shodné požadované polohy pro A i B, vedle nich výsledek starého a nového omezení.
  for (const r of result.rows.filter(r => r.side === 'dvur' && !r.airborne && r.pitch === .78 && r.length > 6)) {
    for (const [label, d] of [['zadana', r.length], ['puvodni', r.old], ['objem', r.fitted.distance]]) {
      await page.evaluate(async ({ eye, end, length, d }) => {
        const g = window.game;
        const position = g.camera.position.clone().fromArray(end).lerp(g.camera.position.clone().fromArray(eye), 1 - d / length);
        g.rig.update = () => {
          g.camera.position.copy(position);
          g.camera.lookAt(...eye);
        };
        await g.waitSim(.15);
      }, { ...r, d });
      await page.screenshot({ path: prefix + '-' + r.length + '-' + label + '.jpg', type: 'jpeg', quality: 87 });
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
