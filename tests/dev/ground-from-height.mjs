// Dlouhý přesun a rychlý vzlet: podrobný povrch země nesmí zůstat namalovaný z neúplných dlaždic (díra bez ulic,
// parků a hřišť) a za stálého letu ve výšce se nesmí překreslovat pořád dokola (src/core/groundDetail.ts).
// GAME_URL=http://localhost:5173/ node tests/dev/ground-from-height.mjs [adresář] [--quality=medium|ultra] [--measure]
// --measure jen měří a fotí, chyby povrchu neukončí skript (srovnání se starší verzí)
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'test-results/ground-from-height', measure = process.argv.includes('--measure');
const quality = process.argv.find((a) => a.startsWith('--quality='))?.slice(10) ?? 'medium';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true }), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', quality);
  await page.goto(url.href, { timeout: 120000 * T });
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 * T });
  await page.evaluate(() => {
    const g = window.game, log = window.__log = { paints: [], frames: [], tasks: [] };
    g.hud.notify = () => {}; g.time.paused = true; g.time.seconds = 13 * 3600;
    g.player.fallEmergencyProtected = true; g.player.avatar.root.visible = false;
    g.city.weather.force('clear', 999, true);
    document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
    // u každého malování: kolik dlaždic, které textura pokryje, v tu chvíli chybí
    const paint = g.world.paintDetail.bind(g.world);
    g.world.paintDetail = (rect, px) => {
      const x = (rect.minX + rect.maxX) / 2, z = (rect.minZ + rect.maxZ) / 2;
      const entry = { at: performance.now(), height: Math.round(g.camera.position.y), missing: g.world.missingAround(x, z, (rect.maxX - rect.minX) / Math.SQRT2).missing };
      log.paints.push(entry);
      return paint(rect, px).then((r) => { Object.assign(entry, { ms: Math.round(performance.now() - entry.at), empty: !r.tex }); return r; });
    };
    new PerformanceObserver((list) => { for (const e of list.getEntries()) log.tasks.push({ at: e.startTime, ms: e.duration }); }).observe({ entryTypes: ['longtask'] });
    let last = performance.now();
    const tick = (now) => { log.frames.push({ at: now, ms: now - last }); last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const eye = window.__eye = { x: 0, z: 0, up: 2, speed: 0, last: 0 };
    g.rig.update = () => {
      const now = performance.now(), dt = Math.min(0.1, (now - eye.last) / 1000); eye.last = now;
      if (eye.speed) { eye.x += eye.speed * dt; g.player.pos.set(eye.x, g.terrain.heightAt(eye.x, eye.z), eye.z); }
      g.camera.position.set(eye.x, g.terrain.heightAt(eye.x, eye.z) + eye.up, eye.z + eye.up * 0.6);
      g.camera.lookAt(eye.x, g.terrain.heightAt(eye.x, eye.z), eye.z - eye.up * 0.4);
    };
  });
  const summary = (from) => page.evaluate((from) => {
    const l = window.__log, after = (a) => a.filter((e) => e.at >= from), f = after(l.frames).map((e) => e.ms).sort((a, b) => a - b);
    return { paints: after(l.paints), frames: f.length, median: f[f.length >> 1], p95: f[Math.floor(f.length * 0.95)], longest: Math.max(0, ...after(l.tasks).map((e) => e.ms)) };
  }, from);

  /** čeká na stav, ne na čas: okolí načtené a malování i nahrávání 15 s a 20 snímků v klidu */
  const settle = async (name) => {
    const state = await page.evaluate(async (limit) => {
      const g = window.game, eye = window.__eye, from = performance.now();
      const now = () => ({ loaded: g.world.isAreaLoaded(eye.x, eye.z, 788), busy: g.detail.busy, uploading: g.terrain.uploading, dirty: g.detail.dirty, owed: g.detail.owed });
      let calm = from, frames = 0, held = { loading: 0, busy: 0, uploading: 0 }, last = from;
      for (;;) {
        await new Promise(requestAnimationFrame);
        const t = performance.now(), s = now();
        if (!s.loaded) held.loading += t - last;
        if (s.busy) held.busy += t - last;
        if (s.uploading) held.uploading += t - last;
        last = t; frames++;
        if (!s.loaded || s.busy || s.uploading) { calm = t; frames = 0; }
        const done = t - calm > 15000 && frames >= 20;
        if (done || t - from > limit) return { done, seconds: Math.round((t - from) / 1000), held, ...s };
      }
    }, 180000);
    console.log(`${name}: ${JSON.stringify(state)}`);
    assert(state.done, `${name}: malování se do 3 minut neuklidnilo`);
    return state;
  };
  /** přesun hráče; `blocked` drží malování, dokud hráč nevystoupá (stav pomalého stroje s nedokončeným nahráváním) */
  const jumpTo = (x, z, blocked) => page.evaluate(async ({ x, z, blocked, limit }) => {
    const g = window.game, eye = window.__eye, from = performance.now(), frame = () => new Promise(requestAnimationFrame);
    if (blocked) g.detail.busy = true;
    Object.assign(eye, { x, z, up: 2 });
    g.player.spawn(x, z, 0);
    if (blocked) for (let i = 0; i < 4; i++) await frame();
    else while (!window.__log.paints.some((p) => p.at > from)) { if (performance.now() - from > limit) throw new Error(`první malování nezačalo: ${JSON.stringify(g.detail)}, nahrávání ${g.terrain.uploading}`); await frame(); }
    eye.up = 300;
    await frame(); await frame();
    if (blocked) g.detail.busy = false;
    return from;
  }, { x, z, blocked, limit: 180000 });
  const shot = (name) => page.screenshot({ path: `${out}/${name}-${quality}.jpg`, type: 'jpeg', quality: 95, timeout: 600000 });

  // 0. hra začíná ve výšce: nejvýš jedno překreslení
  const aloft = await page.evaluate(() => { const g = window.game; Object.assign(window.__eye, { x: g.player.pos.x, z: g.player.pos.z, up: 300 }); return performance.now(); });
  await settle('začátek ve výšce');
  const begin = await summary(aloft);

  // 1. přesun do Stromovky, první malování u země a vzlet do 300 m dřív, než se načte okolí
  const start = await jumpTo(300, -2000, false);
  await settle('přesun a vzlet');
  const jump = await summary(start);
  await shot('presun');

  // 1b. přesun k Riegrovým sadům a vzlet dřív, než první malování začne
  const early = await jumpTo(1750, 1000, true);
  await settle('vzlet před malováním');
  const climb = await summary(early);
  await shot('vzlet');

  // 2. stálý let ve 300 m rychlostí 60 m/s
  const flightFrom = await page.evaluate(() => { window.__eye.speed = -60; return performance.now(); });
  await page.waitForTimeout(20000);
  const flight = await summary(flightFrom);
  await page.screenshot({ path: `${out}/let-${quality}.jpg`, type: 'jpeg', quality: 95, timeout: 600000 });
  const result = { quality, begin, jump, climb, flight, errors };
  writeFileSync(`${out}/mereni-${quality}.json`, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
  if (!measure) {
    assert(begin.paints.length <= 1, `povrch se po startu ve výšce překreslil ${begin.paints.length}×`);
    assert(jump.paints.length > 0 && jump.paints.at(-1).missing === 0, 'povrch po přesunu zůstal namalovaný z neúplných dlaždic');
    assert(jump.paints.filter((p) => p.height > 220).length <= 2, 'povrch se po přesunu z výšky překresluje dokola');
    assert(climb.paints.length === 1 && climb.paints[0].missing === 0, `po vzletu před prvním malováním se malovalo ${climb.paints.length}×`);
    assert(flight.paints.length <= 1, `povrch se za stálého letu překreslil ${flight.paints.length}×`);
  }
  assert.deepEqual(errors, []);
  console.log('✓ povrch z výšky');
} finally { await browser.close(); }
