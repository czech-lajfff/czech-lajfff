// Nezávislá vizuální kontrola 20 nejznámějších míst Prahy (střední i Ultra, ve dne, výška očí, stejné roční období).
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/gemini-vzhled.mjs [výstup] [--quality=medium|ultra] [--only=01-...,02-...]
// Bez GPU: PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/gemini-vzhled.mjs ...
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, launchBrowser, soft } from '../lib/browser.mjs';
import { checkQuality } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const quality = arg('quality', 'medium');
const out = pos[0] ?? `test-results/gemini-vzhled/${quality}`;
const only = arg('only', '') ? arg('only', '').split(',').map((s) => s.trim()).filter(Boolean) : null;

// 20 míst z prvních 40 v TOP-100, seřazených podle polohy v Praze pro rychlé sdílení načtených dlaždic a modelů.
// Každé místo má přesnou kameru (eye, target, fov) a roční období shodné s referenční fotografií z Wikimedia Commons.
const VIEWS = [
  // Okruh A: Karlův most, Kampa, Národní divadlo, Rudolfinum, Letná
  { id: '01-karluv-most', deck: true, eye: [-694, 1.7, 117], target: [-860, 4, 84], fov: 56, date: '2026-06-15', hour: 9.5 },
  { id: '09-kampa', eye: [-916, 1.7, 88], target: [-903, 5, 175], fov: 58, date: '2026-08-18', hour: 11 },
  { id: '05-narodni-divadlo', abs: true, eye: [-700, 4.5, 625], target: [-565, 20, 705], fov: 46, date: '2026-04-30', hour: 16.5 },
  { id: '11-rudolfinum', eye: [-425, 1.7, -172], target: [-428, 12, -228], fov: 56, date: '2026-10-04', hour: 12 },
  { id: '18-letenske-sady', abs: true, eye: [-627, 68, -668.3], target: [-685, 8, 60], fov: 38, date: '2026-10-27', hour: 13.5 },
  // Okruh B: Malá Strana, Pražský hrad, Katedrála, Strahov, Petřín
  { id: '13-mikulas-mala-strana', eye: [-1342, 1.7, -26.5], target: [-1288, 22, -38], fov: 72, date: '2026-08-22', hour: 15.5 },
  { id: '03-prazsky-hrad', eye: [-1664, 1.7, -237], target: [-1614, 7.5, -266], fov: 62, date: '2026-07-20', hour: 13 },
  { id: '10-katedrala-sv-vita', eye: [-1558.5, 1.7, -347.1], target: [-1538, 25, -355], fov: 76, date: '2026-11-15', hour: 11.5 },
  { id: '20-strahovsky-klaster', eye: [-2362, 1.7, 120.5], target: [-2320.6, 13, 118.2], fov: 66, date: '2026-10-09', hour: 14 },
  { id: '08-petrinska-rozhledna', eye: [-1874, 1.7, 474], target: [-1876.4, 28, 441.6], fov: 68, date: '2026-08-17', hour: 14 },
  { id: '07-petrin', eye: [-1293.8, 1.7, 528.3], target: [-1520, 26, 380], fov: 58, date: '2026-06-24', hour: 15.5 },
  // Okruh C: Staré Město
  { id: '02-staromestske-namesti', eye: [-43, 1.7, -8], target: [28, 13, -26], fov: 58, date: '2026-09-08', hour: 14 },
  { id: '17-stavovske-divadlo', eye: [206, 1.7, 126], target: [192, 10, 152], fov: 62, date: '2026-06-06', hour: 11 },
  { id: '16-prasna-brana', eye: [410, 1.7, 30], target: [462, 24, 28.3], fov: 62, date: '2026-06-28', hour: 15 },
  { id: '15-obecni-dum', eye: [525, 1.7, 5], target: [496, 15.5, -11.5], fov: 64, date: '2026-04-28', hour: 13 },
  // Okruh D: Nové Město, Hlavní nádraží, Vyšehrad
  { id: '14-hlavni-nadrazi', abs: true, eye: [942, 30.5, 453], target: [992, 43, 476], fov: 62, date: '2026-09-19', hour: 15.5 },
  { id: '12-narodni-muzeum', eye: [625, 1.7, 868], target: [668, 18, 928], fov: 58, date: '2026-05-19', hour: 14 },
  { id: '04-vaclavske-namesti', eye: [622, 1.7, 882], target: [500, 11, 735], fov: 52, date: '2026-06-23', hour: 14 },
  { id: '19-karlovo-namesti', eye: [-115, 1.7, 1315], target: [-36, 16, 1335], fov: 60, date: '2026-06-19', hour: 13 },
  { id: '06-vysehrad', abs: true, eye: [-615, 4.0, 2575], target: [-260, 32, 2566], fov: 44, date: '2026-10-25', hour: 14.5 },
];

