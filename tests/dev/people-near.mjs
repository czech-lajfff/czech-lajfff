// Podrobné postavy zblízka v Ultra: za jak dlouho po příchodu jsou podrobní nejbližší lidé v záběru, kolik jich zůstane
// hranatých do 10 m, jak dlouhý je nejdelší snímek při jejich vytváření a jaké počty trojúhelníků a draw callů to stojí.
// Snímky hry se během měření nekreslí (softwarové vykreslení by dobu určovalo samo), na konci se vyfotí skutečný obraz.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/people-near.mjs [--shots=složka] [--only=maraton,silvestr,tramvaj] [--quality=medium] [--profile] [--stiny]
// `--stiny` vyfotí týž okamžik se stínem po dílech a se společnou sítí (jen Ultra) a vypíše stínový průchod obou; scény `slunce` a `mesic` = červnové poledne a úplněk na náměstí.
// `--profile` vypíše, které funkce tvořily práci delší než 50 ms.
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/people-near', only = arg('only')?.split(','), quality = arg('quality') ?? 'ultra', ultra = quality === 'ultra';
const profile = process.argv.includes('--profile'), pair = process.argv.includes('--stiny');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /Ultra se nenačet/.test(m.text())) errors.push(m.text().slice(0, 400)); });
let failed = false;
const launched = Date.now(), log = (text) => console.log(`  [${Math.round((Date.now() - launched) / 1000)} s] ${text}`);
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
// spouští se v nízké a na měřenou úroveň přejde až bez kreslení: softwarové vykreslení Ultra by start protáhlo na minuty
url.searchParams.set('quality', 'low'); url.searchParams.set('mode', 'god');
await page.goto(url.href);
await page.waitForFunction(() => !!window.game, null, { timeout: 180_000 * T });
await page.waitForFunction(() => window.game.started || document.querySelector('#start-btn:not(.hidden)'), null, { timeout: 180_000 * T });
if (!await page.evaluate(() => window.game.started)) await startGame(page);
log('hra běží');
await page.addStyleTag({ content: '#hud, #minimap, .hud, #hud-prompt, #hud-notify, #first-start, #god-panel-button { visibility: hidden !important; }' });
await page.evaluate(() => {
  const g = window.game, draw = g.view.render.bind(g.view);
  let still = true;
  g.view.render = (...a) => { if (!still) draw(...a); };
  g.rig.firstPerson = true; g.rig.pitch = 0.04; g.rig.targetDistance = g.rig.distance = 0.08;
  /** lidé před kamerou do 30 m od nejbližšího: [vzdálenost, je podrobný] */
  const seen = () => {
    const S = g.people.slots, c = g.people.crowd, f = g.camera.getWorldDirection(g.camera.position.clone()), e = g.camera.position, list = [];
    for (let i = 0; i < S.n; i++) {
      const id = S.ids[i], dx = S.x[id] - e.x, dz = S.z[id] - e.z, d = Math.hypot(dx, dz);
      if (S.hidden?.[id] || d > 30 || d < 0.3 || (dx * f.x + dz * f.z) / d < 0.7) continue;
      list.push([d, !!c?.covers(id), id]);
    }
    return list.sort((a, b) => a[0] - b[0]);
  };
  window.near = {
    seen,
    still: (on) => { still = on; },
    /** `frames` snímků hry bez kreslení: časy (ms), kdy bylo podrobných prvních 5 a 24, a nejdelší práce snímku */
    run: (ms) => new Promise((done) => {
      const from = performance.now(), r = { first5: null, first24: null, close: null, people: 0, gapWorst: 0, long: [], worst: 0, crowdWorst: 0, crowdMean: 0, frames: 0 }, update = g.people.update.bind(g.people);
      let took = 0, last = from;
      // stavba postav běží i mimo snímek (v dokončených příslibech): rozhoduje mezera mezi snímky a dlouhé úlohy
      const watch = new PerformanceObserver((l) => { for (const e of l.getEntries()) r.long.push(Math.round(e.duration)); });
      watch.observe({ entryTypes: ['longtask'] });
      g.people.update = (...a) => { const t = performance.now(); update(...a); took = performance.now() - t; };
      g.renderer.setAnimationLoop((t) => {
        const a = performance.now();
        r.gapWorst = Math.max(r.gapWorst, a - last); last = a;
        took = 0; g.frame(t);
        const b = performance.now(), list = seen(), at = Math.round(b - from), all = (n) => list.length > 0 && list.slice(0, n).every((p) => p[1]);
        r.frames++; r.worst = Math.max(r.worst, b - a); r.crowdWorst = Math.max(r.crowdWorst, took); r.crowdMean += took; r.people = list.length;
        if (r.first5 === null && all(5)) r.first5 = at;
        if (r.first24 === null && all(24)) r.first24 = at;
        if (r.close === null && list.every((p) => p[1] || p[0] >= 10)) r.close = at;
        if (b - from < ms) return;
        watch.disconnect(); g.people.update = update; r.crowdMean /= r.frames;
        g.renderer.setAnimationLoop((q) => g.frame(q));
        for (const k of ['gapWorst', 'worst', 'crowdWorst', 'crowdMean']) r[k] = +r[k].toFixed(2);
        const boxes = list.filter((p) => !p[1]);
        done({ ...r, detailed: g.people.crowd?.size ?? 0, within10: list.filter((p) => p[0] < 10).length, boxes10: boxes.filter((p) => p[0] < 10).length, nearestBox: boxes.length ? +boxes[0][0].toFixed(1) : null });
      });
    }),
    shot: () => {
      still = false;
      // kolik draw callů připadá na jednotlivé díly podrobných postav: v obraze a ve stínech
      const parts = {}, direct = g.renderer.renderBufferDirect;
      // stíny samotných postav: vzdálenější mapy se nekreslí každý snímek, rozdíl dvou kreseb by nic neřekl
      const crowdShadow = { calls: 0, triangles: 0 };
      let people = 0;
      g.renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
        if (/^ultra-/.test(object.name)) { const p = parts[object.name] ??= [0, 0]; p[material.isMeshDepthMaterial || material.isMeshDistanceMaterial ? 1 : 0]++; if (object.name === 'ultra-eyes') people++; }
        if (/^ultra-(?!cars|mhd)/.test(object.name) && material.isMeshDepthMaterial) { crowdShadow.calls++; crowdShadow.triangles += Math.min(geometry.drawRange.count, (geometry.index ?? geometry.attributes.position).count) / 3; }
        return direct.call(this, camera, scene, geometry, material, object, group);
      };
      draw(g.scene, g.camera);
      g.renderer.renderBufferDirect = direct;
      // počty hlavního průchodu bez stínového, který je v součtu taky
      const main = () => ({ calls: g.renderer.info.render.calls - g.shadowRender.calls, triangles: g.renderer.info.render.triangles - g.shadowRender.triangles, shadow: { ...g.shadowRender } });
      const { calls, triangles, shadow } = main(), png = g.renderer.domElement.toDataURL('image/jpeg', 0.92);
      // totéž bez podrobných postav: kolik z toho stojí
      const c = g.people.crowd, on = c?.group.visible;
      if (c) c.group.visible = false;
      draw(g.scene, g.camera);
      const rest = main();
      if (c) c.group.visible = on;
      const { geometries, textures } = g.renderer.info.memory;
      return { png, calls, triangles, shadow, geometries, textures, heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), crowdCalls: calls - rest.calls, people, parts, crowdTriangles: triangles - rest.triangles, crowdShadow };
    },
  };
});
/** týž okamžik bez kroku simulace: stín každé podrobné postavy po dílech jako dřív, potom jednou sítí */
const shadows = async (name) => {
  await page.evaluate(() => { window.game.rig.pitch = 0.36; });
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
  const r = await page.evaluate(async () => {
    const g = window.game, c = g.people.crowd, all = [...c.people.values()].filter((p) => p.figure?.shade), ghosts = [...g.people.ghostIds], out = {};
    const parts = (on) => {
      for (const p of all) { const s = p.figure.shade; if (on) { p.was = [s.mesh, ...s.hull, ...s.seat, ...s.rest].map((m) => m.castShadow); s.mesh.castShadow = false; for (const m of [...s.hull, ...s.seat, ...s.rest]) m.castShadow = true; } else [s.mesh, ...s.hull, ...s.seat, ...s.rest].forEach((m, i) => { m.castShadow = p.was[i]; }); }
      g.people.ghostIds.length = 0; if (!on) g.people.ghostIds.push(...ghosts);
    };
    // bez světla (noc bez Měsíce) se mapy samy nepřekreslí
    const redraw = () => g.scene.traverse((o) => { if (o.isLight && o.castShadow) o.shadow.needsUpdate = true; });
    for (const k of ['pred', 'po']) { parts(k === 'pred'); redraw(); const s = window.near.shot(); if (k === 'pred') parts(false); out[k] = { png: s.png, ...s.crowdShadow, people: s.people }; }
    const near = [...c.people.values()].filter((p) => p.figure && !p.far).length;
    return { ...out, joined: all.length, near, memory: (await import('/src/people/ultra/ultraShade.ts')).shadeMemory() };
  });
  for (const k of ['pred', 'po']) { writeFileSync(`${out}/${name}-stin-${k}.jpg`, Buffer.from(r[k].png.split(',')[1], 'base64')); delete r[k].png; }
  await page.evaluate(() => { window.game.rig.pitch = 0.04; });
  console.log(`${name} stíny`, JSON.stringify(r));
};
const photo = async (name) => { const s = await page.evaluate(() => window.near.shot()); writeFileSync(`${out}/${name}.jpg`, Buffer.from(s.png.split(',')[1], 'base64')); delete s.png; return s; };
const go = async (spec) => {
  await page.evaluate(({ date, seconds, x, z, h }) => {
    const g = window.game;
    window.near.still(true);
    g.time.setDate(...date); g.time.seconds = seconds; g.city.weather.force('clear', 24, true);
    g.player.mode = 'foot'; g.player.spawn(x, z, h); g.player.avatar.root.visible = false; g.rig.yaw = h; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, spec);
  await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing && !window.game.world.lodPending, spec, { timeout: 180_000 * T });
};
await page.evaluate(async (q) => { const g = window.game; g.setSettings({ ...g.settings, quality: q, shadows: true, ultraEffects: q === 'ultra' }); await g.view.ready; }, quality);
log(`úroveň ${quality}`);
/** nejdelší souvislé úseky práce hlavního vlákna a co v nich běželo (vlastní čas funkcí a hlavní větve zásobníku) */
const blocks = ({ nodes, samples, timeDeltas }) => {
  const by = new Map(nodes.map((n) => [n.id, n])), up = new Map(nodes.flatMap((n) => (n.children ?? []).map((c) => [c, n.id])));
  const name = (id) => { const f = by.get(id).callFrame; return `${f.functionName || '?'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`; };
  const runs = []; let run = null;
  samples.forEach((id, i) => {
    const ms = timeDeltas[i] / 1000;
    if (by.get(id).callFrame.functionName === '(idle)') { run = null; return; }
    if (!run) runs.push(run = { ms: 0, self: new Map(), all: new Map() });
    run.ms += ms; run.self.set(name(id), (run.self.get(name(id)) ?? 0) + ms);
    const met = new Set(); for (let n = id; n !== undefined; n = up.get(n)) met.add(name(n));
    for (const n of met) run.all.set(n, (run.all.get(n) ?? 0) + ms);
  });
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0)} ${k}`).join(' | ');
  for (const r of runs.sort((a, b) => b.ms - a.ms).slice(0, 6)) if (r.ms > 50) console.log(`  práce ${r.ms.toFixed(0)} ms: ${top(r.self, 9)}\n    větve: ${top(r.all, 22)}`);
};
/** odejde 300 m daleko a vrátí se: místo je načtené, lidé vznikají znovu */
const arrive = async (spec, ms) => {
  await go(spec); log('místo načtené'); await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000));
  await page.evaluate(({ x, z, h }) => { const g = window.game; g.player.spawn(x + 260, z + 160, h); g.rig.target.copy(g.player.pos); g.rig.snap(); }, spec);
  await waitForSim(page, 1, 30_000);
  await page.evaluate(({ x, z, h }) => { const g = window.game; g.player.spawn(x, z, h); g.rig.yaw = h; g.rig.target.copy(g.player.pos); g.rig.snap(); }, spec);
  if (!profile) return page.evaluate((ms) => window.near.run(ms), ms);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start');
  const run = await page.evaluate((ms) => window.near.run(ms), ms);
  blocks((await cdp.send('Profiler.stop')).profile);
  await cdp.detach();
  return run;
};
const report = (name, run, cost) => {
  console.log(name, JSON.stringify({ ...run, ...cost }));
  if (!ultra) return;
  check(run.first5 !== null, `${name}: pět nejbližších je podrobných za ${run.first5} ms, 24 za ${run.first24} ms`);
  check(run.boxes10 === 0, `${name}: do 10 m před kamerou není nikdo hranatý (${run.boxes10} z ${run.within10})`);
};
const want = (n) => !only || only.includes(n);

if (want('maraton')) {
  await page.evaluate(async () => { await window.game.roads.ready; });
  await page.waitForFunction(() => window.game.attractions.marathon.positionAtKm(1) !== null, null, { timeout: 90_000 * T });
  const from = await page.evaluate(() => window.game.attractions.marathon.positionAtKm(0.03)), base = { date: [2026, 5, 3], seconds: 8 * 3600 + 30 };
  await go({ ...base, x: from.x, z: from.z, h: from.h });
  // čas stojí, aby obě srovnávané verze měly běžce na stejných místech; kamera 4 m před nejhustší skupinou, proti ní
  const p = await page.evaluate(async () => {
    const g = window.game; g.time.paused = true; await g.waitSim(1);
    const list = g.attractions.marathon.runnerNow, h = (q) => g.attractions.marathon.positionAtKm(q.km).h;
    let best = null;
    for (const q of list) { const n = list.filter((o) => Math.hypot(o.x - q.x, o.z - q.z) < 9 && (o.x - q.x) * Math.sin(h(q)) + (o.z - q.z) * Math.cos(h(q)) < 1).length; if (!best || n > best.n) best = { n, x: q.x + Math.sin(h(q)) * 4, z: q.z + Math.cos(h(q)) * 4, h: h(q) + Math.PI }; }
    return best;
  });
  const run = await arrive({ ...base, ...p }, 4000);
  report('maraton', run, await photo('maraton'));
  if (pair) await shadows('maraton');
  await page.evaluate(() => { window.game.time.paused = false; });
}
if (want('silvestr')) {
  const [x, z] = toLocal(50.08752, 14.42112);
  const run = await arrive({ date: [2026, 12, 31], seconds: 23.9 * 3600, x: x + 20, z, h: -Math.PI / 2 }, 4000);
  report('silvestr', run, await photo('silvestr'));
  if (pair) await shadows('silvestr');
}
for (const [name, date, hour] of [['slunce', [2026, 6, 14], 13], ['mesic', [2026, 12, 24], 22.5]]) {
  if (!only?.includes(name)) continue;
  const [x, z] = toLocal(50.08752, 14.42112), base = { date, seconds: hour * 3600 };
  await go({ ...base, x, z, h: Math.PI });
  // kamera 3 m od nejhustšího hloučku uprostřed náměstí, slunce zezadu z boku
  const p = await page.evaluate(async ({ x, z }) => {
    const g = window.game, S = g.people.slots; g.time.paused = true; await g.waitSim(2);
    const list = Array.from({ length: S.n }, (_, i) => S.ids[i]).filter((i) => Math.hypot(S.x[i] - x, S.z[i] - z) < 45 && S.state[i] !== 4);
    let best = null;
    for (const i of list) { const n = list.filter((o) => Math.abs(S.x[o] - S.x[i]) < 5 && S.z[o] < S.z[i] + 1 && S.z[o] > S.z[i] - 9).length; if (!best || n > best.n) best = { n, x: S.x[i], z: S.z[i] + 3, h: Math.PI }; }
    return best;
  }, { x, z });
  await page.evaluate((p) => { const g = window.game; g.player.spawn(p.x, p.z, p.h); g.rig.yaw = p.h; g.rig.target.copy(g.player.pos); g.rig.snap(); }, p);
  report(name, await page.evaluate(() => window.near.run(4000)), await photo(name));
  if (pair) await shadows(name);
}
if (want('tramvaj')) {
  const [nx, nz] = toLocal(50.09064, 14.42849), base = { date: [2026, 12, 10], seconds: 7.9 * 3600 };
  await go({ ...base, x: nx, z: nz, h: 0 });
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  const pl = await page.evaluate(({ nx, nz }) => {
    const near = window.game.stopPeople.platforms.filter((p) => p.kind === 'tram').sort((a, b) => Math.hypot(a.x - nx, a.z - nz) - Math.hypot(b.x - nx, b.z - nz))[0];
    window.pl = near;
    return { x: near.x, z: near.z, nx: near.nx, nz: near.nz, dx: near.dx, dz: near.dz };
  }, { nx, nz });
  const side = 7, at = { ...base, x: pl.x + pl.nx * side - pl.dx * 9, z: pl.z + pl.nz * side - pl.dz * 9, h: Math.atan2(-pl.nx, -pl.nz) };
  await go(at);
  const exits = await page.evaluate(() => new Promise((done) => {
    const g = window.game, sp = g.stopPeople, seen = new Map(), limit = performance.now() + 150_000;
    let first = 0;
    g.renderer.setAnimationLoop((t) => {
      g.frame(t);
      const a = sp.active.get(window.pl), now = performance.now();
      for (const p of a?.others ?? []) {
        // dokud jede ve voze, je skrytý a připravuje se
        if (g.people.slots.hidden?.[p.id]) continue;
        const e = seen.get(p.id) ?? { from: now, detailed: null };
        if (!seen.has(p.id)) { seen.set(p.id, e); first ||= now; }
        if (e.detailed === null && g.people.crowd?.covers(p.id)) e.detailed = Math.round(now - e.from);
      }
      if (now < limit && !(first && now - first > 2600)) return;
      g.renderer.setAnimationLoop((q) => g.frame(q));
      done([...seen.values()].map((e) => e.detailed));
    });
  }));
  const cost = await photo('tramvaj');
  if (!ultra) { console.log('tramvaj', JSON.stringify({ exits: exits.length, ...cost })); }
  if (ultra) console.log('tramvaj', JSON.stringify({ exits, ...cost }));
  check(exits.length > 0, `tramvaj: vystoupilo ${exits.length} lidí`);
  if (ultra) check(exits.every((ms) => ms !== null && ms <= 40), `tramvaj: vystupující jsou podrobní od prvního snímku (${exits.join(', ')} ms)`);
}
check(errors.length === 0, `bez chyb (${errors.join(' | ')})`);
console.log(`celkem ${Math.round((Date.now() - launched) / 1000)} s`);
await browser.close();
process.exit(failed ? 1 : 0);
