// Skutečná plynulost hry na kartě denního videa: tři místa, vlastní smyčka hry bez omezení na obnovu displeje.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/daily-fps.mjs <výstup.json> [--quality=ultra] [--seconds=12]
// Záznam denního videa se krokuje po snímcích, takže o rychlosti hry nic neříká; tohle měří hru za běhu.
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';

const quality = arg('quality', 'ultra'), seconds = Number(arg('seconds', 12));
const DATE = '2026-12-18'; // stojí vánoční trh, stejný den jako v denním videu
const PLACES = [
  { name: 'Staroměstské náměstí s trhem', lat: 50.08745, lon: 14.42095, yaw: Math.PI / 2 },
  { name: 'Václavské náměstí', lat: 50.08105, lon: 14.42795, yaw: Math.PI * 0.8 },
  { name: 'Průjezd autem', lat: 50.0776, lon: 14.4180, yaw: 0, car: true },
];

const browser = await launchBrowser({ args: ['--disable-frame-rate-limit', '--disable-gpu-vsync'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript((start) => {
  const Real = Date, off = start - Real.now();
  window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); } static now() { return Real.now() + off; } };
}, Date.parse(`${DATE}T12:00:00`));
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
await page.goto(url.href);
const webgl = await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await startGame(page, { buttonTimeout: 60000 });
await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 });
const missing = quality === 'ultra' ? await waitForUltra(page) : [];

const timer = await page.evaluate((date) => {
  const g = window.game;
  g.hud.notify = () => {};
  g.time.setDate(...date); g.time.seconds = 12.5 * 3600;
  g.city.weather.force('clear', 48, true);
  const gl = g.renderer.getContext(), tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const P = window.__fps = { on: false, cpu: [], gpu: [], raf: [], calls: 0, tris: 0, pending: [] };
  P.poll = () => {
    while (P.pending.length && gl.getQueryParameter(P.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = P.pending.shift();
      if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) P.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
  };
  // GPU čas celého pohledu i se stíny a efekty (view.render), ne jen jednoho průchodu
  const render = g.view.render;
  g.view.render = function (...a) {
    if (!P.on || !tq || P.pending.length > 8) return render.apply(this, a);
    const q = gl.createQuery();
    gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
    try { return render.apply(this, a); } finally { gl.endQuery(tq.TIME_ELAPSED_EXT); P.pending.push(q); }
  };
  const frame = g.frame;
  g.frame = function (...a) {
    if (tq) P.poll();
    const t0 = performance.now();
    try { return frame.apply(this, a); } finally { if (P.on) P.cpu.push(performance.now() - t0); }
  };
  return !!tq;
}, DATE.split('-').map(Number));

const settle = async () => {
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading;
  }, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(3000);
};

