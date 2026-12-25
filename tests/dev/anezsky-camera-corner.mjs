// #550 · bez voleb jen živá náhrada, úplná kombinace podle docs/IPR-ANEZSKY-ROH.md.
// --a je adresář čerstvého výstupu nezměněné sondy 524 z téhož prohlížeče.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const opt = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const out = opt('out') ?? 'test-results/anezsky-corner';
function readInputs() {
  assert.ok(opt('a') && opt('pairs'), 'Nutné --a a --pairs podle docs/IPR-ANEZSKY-ROH.md');
  const bytes = readFileSync(opt('pairs'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),
    '965c7b11e12c25e3f5a21dacc267cd5aeefc73e296fba9aac8222a84afae2370');
  const input = {};
  for (const line of readFileSync(opt('a') + '/' + engine + '.jsonl', 'utf8').trim().split('\n')) {
    const { name, i, elapsed, t, eye, end, wanted, steps, shell, distance } = JSON.parse(line);
    if (name.endsWith('rAF')) continue;
    (input[name] ??= []).push({ i, elapsed, t, eye, end, wanted, steps, shell, distance });
  }
  for (const [name, count] of Object.entries({
    'pěšky-30': 1049, 'pěšky-60': 2099, 'pěšky-pauza': 1464, 'výška-30': 421, 'výška-60': 840,
    'výška-pauza': 588, ulice: 840, dvůr: 840,
  })) {
    assert.equal(input[name]?.length, count, name);
    assert.ok(input[name].every((r, i) => r.i === i + 1));
  }
  assert.deepEqual(input['pěšky-60'].slice(1438, 1441).map(r => +r.distance.toFixed(3)), [27, 1.861, 1.961]);
  return { input, pairs: JSON.parse(bytes) };
}
const inputs = opt('a') || opt('pairs') ? readInputs() : null;

// Krátká samostatná kontrola bez neintegrovaných modulů a dat.
// Přímý úsek podél nároží, pak stejné oko i požadavek dalších pět sekund.
async function liveCorner() {
  const { steer, prefix, terrainGap } = await import('/tools/ipr-3d/anezsky-corner.mjs');
  const { Triangle, Vector3 } = await import('/node_modules/.vite/deps/three.js');
  const g = window.game, ground = terrainGap(g.terrain.data);
  const triangles = [], tmp = new Vector3();
  for (const { geometry: geo } of g.buildings.tiles.get('0,-2').meshes) {
    for (let i = 0; i < Math.min(geo.index.count, geo.drawRange.count); i += 3) {
      const t = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(geo.attributes.position, geo.index.getX(i + j)));
      if (t.every(p => p.x > 120 && p.x < 141 && p.z > -582 && p.z < -558)) triangles.push(new Triangle(...t));
    }
  }
  if (triangles.length !== 92) throw Error('Jiná náhrada: ' + triangles.length);
  const reach = (faces, a, b, r) => prefix(a, b, r, p => {
    let d = ground(p);
    for (const face of faces) d = Math.min(d, p.distanceTo(face.closestPointToPoint(p, tmp)));
    return d;
  });
  let previous, maxJump = 0, avoided = 0;
  for (let i = 0; i < 600; i++) {
    const u = Math.min(5, i / 60), t = 23 + u;
    const x = 123.55 + 2.32 * u, z = -579.03 - .6 * u;
    const eye = new Vector3(x, g.terrain.heightAt(x, z) + 1.7, z);
    const pitch = .38 + .53 * Math.sin(.93 * t), yaw = 1.2 * Math.sin(.47 * t) + .4 * t;
    const h = Math.cos(pitch);
    const end = eye.clone().addScaledVector(new Vector3(-Math.sin(yaw) * h, Math.sin(pitch), -Math.cos(yaw) * h), 27);
    end.y = Math.max(end.y, g.terrain.heightAt(end.x, end.z) + .6);
    const f = steer(previous, { eye, end, elapsed: 1 / 60, before: triangles, wanted: triangles }, reach);
    if (f.rejected) throw Error(i + ': ' + f.rejected);
    if (reach(triangles, eye, end, .5) < 10 && f.distance > 20) avoided++;
    maxJump = Math.max(maxJump, f.jump);
    previous = f;
  }
  return { maxJump, avoided, distance: previous.distance };
}

