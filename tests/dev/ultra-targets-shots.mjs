// Před spuštěním ulož původní modul vedle nového příkazem
// git show 5105497219:src/render/UltraPipeline.ts > src/render/UltraPipelineBefore.ts
// GAME_URL=http://localhost:5174/ node tests/dev/ultra-targets-shots.mjs [složka]
import { mkdirSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForPhotoReady } from '../lib/photo-ready.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/ultra-targets';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  page.setDefaultTimeout(180_000 * T);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || /WebGL: INVALID|feedback loop/i.test(m.text())) errors.push(m.text()); });
  await fixClock(page);
  const url = gameUrl();
  url.searchParams.set('quality', 'ultra');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)');
  console.log(await checkRenderer(page));
  await startGame(page, { input: 'keyboard' });
  await clearWeather(page);
  await waitForPhotoReady(page, { timeoutMs: 120_000 * T });
  await page.evaluate(async () => {
    const g = window.game;
    await g.view.ready;
    g.city.weather.wet = 0.9;
    await g.waitSim(0.5);
    window.preset = (await import('/src/settings/Settings.ts')).applyPreset;
    window.Before = (await import('/src/render/UltraPipelineBefore.ts')).UltraPipeline;
  });
  const compare = () => page.evaluate(() => {
    const g = window.game, r = g.renderer, gl = r.getContext(), live = g.view.pipeline;
    g.city.weather.wet = 0.9;
    g.stepFrame(1000 / 60);
    if (!g.view.ultra) throw new Error('Ultra není aktivní');
    const { texture, depthTexture, width, height } = live.sceneTarget;
    for (const t of [live.sceneTarget, live.mirrored, live.hdr, live.shaded]) {
      if (t.width !== gl.drawingBufferWidth || t.height !== gl.drawingBufferHeight) throw new Error('Rozměry ' + t.texture.name);
    }
    // Oba řetězce čtou jedinou již vykreslenou scénu i hloubku. Jas začíná shodně od prvního snímku.
    const before = new window.Before(r);
    live.eyeTime = -1;
    const draw = (p, off) => {
      for (const k of ['air', 'night', 'ambient', 'sky', 'time']) p[k] = live[k];
      p.apply.uniforms.tScene.value = p.airPass.uniforms.tMask.value = texture;
      for (const m of [p.ao, p.apply, p.mirror, p.airPass]) m.uniforms.tDepth.value = depthTexture;
      p.setParts(off);
      p.tuning.showAo = off.includes('showAo');
      p.compose(g.camera);
      const data = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return data;
    };
    const png = data => {
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      const ctx = c.getContext('2d'), pixels = ctx.createImageData(width, height);
      for (let y = 0; y < height; y++) pixels.data.set(data.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
      ctx.putImageData(pixels, 0, 0);
      return c.toDataURL().split(',')[1];
    };
    const shots = [], counts = [];
    for (const off of [[], ['ao'], ['ao', 'showAo'], ['air'], ['reflections'], ['bloom'], []]) {
      const a = draw(before, off), b = draw(live, off);
      shots.push(png(a), png(b));
      const x = new Uint32Array(a.buffer), y = new Uint32Array(b.buffer);
      let different = 0;
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) different++;
      const { renderTargetBright, renderTargetsHorizontal, renderTargetsVertical } = live.bloom;
      // výběr světlých míst sdílí cíl s první úrovní, počítá se jednou
      const allocated = [...new Set([renderTargetBright, ...renderTargetsHorizontal, ...renderTargetsVertical])]
        .filter(t => r.properties.get(t.texture).__webglTexture).length;
      counts.push({ off, different, colors: new Set(x).size, allocated });
    }
    before.dispose();
    return { shots, counts, width, height, error: gl.getError() };
  });
  let lastSize;
  for (const stage of ['den', 'okno', 'meritko', 'navrat']) {
    if (stage === 'okno') await page.setViewportSize({ width: 713, height: 407 });
    if (stage === 'okno') await page.waitForFunction(() => window.game.renderer.getContext().drawingBufferWidth === 713);
    if (stage === 'meritko') await page.evaluate(() => window.game.renderer.setPixelRatio(0.8));
    if (stage === 'navrat') await page.evaluate(async () => {
      const g = window.game;
      for (const quality of ['medium', 'ultra']) {
        g.setSettings(window.preset(g.settings, quality));
        await g.view.ready;
        g.stepFrame(1000 / 60);
        if (g.view.ultra !== (quality === 'ultra')) throw new Error(quality);
      }
    });
    const { shots, ...report } = await compare();
    shots.forEach((s, i) => writeFileSync(out + '/' + stage + '-' + Math.floor(i / 2) + (i % 2 ? '-po.png' : '-pred.png'), Buffer.from(s, 'base64')));
    console.log(stage, JSON.stringify(report));
    const size = [report.width, report.height];
    assert.notDeepEqual(size, lastSize, stage);
    lastSize = size;
    assert.deepEqual(errors, []);
    assert.equal(report.error, 0);
    assert.ok(report.counts.every(c => c.different === 0 && c.colors > 200));
    assert.deepEqual(report.counts.map(c => c.allocated), [10, 10, 10, 10, 10, 0, 10]);
  }
} finally { await browser.close(); }
