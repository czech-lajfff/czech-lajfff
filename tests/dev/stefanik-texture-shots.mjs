// Izolovaný kryt mostu se skutečnou malbou, před a po uvolnění zdroje a po obnově druhého kontextu.
// GAME_URL=http://localhost:5174/ node tests/dev/stefanik-texture-shots.mjs
import { strict as assert } from 'node:assert';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = 'test-results/stefanik-texture';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ allowContextLoss: true });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(180_000 * T);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'ultra');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)');
  console.log(await checkRenderer(page));
  await startGame(page);
  await page.evaluate(() => window.game.player.spawn(416, -754));
  await page.waitForFunction(() => window.game.scene.getObjectByName('stefanik-surface')?.material.map.width === 3712);
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const g = window.game;
    g.stepFrame();
    const mesh = g.scene.getObjectByName('stefanik-surface'), map = mesh.material.map;
    const source = document.createElement('canvas');
    map.paint(source);
    const original = new T.CanvasTexture(source);
    original.colorSpace = map.colorSpace;
    original.anisotropy = map.anisotropy;
    const mat = new T.MeshBasicMaterial({ map: original, alphaTest: mesh.material.alphaTest });
    const scene = new T.Scene();
    scene.add(new T.Mesh(mesh.geometry, mat));
    const camera = new T.PerspectiveCamera(62, 16 / 9, 0.3, 5000);
    camera.position.set(406, 70, -685);
    camera.lookAt(397, 10, -775);
    const r = new T.WebGLRenderer(), gl = r.getContext(), canvas = r.domElement;
    r.setSize(1280, 720);
    const shots = [];
    const draw = texture => {
      mat.map = texture;
      r.render(scene, camera);
      const data = new Uint8Array(1280 * 720 * 4);
      gl.readPixels(0, 0, 1280, 720, gl.RGBA, gl.UNSIGNED_BYTE, data);
      shots.push(canvas.toDataURL().split(',')[1]);
      return new Uint32Array(data.buffer);
    };
    const a = draw(original), b = draw(map);
    const pixels = () => map.source.data.width * map.source.data.height;
    const first = pixels();
    const once = name => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(name)), 10000);
      canvas.addEventListener(name, () => { clearTimeout(t); resolve(); }, { once: true });
    });
    const lost = once('webglcontextlost');
    r.forceContextLoss();
    await lost;
    // Chrome dovolí obnovu až po ukončení obsluhy ztráty kontextu.
    // Samotné await lost pokračuje v mikrouloze ještě během události.
    await new Promise(resolve => setTimeout(resolve, 100));
    const restored = once('webglcontextrestored');
    r.forceContextRestore();
    await restored;
    const c = draw(map);
    const diff = x => x.reduce((n, v, i) => n + +(v !== a[i]), 0);
    const report = { first, restored: pixels(), colors: new Set(a).size, after: diff(b), again: diff(c), error: gl.getError(), mainLost: g.renderer.getContext().isContextLost() };
    r.dispose();
    return { shots, report };
  });
  const { shots, report } = result;
  console.log(report);
  shots.forEach((s, i) => writeFileSync(out + '/' + ['pred', 'po', 'obnova'][i] + '.png', Buffer.from(s, 'base64')));
  assert.deepEqual(errors, []);
  assert.ok(report.colors > 20);
  assert.deepEqual({ ...report, colors: 0 }, { first: 0, restored: 0, colors: 0, after: 0, again: 0, error: 0, mainLost: false });
} finally { await browser.close(); }
