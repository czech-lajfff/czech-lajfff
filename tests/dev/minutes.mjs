// Kontrola minut po startu a nízké kvality: dvě sestavení střídavě (A B B A) na stejném stroji, pevná trasa, semínko,
// datum, hodina a počasí. Minuta simulace: střídavě 10 s průjezdu centrem (auto jede s kamerou,
// bez řízení a kolizí) a 10 s chůze po náměstí a nábřeží. --seconds=30 dá tři minuty, ale dva páry v obou kvalitách pak na
// 4 vCPU trvají přes 40 minut.
// Snímky se krokují přes `game.stepFrame` pevným krokem, obě verze tak ujedou a ujdou totéž.
//
// Doba snímku jsou rozestupy rAF se skutečným kreslením; v softwarovém WebGL (a ploše 320 × 180) platí jen relativně.
// CPU = čas hlavního vlákna na snímek z CDP (bez čekání), ten se se strojem s kartou srovnává lépe. „Auto“ vidí pevný
// krok, ne skutečnou dobu snímku: s krokem 50 ms ubere všechny stupně, v obou verzích stejně.
//
// Použití (sestavení `npx vite build --outDir /tmp/a`):
//   node tests/dev/minutes.mjs --dist=main:/tmp/a --dist=nova:/tmp/b [--pairs=2] [--quality=low,auto] [--seconds=10]
//     [--step=50] [--scale=0.25] [--json=soubor.json]
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { serveDist } from '../lib/serve-dist.mjs';
import { startGame } from '../lib/start-game.mjs';

const args = (k) => process.argv.filter((a) => a.startsWith(`--${k}=`)).map((a) => a.slice(k.length + 3));
const arg = (k, d) => args(k)[0] ?? d;
const dists = args('dist').map((d) => { const i = d.indexOf(':'); return { name: d.slice(0, i), dir: d.slice(i + 1) }; });
if (dists.length !== 2) throw new Error('potřebuje dvě --dist=jméno:adresář (první je základ)');
const PAIRS = Number(arg('pairs', 2)), SECONDS = Number(arg('seconds', 10)), STEP = Number(arg('step', 50));
const SCALE = Number(arg('scale', 0.25)), QUALITIES = arg('quality', 'low,auto').split(',');
const DATE = [2026, 12, 15], HOUR = 12, SEED = 12345;

// jízda: náměstí Republiky → Na Příkopě → Národní → most Legií → Újezd, po třetinách; chůze místy s davem
const AVENUE = [[50.0893, 14.4290], [50.0869, 14.4276], [50.0839, 14.4243], [50.0818, 14.4190], [50.0813, 14.4135], [50.0809, 14.4085], [50.0800, 14.4040]];
const SEGMENTS = [
  { name: 'jízda 1', drive: true, path: AVENUE.slice(0, 3), speed: 12 },
  { name: 'Staroměstské', path: [[50.0875, 14.4210], [50.0869, 14.4232]], speed: 1.4 },
  { name: 'jízda 2', drive: true, path: AVENUE.slice(2, 5), speed: 12 },
  { name: 'Václavské', path: [[50.0815, 14.4272], [50.0800, 14.4293]], speed: 1.4 },
  { name: 'jízda 3', drive: true, path: AVENUE.slice(4), speed: 12 },
  { name: 'nábřeží', path: [[50.0826, 14.4133], [50.0801, 14.4138]], speed: 1.4 },
];

/** paměť (MB) procesů prohlížeče spuštěného tímto skriptem */
function rssMB() {
  try {
    const rows = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,comm='], { encoding: 'utf8', maxBuffer: 1 << 24 })
      .trim().split('\n').map((row) => row.trim().split(/\s+/));
    const mine = new Set([String(process.pid)]);
    for (let size = 0; size !== mine.size;) { size = mine.size; for (const [pid, ppid] of rows) if (mine.has(ppid)) mine.add(pid); }
    return rows.filter(([pid, , , ...comm]) => mine.has(pid) && /chrom|headless/i.test(comm.join(' '))).reduce((s, [, , rss]) => s + Number(rss), 0) / 1024;
  } catch { return 0; }
}

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] ?? 0; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

