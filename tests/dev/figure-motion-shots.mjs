// Pohyb postav z těsné blízkosti: chodec v Ultra z boku po 200 ms a posun opěrného chodidla po zemi, sedící s taškou a s knihou,
// ve střední hráč na kole a v chůzi a hráč v kabátu zavěšený ve vzduchu při pohledu zdola.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/figure-motion-shots.mjs [--shots=složka] [--only=chuze,sed,hrac,zdola]
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/figure-motion', only = arg('only')?.split(','), want = (n) => !only || only.includes(n);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /Ultra se nenačet/.test(m.text())) errors.push(m.text().slice(0, 400)); });
let failed = false;
const start = Date.now(), log = (t) => console.log(`[${Math.round((Date.now() - start) / 1000)} s] ${t}`), check = (ok, t) => { log(`${ok ? '✓' : '✗'} ${t}`); if (!ok) failed = true; };
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'low'); url.searchParams.set('mode', 'god');
await page.goto(url.href);
await page.waitForFunction(() => window.game?.started || document.querySelector('#start-btn:not(.hidden)'), null, { timeout: 180_000 * T });
if (!await page.evaluate(() => window.game.started)) await startGame(page);
await page.addStyleTag({ content: '#hud, #minimap, .hud, #hud-prompt, #hud-notify, #first-start, #god-panel-button { visibility: hidden !important; }' });
const [x, z] = toLocal(50.08752, 14.42112);
await page.evaluate(async ({ x, z }) => {
  const g = window.game, draw = g.view.render.bind(g.view), { BONE } = await import('/src/player/avatarPose.ts');
  let still = true, clock = performance.now();
  g.view.render = (...a) => { if (!still) draw(...a); };
  g.time.setDate(2026, 6, 14); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 48, true);
  g.player.mode = 'foot'; g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
  const own = g.rig.update.bind(g.rig);
  window.m = {
    BONE,
    /** pevná kamera místo herní */
    look: (from, to, fov = 40) => { g.rig.update = () => { g.camera.position.set(...from); g.camera.lookAt(...to); }; g.camera.fov = fov; g.camera.updateProjectionMatrix(); },
    free: () => { g.rig.update = own; },
    hold: () => { g.renderer.setAnimationLoop(null); clock = performance.now(); },
    run: () => g.renderer.setAnimationLoop((t) => g.frame(t)),
    /** `n` snímků po 1/60 s bez kreslení */
    step: (n, before) => { for (let i = 0; i < n; i++) { before?.(1 / 60); clock += 1000 / 60; g.frame(clock); } },
    shot: () => {
      still = false; g.scene.updateMatrixWorld(true); draw(g.scene, g.camera); still = true;
      const i = g.renderer.info.render;
      return { png: g.renderer.domElement.toDataURL('image/jpeg', 0.92), calls: i.calls - g.shadowRender.calls, triangles: i.triangles - g.shadowRender.triangles };
    },
  };
}, { x, z });
await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing && !window.game.world.lodPending, { x, z }, { timeout: 180_000 * T });
const quality = async (q) => {
  await page.evaluate((q) => { const g = window.game; g.setSettings({ ...g.settings, quality: q, shadows: true, ultraEffects: q === 'ultra' }); }, q);
  await runInPage(page, ({ id }) => {
    window.__pageJob.start(id);
    window.game.view.ready.then(() => window.__pageJob.ok(id, true), (error) => window.__pageJob.fail(id, error));
  }, undefined, 180_000 * T);
  await waitForSim(page, 1, 60_000 * T);
};
const save = (name, s) => { writeFileSync(`${out}/${name}.jpg`, Buffer.from(s.png.split(',')[1], 'base64')); log(`${name}: ${s.calls} volání, ${Math.round(s.triangles / 1000)} tis. trojúhelníků`); };

const pick = `async (female) => { const { generatePerson } = await import('/src/people/generator.ts'), { ARCHETYPES, BODIES } = await import('/src/people/archetypes.ts');
  for (let s = 1; ; s++) { const p = generatePerson(s, { temp: 24, month: 6 }), a = ARCHETYPES[p.arch], b = BODIES[a.body]; if (b.kind === 'adult' && b.female === female && a.cut === 0) return p; } }`;