mkdirSync(out, { recursive: true });
const T = soft ? 4 : 1;
const full = { width: Number(process.env.DAILY_WIDTH ?? 1280), height: Number(process.env.DAILY_HEIGHT ?? 720) };
const small = { width: 320, height: 180 };

const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: small, locale: 'cs-CZ' });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

// Začínáme v červnu (bez vánočního trhu) a u Karlova mostu, aby se podrobné sochy mostu vyměnily už před startem.
await page.addInitScript((start) => {
  const Real = Date, off = start - Real.now();
  window.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); }
    static now() { return Real.now() + off; }
  };
  localStorage.setItem('prague-life-save', JSON.stringify({ v: 5, pos: [-701.6, 116.4], heading: 0, money: 500 }));
}, Date.parse('2026-06-15T12:00:00'));

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page, { buttonTimeout: 60000 * T });
await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
await checkQuality(page, quality);

await page.evaluate(() => {
  const g = window.game;
  g.hud.notify = () => {};
  g.city.realWeather = false;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
});

if (quality === 'ultra') {
  await page.evaluate(async () => {
    const { ultraMode } = await import('/src/render/ultraMode.ts');
    await ultraMode.settled();
  });
  const missing = await waitForUltra(page, { timeoutMs: 240000 });
  if (missing.length) console.log(`! Ultra doplňky neúplné: ${missing.join(', ')}`);
}

const selected = only ? VIEWS.filter((v) => only.some((o) => v.id.startsWith(o))) : VIEWS;
const sheet = [];
const metrics = [];
const save = (complete = false) => {
  writeFileSync(join(out, 'mereni.json'), JSON.stringify(metrics, null, 2) + '\n');
  writeFileSync(join(out, 'chyby.json'), JSON.stringify({ quality, errors: errs, shots: metrics.length, complete }, null, 2) + '\n');
};

