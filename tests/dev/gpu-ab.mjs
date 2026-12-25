// Párové srovnání GPU času dvou běžících verzí hry (A = main, B = větev) ze stejných kamer, ve stejný den a počasí: obě
// stránky jsou v jednom prohlížeči, simulace při měření stojí a verze se střídají, takže kolísání zátěže a taktu GPU
// zasáhne obě stejně. Rozdíl = medián rozdílů dvojic. Doplněk k perf.mjs, rozpočet snímku neměří.
// Použití: A=http://localhost:5175/ B=http://localhost:5174/ node tests/dev/gpu-ab.mjs [--date=2026-06-15] [--hour=12] [--at=staromestske,…] [--rounds=14]
//   [--turn=4] (z každého místa tolik směrů dokola a jejich průměr, jako otáčení kamery v perf.mjs)
//   [--width=640] [--height=360] [--samples=5] [--settle-ms=1500] pro pomalé softwarové vykreslování
//   [--weather=rain] [--wet=0.9] měří i mokrý povrch se stojící simulací (výchozí počasí je `clear` a sucho)
//   [--js="g.trees.visible = false"] (úprava stránky B po zastavení: cena jedné vrstvy, když A i B běží ze stejného serveru)
//   [--object=ultra:fantaStation] jen adresa B a jediná stránka: draw cally a trojúhelníky hlavního a stínového průchodu s objektem a bez
//   něj a poměr času vykreslení (střídavě, medián; bez GPU měří softwarové vykreslování, není to doba GPU)
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const date = arg('date', '2026-06-15').split('-').map(Number), hour = +arg('hour', 12), rounds = +arg('rounds', 14), turns = +arg('turn', 1);
const weather = arg('weather', 'clear'), wetArg = arg('wet', null), wet = wetArg === null ? null : Math.max(0, Math.min(1, +wetArg));
// odkud, kam (lat, lon), pitch, vzdálenost kamery (jako lib/fixed-views.mjs)
const VIEWS = {
  staromestske: [50.08745, 14.42095, 50.08745, 14.4235, 0.1, 6],
  most: [50.08648, 14.41135, 50.0866, 14.407, 0.1, 6],
  vaclavske: [50.0821, 14.42625, 50.079, 14.4309, -0.08, 6],
  karlovo: [50.07487, 14.41975, 50.0777, 14.42065, -0.1, 6],
  'petrin-sad': [50.08335, 14.40145, 50.0875, 14.3985, -0.05, 6],
  // cena podrobného modelu: --at=fantovka,fantovka-dalka --quality=ultra --settle-ms=20000 --js="g.scene.getObjectByName('ultra:fantaStation').visible = false"
  fantovka: [50.08318, 14.4348, 50.083176, 14.43533, 0.05, 12],
  'fantovka-dalka': [50.08383, 14.43318, 50.083176, 14.43533, 0.15, 150],
  'zidovska-radnice': [50.09000, 14.41831, 50.08989, 14.41847, 0.05, 8],
  'fantovka-300': [50.08439, 14.43131, 50.083176, 14.43533, 0.08, 60],
  'prulet-150': [50.0975, 14.42, 50.0875, 14.42, 0.35, 180],
  'prulet-letna': [50.1, 14.42, 50.09, 14.42, 0.3, 130],
  'prulet-250': [50.0975, 14.42, 50.0875, 14.42, 0.45, 300],
};
// let-150, let-250, let-600: hráč v letadle na trase průletu z perf.mjs (--turn = míst po 75 m místo směrů)
const flightOf = (name) => +(/^let-(\d+)$/.exec(name)?.[1] ?? 0);
const fly = (page, alt, k) => page.evaluate(async ({ x, z, alt }) => {
  const g = window.game, v = g.vehicles.current?.kind === 'plane' ? g.vehicles.current : g.vehicles.vehicles.find((v) => v.kind === 'plane');
  g.__hold = false;
  if (g.vehicles.current !== v) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
  // letadlo drží na místě, hra ale běží (dlaždice, LOD, výška letu)
  for (let i = 0; i < 90; i++) {
    v.heading = 0; v.pos.set(x, alt, z); v.quat.set(0, 0, 0, 1); v.vel.set(0, 0, 50); v.airborne = true; v.throttle = 0.8;
    g.rig.target.copy(v.pos); g.rig.snap();
    await new Promise((r) => requestAnimationFrame(r));
  }
  g.__hold = true;
}, { x: toLocal(50.0975, 14.42)[0], z: toLocal(50.0975, 14.42)[1] + k * 75, alt });

const viewport = { width: +arg('width', 1280), height: +arg('height', 720) };
const samples = +arg('samples', 15), settleMs = +arg('settle-ms', 3000);
const browser = await launchBrowser();
const pages = [], object = arg('object', '');
for (const base of [...(object ? [] : [process.env.A ?? 'http://localhost:5175/']), process.env.B ?? 'http://localhost:5174/']) {
  const page = await browser.newPage({ viewport }), url = new URL(base);
  url.searchParams.set('quality', arg('quality', 'medium'));
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const g = window.game, frame = g.frame.bind(g); g.input.onLockLost = null; g.__hold = true; g.time.paused = true; g.frame = (t) => { if (!g.__hold) frame(t); }; });
  pages.push(page);
}
/** medián GPU času n snímků zastavené scény */
async function measure(page, n) {
  await page.bringToFront();
  return page.evaluate(async (n) => {
    const g = window.game, gl = g.renderer.getContext(), tq = gl.getExtension('EXT_disjoint_timer_query_webgl2'), vals = [];
    for (let i = 0; i < n; i++) {
      const q = gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      g.renderer.render(g.scene, g.camera);
      gl.endQuery(tq.TIME_ELAPSED_EXT);
      gl.flush();
      await new Promise((r) => { const p = () => (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) ? r() : setTimeout(p, 1)); setTimeout(p, 1); });
      if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) vals.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
    return vals.sort((a, b) => a - b)[vals.length >> 1];
  }, n);
}
const at = (v, q) => [...v].sort((a, b) => a - b)[Math.round((v.length - 1) * q)];