/** otáčí kameru dokola, nebo veze auto po silnici rychlostí 14,5 m/s */
const measure = (car) => page.evaluate(async ({ seconds, car }) => {
  const g = window.game, P = window.__fps, course = window.__fpsCourse;
  P.cpu = []; P.gpu = []; P.raf = []; P.calls = P.tris = 0;
  const yaw0 = g.rig.yaw, t0 = performance.now();
  let last = t0;
  P.on = true;
  await new Promise((done) => {
    const step = (ts) => {
      const now = performance.now(), dt = (now - last) / 1000, t = (now - t0) / 1000;
      last = now;
      P.raf.push(ts);
      P.calls = Math.max(P.calls, g.renderer.info.render.calls); P.tris = Math.max(P.tris, g.renderer.info.render.triangles);
      if (car) {
        const v = g.vehicles.current, end = course.cum[course.cum.length - 1];
        const at = (d) => {
          let i = 1;
          while (i < course.cum.length - 1 && course.cum[i] < d) i++;
          const f = Math.max(0, Math.min(1, (d - course.cum[i - 1]) / (course.cum[i] - course.cum[i - 1] || 1)));
          return [0, 1].map((k) => course.points[(i - 1) * 2 + k] + (course.points[i * 2 + k] - course.points[(i - 1) * 2 + k]) * f);
        };
        course.d = Math.min(end - 2, course.d + 14.5 * dt);
        const [x, z] = at(course.d), [nx, nz] = at(course.d + 1);
        v.heading = Math.atan2(nx - x, nz - z); v.speed = 14.5;
        v.pos.set(x, g.collision.groundAt(x, z, v.pos.y).y, z);
        v.model.root.position.copy(v.pos); v.model.root.rotation.set(0, v.heading, 0, 'YXZ');
        g.player.pos.copy(v.pos); g.rig.followYaw = v.heading;
      } else g.rig.yaw = yaw0 + Math.PI * 2 * t / seconds;
      if (t < seconds) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });
  P.on = false;
  await new Promise((r) => setTimeout(r, 200));
  P.poll();
  return { ms: P.raf.slice(1).map((v, i) => v - P.raf[i]), cpu: P.cpu, gpu: P.gpu, calls: P.calls, tris: P.tris, quality: g.settings.quality, ultra: g.view.ultra };
}, { seconds, car });

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)].toFixed(2) : null; };
const mean = (a) => a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null;
const results = [];
for (const p of PLACES) {
  try {
    const [x, z] = toLocal(p.lat, p.lon);
    await page.evaluate(({ x, z, yaw }) => {
      const g = window.game;
      g.player.spawn(x, z, yaw);
      g.rig.yaw = yaw; g.rig.pitch = 0.15; g.rig.target.copy(g.player.pos); g.rig.snap();
    }, { x, z, yaw: p.yaw });
    if (p.car) {
      await page.waitForFunction(() => !!window.game.roads.graph, null, { timeout: 30000 });
      await page.evaluate(({ x, z }) => {
        const g = window.game, need = 200;
        let route = null;
        for (let i = 0; i < 16 && !(route?.length > need); i++) {
          const a = i * Math.PI / 8;
          route = g.roads.graph.routeXZ(x, z, x + Math.sin(a) * 500, z + Math.cos(a) * 500, 'car', 120);
        }
        if (!(route?.length > need)) throw new Error('nenašla se dost dlouhá silnice');
        const v = g.vehicles.vehicles.filter((c) => c.kind === 'car' && !c.occupied && !c.queueOnly)
          .sort((a, b) => Math.hypot(a.pos.x - x, a.pos.z - z) - Math.hypot(b.pos.x - x, b.pos.z - z))[0];
        v.pos.set(route.points[0], g.collision.groundAt(route.points[0], route.points[1], -Infinity).y, route.points[1]);
        g.vehicles.place(v); g.player.spawn(v.pos.x + 2, v.pos.z + 2); g.vehicles.enter(v);
        if (g.vehicles.current !== v) throw new Error('do auta se nedá nastoupit');
        window.__fpsCourse = { points: Array.from(route.points), cum: Array.from(route.cum), d: 0 };
      }, { x, z });
    }
    await settle();
    const m = await measure(!!p.car);
    const r = { name: p.name, fps: +(1000 / mean(m.ms)).toFixed(1), frameMs: { mean: mean(m.ms), p50: pct(m.ms, 50), p95: pct(m.ms, 95), p99: pct(m.ms, 99) },
      cpuMs: { mean: mean(m.cpu), p95: pct(m.cpu, 95) }, gpuMs: { mean: mean(m.gpu), p95: pct(m.gpu, 95) },
      over16_7: +(m.ms.filter((v) => v > 16.7).length / m.ms.length).toFixed(3), frames: m.ms.length, maxCalls: m.calls, maxTriangles: m.tris, quality: m.quality, ultra: m.ultra };
    results.push(r);
    console.log(`${r.name}: ${r.fps} FPS, snímek p95 ${r.frameMs.p95} ms, CPU ${r.cpuMs.mean}/${r.cpuMs.p95} ms, GPU ${r.gpuMs.mean}/${r.gpuMs.p95} ms (průměr/p95), ${r.maxCalls} draw callů`);
  } catch (e) {
    results.push({ name: p.name, error: e.message });
    console.error(`✗ ${p.name}: ${e.message}`);
  }
}
await browser.close();
writeFileSync(pos[0] ?? 'daily-fps.json', JSON.stringify({ date: DATE, webgl, cpu: cpus()[0]?.model, quality, missing, gpuTimer: timer, seconds, results, errors }, null, 2) + '\n');
process.exitCode = results.some((r) => r.error) ? 1 : 0;
