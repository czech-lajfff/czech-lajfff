// Studený start a první použití programů bloků (#550). Spustit jednou na proces.
// A: --pred --out=… proti main po #676. B: bez --pred, volitelně --srovnat=adresář-A.
// Podrobný postup a význam časů: docs/IPR-LOD1-PREDKOMPILACE.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { checkRenderer, describe, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const before = process.argv.includes('--pred');
const out = option('out'), reference = option('srovnat');
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const startLoad = loadavg();

// Zachytit přiřazení před Game.preload. Neptat se ovladače na zdroje, stav ani log navíc.
function installProbe() {
  Object.defineProperty(window, 'game', {
    configurable: true,
    set(game) {
      Object.defineProperty(window, 'game', { value: game, writable: true });
      const { renderer: r, buildings: b } = game;
      const gl = r.getContext();
      const programs = new Map(), sources = new WeakMap();
      const q = window.lodProbe = { compiles: [], programs: [], draws: [], frames: [], uploads: [] };
      let phase = 'priprava';
      const wrap = (object, key, fn) => {
        const original = object[key].bind(object);
        object[key] = (...args) => fn(original, ...args);
      };
      wrap(gl, 'shaderSource', (run, shader, text) => {
        if (text.includes('vLodP')) sources.set(shader, text);
        return run(shader, text);
      });
      wrap(gl, 'compileShader', (run, shader) => {
        if (sources.has(shader)) q.compiles.push(phase);
        return run(shader);
      });
      wrap(gl, 'attachShader', (run, program, shader) => {
        const source = sources.get(shader);
        if (source?.includes('gl_FragColor')) {
          const key = [source.includes('#define NIGHT_ON') ? 'noc' : 'den',
            source.includes('#define USE_COLOR_ALPHA') ? 'RGBA' : 'RGB',
            source.includes('vLodDoor') ? 'prolnuti' : 'plny'].join('/');
          programs.set(program, { key });
        }
        return run(program, shader);
      });
      wrap(gl, 'linkProgram', (run, program) => {
        const entry = programs.get(program);
        if (entry) q.programs.push(Object.assign(entry, { linked: phase }));
        return run(program);
      });
      // three r180 čte log při první inicializaci uniformů/atributů.
      wrap(gl, 'getProgramInfoLog', (run, program) => {
        const entry = programs.get(program);
        const t = performance.now(), log = run(program);
        if (entry && !entry.first) Object.assign(entry, { first: phase, logMs: performance.now() - t });
        return log;
      });
      wrap(gl, 'bufferData', (run, target, data, ...rest) => {
        if (target !== gl.ELEMENT_ARRAY_BUFFER || data !== b.lod?.[0].geometry.index?.array) return run(target, data, ...rest);
        const t = performance.now();
        run(target, data, ...rest);
        q.uploads.push({ phase, bytes: data.byteLength, ms: performance.now() - t });
      });
      wrap(game.interiors, 'prewarm', (run, ...args) => {
        phase = 'interiery';
        return run(...args);
      });
      wrap(game.world, 'loadFar', (run, ...args) => {
        phase = 'loadFar';
        q.preloaded = r.info.programs.length;
        return run(...args);
      });
      wrap(r, 'renderBufferDirect', (run, camera, scene, geo, mat, obj, group) => {
        if (obj.parent !== b.lodGroup) return run(camera, scene, geo, mat, obj, group);
        const { calls, triangles } = r.info.render;
        const t = performance.now();
        run(camera, scene, geo, mat, obj, group);
        const ms = performance.now() - t;
        const { program } = r.properties.get(mat).currentProgram;
        const entry = programs.get(program);
        q.draws.push({ phase, name: obj.name, key: entry?.key, linked: entry?.linked, ms,
          calls: r.info.render.calls - calls, triangles: r.info.render.triangles - triangles });
      });

      window.startProbe = () => {
        game.time.paused = true;
        game.city.realWeather = false;
        const steps = ['den', 'den2', 'noc', 'noc2', 'prolnuti-noc', 'prolnuti-den', 'den3', 'noc3'];
        game.rig.update = () => {
          const d = phase.startsWith('prolnuti') ? -17 : 0;
          game.camera.position.set(d, 85, d);
          game.camera.lookAt(-750, 25, -410);
        };
        // Drž určenou dlaždici uprostřed skutečného pásu prolnutí i při změnách
        // výchozího dosahu LOD0. Geometrii, výběr úrovní ani materiály nenahrazujeme.
        wrap(b, 'updateLod', (run, cam, farDist, detailRange, ...args) => {
          const fade = phase.startsWith('prolnuti');
          const end = fade ? b.tileDist(-2, -2, cam) + 14 : detailRange;
          return run(cam, farDist, end, ...args);
        });
        wrap(game, 'frame', (run, time) => {
          if (!steps.length) {
            r.setAnimationLoop(null);
            q.final = r.info.programs.length;
            phase = 'obrazy';
            return;
          }
          phase = steps.shift();
          game.cullTimer = 0;
          game.time.seconds = (phase.includes('noc') ? 22 : 13) * 3600;
          game.city.weather.force('clear', 48, true);
          const t = performance.now();
          run(time);
          q.frames.push({ phase, ms: performance.now() - t, live: r.info.programs.length,
            doors: b.activeDoors.find(d => d.key === '-2,-2')?.steps });
        });
      };
    },
  });
}