const js = process.argv.find((a) => a.startsWith('--js='))?.slice(5);
const print = (name, [a, b, d, q1, q3]) => console.log(`${name.padEnd(15)}${a.toFixed(2).padStart(7)}${b.toFixed(2).padStart(8)}${d.toFixed(2).padStart(8)}   (${q1.toFixed(2)} až ${q3.toFixed(2)})`);
if (!object) console.log('místo             A ms    B ms   rozdíl  (kvartily)');
for (const name of arg('at', Object.keys(VIEWS).join(',')).split(',')) {
  const alt = flightOf(name), [lat, lon, tLat, tLon, pitch, dist] = VIEWS[alt ? 'prulet-150' : name], [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(tLat, tLon);
  for (const page of pages) {
    await page.bringToFront();
    await page.evaluate(({ x, z, yaw, pitch, dist, date, hour, weather, wet }) => {
      const g = window.game;
      g.__hold = false;
      if (g.paused) g.setPaused(false);
      g.time.setDate(...date); g.time.seconds = hour * 3600; g.city.weather.force(weather, 999, true);
      if (wet !== null) {
        g.city.weather.wet = wet; g.city.weather.groundUniforms.uWet.value = wet;
        g.city.lamps.wet.value = wet;
      }
      g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
      g.rig.targetDistance = g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
    }, { x, z, yaw: Math.atan2(tx - x, tz - z), pitch, dist, date, hour, weather, wet });
    await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading; }, null, { timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(settleMs);
    if (alt) await fly(page, alt, 0); else await page.evaluate(() => { window.game.__hold = true; });
  }
  if (object) {
    await pages[0].evaluate(async () => { const { ultraMode } = await import('/src/render/ultraMode.ts'); await ultraMode.settled?.(); }).catch(() => {});
    const r = await pages[0].evaluate(async ({ object, rounds }) => {
      const g = window.game, o = g.scene.getObjectByName(object), gl = g.renderer.getContext(), info = g.renderer.info, px = new Uint8Array(4), ms = { with: [], without: [] };
      if (!o) throw new Error(`${object} ve scéně není`);
      if (!o.visible) return null; // z dálky ho nahrazuje běžný model
      const draw = (on) => {
        o.visible = on; g.renderer.shadowMap.needsUpdate = true; info.reset();
        const t = performance.now(); g.renderer.render(g.scene, g.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const s = g.shadowRender; return { ms: performance.now() - t, calls: info.render.calls - s.calls, triangles: info.render.triangles - s.triangles, shadowCalls: s.calls, shadowTriangles: s.triangles };
      };
      const on = draw(true), off = draw(false);
      for (let k = 0; k < rounds; k++) for (const v of k % 2 ? [true, false] : [false, true]) { ms[v ? 'with' : 'without'].push(draw(v).ms); await new Promise((q) => setTimeout(q, 20)); }
      o.visible = true;
      const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
      return { on, off, ratio: med(ms.with) / med(ms.without), eye: g.camera.position.toArray().map((v) => +v.toFixed(1)), parts: o.children.filter((c) => c.visible).length };
    }, { object, rounds });
    if (!r) { console.log(`${name}: ${object} se tu nekreslí, navíc 0`); continue; }
    const row = (k) => `${r.on[k]} / ${r.off[k]} (${r.on[k] - r.off[k] >= 0 ? '+' : ''}${r.on[k] - r.off[k]})`;
    console.log(`${name} kamera ${r.eye.join(' ')}, dílů ${r.parts}; s objektem / bez něj: draw cally ${row('calls')}, trojúhelníky ${row('triangles')}, stín draw cally ${row('shadowCalls')}, stín trojúhelníky ${row('shadowTriangles')}, poměr času ${r.ratio.toFixed(3)}`);
    continue;
  }
  if (arg('js')) await pages[1].evaluate((js) => new Function('g', js)(window.game), js);
  const row = [];
  for (let h = 0; h < turns; h++) {
    if (h) for (const page of pages) {
      // další směr: pár snímků se zastaveným časem, ať se srovná stín, LOD a výběr viditelných objektů
      await page.bringToFront();
      if (alt) await fly(page, alt, h); else await page.evaluate(async (d) => { const g = window.game; g.__hold = false; g.rig.yaw += d; g.rig.snap(); for (let i = 0; i < 40; i++) await new Promise((r) => requestAnimationFrame(r)); g.__hold = true; }, (Math.PI * 2) / turns);
    }
    if (h && arg('js')) await pages[1].evaluate((js) => new Function('g', js)(window.game), js);
    const a = [], b = [];
    for (let k = 0; k < rounds; k++) for (const i of k % 2 ? [1, 0] : [0, 1]) (i ? b : a).push(await measure(pages[i], samples));
    const d = a.map((v, k) => b[k] - v), m = [at(a, 0.5), at(b, 0.5), at(d, 0.5), at(d, 0.25), at(d, 0.75)];
    row.push(m);
    print(turns > 1 ? `  směr ${h + 1}` : name, m);
  }
  if (turns > 1) print(name, row[0].map((_, i) => row.reduce((s, m) => s + m[i], 0) / turns));
}
await browser.close();
