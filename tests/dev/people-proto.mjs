// Vykreslení lidí v běžící hře na Staroměstském náměstí: produkční vykreslovač postav `game.people` (C1b #63,
// BatchedMesh s archetypy z C1a #62 podle rozhodnutí C0 #61). Simulace (`src/people/proto.ts`) se načte z dev serveru,
// hra ji neobsahuje. Varianta (b) z porovnání C0 je vyřazená (čísla v docs/PERF.md, kód v historii, commit a6bb5dc).
//
//   1. předkompilace: programy `people` a `people-depth` po načtení hry (warmup v Game.preload), pak první zobrazení
//      a první stín 180 postav (nové programy, nejdelší interval snímků)
//   2. kontrola pózy: dva různě fázovaní lidé v téže dávce pro všechny stavy (chůze, běh, čekání, sezení, tleskání),
//      silueta a stín GPU pózy proti CPU póze (IoU)
//   3. kontrola světla: GPU proti CPU kopii s normálami z CPU pózy (rozdíl barev), kontrola s normálami klidové pózy
//   4. měření prokládaně: bez postav / s postavami, scénáře 'spread' (rozložení jako hra) a 'dense' (vše do 70 m)
//   5. snímky (--shots=adresář): dav, galerie archetypů na LOD0, LOD1, LOD2 a statické úrovni, stavy, světlo při
//      sezení a tleskání (GPU vlevo, CPU vpravo), oblečení podle počasí
//
// Použití: GAME_URL=http://localhost:5207/ node tests/dev/people-proto.mjs [--rounds=4] [--seconds=5]
//          [--scenarios=spread,dense] [--shots=docs/screenshots/people] [--out=soubor.json] [--skip=warm,pose,light,perf]
import { startGame } from '../lib/start-game.mjs';
import { loadavg } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality', 'medium'));
const ROUNDS = +arg('rounds', 4);
const SECONDS = +arg('seconds', 5);
const SCENARIOS = arg('scenarios', 'spread,dense').split(',');
const SHOTS = arg('shots', '');
const SKIP = new Set(arg('skip', '').split(',').filter(Boolean));
const load = () => loadavg().map((v) => v.toFixed(2)).join(' ');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
console.log(`load average na startu: ${load()}`);
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
const [x, z] = toLocal(50.08745, 14.42095);
const env = await page.evaluate(({ x, z }) => {
  const g = window.game;
  g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true);
  g.player.spawn(x, z, Math.PI / 2); g.rig.yaw = Math.PI / 2; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
  const gl = g.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  // měření jako perf.mjs: CPU snímku (obalení Game.frame), stínový průchod zvlášť, GPU čas render()
  const P = (window.__perf = { on: false, cpu: [], gpu: [], raf: [], shadowCalls: 0, shadowTris: 0, inShadow: false, pf: [0, 0, 0, 0], people: [] });
  // draw cally a trojúhelníky jen objektů postav (people-*), zvlášť hlavní a stínový průchod
  const rbd = g.renderer.renderBufferDirect;
  g.renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    if (!object.name || !object.name.startsWith('people')) return rbd.call(this, camera, scene, geometry, material, object, group);
    const c0 = info.render.calls, t0 = info.render.triangles;
    rbd.call(this, camera, scene, geometry, material, object, group);
    const k = P.inShadow ? 2 : 0;
    P.pf[k] += info.render.calls - c0; P.pf[k + 1] += info.render.triangles - t0;
  };
  const sm = g.renderer.shadowMap, smRender = sm.render.bind(sm), info = g.renderer.info;
  sm.render = function (...a) {
    const c0 = info.render.calls, t0 = info.render.triangles;
    P.inShadow = true;
    try { smRender(...a); } finally { P.inShadow = false; }
    P.shadowCalls = info.render.calls - c0; P.shadowTris = info.render.triangles - t0;
  };
  const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending = [];
  if (tq) {
    const render = g.renderer.render;
    g.renderer.render = function (...a) {
      if (!P.on) return render.apply(this, a);
      const q = gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      try { return render.apply(this, a); } finally { gl.endQuery(tq.TIME_ELAPSED_EXT); pending.push(q); }
    };
  }
  const frame = g.frame;
  g.frame = function (t) {
    while (tq && pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pending.shift();
      if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) P.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
    if (P.on) P.people.push(P.pf);
    P.pf = [0, 0, 0, 0];
    const t0 = performance.now();
    try { frame.call(this, t); } finally { if (P.on) P.cpu.push(performance.now() - t0); }
  };
  return { gpu: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), quality: g.settings.quality, timer: !!tq };
}, { x, z });
console.log(`GPU: ${env.gpu}, kvalita ${env.quality}, GPU timer ${env.timer ? 'ano' : 'ne'}`);
await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 90_000 }).catch(() => {});
await page.waitForTimeout(4000);