async function measure({ input, pairs }) {
  const { steer, prefix, terrainGap, SPEED, TURN } = await import('/tools/ipr-3d/anezsky-corner.mjs');
  const { motion, clearPrefix } = await import('/tools/ipr-3d/anezsky-motion.mjs');
  const { cameraBuildingRay } = await import('/src/player/cameraBuildingRay.ts');
  const { GridIndex, bboxOf } = await import('/src/city/spatial.ts');
  const { addDoor, paintDoor, withDoor } = await import('/src/world/lodDither.ts');
  const { BufferGeometry, Float32BufferAttribute, Mesh, MeshNormalMaterial, Scene, Triangle, Vector3,
    WebGLRenderer, Raycaster } = await import('/node_modules/.vite/deps/three.js');
  const check = (v, msg) => { if (!v) throw Error(msg); };
  const g = window.game, ground = terrainGap(g.terrain.data);
  const scene = new Scene(), renderer = new WebGLRenderer(), cam = g.camera.clone(false);
  renderer.setSize(160, 90);
  const near = cam.near * Math.hypot(1, Math.tan(cam.fov * Math.PI / 360) * Math.hypot(1, cam.aspect));
  check(near < .48, 'Jiná blízká rovina');
  const surfaces = {};
  for (const [id, { faces, parts }] of Object.entries(pairs)) {
    const grid = new GridIndex(16);
    for (const p of parts) grid.add('0,-2', p, ...bboxOf(p.p));
    const triangles = faces.map(t => new Triangle(...t.map(p => new Vector3(...p))));
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(faces.flat(2), 3));
    geo.computeVertexNormals();
    addDoor(geo);
    const mesh = new Mesh(geo, new MeshNormalMaterial());
    withDoor(mesh.material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    surfaces[id] = { grid, triangles, mesh };
  }
  const shots = [], rows = [];
  function draw(ids, steps, label) {
    for (const [id, { mesh }] of Object.entries(surfaces)) {
      mesh.visible = ids.includes(id);
      const far = id === 'far' || id === 'ipr1';
      paintDoor(mesh.geometry, 0, mesh.geometry.attributes.position.count, far ? -steps : steps);
    }
    if (renderer.domElement.width !== (label ? 1280 : 160)) renderer.setSize(label ? 1280 : 160, label ? 720 : 90);
    renderer.render(scene, cam);
    const { calls, triangles } = renderer.info.render;
    check(calls === ids.length && triangles === ids.reduce((n, id) => n + surfaces[id].triangles.length, 0),
      'Změna kresleného pláště');
    if (label) shots.push({ label, calls, triangles, png: renderer.domElement.toDataURL() });
  }
  // Kontrola proti A: tentýž plášť ze shodné kamery, nikoli výsledek odklonu.
  cam.position.set(145, 22, -550);
  cam.lookAt(130, 9, -570);
  for (const [id, steps] of [['full', 0], ['ipr0', 0], ['ipr0+far', 8], ['far', 16]])
    draw(id.split('+'), steps, id);

  const tmp = new Vector3();
  function gap(ids, p) {
    let d = Infinity;
    for (const id of ids) for (const t of surfaces[id].triangles)
      d = Math.min(d, p.distanceToSquared(t.closestPointToPoint(p, tmp)));
    return Math.sqrt(d);
  }
  function hit(ids, a, b) {
    return Math.min(...ids.map(id => cameraBuildingRay(a, b, surfaces[id].grid).hit ?? Infinity));
  }
  // Kontrola nezávislá na výběru směru: původní postup 524, oba směry
  // paprsku nad skutečnými líci, navíc v každém kroku obě výšky terénu.
  function audit(ids, a, b, radius) {
    const span = a.distanceTo(b);
    if (!span) return;
    for (const [from, to] of [[a, b], [b, a]]) {
      const ray = new Raycaster(from, to.clone().sub(from).normalize(), 0, span);
      check(!ray.intersectObjects(ids.map(id => surfaces[id].mesh), false).length, 'Průnik lícem');
      check(hit(ids, from, to) === Infinity, 'Průnik profilem');
    }
    const safe = clearPrefix(span, radius, u => {
      const p = a.clone().lerp(b, u / span);
      return Math.min(gap(ids, p), ground(p));
    });
    check(safe >= span - 1e-7, 'Nedoložená rezerva: ' + [safe, span, radius]);
  }

  function run(name, source, variant = '') {
    // Odpovědi za validátorem jsou již v záznamu. Smíšené stavy mají
    // v této chůzi stejné kroky při návrhu i zobrazení; výška je jen LOD1.
    const shells = new Map();
    const arm = motion();
    let previous, old, reversed, stop;
    for (const r of source) {
      const { i, t, elapsed, wanted } = r;
      const dt = Math.min(.05, elapsed);
      const eye = new Vector3(...r.eye), end = new Vector3(...r.end);
      if (variant === 'obrat' && t >= 23.95 && t < 25.25) {
        const d = end.sub(eye), yaw = Math.atan2(d.x, d.z);
        reversed ??= { start: yaw, offset: 0 };
        if (t <= 24.6) reversed.offset = 2 * (reversed.start - yaw);
        d.applyAxisAngle(new Vector3(0, 1, 0), reversed.offset * Math.min(1, (25.25 - t) / .65));
        end.add(eye);
      }
      if (variant === 'zoom' && t >= 23 && t < 23.7) end.sub(eye).setLength(3).add(eye);
      if (variant === 'držet-27' && t >= 24) {
        end.sub(eye).setLength(27).add(eye);
        end.y = Math.max(end.y, g.terrain.heightAt(end.x, end.z) + .6);
        if (t >= 28.5) {
          stop ??= { eye: eye.clone(), end: end.clone() };
          eye.copy(stop.eye);
          end.copy(stop.end);
        }
      }
      const length = eye.distanceTo(end);
      if (!shells.has(wanted)) shells.set(wanted, { ids: wanted.split('+'), steps: r.steps });
      const next = shells.get(wanted), before = previous?.visible ?? next;
      // Náhlá koule o poloměru 1 m uprostřed pohledu. I při největším
      // povoleném kroku zůstane střed nového ramene uvnitř koule.
      const ball = variant === 'překážka' && i === 1439 ? eye.clone().lerp(old.camera, .5) : null;
      const separation = (s, p) => Math.min(gap(s.ids, p), ball ? Math.max(0, ball.distanceTo(p) - 1) : Infinity);
      const at = d => eye.clone().lerp(end, d / length);
      // A: přepočet 524 i pro změněný vstup. Původní běhy musejí
      // po jednotlivých krocích souhlasit s čerstvým záznamem.
      if (!old) arm.mount(next);
      else if (old.wanted !== next) check(arm.reply(arm.request(), next), 'Nepřijatá odpověď');
      let a;
      try {
        a = arm.frame(elapsed, s => {
          const limit = Math.min(length, Math.max(0, hit(s.ids, eye, end) - .4));
          return clearPrefix(limit, .5, d => separation(s, at(d)));
        }, (s, d) => {
          if (!old) return true;
          const to = at(d), span = old.camera.distanceTo(to);
          return clearPrefix(span, .48, u => separation(s, old.camera.clone().lerp(to, u / span))) === span;
        });
      } catch (e) {
        if (!ball || e.message !== 'Neprůchodná trajektorie') throw e;
      }
      if (!variant) check(a.visible.ids.join('+') === r.shell && Math.abs(a.distance - r.distance) < 1e-6,
        name + ': neshoda A ' + i);
      const queries = { segments: 0, rays: 0, samples: 0, triangles: 0 };
      function reach(s, from, to, radius) {
        queries.segments++;
        queries.rays += s.ids.length;
        const first = hit(s.ids, from, to);
        if (!first) return -1; // i počátek uvnitř objemu daleko od líců
        return Math.min(first, prefix(from, to, radius, p => {
          queries.samples++;
          for (const id of s.ids) queries.triangles += surfaces[id].triangles.length;
          return Math.min(separation(s, p), ground(p));
        }));
      }
      const b = steer(previous, { eye, end, elapsed, before, wanted: next }, reach, variant !== 'bez-předpovědi');
      if (ball) {
        check((previous.camera.distanceTo(old.camera) + SPEED * dt) / 2 < 1, 'Chybí důkaz neprůchodnosti');
        check(!a && b.rejected && !b.camera, 'Průchod přes náhlou překážku');
        rows.push({ name, i, t, rejected: b.rejected, queries });
        return;
      }
      check(!b.rejected, name + ' ' + i + ': ' + b.rejected);
      const { camera, distance, direction, jump, visible } = b;
      const radial = previous ? distance - previous.distance : 0;
      const turn = previous ? direction.angleTo(previous.direction) : 0;
      check(jump <= SPEED * dt + 1e-7 && turn <= TURN * dt + 1e-7 &&
        radial >= -12 * dt - 1e-7 && radial <= 6 * dt + 1e-7, 'Překročení kroku');
      audit(visible.ids, eye, camera, .48);
      if (before !== visible) audit(before.ids, eye, camera, .48);
      if (previous) {
        audit(before.ids, previous.camera, camera, .48);
        // I při lineární interpolaci obou konců ramene: mezi
        // vzorky vzdálenými do 80 cm stačí u každého rezerva 41 cm.
        const n = Math.ceil(Math.max(jump, eye.distanceTo(previous.eye)) / .8);
        for (let j = 1; j < n; j++) audit(before.ids, previous.eye.clone().lerp(eye, j / n),
          previous.camera.clone().lerp(camera, j / n), .41);
      }
      const shot = name === 'pěšky-60' && i >= 1439 && i <= 1441;
      a.camera = at(a.distance);
      audit(a.visible.ids, eye, a.camera, .48);
      if (old) audit(a.before.ids, old.camera, a.camera, .48);
      if (shot) {
        cam.position.copy(a.camera);
        cam.lookAt(eye);
        draw(a.visible.ids, a.visible.steps, 'A-' + i);
      }
      cam.position.copy(camera);
      cam.lookAt(eye);
      draw(visible.ids, visible.steps, shot ? 'B-' + i : null);
      rows.push({ name, i, t, elapsed, dt, eye: eye.toArray(), end: end.toArray(), length, wanted,
        shell: visible.ids.join('+'), steps: visible.steps, waiting: visible !== next, camera: camera.toArray(),
        jump, radial, distance, angle: direction.angleTo(end.clone().sub(eye)) * 180 / Math.PI,
        miss: camera.distanceTo(end), queries, aDistance: a.distance, aJump: old ? old.camera.distanceTo(a.camera) : 0,
        aRadial: old ? a.distance - old.distance : 0, aMiss: a.camera.distanceTo(end) });
      previous = b;
      old = a;
    }
  }
  for (const [name, source] of Object.entries(input)) run(name, source);
  for (const variant of ['bez-předpovědi', 'obrat', 'zoom', 'držet-27', 'překážka']) run(variant, input['pěšky-60'], variant);
  renderer.dispose();
  return JSON.stringify({ rows, shots });
}

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  console.log(describe(browser));
  await checkRenderer(page);
  // A klonuje kameru až po vstupu do hry, kdy se změní i vzdálená
  // rovina podle výšky nad městem. Kamera na titulní stránce nestačí.
  await startGame(page, { buttonTimeout: 60000 * T });
  await page.waitForFunction(() => window.game?.started && window.game.camera.far === 4200,
    null, { timeout: 60000 * T });
  await clearWeather(page);
  if (!inputs) {
    await page.evaluate(() => window.game.player.spawn(135, -561));
    await page.waitForFunction(() => {
      const g = window.game;
      return g.world.isAreaLoaded(135, -561, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.get('0,-2')?.meshes.some(m => m.visible);
    }, null, { timeout: 60000 * T });
    const result = await page.evaluate(liveCorner);
    console.log('Živá náhrada bez IPR:', result);
    assert.ok(result.avoided > 0 && result.maxJump < .67 && Math.abs(result.distance - 27) < 1e-6);
  } else {
    mkdirSync(out, { recursive: true });
    const { rows, shots } = JSON.parse(await page.evaluate(measure, inputs));
    writeFileSync(out + '/' + engine + '.jsonl', rows.map(r => JSON.stringify(r) + '\n').join(''));
    for (const { label, calls, triangles, png } of shots) {
      const file = engine + '-' + label + '.png', data = Buffer.from(png.split(',')[1], 'base64');
      writeFileSync(out + '/' + file, data);
      if (!label.includes('-')) assert.ok(data.equals(readFileSync(opt('a') + '/' + file)), 'Jiný obraz: ' + label);
      console.log(label, calls, triangles);
    }
    for (const name of new Set(rows.map(r => r.name))) {
      const all = rows.filter(r => r.name === name), ok = all.filter(r => !r.rejected);
      const max = k => Math.max(...ok.map(r => Math.abs(r[k])));
      const sum = k => all.reduce((n, r) => n + r.queries[k], 0);
      const after = name.startsWith('výška') || name === 'ulice' || name === 'dvůr' ? 7 : 24;
      const back = k => ok.find(r => r.t >= after && r[k] < .01)?.t;
      if (name === 'držet-27') {
        assert.ok(ok.at(-1).miss < .01 && Math.abs(ok.at(-1).distance - 27) < 1e-6);
      } else if (after === 24 && name !== 'překážka')
        assert.ok(back('miss') < 28, name + ': chybí návrat');
      console.log(name, { přijato: ok.length, zamítnuto: all.length - ok.length,
        A: [max('aJump'), max('aRadial'), back('aMiss')], B: [max('jump'), max('radial'), back('miss')],
        odchylka: max('angle'), čekání: ok.filter(r => r.waiting).length,
        dotazy: Object.keys(all[0].queries).map(sum), maximum: Math.max(...all.map(r => r.queries.segments)) });
      if (name === 'překážka') {
        assert.equal(all.at(-1).i, 1439);
        assert.equal(ok.length, 1438);
      } else if (name.startsWith('výška')) {
        assert.ok(ok.some(r => r.waiting) && ok.some(r => r.shell === 'far'));
        assert.ok(ok.at(-1).miss < .01 && ok.at(-1).shell === 'ipr1');
      } else if (name === 'pěšky-60') {
        assert.ok(max('aJump') > 25 && max('jump') < .67 && back('miss') < 28);
        assert.ok(ok.some(r => r.steps === 1) && ok.some(r => r.steps === 15));
      }
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
