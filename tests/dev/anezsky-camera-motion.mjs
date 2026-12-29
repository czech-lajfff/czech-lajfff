// #550 · bez --pairs jen živá náhrada, úplná zkouška v dočasné kombinaci
// podle docs/IPR-ANEZSKY-POHYB.md. Žádné zápisy do herní kamery ani budov.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const opt = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const out = opt('out') ?? 'test-results/anezsky-motion';
mkdirSync(out, { recursive: true });
const bytes = opt('pairs') && readFileSync(opt('pairs'));
if (bytes) assert.equal(createHash('sha256').update(bytes).digest('hex'),
  '965c7b11e12c25e3f5a21dacc267cd5aeefc73e296fba9aac8222a84afae2370', 'Jiné pláště nebo profily');

async function measure(pairs) {
  const { motion, shell, clearPrefix } = await import('/tools/ipr-3d/anezsky-motion.mjs');
  const { addDoor, paintDoor, withDoor } = await import('/src/world/lodDither.ts');
  const { GridIndex, bboxOf } = await import('/src/city/spatial.ts');
  const { BufferGeometry, Float32BufferAttribute, Mesh, MeshNormalMaterial, Raycaster, Scene,
    Triangle, Vector3, WebGLRenderer } = await import('/node_modules/.vite/deps/three.js');
  const ray = pairs && (await import('/src/player/cameraBuildingRay.ts')).cameraBuildingRay;
  const g = window.game, c = g.collision;
  const check = (v, msg) => { if (!v) throw Error(msg); };

  // Vazba na živou dlaždici: v obálce nároží není další dům (#662).
  const live = [];
  for (const { geometry: geo } of g.buildings.tiles.get('0,-2').meshes) {
    for (let i = 0; i < Math.min(geo.index.count, geo.drawRange.count); i += 3) {
      const t = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(geo.attributes.position, geo.index.getX(i + j)));
      if (t.every(p => p.x > 120 && p.x < 141 && p.z > -582 && p.z < -558)) live.push(t.map(p => p.toArray()));
    }
  }
  const key = faces => faces.map(t => t.flat().join()).sort().join(';');
  check(live.length === 92 && (!pairs || key(live) === key(pairs.full.faces)), 'Jiná náhrada: ' + live.length);
  const scene = new Scene(), renderer = new WebGLRenderer();
  renderer.setSize(160, 90);
  const surfaces = {};
  for (const [id, { faces, parts }] of Object.entries(pairs ?? { full: { faces: live } })) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(faces.flat(2), 3));
    geometry.computeVertexNormals();
    addDoor(geometry);
    const mesh = new Mesh(geometry, new MeshNormalMaterial());
    withDoor(mesh.material);
    mesh.name = id;
    mesh.frustumCulled = false;
    scene.add(mesh);
    const grid = new GridIndex(16);
    for (const p of parts ?? []) grid.add('0,-2', p, ...bboxOf(p.p));
    const triangles = faces.map(t => new Triangle(...t.map(p => new Vector3(...p))));
    surfaces[id] = { grid, triangles };
  }

  function render(s, cam) {
    for (const m of scene.children) {
      m.visible = s.ids.includes(m.name);
      const far = m.name === 'far' || m.name === 'ipr1';
      paintDoor(m.geometry, 0, m.geometry.attributes.position.count, far ? -s.steps : s.steps);
    }
    renderer.render(scene, cam);
    const { calls, triangles } = renderer.info.render;
    const visible = scene.children.filter(m => m.visible);
    check(calls === s.ids.length && triangles === s.ids.reduce((n, id) => n + surfaces[id].triangles.length, 0),
      'Jiný rozsah kreslení');
    return { visible, calls, triangles };
  }

  const shots = [];
  if (pairs) {
    const cam = g.camera.clone(false);
    cam.position.set(145, 22, -550);
    cam.lookAt(130, 9, -570);
    renderer.setSize(1280, 720);
    for (const s of [shell('full', 'far', 0), shell('ipr0', 'ipr1', 0), shell('ipr0', 'far', 8), shell('full', 'far', 16)]) {
      const { calls, triangles } = render(s, cam);
      shots.push({ id: s.ids.join('+'), calls, triangles, png: renderer.domElement.toDataURL() });
    }
    renderer.setSize(160, 90);
  }

  const tmp = new Vector3();
  function gap(s, p) {
    let d = Infinity;
    for (const id of s.ids) for (const t of surfaces[id].triangles)
      d = Math.min(d, p.distanceToSquared(t.closestPointToPoint(p, tmp)));
    return Math.sqrt(d);
  }
  function faceHit(meshes, from, to) {
    const delta = to.clone().sub(from), length = delta.length();
    const r = new Raycaster(from, delta.normalize(), 0, length);
    return r.intersectObjects(meshes, false)[0]?.distance ?? null;
  }
  const floor = p => {
    const a = c.groundAt(p.x, p.z, p.y);
    return Math.max(a.y + .6, a.water ? a.level + .35 : -Infinity);
  };

  const rows = [];
  const path = [[141, -570], [132.6, -569.5], [133.6, -560], [121, -558], [119.5, -578], [139, -583], [141, -570]];
  async function run(name, steps, anchor) {
    const fixed = !!anchor, high = anchor === 'výška';
    const input = { axis: key => key === 'KeyS' ? 1 : 0, pressed: () => false, isDown: () => false,
      mouseDX: 0, mouseDY: 0, wheel: 0 };
    const player = new g.player.constructor(input, c);
    player.spawn(...path[0]);
    const make = collision => new g.rig.constructor(g.camera.clone(false), input, collision);
    const old = make(c);
    // Stejná orbita, vyhlazení cíle a zoom, ale omezení až nad skutečným 3D ramenem.
    const rig = make({ rayDistance: () => Infinity, groundAt: c.groundAt.bind(c) });
    const cam = rig.camera;
    const corner = cam.near * Math.hypot(1, Math.tan(cam.fov * Math.PI / 360) * Math.hypot(1, cam.aspect));
    check(corner < .48, 'Jiná blízká rovina');
    for (const r of [rig, old]) {
      const z = anchor === 'dvůr' ? -561 : -589;
      r.target.copy(fixed ? new Vector3(135, high ? 21 - r.height : c.groundAt(135, z).y, z) : player.pos);
      r.snap();
      r.distance = r.targetDistance = fixed ? 46 : 6;
      r.yaw = fixed && z === -589 ? Math.PI : 0;
      r.pitch = high ? -.24 : anchor === 'ulice' ? .51 : fixed ? .78 : .25;
    }
    const low = shell('ipr0', 'ipr1', high ? 16 : 0), fallback = shell('full', 'far', high ? 16 : 0);
    const arm = motion();
    arm.mount(pairs ? low : fallback);
    // Odpovědi za validátorem #518; starý úspěch po 404, přerušení
    // přípravy i návratu, pozdní 404 po úspěchu. Čas v simulaci, ne v síti.
    const events = fixed ? [
      [.2, fallback], [.6, low], [1.4, fallback], [5, low], [6, fallback], [7, low],
    ] : [
      [1, fallback], [2, shell('full', 'far', 1)], [3, shell('ipr0', 'far', 15)],
      [5, shell('core', 'ipr1', 8)], [7, low], [10, shell('core', 'far', 16)],
      [13, shell('ipr0', 'ipr1', 8)], [16, fallback], [19, low], [23, fallback], [27, low],
    ];
    let stamp = performance.now(), immediate, eased;
    let prev, last, late, t = 0, walked = 0, point = 1, i = 0;
    while (fixed ? t < 14 : point < path.length) {
      check(t < 50, name + ': neprůchozí úsek ' + point + ' na ' + player.pos.toArray());
      // Poslední běh opravdu po jednom snímku rAF za běhu hry.
      const now = steps ? stamp : await new Promise(requestAnimationFrame);
      const elapsed = steps ? steps[i % steps.length] : Math.max(0, (now - stamp) / 1000);
      stamp = now;
      i++;
      const dt = Math.min(.05, elapsed);
      t += dt;
      let event = '';
      if (pairs && events.length && t >= events[0][0]) {
        const [, next] = events.shift();
        late = { ticket: arm.request(), obsolete: next === low ? fallback : low };
        const current = arm.request();
        check(arm.reply(current, next), 'Odmítnutá odpověď');
        event = next.ids.join('+');
      } else if (late) {
        check(!arm.reply(late.ticket, late.obsolete), 'Pozdní odpověď');
        late = null;
        event = 'pozdní';
      }
      if (!fixed) {
        const [x, z] = path[point], start = player.pos.clone();
        const dx = x - start.x, dz = z - start.z;
        player.update(dt, Math.atan2(dx, dz));
        walked += start.distanceTo(player.pos);
        if (Math.hypot(x - player.pos.x, z - player.pos.z) < .22) point++;
        input.mouseDX = -(1.2 * Math.sin(.47 * t) + .4 * t - rig.yaw) / .0025;
        input.mouseDY = (.38 + .53 * Math.sin(.93 * t) - rig.pitch) / .0022;
        for (const r of [rig, old]) {
          r.target.copy(player.pos);
          r.targetDistance = t < 4 || t > 24 ? 6 : 27;
        }
      }
      old.update(dt);
      rig.update(dt);
      const eye = rig.smoothTarget.clone();
      eye.y += rig.height;
      const end = cam.position.clone(), length = end.distanceTo(eye);
      const at = d => eye.clone().lerp(end, d / length);
      const limits = new Map();
      function limit(s) {
        const hit = ray ? Math.min(...s.ids.map(id => ray(eye, end, surfaces[id].grid).hit ?? Infinity))
          : faceHit(scene.children, eye, end) ?? Infinity;
        check(hit !== 0, 'Oko uvnitř pláště');
        const allowed = hit === Infinity ? length : Math.max(0, hit - .4);
        const safe = clearPrefix(allowed, .5, d => gap(s, at(d)));
        limits.set(s, { hit: hit === Infinity ? null : hit, allowed, safe });
        return safe;
      }
      const frame = arm.frame(elapsed, limit, (s, d) => {
        if (!prev) return true;
        const to = at(d), span = prev.distanceTo(to);
        return clearPrefix(span, .48, u => gap(s, prev.clone().lerp(to, u / span))) === span;
      });
      // Záporná kontrola: nový plášť hned, ale zkrácení jen 12 m/s.
      // Při druhém měření bez vyhlazení vznikne místo průniku střih.
      const target = limits.get(frame.wanted).allowed;
      const jump = immediate === undefined ? 0 : target - immediate;
      immediate = target;
      eased = Math.max(target, (eased ?? target) - 12 * dt);
      const proposal = scene.children.filter(m => frame.wanted.ids.includes(m.name));
      const proposedHit = faceHit(proposal, eye, end);
      const unsafe = proposedHit !== null && eased > proposedHit + .001;
      const { visible: s, distance } = frame;
      cam.position.copy(at(distance));
      cam.lookAt(distance ? eye : eye.clone().sub(end.clone().sub(eye)));
      const { visible, calls, triangles } = render(s, cam);
      const ref = faceHit(visible, eye, end);
      const { hit, allowed, safe } = limits.get(s);
      const error = hit === null || ref === null ? (hit === ref ? 0 : Infinity) : Math.abs(hit - ref);
      const proposalError = proposedHit === null ? target - length : target - Math.max(0, proposedHit - .4);
      const oldHit = faceHit(visible, eye, old.camera.position);
      const speed = prev && dt ? prev.distanceTo(cam.position) / dt : 0;
      const radial = prev && dt ? (distance - last) / dt : 0;
      const margin = cam.position.y - floor(cam.position);
      const through = faceHit(visible, eye, cam.position) !== null;
      const sweep = scene.children.filter(m => frame.before.ids.includes(m.name));
      const crossed = prev && (faceHit(sweep, prev, cam.position) !== null || faceHit(sweep, cam.position, prev) !== null);
      const row = { name, i, t, elapsed, dt, point, walked, event, eye: eye.toArray(), end: end.toArray(),
        camera: cam.position.toArray(), shell: s.ids.join('+'), steps: s.steps, waiting: frame.waiting,
        wanted: frame.wanted.ids.join('+'), target, jump, eased, proposedHit, unsafe,
        length, hit, ref, error, proposalError, retries: frame.retries, allowed, safe, distance, speed, radial, margin, gap: gap(s, cam.position),
        old: eye.distanceTo(old.camera.position), oldHit, through, crossed: !!crossed, calls, triangles };
      check(error < .001 && Math.abs(proposalError) < .001 && !through && !crossed && margin >= -1e-6 && row.gap >= .49999 &&
        distance <= safe && radial <= 6.00001 && Number.isFinite(speed), JSON.stringify(row));
      rows.push(row);
      prev = cam.position.clone();
      last = distance;
    }
    player.avatar.dispose();
  }
  for (const [name, dt] of [['30', [1 / 30]], ['60', [1 / 60]], ['pauza', [1 / 120, .021, .04, .8, 0]]]) {
    await run('pěšky-' + name, dt, false);
    if (pairs) await run('výška-' + name, dt, 'výška');
  }
  if (pairs) {
    for (const anchor of ['ulice', 'dvůr']) await run(anchor, [1 / 60], anchor);
    await run('výška-rAF', null, 'výška');
  }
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
  await startGame(page, { buttonTimeout: 60000 * T });
  const wait = fn => page.waitForFunction(fn, null, { timeout: 60000 * T });
  await wait(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.player.spawn(135, -561);
  });
  await wait(() => {
    const g = window.game;
    return g.world.isAreaLoaded(135, -561, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      g.buildings.tiles.get('0,-2')?.meshes.some(m => m.visible) && !g.terrain.uploading;
  });
  await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
  const { rows, shots } = JSON.parse(await page.evaluate(measure, bytes ? JSON.parse(bytes) : null));
  const prefix = out + '/' + engine;
  writeFileSync(prefix + '.jsonl', rows.map(r => JSON.stringify(r) + '\n').join(''));
  for (const { id, calls, triangles, png } of shots) {
    console.log(id, calls, triangles);
    writeFileSync(prefix + '-' + id + '.png', Buffer.from(png.split(',')[1], 'base64'));
  }
  assert.deepEqual(errors, []);
  for (const name of new Set(rows.map(r => r.name))) {
    const a = rows.filter(r => r.name === name), last = a.at(-1);
    const max = k => Math.max(...a.map(r => r[k]));
    const min = k => Math.min(...a.map(r => r[k]));
    console.log(name, { n: a.length, trasa: last.walked, chyba: max('error'), mezera: min('gap'),
      zasunuti: min('radial'), navrat: max('radial'), rychlost: max('speed'),
      prunikPriDobihani: a.filter(r => r.unsafe).length, skok: min('jump'),
      cekani: a.filter(r => r.waiting).length, puvodniPrunik: a.filter(r => r.oldHit !== null).length });
    if (name.startsWith('výška')) {
      assert.ok(a.some(r => r.unsafe) && min('jump') < -36.56);
      assert.ok(Math.abs(46 - min('target') - 36.564026) < .001);
      assert.ok(a.some(r => r.shell === 'far') && a.some(r => r.waiting && r.shell === 'ipr1'));
      assert.ok(min('radial') >= -12.00001 && last.shell === 'ipr1' && last.distance > 45.999);
    } else if (name === 'ulice' || name === 'dvůr') {
      assert.ok(min('jump') < -30 && a.some(r => r.shell === 'full') && last.shell === 'ipr0');
    } else {
      assert.ok(last.walked > 75 && min('distance') < 6 && max('distance') > 6);
      if (bytes) for (const id of ['full', 'full+far', 'ipr0+far', 'core+ipr1', 'ipr0+ipr1'])
        assert.ok(a.some(r => r.shell === id), 'Chybí ' + id);
    }
  }
} finally {
  await browser.close();
}
