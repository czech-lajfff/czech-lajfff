// G95: čas navigace po první herní render; značky přidává výhradně tento měřicí skript.
// GAME_URL ukazuje na produkční vite preview; tři nové kontexty, automatické stisknutí Hrát.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
const url = new URL(process.env.GAME_URL ?? 'http://127.0.0.1:4173/');
url.searchParams.set('quality', 'medium');
url.searchParams.set('title', '0');
const runs = [];
try {
  console.log('Prohlížeč:', describe(browser), 'URL:', url.href);
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'cs-CZ' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await fixClock(page);
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(4000);
      const marks = window.__g95 = {};
      const fetch0 = window.fetch;
      window.fetch = function (...args) {
        const url = String(args[0]?.url ?? args[0]);
        if (/\/world\/index\.json(?:\?|$)/.test(url) && marks.indexStart == null) marks.indexStart = performance.now();
        return fetch0.apply(this, args);
      };
      const Worker0 = window.Worker;
      window.Worker = new Proxy(Worker0, {
        construct(target, args, newTarget) {
          if (/worldWorker/i.test(String(args[0])) && marks.workerStart == null) marks.workerStart = performance.now();
          return Reflect.construct(target, args, newTarget);
        },
      });
      let game;
      Object.defineProperty(window, 'game', { configurable: true, enumerable: true, get: () => game, set: value => {
        game = value;
        marks.gameReady = performance.now();
      } });
      const observer = new MutationObserver(() => {
        const btn = document.querySelector('#start-btn:not(.hidden)');
        if (!btn || !window.game || !btn.onclick) return;
        observer.disconnect();
        const g = window.game, render = g.renderer.render;
        g.renderer.render = function (...args) {
          const result = render.apply(this, args);
          if (!g.started || !g.canTravel || g.paused || window.__g95FirstFrame) return result;
          g.renderer.render = render;
          window.__g95FirstFrame = {
            ms: performance.now(), marks: { ...marks }, load: { ...g.loadStats },
            canTravel: g.canTravel, paused: g.paused, calls: this.info.render.calls, triangles: this.info.render.triangles,
            resources: performance.getEntriesByType('resource').map(e => ({ name: e.name, initiator: e.initiatorType,
              start: e.startTime, end: e.responseEnd, transfer: e.transferSize })),
          };
          return result;
        };
        g.input.lock = () => {};
        marks.click = performance.now();
        btn.click();
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true });
    });
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 300_000 });
    await page.waitForFunction(() => window.__g95FirstFrame, null, { timeout: 300_000 });
    const sample = await page.evaluate(() => window.__g95FirstFrame);
    await checkRenderer(page);
    assert.deepEqual(errors, [], errors.join('\n'));
    assert.ok(sample.marks.indexStart > 0 && sample.marks.workerStart >= sample.marks.indexStart
      && sample.marks.gameReady >= sample.marks.workerStart && sample.ms >= sample.marks.gameReady, JSON.stringify(sample.marks));
    assert.ok(sample.canTravel && !sample.paused && sample.calls > 0, 'První herní render není hratelný');
    const { ms, marks: m, load: l } = sample;
    const stages = {
      code: m.indexStart,
      data: m.workerStart - m.indexStart,
      systems: m.gameReady - m.workerStart,
      tiles: l.tilesMs,
      detail: l.detailMs,
      shaders: l.warmupMs,
      interiors: l.interiorWarmupMs,
    };
    stages.other = ms - Object.values(stages).reduce((a, b) => a + b, 0);
    const resources = sample.resources.filter(r => /\.(?:js|json|bin|wasm)(?:\?|$)/.test(r.name));
    runs.push({ run: i + 1, totalMs: ms, stages, marks: m, load: l, calls: sample.calls,
      triangles: sample.triangles, resources });
    console.log('G95_RUN', JSON.stringify(runs.at(-1)));
    await context.close();
  }
  const median = values => [...values].sort((a, b) => a - b)[1];
  console.log('G95_MEDIAN', JSON.stringify({ totalMs: median(runs.map(r => r.totalMs)),
    stages: Object.fromEntries(Object.keys(runs[0].stages).map(k => [k, median(runs.map(r => r.stages[k]))])) }));
} finally { await browser.close(); }
