// #550 · server B a reprodukce: docs/IPR-ANEZSKY-VYSKY.md.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const arg = key => process.argv.find(a => a.startsWith('--' + key + '='))?.slice(key.length + 3);
// tests/select.mjs spouští bez parametrů skutečný základ, bez závislosti na ZIP.
if (arg('mode') === undefined) process.argv.push('--mode=main');
const mode = arg('mode'), out = arg('out') ?? 'test-results/anezsky-vysky';
assert.ok(mode === 'main' || arg('srovnat'), 'Chybí --srovnat s měřením A');
const strict = process.argv.includes('--strict');
if (strict) assert.equal(mode, 'davka');
const name = process.argv.includes('--no-multidraw') ? mode + '-fallback' : mode;
const key = '0,-2';
const path = [
  [139.3, -587.8],
  [140.8, -580.8],
  [145.4, -563.8],
  [136, -565],
];
const ridges = [
  [126.8, 12.3, -572.9],
  [127.4, 12.3, -565.5],
  [135.1, 12.3, -574.8],
];

async function probes(key) {
  const g = window.game,
    c = g.collision,
    b = g.buildings;
  const { hash01 } = await import('/src/core/util.ts');
  const { Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
  const { meshes, infos } = b.tiles.get(key);
  const { rec, top, base, passage, arcades } = infos.find(o => o.rec.id === 142216485);
  if (passage || arcades?.length) throw new Error('Změna průchodu');
  const doors = [3926969670, 13061039813, 354686108].map(id => {
    const seed = 1 + Math.floor(hash01(id) * 1e6);
    const entries = g.places.doors.filter(d => d.tile === key && d.seed === seed);
    return {
      id,
      entries: entries.map(({ x, z, type }) => {
        let spot = null;
        for (let r = 0; r < 2.2 && !spot; r += 0.05)
          for (let i = 0; i < 128 && !spot; i++) {
            const a = (i * Math.PI) / 64;
            spot = c.freeSpot(x + r * Math.cos(a), z + r * Math.sin(a), 0.35, 0);
          }
        return { x, z, type, spot };
      }),
    };
  });
  const samples = [];
  const eaves = [];
  // Paprsek proti čelům po skutečných indexech, nejen proti 2,5D obrysu.
  const sight = (a, b, y) => {
    const start = new Vector3(a[0], y, a[1]),
      end = new Vector3(b[0], y, b[1]);
    return (
      new Raycaster(start, end.clone().sub(start).normalize(), 0, start.distanceTo(end)).intersectObjects(meshes, false)[0]
        ?.distance ?? null
    );
  };
  for (let i = 0; i < rec.p.length; i += 2) {
    const j = (i + 2) % rec.p.length;
    const dx = rec.p[j] - rec.p[i],
      dz = rec.p[j + 1] - rec.p[i + 1],
      l = Math.hypot(dx, dz);
    const x = rec.p[i] + dx / 2,
      z = rec.p[i + 1] + dz / 2;
    const offset = d => [x + (d * dz) / l, z - (d * dx) / l];
    const heights = [4, 7.8, 10, 12.31, 14, 16, 18.5, 18.6, 18.73, 20].map(y => ({
      y,
      inside: c.inside(...offset(-0.3), y),
      body: c.resolve(...offset(0.1), 0.35, y).hit,
      ray: c.rayDistance(...offset(1), ...offset(-1), y),
    }));
    samples.push({ x, z, heights });
    eaves.push(heights.map(h => sight(offset(1), offset(-1), h.y)));
  }

  // Zkušební instance nad živou kolizí. Pád nad hřebenem není skok ze země.
  const input = {
    axis: (_, pos) => +(pos === 'KeyW'),
    isDown: () => false,
    pressed: () => false,
    uiOpen: false,
    mouseDX: 0,
    mouseDY: 0,
  };
  const player = new g.player.constructor(input, c);
  function step(y) {
    player.pos.set(135, y, -571.35);
    player.vel.set(0, 0, -2.4);
    player.onGround = false;
    for (let i = 0; i < 16; i++) player.update(1 / 60, Math.PI);
    return player.pos.toArray();
  }
  const fall = [14, 20].map(step);
  player.spawn(135, -561);
  input.axis = () => 0;
  player.onGround = true;
  let jump = 0;
  for (let i = 0; i < 45; i++) {
    input.pressed = code => i === 0 && code === 'Space';
    player.update(1 / 60, 0);
    jump = Math.max(jump, player.pos.y);
  }
  player.avatar.dispose();

  // CameraRig porovnává vodorovnou délku s šikmým ramenem. Oddělit toto
  // zkrácení základu od zásahu zdi; kontrola vrací délku prázdného paprsku.
  const target = new Vector3(135, c.groundAt(135, -561).y, -561);
  const eye = target.clone();
  eye.y += 1.7;
  const rig = new g.rig.constructor(g.camera.clone(false), input, c);
  rig.target.copy(target);
  rig.snap();
  rig.yaw = 0;
  function orbit(distance, pitch) {
    rig.distance = rig.targetDistance = distance;
    rig.pitch = pitch;
    rig.collision = c;
    rig.update(1 / 60);
    const actual = rig.camera.position.distanceTo(eye);
    rig.collision = { groundAt: c.groundAt.bind(c), rayDistance: (x, z, u, v) => Math.hypot(x - u, z - v) };
    rig.update(1 / 60);
    const empty = rig.camera.position.distanceTo(eye);
    const dir = rig.camera.position.clone().sub(eye).normalize();
    const hit = new Raycaster(eye, dir, 0, empty).intersectObjects(meshes, false)[0];
    return { distance, pitch, rayY: eye.y + (Math.sin(pitch) * distance) / 2, actual, empty, surface: hit?.distance ?? null };
  }
  const orbitTests = [orbit(6, 0.25), orbit(27, 0.78), orbit(46, 0.78)];
  return {
    collision: {
      samples,
      fall,
      jump,
      doors,
      base,
      top,
      eye: eye.toArray(),
      courtyard: c.freeSpot(135, -565, 0.35, 0),
      groundUnderRoof: c.groundAt(135, -575, 14).y,
    },
    orbitTests,
    eaves,
  };
}

// V samostatném cíli číst masky skutečných nočních shaderů, nikoliv odhad z jasu JPG.
// Výběr ze skutečného indexu workeru. Přízemí jako kladná kontrola obou materiálů.
async function panes([key, active]) {
  const { BufferGeometry, Float32BufferAttribute, Mesh, Scene, WebGLRenderTarget } = await import(
    '/node_modules/.vite/deps/three.js'
  );
  const g = window.game,
    b = g.buildings,
    r = g.renderer,
    lod = b.lod[0];
  const id = b.lodTiles.find(t => t.key === key).ids[0];
  const range = lod.getGeometryRangeAt(lod.getGeometryIdAt(id));
  const parts = [
    b.tiles.get(key).meshes.map(m => [m.geometry, 0, m.geometry.index.count]),
    [[lod.geometry, range.indexStart, range.indexCount]],
  ];
  const result = [];
  for (const [level, list] of parts.entries()) {
    if (!active && level) continue; // A nemá výplně IPR, pouze referenční fasádu.
    const mat = level ? b.lodMaterial : b.material;
    const mask = mat.clone();
    if (!Object.hasOwn(mat.defines, 'NIGHT_ON')) throw new Error('Nevykresluje se noční varianta');
    mask.defines = { ...mat.defines };
    mask.customProgramCacheKey = () => 'anezka-' + level;
    mask.onBeforeCompile = (sh, renderer) => {
      mat.onBeforeCompile(sh, renderer);
      const color = level ? 'lodWin, step(0.1, lodLight.r)' : 'isWin, step(0.1, lit)';
      sh.fragmentShader = sh.fragmentShader.replace(/}\s*$/, 'gl_FragColor = vec4(' + color + ', 1., 1.);\n}');
    };
    for (const fill of active ? [false, true] : [false]) {
      const geo = new BufferGeometry();
      const names = level ? ['position', 'normal', 'color'] : ['position', 'normal', 'color', 'aFac'];
      const arrays = names.map(() => []);
      for (const [geom, start, count] of list) {
        const p = window.iprLodView(geom.attributes.position), { normal } = geom.attributes;
        for (let j = start; j < start + count; j += 3) {
          const vertices = [0, 1, 2].map(k => geom.index.getX(j + k));
          if (
            !vertices.every(
              i =>
                p.getX(i) > 121 && p.getX(i) < 140 && p.getZ(i) > -581 && p.getZ(i) < -559 && Math.abs(normal.getY(i)) < 0.00001
            )
          )
            continue;
          if (fill !== vertices.every(i => p.getY(i) > 7.899)) continue;
          names.forEach((name, k) => {
            const a = geom.attributes[name];
            for (const i of vertices) for (let n = 0; n < a.itemSize; n++) arrays[k].push(a.getComponent(i, n));
          });
        }
      }
      names.forEach((name, k) => geo.setAttribute(name, new Float32BufferAttribute(arrays[k], list[0][0].attributes[name].itemSize)));
      // materiál bloků LOD čte pozice (i se středem ve `w`) z `aTile`
      if (level) geo.setAttribute('aTile', geo.attributes.position);
      const scene = new Scene();
      scene.add(new Mesh(geo, mask));
      const target = new WebGLRenderTarget(1280, 720),
        pixels = new Uint8Array(1280 * 720 * 4);
      const prev = r.getRenderTarget();
      let dark = 0,
        lit = 0,
        seen = 0;
      const halves = [];
      try {
        r.setRenderTarget(target);
        r.render(scene, g.camera);
        r.readRenderTargetPixels(target, 0, 0, 1280, 720, pixels);
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 2] !== 255) continue;
          seen++;
          if (pixels[i] > 127) {
            if (pixels[i + 1] > 127) lit++;
            else dark++;
          }
        }
        // Prostřední osa prvního patra každého křídla do dvora. Vzorky
        // uvnitř okna, mimo rám: při řezu podél osy zůstane jen jedna půlka.
        if (!level && !fill) {
          const rec = b.tiles.get(key).infos.find(o => o.rec.id === 142216485).rec;
          for (const i of [0, 2]) {
            const a = g.camera.position.clone().set(rec.p[i], 6.7, rec.p[i + 1]);
            const d = a
              .clone()
              .set(rec.p[i + 2], 6.7, rec.p[i + 3])
              .sub(a);
            halves.push(
              [-0.3, 0.3].map(offset => {
                const ndc = a
                  .clone()
                  .addScaledVector(d, 0.5 + offset / d.length())
                  .project(g.camera);
                const j = 4 * (1280 * Math.floor((ndc.y + 1) * 360) + Math.floor((ndc.x + 1) * 640));
                if (pixels[j + 2] !== 255) throw new Error('Vzorek mimo fasádu');
                return pixels[j] > 127;
              })
            );
          }
        }
      } finally {
        r.setRenderTarget(prev);
        target.dispose();
        geo.dispose();
      }
      result.push({ level, fill, triangles: arrays[0].length / 9, seen, dark, lit, halves });
    }
    mask.dispose();
  }
  return result;
}

