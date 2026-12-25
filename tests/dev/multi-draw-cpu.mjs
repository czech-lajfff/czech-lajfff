// CPU uvnitř pěti dotčených dávek, včetně ovladače a stínového průchodu, nikoli doba snímku.
// PW_BROWSER=firefox PW_GL=mesa PW_HEADED=1 BASE_URL=… GAME_URL=… xvfb-run … node tests/dev/multi-draw-cpu.mjs
// A/B: stejné trajektorie a krok simulace. --paired navíc zkusí oba režimy v témže stavu scény.
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const paired = process.argv.includes('--paired');
const runs = Number(process.argv.find(a => a.startsWith('--runs='))?.slice(7) ?? 3);
const samples = Number(process.argv.find(a => a.startsWith('--samples='))?.slice(10) ?? 48);
if (![runs, samples].every(n => Number.isSafeInteger(n) && n > 0)) throw Error('Neplatný počet běhů nebo vzorků.');
const urls = paired ? [process.env.GAME_URL] : [process.env.BASE_URL, process.env.GAME_URL];
if (urls.some(u => !u)) throw Error('Nastav GAME_URL a pro srovnání revizí i BASE_URL.');
const old = toLocal(50.08745, 14.42095);
const views = [
  { name: 'Silvestr', hour: 23.5, start: old },
  { name: 'Centrum', hour: 12, start: old },
  { name: 'Průjezd', hour: 12, start: toLocal(50.0905, 14.4365), end: toLocal(50.0745, 14.4035) },
];
const selection = process.argv.find(a => a.startsWith('--scenes='))?.slice(9).split(',');
const browser = await launchBrowser({ firefoxUserPrefs: { 'privacy.reduceTimerPrecision': false } });
console.log('Prohlížeč:', browser.version(), 'běhy na úsek:', runs, 'vzorky na běh:', samples);
try {
  for (const [i, address] of urls.entries()) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    try {
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await fixClock(page, [2026, 12, 31]);
      await page.addInitScript(() => {
        let rand = 317;
        Math.random = () => (rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0) / 2 ** 32;
      });
      await page.goto(new URL('?quality=medium', address).href);
      if (!/llvmpipe|mesa/i.test(await checkRenderer(page))) throw Error('Měření očekává Mesu.');
      await startGame(page, { buttonTimeout: 300_000 });
      for (const { name, hour, start, end } of views) {
        if (selection && !selection.includes(name)) continue;
        await page.evaluate(({ hour, start: [x, z] }) => {
          const g = window.game;
          g.time.setDate(2026, 12, 31); g.time.seconds = hour * 3600; g.time.paused = true;
          g.city.weather.force('clear', 999, true);
          g.player.spawn(x, z, 0); g.rig.yaw = 0; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
        }, { hour, start });
        await page.waitForFunction(hour => {
          const g = window.game, p = g.player.pos, w = g.world;
          return (hour === 12 || g.attractions.newYear.crowdsBuilt) &&
            w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 600) && !w.lodPending && !w.pendingApply;
        }, hour, { timeout: 75_000 * T });
        const result = await page.evaluate(async ({ paired, start, end, samples, runs }) => {
          const g = window.game, r = g.renderer, gl = r.getContext();
          if (!g.multiDrawFallback.active) throw Error('Test potřebuje náhradu WEBGL_multi_draw.');
          const wanted = new Set([g.people.mesh, g.transitSys.bodies.mesh, g.transitSys.trainBodies.mesh]);
          g.scene.traverse(o => { if (o.isBatchedMesh && o.geometry.hasAttribute('aPaint')) wanted.add(o); });
          if (wanted.size !== 5) throw Error('Očekávám pět dotčených dávek, včetně obou dávek karoserií.');
          let row = null, depth = 0;
          const undo = [];
          const wrap = (obj, key, fn) => {
            const original = obj[key];
            obj[key] = fn(original);
            undo.push(() => { obj[key] = original; });
          };
          wrap(gl, 'bufferSubData', sub => function (target, offset, data, start, count) {
            if (depth && (target === gl.ELEMENT_ARRAY_BUFFER || target === gl.COPY_WRITE_BUFFER)) {
              row.uploads++;
              row.bytes += (count ?? data.length) * data.BYTES_PER_ELEMENT;
              const t = performance.now();
              try { return sub.apply(gl, arguments); } finally { row.upload += performance.now() - t; }
            }
            return sub.apply(gl, arguments);
          });
          wrap(gl, 'getParameter', get => function (parameter) {
            if (depth) row.queries++;
            return get.call(gl, parameter);
          });
          for (const mesh of wanted) for (const key of ['onBeforeRender', 'onBeforeShadow']) {
            wrap(mesh, key, before => function () {
              if (!row || depth) return before.apply(this, arguments);
              const t = performance.now();
              depth++;
              try { return before.apply(this, arguments); } finally {
                depth--;
                row.before += performance.now() - t;
              }
            });
          }
          wrap(r, 'renderBufferDirect', direct => function (camera, scene, geom, mat, obj, group) {
            if (!row || !wanted.has(obj)) return direct.call(this, camera, scene, geom, mat, obj, group);
            const t = performance.now(), calls = r.info.render.calls, triangles = r.info.render.triangles;
            try { return direct.call(this, camera, scene, geom, mat, obj, group); } finally {
              row.direct += performance.now() - t;
              row.calls += r.info.render.calls - calls;
              row.triangles += r.info.render.triangles - triangles;
            }
          });
          const dynamic = [...wanted].filter(mesh => mesh.userData.fallbackInstances);
          if (paired && !dynamic.length) throw Error('Na větvi chybí zhušťované dávky.');
          let rows, plain, step;
          const sample = (draw, target) => {
            row = { before: 0, direct: 0, uploads: 0, upload: 0, bytes: 0, queries: 0, calls: 0, triangles: 0, cpu: 0 };
            const t = performance.now();
            try { return draw(); } finally {
              row.cpu = performance.now() - t;
              row.total = row.before + row.direct;
              if (step >= 0) target.push(row);
              row = null;
            }
          };
          wrap(r, 'render', render => function (scene, camera) {
            if (scene !== g.scene || camera !== g.camera) return render.call(this, scene, camera);
            const draw = () => render.call(this, scene, camera);
            if (!paired) return sample(draw, rows);
            for (const enabled of (step % 2 ? [false, true] : [true, false])) {
              for (const mesh of dynamic) {
                mesh.userData.fallbackInstances = enabled;
                mesh._visibilityChanged = true;
              }
              sample(draw, enabled ? rows : plain);
            }
            for (const mesh of dynamic) mesh.userData.fallbackInstances = true;
          });
          wrap(g.clock, 'getDelta', () => () => 0.05);
          const summarize = series => {
            if (series.length !== samples) throw Error(`Očekávám ${samples} vzorků, mám ${series.length}.`);
            const avg = key => +(series.reduce((s, row) => s + row[key], 0) / series.length).toFixed(3);
            const p95 = key => series.map(row => row[key]).sort((a, b) => a - b)[Math.ceil(series.length * 0.95) - 1];
            return { before: avg('before'), direct: avg('direct'), total: avg('total'), cpuRender: avg('cpu'),
              p95Total: +p95('total').toFixed(3), calls: avg('calls'), triangles: avg('triangles'),
              uploads: series.reduce((s, row) => s + row.uploads, 0), uploadMs: avg('upload'),
              bytes: avg('bytes'), queries: series.reduce((s, row) => s + row.queries, 0) };
          };
          const results = [];
          try {
            for (let run = 0; run < runs; run++) {
              rows = []; plain = [];
              const [x0, z0] = start;
              const yaw = end ? Math.atan2(end[0] - x0, end[1] - z0) : 0;
              if (end) g.player.spawn(x0, z0, yaw);
              for (step = -12; step < samples; step++) {
                if (end) {
                  // Florenc → Smíchov, 20 m/s simulovaného času, tj. 1 m na krok.
                  const d = step + 12, x = x0 + Math.sin(yaw) * d, z = z0 + Math.cos(yaw) * d;
                  g.player.pos.set(x, g.collision.groundAt(x, z).y, z);
                  g.rig.yaw = yaw;
                } else g.rig.yaw = (step + 13) * Math.PI / (samples / 2);
                await new Promise(resolve => requestAnimationFrame(resolve));
              }
              results.push(paired ? { bezZhuštění: summarize(plain), zhuštěné: summarize(rows) } : summarize(rows));
            }
          } finally {
            for (const restore of undo.reverse()) restore();
          }
          return results;
        }, { paired, start, end, samples, runs });
        if (errors.length) throw Error(errors.join('\n'));
        console.log(JSON.stringify({ revision: paired ? 'stejná scéna' : i ? 'větev' : 'main', name, runs: result }));
      }
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
