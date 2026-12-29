// Hradní stráž u brány zblízka: tatáž zastavená scéna ve vysoké úrovni a v Ultra pro každý stejnokroj, ve dne a v noci (stráž stojí do 18 h, v létě tedy jen za světla).
// Hlídá, že mimo Ultra se nic nestáhne a po návratu jsou počty stejné. --only-high vyfotí jen vysokou úroveň a běží i na
// starší verzi hry (srovnání před a po); JSON s počty a otiskem obrazu uloží do složky snímků.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/people-ultra-guard.mjs [--shots=složka] [--only=leto-den,…] [--only-high]
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/people-ultra-guard', only = arg('only')?.split(','), onlyHigh = process.argv.includes('--only-high');
mkdirSync(out, { recursive: true });
const POST = { off: [-2.6, 0.7], look: [0, 0], h: 1.5, aim: 0.98, fov: 44 }, MARCH = { off: [2.6, 4.2], look: [6.2, 0.6], h: 1.55, aim: 1.1, fov: 42 };
const SHOTS = {
  'leto-den': { date: [2026, 7, 12], time: 13.25 * 3600, uniform: 'light', cam: POST },
  'leto-poledne': { date: [2026, 7, 12], time: 12 * 3600 + 7, uniform: 'light', cam: MARCH },
  'podzim-den': { date: [2026, 10, 12], time: 13.25 * 3600, uniform: 'dark', cam: POST },
  'podzim-noc': { date: [2026, 11, 12], time: 17.95 * 3600, uniform: 'dark', cam: POST },
  'zima-den': { date: [2026, 1, 14], time: 12.75 * 3600, uniform: 'coat', cam: POST },
  'zima-noc': { date: [2026, 1, 14], time: 17.95 * 3600, uniform: 'coat', cam: POST },
};
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], fetched = [], report = {};
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /Ultra se nenačet/.test(m.text())) errors.push(m.text().slice(0, 800)); });
page.on('request', (r) => { if (/people-ultra\/|UltraCrowd|UltraFigure|ultraGuard/.test(r.url())) fetched.push(r.url()); });
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'high');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await page.addStyleTag({ content: '#hud, #minimap, #hud-prompt, #hud-notify, #first-start { visibility: hidden !important; }' });
// severní strážný (guardPlace v src/activities/castleGuard.ts) stojí 3 m před tímto bodem v ose z
const [x, z] = [-1649.91, -243.37];
const frame = async (file) => {
  const r = await page.evaluate(() => {
    const g = window.game;
    g.view.render(g.scene, g.camera);
    return { png: g.renderer.domElement.toDataURL('image/png'), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, shadow: { ...g.shadowRender }, crowd: g.people.crowd?.size ?? 0 };
  });
  const png = Buffer.from(r.png.split(',')[1], 'base64');
  if (file) writeFileSync(`${out}/${file}.png`, png);
  return { ...r, png: createHash('sha256').update(png).digest('hex').slice(0, 16) };
};
const quality = (q) => page.evaluate(async (q) => { const g = window.game; g.setSettings({ ...g.settings, quality: q, ultraEffects: q === 'ultra' }); await g.view.ready; g.people.update(1e-4, g.camera); }, q);
for (const [name, s] of Object.entries(SHOTS)) {
  if (only && !only.includes(name)) continue;
  await page.evaluate(async ({ s, x, z }) => {
    const g = window.game;
    g.renderer.setAnimationLoop((t) => g.frame(t));
    g.time.setDate(...s.date); g.time.seconds = s.time; g.time.paused = true; g.city.weather.force('clear', 999, true);
    g.player.spawn(x - 7, z + 5, 0); g.rig.snap();
  }, { s, x, z });
  await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing && !window.game.world.lodPending, { x, z }, { timeout: 180_000 * T });
  await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
  const ids = await page.evaluate(({ s, x, z }) => {
    const g = window.game, y = g.collision.groundAt(x, z).y, c = s.cam, side = c.off[1] < 1 ? -3 : 0;
    g.renderer.setAnimationLoop(null); g.player.avatar.root.visible = false;
    // stanoviště je 3 m od osy brány; kamera stojí šikmo před ním
    g.camera.position.set(x + c.off[0], y + c.h, z + side + c.off[1]); g.camera.lookAt(x + c.look[0], y + c.aim, z + side + c.look[1]);
    g.camera.fov = c.fov; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld(true);
    g.people.update(1e-4, g.camera);
    return g.castleGuard.ids.length;
  }, { s, x, z });
  check(ids >= 2, `${name}: stráž u brány (${ids})`);
  if (!onlyHigh) await quality('high');
  await frame();
  const high = await frame(`${name}-dnes`);
  report[name] = { high };
  if (onlyHigh) { console.log(name, JSON.stringify(high)); continue; }
  if (Object.keys(report).length === 1) check(fetched.length === 0, 'mimo Ultra se nestáhl kód ani data podrobných postav');
  await quality('ultra');
  const worn = await page.evaluate(async () => {
    const g = window.game;
    let calm = 0;
    for (let i = 0; i < 1500 && calm < 12; i++) {
      const c = g.people.crowd, before = c?.size ?? -1;
      g.people.update(1e-4, g.camera);
      for (const p of c?.people.values() ?? []) if (p.figure) p.fade = 1;
      calm = c && c.building === 0 && c.size === before ? calm + 1 : 0;
      await new Promise((r) => setTimeout(r, 30));
    }
    g.people.update(1 / 60, g.camera);
    return g.castleGuard.ids.map((id) => g.people.crowd.people.get(id)?.figure?.gear.castle).filter(Boolean);
  });
  const ultra = await frame(`${name}-ultra`);
  await quality('high');
  await frame();
  const again = await frame();
  Object.assign(report[name], { ultra, guards: worn.length });
  console.log(name, JSON.stringify({ vysoka: [high.calls, high.tris, high.shadow], ultra: [ultra.calls, ultra.tris, ultra.shadow], podrobnych: ultra.crowd, strazi: worn.length }));
  check(worn.length > 0 && worn.every((u) => u === s.uniform), `${name}: stejnokroj ${s.uniform} (${worn.join(', ')})`);
  check(again.calls === high.calls && again.tris === high.tris && again.crowd === 0, `${name}: po návratu stejné počty (${again.calls}/${again.tris})`);
}
writeFileSync(`${out}/pocty.json`, JSON.stringify(report, null, 1));
check(errors.length === 0, `bez chyb (${errors.join(' | ')})`);
await browser.close();
process.exit(failed ? 1 : 0);
