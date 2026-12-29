// Chodci zblízka na skutečné ulici: tatáž zastavená scéna ve vysoké úrovni a v Ultra (den, noc, zima, léto), počty
// draw callů a trojúhelníků obou podob a kontrola, že mimo Ultra se nic nestáhlo a po návratu je snímek totožný.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/people-ultra-street.mjs [--shots=složka] [--only=leto-den,…]
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/people-ultra-street', only = arg('only')?.split(',');
mkdirSync(out, { recursive: true });
const SHOTS = {
  'leto-den': { at: [50.08735, 14.4205], date: [2026, 7, 10], hour: 13, weather: 'clear' },
  'leto-ulice': { at: [50.08555, 14.4253], date: [2026, 7, 10], hour: 17, weather: 'clear' },
  'zima-den': { at: [50.08555, 14.4253], date: [2026, 1, 14], hour: 12, weather: 'clear' },
  'zima-noc': { at: [50.08555, 14.4253], date: [2026, 1, 14], hour: 19, weather: 'clear' },
  'dest': { at: [50.08555, 14.4253], date: [2026, 10, 14], hour: 13, weather: 'rain' },
};
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], fetched = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /Ultra se nenačet/.test(m.text())) errors.push(m.text().slice(0, 800)); });
page.on('request', (r) => { if (/people-ultra\/|UltraCrowd|UltraFigure/.test(r.url())) fetched.push(r.url()); });
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'high');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await page.addStyleTag({ content: '#hud, #minimap, #hud-prompt, #hud-notify, #first-start { visibility: hidden !important; }' });
/** snímek zastavené scény; plátno se přečte hned po vykreslení */
const frame = async (file) => {
  const r = await page.evaluate(() => {
    const g = window.game;
    g.view.render(g.scene, g.camera);
    return { png: g.renderer.domElement.toDataURL('image/png'), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, shadow: { ...g.shadowRender }, crowd: g.people.crowd?.size ?? 0 };
  });
  if (file) (await import('node:fs')).writeFileSync(`${out}/${file}.png`, Buffer.from(r.png.split(',')[1], 'base64'));
  return r;
};
for (const [name, s] of Object.entries(SHOTS)) {
  if (only && !only.includes(name)) continue;
  const [x, z] = toLocal(...s.at), before = fetched.length;
  await page.evaluate(async ({ s, x, z }) => {
    const g = window.game;
    g.renderer.setAnimationLoop((t) => g.frame(t)); g.player.avatar.root.visible = true;
    g.time.setDate(...s.date); g.time.seconds = s.hour * 3600; g.city.weather.force(s.weather, 48, true);
    // jinde a zpět: lidé v ulici vzniknou znovu a oblečou se podle nového počasí
    g.player.spawn(x + 1500, z + 900, 0); g.rig.snap(); await g.waitSim(2);
    g.player.spawn(x, z, 0); g.rig.snap();
  }, { s, x, z });
  await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing && !window.game.world.lodPending, { x, z }, { timeout: 180_000 * T });
  await waitForSim(page, 12, Math.max(30_000, (12) * 6000));
  const near = await page.evaluate(() => {
    const g = window.game, S = g.people.slots, list = [];
    g.renderer.setAnimationLoop(null);
    for (let i = 0; i < S.n; i++) { const id = S.ids[i]; if (Math.hypot(S.x[id] - g.player.pos.x, S.z[id] - g.player.pos.z) < 60) list.push([S.x[id], S.y[id], S.z[id], S.heading[id]]); }
    // kamera před nejhustší skupinou
    let best = null;
    for (const p of list) for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, cx = p[0] + Math.sin(a) * 4.2, cz = p[2] + Math.cos(a) * 4.2;
      if (g.collision.resolve(cx, cz, 0.4, p[1]).hit || g.collision.inside(cx, cz, p[1] + 0.5)) continue;
      let n = 0;
      for (const q of list) { const dx = q[0] - cx, dz = q[2] - cz, d = Math.hypot(dx, dz), f = -(dx * Math.sin(a) + dz * Math.cos(a)) / d; if (d < 1.6) n -= 2; else if (d < 13 && f > 0.86) n += (1 + 3 / d) * (0.6 - (dx * Math.sin(q[3]) + dz * Math.cos(q[3])) / d); }
      if (!best || n > best.n) best = { n, p, cx, cz };
    }
    g.camera.position.set(best.cx, best.p[1] + 1.6, best.cz); g.camera.lookAt(best.p[0], best.p[1] + 1.15, best.p[2]);
    g.camera.fov = 42; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld(true);
    g.player.avatar.root.visible = false;
    g.people.update(1e-4, g.camera);
    return { people: list.length, score: best.n };
  });
  const quality = (q) => page.evaluate(async (q) => { const g = window.game; g.setSettings({ ...g.settings, quality: q, ultraEffects: q === 'ultra' }); await g.view.ready; }, q);
  await quality('high'); await page.evaluate(() => window.game.people.update(1e-4, window.game.camera));
  await frame();
  const high = await frame(`${name}-dnes`);
  if (name === Object.keys(SHOTS)[0]) check(before === 0 && fetched.length === 0, 'mimo Ultra se nestáhl kód ani data podrobných chodců');
  await quality('ultra');
  // stejná chvíle: čas stojí, jen se dotáhnou data a doběhne výměna podob
  const cpu = await page.evaluate(async () => {
    const g = window.game;
    let calm = 0;
    for (let i = 0; i < 1500 && calm < 12; i++) {
      const c = g.people.crowd, before = c?.size ?? -1;
      g.people.update(1e-4, g.camera);
      for (const p of c?.people.values() ?? []) if (p.figure) p.fade = 1;
      calm = c && c.building === 0 && c.size === before ? calm + 1 : 0;
      await new Promise((r) => setTimeout(r, 30));
    }
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) g.people.update(1 / 60, g.camera);
    return (performance.now() - t0) / 60;
  });
  const ultra = await frame(`${name}-ultra`);
  await quality('high'); await page.evaluate(() => window.game.people.update(1e-4, window.game.camera));
  const again = await frame();
  console.log(name, JSON.stringify({ ...near, vysoka: [high.calls, high.tris, high.shadow], ultra: [ultra.calls, ultra.tris, ultra.shadow], podrobnych: ultra.crowd, cpuMs: +cpu.toFixed(3) }));
  check(ultra.crowd > 0, `${name}: podrobní chodci v záběru`);
  check(again.calls === high.calls && again.tris === high.tris && again.crowd === 0, `${name}: po návratu stejné počty (${again.calls}/${again.tris})`);
}
check(errors.length === 0, `bez chyb (${errors.join(' | ')})`);
await browser.close();
process.exit(failed ? 1 : 0);