async function run(base, quality) {
  const browser = await launchBrowser();
  let sampler;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: SCALE });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
    await page.addInitScript((seed) => {
      let s = seed;
      window.__seed = (v) => { s = v; };
      Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }, SEED);
    const url = new URL(base);
    url.searchParams.set('quality', quality === 'auto' ? 'low' : quality);
    await page.goto(url.href);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
    await startGame(page);
    await page.evaluate(({ date, hour, auto }) => {
      const g = window.game;
      if (auto) g.setSettings({ ...g.settings, autoQuality: true });
      g.time.setDate(...date); g.time.seconds = hour * 3600; g.city.weather.force('clear', 999, true);
      const P = (window.__m = { shadow: [0, 0] });
      const sm = g.renderer.shadowMap, render = sm.render.bind(sm), info = g.renderer.info.render;
      sm.render = (...a) => { const c = info.calls, t = info.triangles; render(...a); P.shadow = [info.calls - c, info.triangles - t]; };
      // mezi úseky snímky krokuje tahle smyčka, ať se okolí dostaví
      P.idle = true;
      const loop = () => { if (P.idle) g.stepFrame(1000 / 30); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }, { date: DATE, hour: HOUR, auto: quality === 'auto' });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    let peakRss = 0, heap = 0, cpu = 0;
    sampler = setInterval(() => { peakRss = Math.max(peakRss, rssMB()); }, 2000);
    const frames = [], calls = [], tris = [], shadowCalls = [], shadowTris = [];
    for (const segment of SEGMENTS) {
      const path = segment.path.map(([lat, lon]) => toLocal(lat, lon));
      await page.evaluate(({ path, drive, hour, seed }) => {
        const g = window.game, [[x, z], [nx, nz]] = path, yaw = Math.atan2(nx - x, nz - z);
        window.__seed(seed);
        g.time.seconds = hour * 3600;
        g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
        window.__car = null;
        g.player.setVisible(!drive);
        if (drive) {
          // auto jen jede vedle kamery: řízené po přímce by naboural, spadl do Vltavy a zaplatil pokuty
          const v = g.vehicles.vehicles.find((o) => o.kind === 'car' && !o.queueOnly) ?? g.vehicles.vehicles.find((o) => o.kind === 'taxi' && !o.queueOnly);
          if (!v) throw new Error('chybí auto');
          window.__car = v;
        }
      }, { path, drive: !!segment.drive, hour: HOUR, seed: SEED });
      await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.isAreaLoaded(p.x, p.z, 600); }, null, { timeout: 90_000 * T })
        // částečně načtená scéna se s úplnou srovnávat nedá: běh končí chybou
        .catch((error) => { throw new Error(`${segment.name}: okolí se nenačetlo celé`, { cause: error }); });
      await page.waitForTimeout(2000);
      const before = await metrics();
      const r = await page.evaluate(async ({ path, drive, speed, count, step }) => {
        const g = window.game, P = window.__m, info = g.renderer.info.render;
        const legs = path.slice(1).map((to, i) => ({ from: path[i], to, len: Math.hypot(to[0] - path[i][0], to[1] - path[i][1]) }));
        const total = legs.reduce((s, l) => s + l.len, 0);
        const out = { frames: [], calls: [], tris: [], shadowCalls: [], shadowTris: [] };
        P.idle = false;
        let last = 0;
        for (let i = 0; i <= count; i++) {
          await new Promise((done) => requestAnimationFrame(done));
          const now = performance.now();
          if (i) {
            out.frames.push(now - last);
            out.calls.push(info.calls - P.shadow[0]); out.tris.push(info.triangles - P.shadow[1]);
            out.shadowCalls.push(P.shadow[0]); out.shadowTris.push(P.shadow[1]);
          }
          last = now;
          if (i === count) break;
          let along = Math.min(total - 0.01, (i * speed * step) / 1000), leg = legs[0];
          for (const l of legs) { leg = l; if (along <= l.len) break; along -= l.len; }
          const k = Math.min(1, along / leg.len), x = leg.from[0] + (leg.to[0] - leg.from[0]) * k, z = leg.from[1] + (leg.to[1] - leg.from[1]) * k;
          const yaw = Math.atan2(leg.to[0] - leg.from[0], leg.to[1] - leg.from[1]), y = g.collision.groundAt(x, z).y;
          g.player.pos.set(x, y, z);
          const v = window.__car;
          if (v) { v.pos.set(x, y, z); v.heading = yaw; v.model.root.position.copy(v.pos); v.model.root.rotation.set(0, yaw, 0); }
          g.rig.yaw = yaw;
          P.shadow = [0, 0];
          g.stepFrame(step);
        }
        P.idle = true;
        return out;
      }, { path, drive: !!segment.drive, speed: segment.speed, count: Math.round((SECONDS * 1000) / STEP), step: STEP });
      const after = await metrics();
      // zatčení nebo cela by zbytek úseku změřily v jiné scéně
      const mode = await page.evaluate(() => window.game.player.mode);
      if (mode !== 'foot') throw new Error(`${segment.name}: hráč skončil v režimu ${mode}`);
      cpu += after.TaskDuration - before.TaskDuration;
      heap = Math.max(heap, after.JSHeapUsedSize / 1e6);
      frames.push(...r.frames); calls.push(...r.calls); tris.push(...r.tris); shadowCalls.push(...r.shadowCalls); shadowTris.push(...r.shadowTris);
    }
    const auto = await page.evaluate(() => (window.game.settings.autoQuality ? window.game.autoQuality.taken.length : null));
    return {
      frames: frames.length, p50: pct(frames, 50), p95: pct(frames, 95), over33: (100 * frames.filter((f) => f > 33.4).length) / frames.length,
      over100: (100 * frames.filter((f) => f > 100).length) / frames.length, longest: Math.max(...frames), cpu: (1000 * cpu) / frames.length,
      calls: mean(calls), maxCalls: Math.max(...calls), tris: mean(tris) / 1000, shadowCalls: mean(shadowCalls), shadowTris: mean(shadowTris) / 1000,
      heap, rss: Math.max(peakRss, rssMB()), auto, errors: errors.slice(0, 5),
    };
  } finally {
    clearInterval(sampler);
    await browser.close();
  }
}

