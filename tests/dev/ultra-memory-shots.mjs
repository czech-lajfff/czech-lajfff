// Jedna stránka Chromia. CDP měří hlavní kontext V8 včetně úložišť polí, nikoli proces GPU ani workery.
// GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/ultra-memory-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForPhotoReady } from '../lib/photo-ready.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/ultra-memory';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.setDefaultTimeout(300_000 * T);
  await fixClock(page);
  const cdp = await page.context().newCDPSession(page);
  const heap = async () => {
    const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
    return { usedSize, backingStorageSize, sum: usedSize + backingStorageSize };
  };
  let peak = { sum: 0 }, samples = 0, pending, phase = 'start', paused = false;
  const sample = async () => {
    const h = await heap();
    samples++;
    if (h.sum > peak.sum) peak = { ...h, phase };
    return h;
  };
  const timer = setInterval(() => {
    if (!paused && !pending) pending = sample().catch(e => errors.push(e.message)).finally(() => { pending = undefined; });
  }, 250);
  try {
    const url = gameUrl();
    url.searchParams.set('quality', 'ultra');
    await page.goto(url.href);
    await page.waitForSelector('#start-btn:not(.hidden)');
    console.log(await checkRenderer(page));
    await startGame(page, { input: 'keyboard' });
    const results = [];
    for (const [i, quality] of ['ultra', 'high', 'ultra'].entries()) {
      paused = false;
      if (i) await page.evaluate(async q => {
        const { applyPreset } = await import('/src/settings/Settings.ts');
        const g = window.game;
        g.setSettings(applyPreset(g.settings, q));
        await g.view.ready;
      }, quality);
      await page.waitForFunction(q => window.game.view.ultra === (q === 'ultra'), quality);
      await waitForPhotoReady(page, { timeoutMs: 120_000 * T });
      await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
      paused = true;
      await pending;
      const beforeGC = await sample();
      await cdp.send('HeapProfiler.collectGarbage');
      const afterGC = await sample();
      assert.ok(peak.sum >= Math.max(beforeGC.sum, afterGC.sum));
      const state = await page.evaluate(() => {
        const g = window.game, r = g.renderer, gl = r.getContext();
        const seen = new WeakSet();
        function bytes(x) {
          if (ArrayBuffer.isView(x)) x = x.buffer;
          if (!x || typeof x !== 'object' || seen.has(x)) return 0;
          seen.add(x);
          if (x instanceof ArrayBuffer) return x.byteLength;
          if (x instanceof Map || x instanceof Set) return [...x.values()].reduce((s, v) => s + bytes(v), 0);
          return Object.values(x).reduce((s, v) => s + bytes(v), 0);
        }
        const tiles = [...g.world.tiles].map(([key, t]) => ({ key, bytes: bytes(t), buildings: t.infos.length }));
        const geometries = [];
        g.scene.traverse(o => {
          if (!o.geometry) return;
          const geo = o.geometry;
          const attributes = [...Object.values(geo.attributes), geo.index, o.instanceMatrix, o.instanceColor,
            ...Object.values(geo.morphAttributes).flat()];
          const n = attributes.reduce((s, a) => s + bytes(a?.array), 0);
          if (n) geometries.push({ name: o.name || o.parent?.name || o.type, bytes: n });
        });
        const sum = list => list.reduce((s, x) => s + x.bytes, 0);
        return { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, error: gl.getError(),
          ...r.info.memory, tiles, tileBytes: sum(tiles), geometryBytes: sum(geometries),
          largest: geometries.sort((a, b) => b.bytes - a.bytes).slice(0, 20) };
      });
      const { tiles, largest, ...summary } = state;
      console.log(phase, JSON.stringify({ ...summary, count: tiles.length, beforeGC, afterGC, peak, samples }));
      results.push({ phase, quality, beforeGC, afterGC, peak, samples, ...state });
      writeFileSync(out + '/memory.json', JSON.stringify(results, null, 2));
      assert.equal(state.error, 0);
      assert.deepEqual(errors, []);
      phase = i === 0 ? 'high' : 'return';
      peak = { sum: 0 }; samples = 0;
    }
  } finally { clearInterval(timer); await pending; }
} finally { await browser.close(); }
