// Bruslaři zblízka v pohybu: řada snímků po 0,2 s z kamery, která jede před vybraným bruslařem, k tomu dvojice za ruce,
// začátečník u mantinelu a celkový pohled na led. Večer 10. 12. 2026, −3 °C. Čas na ledě posouvá skript, rozestup je proto přesný.
// node tests/dev/rink-motion.mjs [složka] [--quality=ultra] [--rink=0] [--frames=10] [--wide-only]
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { arg, pos } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/brusleni-pohyb', quality = arg('quality', 'ultra'), site = +arg('rink', 0), frames = +arg('frames', 10);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, a) => page.evaluate(fn, a);
await fixClock(page, [2026, 12, 10]);
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
await page.goto(url.href);
await checkRenderer(page);
await startGame(page, { buttonTimeout: 240_000 * T });
await ev(async (site) => {
  const g = window.game, r = g.attractions.rinks[site], logic = await import('/src/attractions/rinkCrowd.ts');
  g.hud.notify = () => {}; g.time.paused = true; g.time.setDate(2026, 12, 10); g.time.seconds = 17.5 * 3600;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  Object.defineProperty(g.city.weather, 'temp', { configurable: true, get: () => -3, set: () => {} });
  g.city.weather.force('clear', 999, true);
  const stand = r.world(-r.w - 3.2, 0);
  g.player.spawn(stand.x, stand.z); g.rig.target.copy(g.player.pos); g.rig.snap(); g.player.avatar.root.visible = false;
  const people = r.updatePeople.bind(r);
  window.step = 0;
  r.updatePeople = (dt, near) => { people(window.step, near); window.step = 0; };
  // kamera: `at` = pořadí bruslaře, před kterým jede, a posun vpřed, doleva a výš; bez něj pevné místo na ledě
  window.shot = { wide: true };
  g.rig.update = () => {
    const s = window.shot, y = r.height;
    if (s.wide || !r.skaters[s.at]) { const a = r.world(-r.w + 0.7, r.l * 0.55), b = r.world(r.w * 0.35, -r.l * 0.2); g.camera.position.set(a.x, y + 1.65, a.z); g.camera.lookAt(b.x, y + 0.75, b.z); return; }
    const k = r.skaters[s.at], lane = r.lanes[k.lane], q = k.at * logic.laneLength(r.w, r.l, lane.r) + lane.speed * r.clock;
    const place = (ahead, left) => { const p = logic.lanePoint(r.w, r.l, lane.r, q); return r.world(p.u + Math.sin(p.heading) * ahead + Math.cos(p.heading) * left, p.v + Math.cos(p.heading) * ahead - Math.sin(p.heading) * left); };
    const eye = place(s.ahead, s.left), to = place(0.1, k.inner + (s.aim ?? 0));
    g.camera.position.set(eye.x, y + s.up, eye.z); g.camera.lookAt(to.x, y + 0.82, to.z);
  };
}, site);
await page.waitForFunction((site) => { const g = window.game, r = g.attractions.rinks[site]; return r.built && r.skaterN >= 18 && g.world.missingAround(r.center.x, r.center.z).missing === 0; }, site, { timeout: 240_000 * T });
await page.waitForFunction(() => { const l = window.game.city.lamps, before = l.pending; l.pump(5000); return !l.pending || (l.pending === before && !l.queue.size); }, null, { timeout: 600_000 });
/** posune led o `dt` a počká, až se nový stav vykreslí; podrobné postavy se před první fotkou doplní */
const go = async (dt, settle = false) => ev(async ([dt, settle]) => {
  const g = window.game, frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  window.step = dt;
  await frame(); await frame();
  if (settle) { await g.people.settle(g.camera, 60000); for (let i = 0; i < 4; i++) await frame(); }
}, [dt, settle]);
const snap = async (name) => { const q = await ev(() => window.game.settings.quality); if (q !== quality) throw new Error(`kvalita ${q} místo ${quality}`); await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 93, timeout: 900_000 }); console.log(name, q, `chyb ${errors.length}`, new Date().toISOString().slice(11, 19)); };

await go(1.5); await go(0, true);
await snap(`${quality}-celek`);
if (!process.argv.includes('--wide-only')) {
  const pick = await ev((site) => { const s = window.game.attractions.rinks[site].skaters; return {
    adult: s.findIndex((k) => k.kind === 'adult' && k.lane === 2 && !k.pair), pair: s.findIndex((k) => k.pair) - 1, novice: s.findIndex((k) => k.lane === 0 && !k.frame) }; }, site);
  await ev((at) => { window.shot = { at, ahead: 3.3, left: 1.9, up: 1.25 }; }, pick.adult);
  await go(0, true);
  for (let i = 0; i < frames; i++) { if (i) await go(0.2); await snap(`${quality}-pohyb-${String(i).padStart(2, '0')}`); }
  await ev((at) => { window.shot = { at, ahead: 3.4, left: 0.9, up: 1.35, aim: 0.3 }; }, pick.pair);
  await go(0.2, true); await snap(`${quality}-dvojice`);
  // dvojice v oblouku: posune čas, dokud se nenakloní nejvíc
  await ev(({ site, at }) => {
    const r = window.game.attractions.rinks[site], k = r.skaters[at], lane = r.lanes[k.lane];
    return import('/src/attractions/rinkCrowd.ts').then((logic) => {
      let best = 0, top = 0;
      for (let dt = 0.5; dt < 60; dt += 0.05) { const b = logic.laneBank(r.w, r.l, lane.r, k.at * logic.laneLength(r.w, r.l, lane.r) + lane.speed * (r.clock + dt), lane.speed); if (b > top + 1e-4) { top = b; best = dt; } }
      window.arc = best;
    });
  }, { site, at: pick.pair });
  await go(await ev(() => window.arc), true); await snap(`${quality}-dvojice-oblouk`);
  await ev((at) => { window.shot = { at, ahead: 2.6, left: 2.2, up: 1.35 }; }, pick.novice);
  await go(0.2, true); await snap(`${quality}-zacatecnik`);
}
console.log(errors.length ? '✗ chyby:\n  ' + errors.slice(0, 5).join('\n  ') : '✓ bez chyb v konzoli');
await browser.close();
if (errors.length) process.exit(1);