const COLUMNS = [['p50', 'p50 ms', 1], ['p95', 'p95 ms', 1], ['over33', '> 33 ms %', 1], ['over100', '> 100 ms %', 2], ['longest', 'nejdelší ms', 0], ['cpu', 'CPU ms/sn.', 2], ['calls', 'draw', 0], ['tris', 'tis. troj.', 0], ['shadowCalls', 'stín draw', 0], ['shadowTris', 'stín tis.', 0], ['heap', 'halda MB', 0], ['rss', 'RSS MB', 0]];
const servers = await Promise.all(dists.map((d) => serveDist(d.dir)));
const results = [];
const started = Date.now();
try {
  for (const quality of QUALITIES) {
    for (let pair = 0; pair < PAIRS; pair++) {
      for (const side of pair % 2 ? [1, 0] : [0, 1]) {
        const at = Date.now(), m = await run(servers[side].url, quality);
        results.push({ quality, pair, side: dists[side].name, ...m });
        console.log(`${quality} ${pair + 1} ${dists[side].name} (${Math.round((Date.now() - at) / 1000)} s): ${COLUMNS.map(([k, n, d]) => `${n} ${m[k].toFixed(d)}`).join(', ')}, snímků ${m.frames}, stupňů Auta ${m.auto ?? '–'}${m.errors.length ? `, CHYBY ${m.errors.join(' | ')}` : ''}`);
        if (arg('json')) writeFileSync(arg('json'), JSON.stringify(results, null, 1));
      }
    }
  }
} finally {
  for (const s of servers) s.server.close();
}
const [A, B] = dists.map((d) => d.name);
for (const quality of QUALITIES) {
  console.log(`\n${quality}: průměr ${A} → ${B}; rozdíly dvojic ${B} − ${A}`);
  for (const [k, n, d] of COLUMNS) {
    const of = (side) => results.filter((r) => r.quality === quality && r.side === side).sort((a, b) => a.pair - b.pair).map((r) => r[k]);
    const a = of(A), b = of(B);
    console.log(`  ${n.padEnd(12)} ${mean(a).toFixed(d).padStart(8)} → ${mean(b).toFixed(d).padStart(8)}   ${b.map((v, i) => `${v - a[i] >= 0 ? '+' : ''}${(v - a[i]).toFixed(d)}`).join('  ')}`);
  }
}
console.log(`\ncelkem ${Math.round((Date.now() - started) / 60000)} min`);
if (results.some((r) => r.errors.length)) process.exitCode = 1;
