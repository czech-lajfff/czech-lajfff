// Jedno tempo prsou zblízka u náplavky: 8 snímků a snímky videa z kamery těsně nad hladinou, zepředu a ze strany (pro záběr
// `naplavka` v promu). Sledovanou postavu obsadí `lib/swimmer.mjs`; ostatní plavci jsou ze simulace.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/swim-stroke.mjs [--shots=složka] [--quality=medium,ultra] [--video=111] [--own]
//   --stills=bun,ponytail jen čtyři snímky 1080p v Ultra pro každý účes: splývání, nádech, hlava z boku a zezadu shora
//   --video=N počet snímků videa v Ultra (30/s od splývání, 0 = bez videa), --own nechá plavci jeho vlastní vzhled
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { checkQuality } from '../lib/quality.mjs';
import { startGame } from '../lib/start-game.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/swim-stroke', qualities = (arg('quality') ?? 'medium,ultra').split(','), film = +(arg('video') ?? 111), own = process.argv.includes('--own');
const stills = arg('stills')?.split(',');
const [X, Z] = [-470, 2115], SMALL = { width: 480, height: 270 };
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: SMALL }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /Ultra se nenačet/.test(m.text())) errors.push(m.text().slice(0, 900)); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await page.evaluate(async ({ X, Z }) => {
  const g = window.game;
  g.renderer.setAnimationLoop((t) => g.frame(t));
  g.view.render = () => {}; // při čekání se nekreslí
  g.time.setDate(2026, 7, 10); g.time.seconds = 15 * 3600; g.city.weather.force('clear', 48, true);
  g.city.weather.snowCover = g.city.weather.wet = 0;
  for (const s of g.city.weather.segs) s.dt = 4;
  g.player.spawn(X + 1500, Z - 900, 0); g.rig.snap(); await g.waitSim(1);
  g.player.spawn(X, Z, 0); g.rig.snap();
}, { X, Z });
await page.waitForFunction(({ X, Z }) => !window.game.world.missingAround(X, Z).missing && !window.game.world.lodPending, { X, Z }, { timeout: 180_000 * T });
await page.evaluate(async () => {
  const g = window.game; await g.waitSim(6);
  g.renderer.setAnimationLoop(null); delete g.view.render; g.player.avatar.root.visible = false;
});
/** vybere plavce, obsadí ho a postaví kameru: 1,3 m stranou, 1,8 m před ním a 0,5 m nad hladinou, míří na obličej a ramena */
const cast = (hair) => page.evaluate(async ({ own, hair }) => {
  const g = window.game, { castSwimmer, pickSwimmer } = await import('/tests/dev/lib/swimmer.mjs'), s = await pickSwimmer(g, { time: 6 });
  if (!s) throw new Error('u náplavky nikdo neplave');
  if (!own) await castSwimmer(g, s.id, 0.93, 1, hair);
  const a = Math.sin(s.heading), b = Math.cos(s.heading); // kamera se s plavcem neotáčí
  window.swimStep = (dt) => {
    g.bathers.update(dt, g.camera);
    const w = [...g.bathers.swimming()].find((q) => q.id === s.id), y = g.terrain.waterLevelAt(w.x, w.z);
    // [vlevo, nahoru, dopředu] kamera a cíl
    const [[l, u, f], [tl, tu, tf]] = window.swimView ?? [[1.3, 0.5, 1.8], [0, 0.1, 0.55]];
    g.camera.position.set(w.x + a * f + b * l, y + u, w.z + b * f - a * l); g.camera.lookAt(w.x + a * tf + b * tl, y + tu, w.z + b * tf - a * tl); g.camera.updateMatrixWorld(true);
    g.people.update(dt, g.camera);
    if (g.water.uniforms?.uTime) g.water.uniforms.uTime.value += dt;
    return w;
  };
  return { id: s.id };
}, { own, hair });
for (const [quality, hair] of stills ? stills.map((h) => ['ultra', h]) : qualities.map((q) => [q])) {
  const who = await cast(hair);
  const resize = async (width, height) => { await page.setViewportSize({ width, height }); await page.evaluate(() => { const g = window.game; dispatchEvent(new Event('resize')); g.camera.aspect = innerWidth / innerHeight; g.camera.fov = 40; g.camera.updateProjectionMatrix(); }); };
  await resize(960, 540);
  const ready = await page.evaluate(async (q) => {
    const g = window.game;
    g.setSettings({ ...g.settings, quality: q, ultraEffects: q === 'ultra' }); await g.view.ready;
    window.swimStep(1e-4);
    let calm = 0;
    for (let i = 0; i < 1500 && calm < 12; i++) {
      const c = g.people.crowd, before = c?.size ?? 0;
      g.people.update(1e-4, g.camera);
      for (const p of c?.people.values() ?? []) if (p.figure) p.fade = 1;
      calm = q !== 'ultra' || c && c.building === 0 && c.size === before ? calm + 1 : 0;
      await new Promise((r) => setTimeout(r, 30));
    }
    // dotaz na viditelnost řeky odpoví až o snímek později, zrcadlo a vlny by jinak chyběly
    for (let i = 0; i < 5; i++) { g.view.render(g.scene, g.camera); await new Promise((r) => setTimeout(r, 50)); }
    return calm >= 12;
  }, quality);
  await checkQuality(page, quality);
  if (!ready) errors.push(`${quality}: podrobné postavy se nedostavěly`);
  /** snímek po `steps` krocích `dt`; `phase` (0–1) fázi nastaví napevno */
  const shoot = (type, steps, dt, phase) => page.evaluate(({ type, steps, dt, phase, id }) => {
    const g = window.game;
    for (let i = 0; i < steps; i++) window.swimStep(dt);
    if (phase !== undefined) { g.people.setGait(id, phase * Math.PI * 2, g.people.slots.amp[id]); window.swimStep(1e-5); }
    g.view.render(g.scene, g.camera);
    return { url: g.renderer.domElement.toDataURL(type, 0.93), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles };
  }, { type, steps, dt, phase, id: who.id });
  const save = (name, r) => writeFileSync(`${out}/${name}`, Buffer.from(r.url.split(',')[1], 'base64'));
  if (stills) {
    await resize(1920, 1080);
    const view = (v) => page.evaluate((v) => { window.swimView = v; }, v), head = [0, 0.16, 0.6];
    for (const [name, phase, v] of [['splyvani', 0.93], ['nadech', 0.44], ['bok', 0.93, [[1.15, 0.3, 0.55], head]], ['zezadu', 0.93, [[0.55, 0.75, -0.45], head]]]) { await view(v); save(`${hair}-${name}.png`, await shoot('image/png', 1, 1e-5, phase)); }
    await view(undefined);
    continue;
  }
  await resize(1280, 720);
  for (let k = 0; k < 8; k++) { const r = await shoot('image/png', 5, 1.848 / 40, k / 8); save(`${quality}-${k + 1}.png`, r); if (!k) console.log(quality, 'draw cally', r.calls, 'trojúhelníky', r.tris); }
  if (film && quality === 'ultra') { mkdirSync(`${out}/${quality}-video`, { recursive: true }); for (let i = 0; i < film; i++) save(`${quality}-video/${String(i).padStart(3, '0')}.jpg`, await shoot('image/jpeg', 1, i ? 1 / 30 : 1e-5, i ? undefined : 0.93)); }
  console.log(quality, 'hotovo');
}
console.log(errors.length ? `✗ chyby: ${errors.join(' | ')}` : '✓ bez chyb v konzoli');
await browser.close();
process.exit(errors.length ? 1 : 0);