const install = (scenario) => page.evaluate(async (scenario) => {
  const g = window.game;
  window.__proto?.dispose();
  const m = (window.__protoMod = await import('/src/people/proto.ts'));
  const p = (window.__proto = new m.PeopleProto(g, { count: 180, scenario }));
  p.setActive(true);
  const lods = p.lodCounts();
  p.setActive(false);
  return lods;
}, scenario);
const results = { env, load: [], scenarios: {} };

// 1. předkompilace -------------------------------------------------------------------------------------------------
if (!SKIP.has('warm')) {
  const warmRes = await page.evaluate(async () => {
    const g = window.game;
    const m = (window.__protoMod = await import('/src/people/proto.ts'));
    // programy postav musí existovat už po načtení hry (warmup v Game.preload: hlavní i stínový)
    const names = () => new Set(g.renderer.info.programs.map((p) => p.cacheKey));
    const peoplePrograms = g.renderer.info.programs.filter((p) => p.name === 'people' || p.name === 'people-depth').map((p) => p.name);
    const proto = (window.__proto = new m.PeopleProto(g, { count: 180, scenario: 'dense' }));
    // první snímky: nejdelší interval rAF a nové programy
    // CPU snímku hry (obalení Game.frame) vedle intervalů rAF: interval na sdíleném stroji kolísá i bez postav
    const cpu = [];
    const frame = g.frame;
    g.frame = function (t) { const t0 = performance.now(); try { frame.call(this, t); } finally { cpu.push(performance.now() - t0); } };
    const frames = async (n) => {
      const ts = [];
      cpu.length = 0;
      await new Promise((res) => { const step = (t) => { ts.push(t); if (ts.length <= n) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });
      const d = ts.slice(1).map((v, i) => v - ts[i]);
      const c = [...cpu].sort((x, y) => x - y);
      return { max: Math.max(...d), over25: d.filter((x) => x > 25).length, first: d.slice(0, 4).map((v) => +v.toFixed(1)), cpuFirst: cpu.slice(0, 3).map((v) => +v.toFixed(1)), cpuMax: c[c.length - 1], cpu50: c[c.length >> 1] };
    };
    const base = await frames(60);
    const nb = names(), before = g.renderer.info.programs.length;
    proto.setActive(true);
    const f = await frames(60);
    const fresh = g.renderer.info.programs.filter((p) => !nb.has(p.cacheKey)).map((p) => p.name);
    const lods = proto.lodCounts(), casters = proto.people.filter((p) => g.people.slots.isCaster(p.id)).length;
    proto.setActive(false);
    g.frame = frame;
    return { peoplePrograms, base: base.max, baseCpu: [base.cpu50, base.cpuMax].map((v) => +v.toFixed(1)), cpu: [f.cpu50, f.cpuMax].map((v) => +v.toFixed(1)), cpuFirst: f.cpuFirst, baseOver25: base.over25, newPrograms: g.renderer.info.programs.length - before, fresh, maxFrame: +f.max.toFixed(1), over25: f.over25, first: f.first, lods, casters };
  });
  results.warm = warmRes;
  console.log(`\n1. Předkompilace: programy postav po načtení hry [${warmRes.peoplePrograms.join(', ')}]; bez postav nejdelší interval ${warmRes.base.toFixed(1)} ms (${warmRes.baseOver25} nad 25 ms), CPU snímku p50/max ${warmRes.baseCpu.join(' / ')} ms`);
  console.log(`   s postavami CPU snímku p50/max ${warmRes.cpu.join(' / ')} ms, první tři snímky ${warmRes.cpuFirst.join(' / ')} ms`);
  console.log(`   první zobrazení a stín 180 postav (LOD ${warmRes.lods.join('/')}, vrhačů ${warmRes.casters}): nové programy za 60 snímků ${warmRes.newPrograms} [${warmRes.fresh.join(', ')}], nejdelší interval ${warmRes.maxFrame} ms, nad 25 ms ${warmRes.over25}, první snímky ${warmRes.first.join(' / ')} ms, load ${load()}`);
}

// 2. kontrola pózy ---------------------------------------------------------------------------------------------------
if (!SKIP.has('pose')) {
  // dvojice: muž v tričku + žena v kabátě, chlapec + senior v zimním kabátě, dívka v sukni + muž s bříškem v bundě
  const PAIRS = [[0, 13], [22, 33], [26, 6]];
  const pose = await page.evaluate(async (pairs) => {
    const g = window.game, m = window.__protoMod ?? (window.__protoMod = await import('/src/people/proto.ts'));
    g.renderer.setAnimationLoop(null);
    await new Promise((r) => requestAnimationFrame(r));
    const out = {};
    const states = { walk: 1, run: 2, wait: 3, sit: 4, clap: 5 };
    for (const [sn, state] of Object.entries(states)) for (const archs of pairs) for (const lod of [0, 1, 2]) out[`${sn} ${archs.join('+')} LOD${lod}`] = m.poseCheck(g.renderer, { lod, archs, state });
    return out;
  }, PAIRS);
  results.pose = pose;
  console.log('\n2. Kontrola pózy (GPU proti CPU, IoU siluety bokem / stínu shora, pixely sjednocení):');
  for (const [k, r] of Object.entries(pose)) console.log(`   ${k}: silueta ${r.silhouetteIoU.toFixed(4)} (${r.pixels} px), stín ${r.shadowIoU.toFixed(4)} (${r.shadowPixels} px); kontrola s fází +π/2: ${r.controlSilhouetteIoU.toFixed(3)} / ${r.controlShadowIoU.toFixed(3)}`);
  const vals = Object.values(pose);
  console.log(`   minimum: silueta ${Math.min(...vals.map((r) => r.silhouetteIoU)).toFixed(4)}, stín ${Math.min(...vals.map((r) => r.shadowIoU)).toFixed(4)}`);
  if (SHOTS) {
    await page.evaluate(() => { const g = window.game; window.__protoMod.poseCheck(g.renderer, { lod: 0, show: true }); });
    await page.screenshot({ path: `${SHOTS}/pose.jpg`, type: 'jpeg', quality: 85 });
  }
  await page.evaluate(() => { const g = window.game; g.renderer.setAnimationLoop((t) => g.frame(t)); });
}

// 3. kontrola světla -------------------------------------------------------------------------------------------------
if (!SKIP.has('light')) {
  const light = await page.evaluate(async () => {
    const g = window.game, m = window.__protoMod ?? (window.__protoMod = await import('/src/people/proto.ts'));
    g.renderer.setAnimationLoop(null);
    await new Promise((r) => requestAnimationFrame(r));
    const out = {};
    const states = { clap: 5, sit: 4, wait: 3, run: 2, walk: 1 };
    for (const [sn, state] of Object.entries(states)) for (const lod of [0, 1]) for (const archs of [[0, 13], [22, 33]]) out[`${sn} ${archs.join('+')} LOD${lod}`] = m.lightCheck(g.renderer, { lod, archs, state });
    g.renderer.setAnimationLoop((t) => g.frame(t));
    return out;
  });
  results.light = light;
  console.log('\n3. Kontrola světla (GPU proti CPU kopii s normálami z CPU pózy; průměrný rozdíl 0–255, podíl pixelů > 12; kontrola s normálami klidové pózy):');
  for (const [k, r] of Object.entries(light)) console.log(`   ${k}: ${r.meanDiff.toFixed(2)} / ${(r.over12 * 100).toFixed(2)} % (${r.pixels} px); kontrola ${r.controlMeanDiff.toFixed(2)} / ${(r.controlOver12 * 100).toFixed(1)} %`);
}

// 4. měření ----------------------------------------------------------------------------------------------------------
const measure = (variant, seconds) => page.evaluate(async ({ variant, seconds }) => {
  const g = window.game, P = window.__perf, proto = window.__proto;
  proto.setActive(!!variant);
  await new Promise((r) => setTimeout(r, 600));
  P.cpu = []; P.gpu = []; P.raf = []; P.people = [];
  proto.t.sim = []; proto.t.write = []; proto.t.internal = [];
  let maxCalls = 0, maxTris = 0, sumCalls = 0, sumTris = 0, n = 0, maxSC = 0, maxST = 0, sumSC = 0, sumST = 0, bytes = 0;
  const lods = [0, 0, 0];
  const t0 = performance.now();
  P.on = true; proto.rec = true;
  await new Promise((res) => {
    const step = (ts) => {
      P.raf.push(ts);
      const t = (performance.now() - t0) / 1000;
      g.rig.yaw += (Math.PI * 2 / seconds) / 60;
      const r = g.renderer.info.render;
      maxCalls = Math.max(maxCalls, r.calls); maxTris = Math.max(maxTris, r.triangles); sumCalls += r.calls; sumTris += r.triangles; n++;
      maxSC = Math.max(maxSC, P.shadowCalls); maxST = Math.max(maxST, P.shadowTris); sumSC += P.shadowCalls; sumST += P.shadowTris;
      if (variant) { bytes += proto.renderer.uploadBytes(); const c = proto.lodCounts(); for (let k = 0; k < 3; k++) lods[k] += c[k]; }
      if (t < seconds) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
  P.on = false; proto.rec = false;
  await new Promise((r) => setTimeout(r, 100));
  const d = P.raf.slice(1).map((v, i) => v - P.raf[i]);
  return {
    frame: d, cpu: P.cpu, gpu: P.gpu, sim: proto.t.sim, write: proto.t.write, internal: proto.t.internal,
    calls: sumCalls / n, maxCalls, tris: sumTris / n, maxTris, shadowCalls: sumSC / n, maxShadowCalls: maxSC, shadowTris: sumST / n, maxShadowTris: maxST,
    bytes: bytes / n, lods: lods.map((v) => v / n),
    // postavy samotné: průměr a maximum po snímcích [hlavní dc, hlavní tris, stín dc, stín tris]
    people: [0, 1, 2, 3].map((k) => P.people.reduce((s, x) => s + x[k], 0) / Math.max(1, P.people.length)),
    peopleMax: [0, 1, 2, 3].map((k) => Math.max(0, ...P.people.map((x) => x[k]))),
  };
}, { variant, seconds });

const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const med = (a) => pct(a, 50);
if (!SKIP.has('perf')) {
  for (const sc of SCENARIOS) {
    const lc = await install(sc);
    await page.waitForTimeout(1000);
    console.log(`\n4. Scénář ${sc} (LOD na startu ${lc.join('/')}), ${ROUNDS} kol × ${SECONDS} s, load ${load()}`);
    const runs = { none: [], a: [] };
    const orders = [['none', 'a'], ['a', 'none']];
    for (let r = 0; r < ROUNDS; r++) {
      for (const v of orders[r % orders.length]) runs[v].push(await measure(v === 'none' ? null : v, SECONDS));
      results.load.push(load());
    }
    const sum = {};
    for (const [v, rs] of Object.entries(runs)) {
      const all = (k) => rs.flatMap((x) => x[k]);
      const avg = (k) => rs.reduce((s, x) => s + x[k], 0) / rs.length;
      const frame = all('frame');
      sum[v] = {
        p50: med(frame), p95: pct(frame, 95), over25: frame.filter((f) => f > 25).length, frames: frame.length,
        cpu50: med(rs.map((x) => med(x.cpu))), cpu95: med(rs.map((x) => pct(x.cpu, 95))), gpu50: med(rs.map((x) => med(x.gpu))),
        mean: Object.fromEntries(['sim', 'write', 'internal'].map((k) => [k, all(k).reduce((a, b) => a + b, 0) / Math.max(1, all(k).length)])),
        people: [0, 1, 2, 3].map((k) => rs.reduce((s2, x) => s2 + x.people[k], 0) / rs.length), peopleMax: [0, 1, 2, 3].map((k) => Math.max(...rs.map((x) => x.peopleMax[k]))),
        sim50: med(all('sim')), write50: med(all('write')), write95: pct(all('write'), 95), internal50: med(all('internal')), internal95: pct(all('internal'), 95),
        calls: avg('calls'), maxCalls: Math.max(...rs.map((x) => x.maxCalls)), tris: avg('tris'), maxTris: Math.max(...rs.map((x) => x.maxTris)),
        shadowCalls: avg('shadowCalls'), maxShadowCalls: Math.max(...rs.map((x) => x.maxShadowCalls)), shadowTris: avg('shadowTris'), maxShadowTris: Math.max(...rs.map((x) => x.maxShadowTris)),
        bytes: avg('bytes'), lods: [0, 1, 2].map((k) => rs.reduce((s2, x) => s2 + x.lods[k], 0) / rs.length),
      };
    }
    results.scenarios[sc] = sum;
    const f = (v, d = 1, w = 6) => (typeof v === 'number' ? v.toFixed(d) : String(v)).padStart(w);
    console.log('var    p50   p95 >25ms |  CPU50 CPU95  GPU50 | sim50 zápis50 zápis95 three50 three95 | dc⌀  dc max  tris⌀  max | stín dc⌀ max  tris⌀ | B/snímek | LOD 0/1/2');
    for (const v of ['none', 'a']) {
      const s = sum[v];
      console.log(`${v.padEnd(5)}${f(s.p50)}${f(s.p95)}${f(s.over25, 0, 6)} |${f(s.cpu50, 2, 7)}${f(s.cpu95, 2, 6)}${f(s.gpu50, 2, 7)} |${f(s.sim50, 3)}${f(s.write50, 3, 8)}${f(s.write95, 3, 8)}${f(s.internal50, 3, 8)}${f(s.internal95, 3, 8)} |${f(s.calls, 1, 5)}${f(s.maxCalls, 0, 6)}${f(s.tris / 1000, 1, 7)}k${f(s.maxTris / 1000, 1, 6)}k |${f(s.shadowCalls, 1, 8)}${f(s.maxShadowCalls, 0, 4)}${f(s.shadowTris / 1000, 1, 6)}k |${f(s.bytes, 0, 9)} | ${s.lods.map((x) => x.toFixed(0)).join('/')}`);
    }
    for (const v of ['a']) {
      const s = sum[v], b = sum.none;
      console.log(`  ${v} − bez postav: CPU p50 ${(s.cpu50 - b.cpu50).toFixed(2)} ms, GPU p50 ${(s.gpu50 - b.gpu50).toFixed(2)} ms; postavy samy: hlavní ${s.people[0].toFixed(1)} dc (max ${s.peopleMax[0]}) ${(s.people[1] / 1000).toFixed(1)}k tris (max ${(s.peopleMax[1] / 1000).toFixed(1)}k), stín ${s.people[2].toFixed(1)} dc (max ${s.peopleMax[2]}) ${(s.people[3] / 1000).toFixed(1)}k tris (max ${(s.peopleMax[3] / 1000).toFixed(1)}k); průměr ve snímku: simulace ${s.mean.sim.toFixed(3)}, zápis ${s.mean.write.toFixed(3)}, three ${s.mean.internal.toFixed(3)} ms`);
    }
    // mikrobenchmark CPU (opakování v cyklu, přesnější než razítka po 0,1 ms)
    const bench = await page.evaluate(() => { const g = window.game, m = window.__protoMod, p = window.__proto; let o = null; p.setActive(true); for (let k = 0; k < 3; k++) { const r = m.bench(g, p, 400); o = o ? Object.fromEntries(Object.entries(r).map(([k2, x]) => [k2, Math.min(x, o[k2])])) : r; } p.setActive(false); return { a: o }; });
    sum.bench = bench;
    // GPU: zmrazená scéna (smyčka stojí, pevná kamera), 8 prokládaných kol bez postav / s postavami po 20 snímcích
    const gpu = await page.evaluate(async () => {
      const g = window.game, p = window.__proto, gl = g.renderer.getContext(), tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (!tq) return null;
      g.renderer.setAnimationLoop(null);
      const P = window.__perf; P.on = false;
      const one = async () => {
        await new Promise((r) => requestAnimationFrame(r));
        const q = gl.createQuery();
        gl.beginQuery(tq.TIME_ELAPSED_EXT, q); g.renderer.render(g.scene, g.camera); gl.endQuery(tq.TIME_ELAPSED_EXT);
        await new Promise((r) => { const c = () => (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) ? r() : setTimeout(c, 1)); c(); });
        const v = gl.getParameter(tq.GPU_DISJOINT_EXT) ? null : gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(q); return v;
      };
      const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s[s.length >> 1]; };
      const res = { none: [], a: [] };
      for (let k = 0; k < 8; k++) for (const v of (k % 2 ? ['a', 'none'] : ['none', 'a'])) {
        p.setActive(v === 'a');
        const xs = []; for (let i = 0; i < 20; i++) xs.push(await one());
        res[v].push(med(xs.slice(3)));
      }
      p.setActive(false);
      g.renderer.setAnimationLoop((t) => g.frame(t));
      return Object.fromEntries(Object.entries(res).map(([k, v]) => [k, med(v)]));
    });
    sum.gpuFrozen = gpu;
    if (gpu) console.log(`  GPU render() zmrazená scéna (medián 8 kol): bez postav ${gpu.none.toFixed(2)} ms, s postavami ${gpu.a.toFixed(2)} (+${(gpu.a - gpu.none).toFixed(2)})`);
    for (const v of ['a']) { const r = bench[v]; console.log(`  mikrobenchmark: simulace ${r.sim.toFixed(3)} ms, zápis poloh ${r.write.toFixed(3)} ms, PeopleRenderer.update ${r.update.toFixed(3)} ms, three hlavní ${r.internalMain.toFixed(3)} ms, three stín ${r.internalShadow.toFixed(3)} ms → CPU vykreslovače ${(r.write + r.update + r.internalMain + r.internalShadow).toFixed(3)} ms/snímek`); }
  }
}

// 5. snímky ---------------------------------------------------------------------------------------------------------
if (SHOTS) {
  await install('dense');
  await page.waitForTimeout(1500);
  // dav ve hře: pevná kamera ve výšce očí na nejbližší skupinu (smyčka hry stojí, postavy a render ručně)
  await page.evaluate(() => {
    const g = window.game, proto = window.__proto, pp = g.player.pos;
    g.renderer.setAnimationLoop(null);
    proto.setActive(true);
    const near = proto.people.map((p) => ({ p, d: Math.hypot(p.x - pp.x, p.z - pp.z) })).filter((q) => q.d > 5 && q.d < 14).sort((a, b) => a.d - b.d)[0]?.p ?? proto.people[0];
    g.player.avatar.root.visible = false;
    g.camera.position.set(pp.x, pp.y + 1.7, pp.z);
    g.camera.lookAt(near.x, near.y + 1.0, near.z);
    g.camera.updateMatrixWorld();
    for (let i = 0; i < 3; i++) { proto.frame(0); g.renderer.render(g.scene, g.camera); }
  });
  await page.screenshot({ path: `${SHOTS}/crowd.jpg`, type: 'jpeg', quality: 85 });
  // galerie: všechny archetypy na každé úrovni (LOD se volí ručně), detail prvních šesti na LOD0, oblečení podle počasí
  const galleries = [
    ['archetypes-lod0', { level: 0 }], ['archetypes-lod1', { level: 1 }], ['archetypes-lod2', { level: 2 }], ['archetypes-static', { level: 3, amp: 0 }],
    ['detail-lod0', { level: 0, archs: [0, 10, 11, 7, 22, 26, 31, 39], cols: 8, amp: 0.6 }],
    ['detail-lod1', { level: 1, archs: [0, 10, 11, 7, 22, 26, 31, 39], cols: 8, amp: 0.6 }],
    ['closeup-lod0', { level: 0, archs: [0, 16, 39, 25], cols: 4, amp: 0.3, zoom: 0.45 }],
    ['states-lod0', { level: 0, archs: [0, 26, 39], states: [1, 2, 0, 3, 4, 5], amp: 1, heading: 0.5, zoom: 1.05 }],
    ['states-lod1', { level: 1, archs: [0, 26, 39], states: [1, 2, 0, 3, 4, 5], amp: 1, heading: 0.5, zoom: 1.05 }],
    ['states-lod2', { level: 2, archs: [0, 26, 39], states: [1, 2, 0, 3, 4, 5], amp: 1, heading: 0.5, zoom: 1.05 }],
    ['weather-summer', { level: 0, weather: { temp: 29, month: 7 }, count: 20, cols: 10 }],
    ['weather-spring-rain', { level: 0, weather: { temp: 12, rain: 0.8, month: 4 }, count: 20, cols: 10 }],
    ['weather-winter-snow', { level: 0, weather: { temp: -4, snow: 1, month: 1 }, count: 20, cols: 10 }],
  ];
  await page.evaluate(() => document.querySelectorAll('#hud, .hud, #minimap').forEach((e) => (e.style.visibility = 'hidden')));
  for (const [name, opts] of galleries) {
    const labels = await page.evaluate((opts) => window.__protoMod.gallery(window.game.renderer, opts), opts);
    await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: 'jpeg', quality: 88 });
    console.log(`snímek ${name}: ${labels.length} postav${opts.weather ? ' (' + labels.slice(0, 6).join('; ') + ' …)' : ''}`);
  }
  for (const [name, state] of [['light-clap', 5], ['light-sit', 4], ['light-wait', 3]]) {
    await page.evaluate((state) => window.__protoMod.lightCheck(window.game.renderer, { lod: 0, archs: [0, 13], state, show: true }), state);
    await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: 'jpeg', quality: 88 });
    console.log(`snímek ${name}: GPU vlevo, CPU vpravo`);
  }
  await page.evaluate(() => { const g = window.game; document.querySelectorAll('#hud, .hud, #minimap').forEach((e) => (e.style.visibility = '')); window.__proto.setActive(false); g.player.avatar.root.visible = true; g.renderer.setAnimationLoop((t) => g.frame(t)); });
}

console.log(`\nload average na konci: ${load()}`);
if (errors.length) console.log('Chyby v konzoli:\n' + [...new Set(errors)].slice(0, 20).join('\n'));
else console.log('Chyby v konzoli: žádné');
const out = arg('out', '');
if (out) writeFileSync(out, JSON.stringify(results, null, 1));
await browser.close();