for (const v of selected) {
  const t0 = Date.now();
  await page.setViewportSize(small);
  const ymd = v.date.split('-').map(Number);

  await page.evaluate(([v, ymd]) => {
    const g = window.game, w = g.city.weather;
    g.time.setDate(...ymd);
    g.time.seconds = v.hour * 3600;
    g.time.paused = true;
    w.force('clear', 999, true);
    w.snowCover = 0;
    w.wet = 0;
    const deck = v.deck ? g.bridges.deckAt(v.eye[0], v.eye[2]) ?? 0 : 0;
    const level = (x, z) => (v.abs ? 0 : v.deck ? g.bridges.deckAt(x, z) ?? deck : g.collision.terrain.heightAt(x, z));
    const place = ([x, h, z]) => [x, level(x, z) + h, z];
    const eye = place(v.eye), target = place(v.target);
    g.player.fallEmergencyProtected = true;
    g.player.pos.set(eye[0], eye[1] - 1.7, eye[2]);
    g.player.avatar.root.visible = false;
    window.defaultFov ??= g.settings.fov;
    g.camera.fov = g.settings.fov = v.fov ?? window.defaultFov;
    g.camera.updateProjectionMatrix();
    g.rig.update = () => {
      g.camera.position.set(...eye);
      g.camera.lookAt(...target);
    };
  }, [v, ymd]);

  await checkQuality(page, quality);

  // Čekání na dlaždice, LOD, terén a zmizení hlášky „Okolí se načítá…“
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    const status = document.getElementById('stream-status');
    const statusHidden = !status || status.hidden || !status.textContent?.trim();
    return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading && statusHidden;
  }, null, { timeout: 300000 * T }).catch(() => console.log(`! ${v.id}: načítání okolí nedoběhlo do limitu`));

  // Krátká simulace, aby se aktualizovalo roční období, stíny a detailní textura země
  await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000) * T);

  await page.waitForFunction(() => {
    const g = window.game, d = g.detail, r = g.detailRect(), p = g.player.pos;
    return g.camera.position.y > 220 || !g.airport.inCity(p.x, p.z)
      || (!d.busy && !d.dirty && !g.terrain.uploading && r && p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ);
  }, null, { timeout: 60000 * T }).catch(() => console.log(`! ${v.id}: detailní textura země se nedokreslila`));

  await page.waitForFunction(() => window.game.world.gardens !== 'wanted' && !window.game.terrain.patching, null, { timeout: 120000 * T })
    .catch(() => console.log(`! ${v.id}: zahrady v přehledu se nedokreslily`));

  // V Ultra počkat na všechny podrobné památky v okolí
  if (quality === 'ultra') {
    for (let t = 0; ; t += 10) {
      const left = await page.evaluate(() => {
        const f = window.game.ultraLandmarks;
        return f?.pending === true ? `${Object.keys(f.stats).length} hotovo, čeká: ${f.waiting.join(' ')}` : '';
      });
      if (!left) break;
      if (t >= 600) {
        console.log(`! ${v.id}: podrobné památky nedoběhly: ${left}`);
        break;
      }
      if (t > 0 && t % 30 === 0) console.log(`  ${v.id}: ${left}`);
      await page.waitForTimeout(10000);
    }
  }

  // Znovu ověřit, že „Okolí se načítá…“ opravdu není vidět
  await page.waitForFunction(() => {
    const status = document.getElementById('stream-status');
    return !status || status.hidden || !status.textContent?.trim();
  }, null, { timeout: 60000 }).catch(() => console.log(`! ${v.id}: hláška Okolí se načítá zůstala`));

  const inside = await page.evaluate((v) => {
    const c = window.game.collision;
    return !v.deck && !v.abs && v.eye[1] < 4 && c.inside(v.eye[0], v.eye[2], c.terrain.heightAt(v.eye[0], v.eye[2]) + 0.2);
  }, v);
  if (inside) console.log(`⚠ ${v.id}: kamera stojí uvnitř domu!`);

  await page.setViewportSize(full);
  await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000) * T);

  const file = `${v.id}.jpg`;
  const img = await page.screenshot({ path: join(out, file), type: 'jpeg', quality: 92, timeout: 900000 });
  const info = await page.evaluate(() => {
    const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.info.autoReset = true;
    r.render(g.scene, g.camera);
    const o = { tris: r.info.render.triangles, calls: r.info.render.calls, cam: g.camera.position.toArray().map((n) => +n.toFixed(1)) };
    r.shadowMap.autoUpdate = auto;
    return o;
  });

  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  metrics.push({ id: v.id, quality, date: v.date, hour: v.hour, calls: info.calls, triangles: info.tris, cam: info.cam, inside, sec: +sec, file });
  sheet.push({ id: v.id, img: img.toString('base64') });
  console.log(`${v.id} (${quality}): ${(info.tris / 1000).toFixed(0)}k troj., ${info.calls} draw callů, ${sec}s, cam=[${info.cam}], chyb=${errs.length}`);
  save();
}

await page.close();
sheet.sort((a, b) => a.id.localeCompare(b.id));
const view = await b.newPage({ viewport: { width: 1680, height: 900 } });
await view.setContent(
  `<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;font:13px sans-serif;color:#fff}div{position:relative}img{width:100%;display:block}b{position:absolute;left:6px;top:4px;text-shadow:0 0 4px #000}</style>`
  + sheet.map((s) => `<div><img src="data:image/jpeg;base64,${s.img}"><b>${s.id} (${quality})</b></div>`).join(''),
);
await view.screenshot({ path: join(out, 'prehled.jpg'), type: 'jpeg', quality: 85, fullPage: true });
save(true);
console.log(errs.length ? `✗ chyby (${errs.length}):\n  ${errs.slice(0, 5).join('\n  ')}` : '✓ bez chyb v konzoli');
await b.close();
if (errs.length) process.exitCode = 1;