// Až po měření: izolovat bloky od pohybu postav, provozu a HUD.
async function capture({ view, night }) {
  const g = window.game, b = g.buildings, c = g.camera, r = g.renderer;
  for (const o of g.scene.children) o.visible = o === b.lodGroup || o.isLight || o === g.sky.sun.target;
  const d = view === 'prolnuti' ? -17 : 0;
  c.position.set(d, 85, d);
  c.lookAt(-750, 25, -410);
  if (view === 'klarov') {
    c.position.set(-771, 27.4, -431.8);
    c.lookAt(-763.5, 23.5, -421.4);
  }
  g.time.seconds = (night ? 22 : 13) * 3600;
  g.city.lamps.on.value = night ? 1 : 0;
  g.sky.update(g.time.dayFraction, g.player.pos, c.position, g.city.solar(), g.city.moon(), 0);
  g.applyViewLighting(c, g.time.hours, 0);
  b.lodScale = 1;
  b.updateLod(c.position, 3500, view === 'klarov' ? 0 : 700);
  b.lod[0].visible = view !== 'rgb';
  r.render(g.scene, c);
  const gl = r.getContext(), { width, height } = r.domElement;
  const data = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
  const png = r.domElement.toDataURL().split(',')[1];
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return { png, rgba: Array.from(hash, x => x.toString(16).padStart(2, '0')).join(''), width, height,
    calls: r.info.render.calls, triangles: r.info.render.triangles };
}

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.addInitScript(installProbe);
  await page.goto(url.href);
  const renderer = await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 120_000 });
  await page.waitForFunction(() => game.world.lodDone && !game.world.iprQueue.size, null, { timeout: 120_000 });
  await page.evaluate(() => startProbe());
  await startGame(page, { ready: false });
  await page.waitForFunction(() => lodProbe.final, null, { timeout: 90_000 });

  const images = {};
  if (out) mkdirSync(out, { recursive: true });
  if (out || reference) {
    for (const view of ['cele', 'klarov', 'rgb', 'prolnuti']) for (const night of [false, true]) {
      const key = view + (night ? '-noc' : '-den');
      const { png, ...image } = await page.evaluate(capture, { view, night });
      images[key] = image;
      if (out) writeFileSync(join(out, key + '.png'), Buffer.from(png, 'base64'));
    }
  }
  const q = await page.evaluate(() => ({ ...lodProbe, load: game.loadStats, fallback: game.multiDrawFallback.active,
    glError: game.renderer.getContext().getError() }));
  const result = { ...q, browser: describe(browser), renderer, mode: url.search, startLoad, endLoad: loadavg(), images, errors };
  if (out) writeFileSync(join(out, 'data.json'), JSON.stringify(result, null, 2));
  console.log(result.browser, url.search, 'náhrada:', q.fallback, 'programů:', q.preloaded, '→', q.final);
  console.table(q.programs);
  console.log('Nahrání indexů LOD1:', q.uploads);
  assert.deepEqual(errors, []);
  assert.equal(q.glError, 0);
  assert.ok(q.uploads.some(u => u.bytes > 0), 'Chybí první nahrání indexů LOD1');
  if (url.searchParams.get('multidraw') === '0') assert.ok(q.fallback);
  assert.equal(q.compiles.filter(phase => phase === 'priprava').length, before ? 8 : 12);
  assert.equal(q.compiles.filter(phase => phase !== 'priprava').length, before ? 8 : 0);
  const keys = ['den', 'noc'].flatMap(day => [day + '/RGB/plny', day + '/RGBA/plny', day + '/RGBA/prolnuti']);
  const prepared = before ? keys.filter(k => k.includes('/RGB/')).flatMap(k => [k, k.replace('plny', 'prolnuti')]) : keys;
  const ready = q.programs.filter(p => p.linked === 'priprava' && p.first === 'priprava');
  assert.deepEqual(ready.map(p => p.key).sort(), prepared.slice().sort());
  assert.deepEqual(q.programs.filter(p => p.linked !== 'priprava').map(p => p.key).sort(),
    before ? keys.filter(k => k.includes('/RGBA/')).sort() : []);
  assert.equal(q.programs.length, before ? 8 : 6);
  assert.equal(q.frames.length, 8);
  for (const { phase, doors } of q.frames) {
    const day = phase.includes('noc') ? 'noc' : 'den', fade = phase.startsWith('prolnuti');
    if (fade) assert.equal(doors, 8);
    const draws = q.draws.filter(d => d.phase === phase && d.triangles > 0);
    const detail = draws.find(d => d.name === 'lod-blocks:1');
    const distant = draws.find(d => d.name === 'lod-blocks:2');
    assert.equal(detail?.key, day + '/RGBA/' + (fade ? 'prolnuti' : 'plny'), phase);
    assert.equal(distant?.key, day + '/RGB/plny', phase);
    if (!before) for (const draw of draws) assert.equal(draw.linked, 'priprava', `${phase}: ${draw.name}`);
  }
  if (out || reference) {
    assert.equal(new Set(Object.values(images).map(i => i.rgba)).size, 8, 'Záběry se musí lišit');
  }
  if (reference) {
    const a = JSON.parse(readFileSync(join(reference, 'data.json'), 'utf8'));
    assert.equal(a.programs.length, 8, 'Očekávám srovnání proti main po #676');
    assert.equal(result.browser, a.browser);
    assert.equal(result.mode, a.mode);
    assert.equal(q.fallback, a.fallback);
    assert.ok(q.final <= a.final, 'Přibyly programy po celém průchodu');
    const counts = draws => draws.map(({ phase, name, calls, triangles }) => ({ phase, name, calls, triangles }));
    assert.deepEqual(counts(q.draws), counts(a.draws));
    assert.deepEqual(images, a.images);
    console.log('Shoda RGBA a počtů kreslení:', Object.keys(images).length, 'záběrů');
  }
} finally {
  await browser.close();
}