async function night(page, active) {
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 22 * 3600;
    g.rig.update = () => {
      g.camera.position.set(141, 6, -558);
      g.camera.lookAt(131, 8, -570);
    };
  });
  await page.waitForFunction(() => window.game.buildings.night.value > 0.5, null, { timeout: 90_000 });
  const frames = [];
  for (const step of [0, 8, 16]) {
    const { image, near, far, steps } = await page.evaluate(
      ([key, step]) => {
        const g = window.game,
          b = g.buildings,
          c = g.camera;
        // Neměníme pohled, jen polohu pro výběr úrovně detailu.
        b.updateLod(c.position.clone().setY(30 + b.doorEnd - 28 + (step * 28) / 16), 1800, b.doorEnd);
        const entry = b.activeDoors.find(d => d.key === key);
        const near = b.tiles.get(key).meshes.some(m => m.visible),
          far = b.lod[0].getVisibleAt(entry.id);
        g.renderer.render(g.scene, c);
        const image = g.renderer.domElement.toDataURL('image/jpeg', 0.92).split(',')[1];
        b.updateLod(c.position, 1800, b.doorEnd);
        return { image, near, far, steps: entry.steps };
      },
      [key, step]
    );
    assert.deepEqual([near, far, steps], [step < 16, step > 0, step]);
    writeFileSync(out + '/' + name + '-noc-' + step + '.jpg', Buffer.from(image, 'base64'));
    frames.push(steps);
  }
  const masks = await page.evaluate(panes, [key, active]);
  console.log('Noc', frames, JSON.stringify(masks));
  for (const m of masks) {
    assert.ok(m.seen && m.triangles === (m.fill ? 18 : 12));
    if (!m.fill) assert.ok(m.dark && m.lit, 'Chybí kladná kontrola skel');
  }
  await page.evaluate(() => {
    window.game.time.seconds = 13 * 3600;
  });
  return masks;
}

