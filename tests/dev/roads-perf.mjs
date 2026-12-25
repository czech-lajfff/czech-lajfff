// A/B měření ceny silnic: na trase perf.mjs střídavě vypne a zapne meshe silnic, provoz a navigaci ve stejné
// relaci prohlížeče (odolnější vůči zátěži stroje než samostatné běhy). Vypíše FPS, p95, CPU p95, draw cally
// a trojúhelníky pro obě varianty a CPU čas RoadSystem.update.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/roads-perf.mjs [--rounds=2] [--seconds=4]
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const ROUNDS = Number(arg('rounds', 2)), SECONDS = Number(arg('seconds', 4));
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 60_000 });
await page.evaluate(() => { const g = window.game; g.time.seconds = 8 * 3600; g.roads.nav.voice = false; });
const ROUTE = [
  { name: 'Staroměstské nám.', lat: 50.08745, lon: 14.42095, yaw: Math.PI / 2 },
  { name: 'Karlovo nám.', lat: 50.0776, lon: 14.4196, yaw: Math.PI },
  { name: 'Václavské nám.', lat: 50.08105, lon: 14.42795, yaw: Math.PI * 0.8 },
];
const measure = (on) => page.evaluate(async ({ on, seconds }) => {
  const g = window.game, r = g.roads;
  r.meshes.group.visible = on; r.traffic.group.visible = on; r.traffic.enabled = on; r.nav.line.visible = on && !!r.nav.route;
  await new Promise((res) => setTimeout(res, 800));
  g.telemetry.reset();
  r.perf.maxMs = 0;
  let maxCalls = 0, maxTris = 0, upd = 0, n = 0;
  const t0 = performance.now();
  await new Promise((res) => {
    const f = () => {
      g.rig.yaw += (Math.PI * 2 / seconds) / 60;
      const i = g.renderer.info.render;
      maxCalls = Math.max(maxCalls, i.calls); maxTris = Math.max(maxTris, i.triangles);
      upd += r.perf.avgMs; n++;
      if (performance.now() - t0 < seconds * 1000) requestAnimationFrame(f); else res();
    };
    requestAnimationFrame(f);
  });
  const s = g.telemetry.snapshot();
  return { fps: s.fps, p95: s.p95Ms, cpu95: s.cpuP95Ms, calls: maxCalls, tris: maxTris, updMs: upd / n, updMax: r.perf.maxMs, cars: r.traffic.count };
}, { on, seconds: SECONDS });
const rows = [];
for (const p of ROUTE) {
  const [x, z] = toLocal(p.lat, p.lon);
  await page.evaluate(({ x, z, yaw }) => { const g = window.game; g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap(); }, { x, z, yaw: p.yaw });
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(6000); // provoz se rozjede
  const acc = { off: [], on: [] };
  for (let k = 0; k < ROUNDS; k++) { acc.off.push(await measure(false)); acc.on.push(await measure(true)); }
  const avg = (a, f) => a.reduce((s, x) => s + x[f], 0) / a.length;
  const max = (a, f) => Math.max(...a.map((x) => x[f]));
  for (const v of ['off', 'on']) rows.push({ name: p.name, v, fps: avg(acc[v], 'fps'), p95: avg(acc[v], 'p95'), cpu95: avg(acc[v], 'cpu95'), calls: max(acc[v], 'calls'), tris: max(acc[v], 'tris'), updMs: avg(acc[v], 'updMs'), updMax: max(acc[v], 'updMax'), cars: max(acc[v], 'cars') });
}
const num = (v, d = 1) => v.toFixed(d).padStart(7);
console.log('úsek                silnice   FPS  p95 ms CPU p95  draw  tris  update ⌀/max ms  aut');
for (const r of rows) console.log(r.name.padEnd(20) + (r.v === 'on' ? 'zap.' : 'vyp.').padEnd(6) + num(r.fps, 0) + num(r.p95) + num(r.cpu95) + String(r.calls).padStart(6) + `${Math.round(r.tris / 1000)}k`.padStart(6) + `${r.updMs.toFixed(2)}/${r.updMax.toFixed(1)}`.padStart(16) + String(r.cars).padStart(5));
if (errors.length) console.log('chyby v konzoli:\n  ' + errors.slice(0, 8).join('\n  '));
await browser.close();