if (want('chuze') || want('sed')) { await quality('ultra'); log('Ultra běží'); }
if (want('chuze')) for (const female of [false, true]) {
  const name = female ? 'chodkyne' : 'chodec';
  const ready = await page.evaluate(async ({ x, z, female, pick }) => {
    const g = window.game, m = window.m, person = await eval(pick)(female), y = g.collision.groundAt(x + 6, z).y;
    g.player.avatar.root.visible = false;
    const w = window.w = { id: g.people.add(person, x + 6, y, z - 5, 0, 1), z: z - 5, speed: 1.4, phase: 0 }, { advancePhase } = await import('/src/people/rig.ts'), { strideOf } = await import('/src/people/archetypes.ts'), stride = strideOf(person.arch, person.scale);
    window.walk = (dt) => { w.z += w.speed * dt; w.phase = advancePhase(w.phase, w.speed * dt, person.height, stride); g.people.setGait(w.id, w.phase, 1); g.people.setTransform(w.id, x + 6, y, w.z, 0); };
    m.look([x + 9.4, y + 1.6, z + 0.7], [x + 6, y + 0.85, z + 0.7]); m.hold();
    // stojí, dokud není podrobný, potom se rozejde
    for (let i = 0; i < 200 && !g.people.crowd?.covers(w.id); i++) { m.step(2); await new Promise((r) => setTimeout(r, 50)); }
    g.people.setState(w.id, (await import('/src/people/rig.ts')).STATE.WALK, 0.3);
    while (w.z < z - 0.1) m.step(1, window.walk);
    return g.people.crowd?.covers(w.id) ?? false;
  }, { x, z, female, pick });
  check(ready, `${name}: podrobná postava před kamerou`);
  let slip = 0, worst = 0, way = 0;
  for (let i = 0; i < 6; i++) {
    save(`ultra-${name}-${i + 1}`, await page.evaluate(() => window.m.shot()));
    const r = await page.evaluate(() => {
      const { step, BONE } = window.m, g = window.game, p = g.people.crowd.people.get(window.w.id), d = p.dims, f = p.figure, V = g.camera.position.constructor;
      const points = () => { f.bones[0].updateWorldMatrix(true, true); return [BONE.L_FOOT, BONE.R_FOOT].flatMap((b) => [d.ballZ, d.heelZ].map((q) => f.bones[b].localToWorld(new V(0, -d.ankleY, q)))); };
      let slip = 0, worst = 0, from = window.w.z, last = points();
      for (let k = 0; k < 12; k++) {
        step(1, window.walk);
        const now = points(), low = now.map((_, j) => Math.max(now[j].y, last[j].y)).reduce((b, y, j, a) => (y < a[b] ? j : b), 0), s = Math.hypot(now[low].x - last[low].x, now[low].z - last[low].z);
        slip += s; worst = Math.max(worst, s * 60); last = now;
      }
      return { slip, worst, way: window.w.z - from };
    });
    slip += r.slip; worst = Math.max(worst, r.worst); way += r.way;
  }
  log(`${name}: opěrné chodidlo se za ${way.toFixed(2)} m chůze posunulo celkem o ${(slip * 100).toFixed(1)} cm, nejrychleji ${worst.toFixed(2)} m/s`);
  check(slip < way * 0.12, `${name}: nohy po zemi nekloužou`);
  await page.evaluate(() => { window.game.people.remove(window.w.id); window.m.run(); });
}
if (want('sed')) {
  const [bx, bz] = [x, z]; // lavičky u stromů na Staroměstském náměstí
  for (const habit of ['bag', 'book']) {
    const r = await page.evaluate(async ({ bx, bz, habit }) => {
      const g = window.game, m = window.m;
      m.free(); m.run(); g.player.spawn(bx, bz, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); g.player.avatar.root.visible = false;
      for (let i = 0; i < 300 && g.world.missingAround(bx, bz).missing; i++) await new Promise((r) => setTimeout(r, 200));
      for (let i = 0; i < 40 && !g.seated.count; i++) await g.waitSim(0.5);
      const S = g.people.slots, SIT = (await import('/src/people/rig.ts')).STATE.SIT, { ARCHETYPES, BODIES } = await import('/src/people/archetypes.ts');
      const list = Array.from({ length: S.n }, (_, i) => S.ids[i]).filter((i) => S.state[i] === SIT && !S.riders.has(i) && !S.link[i] && BODIES[ARCHETYPES[S.arch[i]].body].kind === 'adult' && i !== window.sat).sort((a, b) => Math.hypot(S.x[a] - bx, S.z[a] - bz) - Math.hypot(S.x[b] - bx, S.z[b] - bz));
      const id = list[0];
      if (id === undefined) return { found: 0 };
      window.sat = id; g.people.setHabit(id, habit);
      const h = S.heading[id], k = h + 0.75, at = [S.x[id], S.y[id] + 0.95, S.z[id]];
      g.player.spawn(at[0] + Math.sin(k) * 2.2, at[2] + Math.cos(k) * 2.2, k + Math.PI);
      m.look([at[0] + Math.sin(k) * 2.1, at[1] + 0.35, at[2] + Math.cos(k) * 2.1], at, 45);
      for (let i = 0; i < 200 && !g.people.crowd?.covers(id); i++) await new Promise((r) => setTimeout(r, 60));
      await g.waitSim(1); m.hold();
      return { found: list.length, covered: g.people.crowd.covers(id), habit: g.people.crowd.people.get(id)?.rider?.habit, ...m.shot() };
    }, { bx, bz, habit });
    check(r.covered && r.habit === habit, `sedící: ${habit} (${r.found} sedících v okolí)`);
    if (r.png) save(`ultra-sed-${habit}`, r);
  }
  await page.evaluate(() => { window.m.free(); window.m.run(); });
}
if (want('hrac') || want('zdola')) {
  await quality('medium');
  await page.evaluate(({ x, z }) => { const g = window.game; g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); g.player.avatar.root.visible = true; }, { x, z });
  await waitForSim(page, 1, 30_000);
  await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing, { x, z }, { timeout: 180_000 * T });
}
const wear = (cut, body) => page.evaluate(({ cut, body }) => { const p = window.game.player; p.setLook({ ...p.look, body, cut }); return p.look.cut; }, { cut, body });
if (want('hrac')) {
  await wear('casual', 'man');
  await page.evaluate(async () => {
    const g = window.game; g.input.setVirtual('KeyW', 1); await g.waitSim(1.2); window.m.hold();
    window.m.aside = (d, up, to) => { const r = g.player.avatar.root, V = g.camera.position.constructor; r.updateWorldMatrix(true, false); const p = r.getWorldPosition(new V()), f = r.getWorldDirection(new V()), k = Math.atan2(f.x, f.z) + Math.PI / 2; window.m.look([p.x + Math.sin(k) * d, p.y + up, p.z + Math.cos(k) * d], [p.x, p.y + to, p.z]); };
  });
  for (let i = 1; i <= 2; i++) save(`stredni-chuze-${i}`, await page.evaluate((n) => { window.m.step(n); window.m.aside(3.2, 1.5, 0.9); window.m.step(1); return window.m.shot(); }, i === 1 ? 1 : 12));
  await page.evaluate(() => window.game.input.setVirtual('KeyW', 0));
}
if (want('zdola')) for (const [cut, body, state] of [['coat', 'man', 'canopy'], ['coat', 'man', 'bungee']]) {
  const worn = await wear(cut, body);
  const s = await page.evaluate((state) => {
    const g = window.game, m = window.m, a = g.player.avatar, r = a.root; m.hold(); a.root.visible = true;
    // póza závěsu 6 m nad zemí bez výstroje, kamera 40° pod postavou
    for (let i = 0; i < 40; i++) a.animate(1 / 30, 0, state);
    r.position.y += 6; const p = r.position; m.look([p.x + 1.6, p.y - 1.1, p.z + 1.6], [p.x, p.y + 0.75, p.z], 45); g.rig.update();
    return m.shot();
  }, state);
  check(worn === cut, `hráč má na sobě ${cut}`);
  save(`stredni-${cut}-${state}-zdola`, s);
}
if (want('hrac')) {
  await wear('casual', 'man');
  await page.evaluate(({ x, z }) => { const g = window.game; window.m.free(); window.m.run(); g.player.spawn(x, z, 0); }, { x, z });
  await waitForSim(page, 0.5, 30_000);
  const bike = await page.evaluate(async () => {
    const g = window.game; g.input.setVirtual('KeyW', 0); window.m.free(); window.m.run(); await g.waitSim(0.5);
    const p = g.player.pos, v = g.vehicles.vehicles.filter((q) => q.kind === 'ebike').sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0];
    v.pos.set(p.x, p.y, p.z); g.vehicles.enter(v); g.input.setVirtual('KeyW', 1); await g.waitSim(1.5); window.m.hold();
    return g.player.mode;
  });
  check(bike === 'vehicle', `hráč jede na kole (${bike})`);
  for (let i = 1; i <= 2; i++) save(`stredni-kolo-${i}`, await page.evaluate((n) => { window.m.step(n); window.m.aside(3, 1.4, 0.9); window.m.step(1); return window.m.shot(); }, i === 1 ? 1 : 16));
}
check(errors.length === 0, `bez chyb (${errors.join(' | ')})`);
await browser.close();
process.exit(failed ? 1 : 0);