async function visit(page) {
  const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 180_000 });
  await page.evaluate(() => {
    const g = window.game;
    delete g.rig.update;
    g.player.spawn(145, -2600);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await wait(k => !window.game.world.tiles.has(k) && !window.game.buildings.tiles.has(k), key);
  console.log('Dlaždice uvolněna');
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(145, -555);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await wait(k => {
    const g = window.game;
    return g.buildings.tiles.has(k) && g.world.isAreaLoaded(145, -555, 600) && !g.world.pendingApply;
  }, key);
}

// Na A zkusit stejnou cestu jako ve společném skriptu na B.
async function walkBase(page) {
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, path[0]);
  for (const [x, z] of [...path.slice(1), ...path.slice(0, -1).reverse()]) {
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(
        ([x, z]) => {
          const g = window.game,
            p = g.player.pos;
          g.rig.yaw = Math.atan2(x - p.x, z - p.z);
          return Math.hypot(x - p.x, z - p.z) < 1 && Math.abs(g.collision.groundAt(p.x, p.z).y - p.y) < 0.3;
        },
        [x, z],
        { timeout: 72_000 }
      );
    } finally {
      await page.keyboard.up('KeyW');
      await page.keyboard.up('ShiftLeft');
    }
  }
}

// Nejen vzdálenost od značky: po návratu musí hráč stát mimo budovu.
async function enter(page, doors) {
  const exits = [];
  for (const { id, entries } of doors) {
    assert.equal(entries.length, 1);
    const [{ x, z, type, spot }] = entries;
    assert.ok(spot);
    await page.evaluate(({ x, z }) => {
      const g = window.game;
      g.player.spawn(x, z);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, spot);
    await page.waitForFunction(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'));
    console.log('Vstup', id, type, spot);
    await page.keyboard.press('KeyE');
    await page.waitForFunction(type => window.game.interiors.current?.type === type && !window.game.fading, type);
    await page.evaluate(() => window.game.interiors.exit());
    await page.waitForFunction(() => window.game.outdoors && window.game.canTravel);
    const exit = await page.evaluate(() => {
      const { player, collision } = window.game;
      const { x, y, z } = player.pos;
      return { x, z, inside: collision.inside(x, z, y), free: !!collision.freeSpot(x, z, 0.35, 0) };
    });
    assert.ok(Math.hypot(exit.x - x, exit.z - z) < 4);
    console.log('E a návrat', id, type, exit);
    exits.push({ id, ...exit });
  }
  return exits;
}

async function inspect(page, { active }) {
  page.setDefaultTimeout(90_000);
  const before = await page.evaluate(probes, key);
  const { collision, orbitTests, eaves } = before;
  console.log('Kolize', collision.samples[0], collision.fall, collision.jump, JSON.stringify(collision.doors), orbitTests);
  assert.ok(collision.courtyard && collision.jump > collision.eye[1] - 1.2 && collision.jump < 7.9);
  for (const [i, { heights }] of collision.samples.entries())
    for (const [j, h] of heights.entries()) {
      if (h.y <= 7.8) assert.ok(eaves[i][j] !== null, 'Chybí líc stěny');
      if (active && h.y > 12.3) assert.equal(eaves[i][j], null, 'Geometrie nad hřebenem');
      if (h.y <= 7.8) assert.ok(h.inside && h.body && Math.abs(h.ray - 1) < 0.001);
      if (h.y > collision.top) assert.ok(!h.inside && !h.body && Math.abs(h.ray - 2) < 0.001);
    }
  const masks = active || mode === 'main' ? await night(page, active) : [];
  await page.setViewportSize({ width: 800, height: 450 });
  await visit(page);
  assert.deepEqual(await page.evaluate(probes, key), before, 'Odchod a návrat změnil scénu');
  console.log('Návrat do dlaždice');
  if (mode === 'main') {
    await walkBase(page);
    console.log('Pěšky tam a zpět');
  }
  const exits = active || mode === 'main' ? await enter(page, collision.doors) : [];
  if (active) assert.deepEqual(exits, JSON.parse(readFileSync(arg('srovnat'))).observation.exits);
  return { collision, orbitTests, eaves, masks, exits };
}

await checkIprBuildingBatch({
  label: 'anezsky-vysky',
  tile: [0, -2],
  previous: [],
  ridges,
  inspect,
  views: [
    ['ulice', [127, null, -592], [129, 9, -575]],
    ['stit', [155, 9, -580], [138, 11, -576]],
    ['nadhled', [148, 31, -553], [129, 9, -570]],
    ['dvur', [145, null, -555], [129, 8, -570]],
  ],
  route: path,
  walkViewport: { width: 800, height: 450 },
});

if (strict) {
  const { collision, orbitTests, masks, exits } = JSON.parse(readFileSync(out + '/' + name + '.json')).observation;
  const defects = [];
  for (const d of exits) if (d.inside || !d.free) defects.push('Také na základu: návrat za zeď ' + d.id);
  for (const m of masks) {
    if (m.fill && (m.lit || m.dark)) defects.push('Okna ve výplni LOD' + m.level);
    if (m.halves.some(([a, b]) => a !== b)) defects.push('Svisle uříznuté okno do dvora');
  }
  if (collision.samples.some(s => s.heights.some(h => h.y > 12.3 && (h.inside || h.body || h.ray < 1.999)))) {
    defects.push('Kolize nad hřebenem');
  }
  if (orbitTests.some(o => o.surface === null && o.actual < o.empty - 0.01)) defects.push('Kamera narazila ve volném prostoru');
  assert.deepEqual(defects, [], 'Nevydávat');
}
