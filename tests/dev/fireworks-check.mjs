// Kontrola novoročního ohňostroje v prohlížeči. Hodiny stránky jsou posunuté na silvestrovskou půlnoc.
//   --only=start   start uprostřed představení (0:05), návrat na kartu po minutě, skok času a uvolnění po konci
//   --only=frames  finále z Karlova mostu v davu: doba snímku, volání a trojúhelníky střídavě s ohňostrojem a bez něj
//                  na --quality=low|auto|ultra (auto = střední s hlídáním kvality)
//   --only=switch  přepnutí do Ultra během představení: během dalších výbuchů se nepřekládá žádný nový program
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/fireworks-check.mjs --only=start [--quality=low]; PW_BROWSER=firefox|webkit.
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { T, checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { setQuality } from './lib/quality.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const only = arg('only') ?? 'start', quality = arg('quality') ?? 'low', frames = Number(arg('frames') ?? 20);
/** půlnoc 1. 1. 2027 v Praze (UTC+1) */
const MIDNIGHT = Date.UTC(2026, 11, 31, 23);
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality === 'auto' ? 'medium' : quality);

const browser = await launchBrowser();
const errors = [];
async function open(at) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  page.on('pageerror', (e) => errors.push(e.message));
  // WebKit hlásí neznámý klíč meta viewport z index.html jako chybu
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('interactive-widget')) errors.push(m.text()); });
  await page.addInitScript((offset) => {
    const now = Date.now.bind(Date);
    window.__clock = offset - now();
    Date.now = () => now() + window.__clock;
  }, MIDNIGHT + at * 1000);
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await checkRenderer(page);
  await startGame(page, { timeout: 300_000 * T });
  return page;
}
const state = (page) => page.evaluate(() => {
  const g = window.game, show = g.attractions.newYear.show, i = g.renderer.info;
  return { t: +g.time.seconds.toFixed(1), live: show?.live ?? null, flash: +g.sky.flash.toFixed(3), geometries: i.memory.geometries, programs: i.programs.length };
});
const wait = (page, s) => page.evaluate((s) => window.game.waitSim(s), s);
/** mezi vlnami jsou pauzy, kdy nic neletí */
const flying = (page) => page.waitForFunction(() => window.game.attractions.newYear.show?.live > 0, null, { timeout: 60_000 * T }).catch(() => {});

try {
  if (only === 'start') {
    const page = await open(5);
    await wait(page, 2);
    await flying(page);
    const mid = await state(page);
    console.log('start v 0:05 (+ načítání)', JSON.stringify(mid));
    assert.ok(mid.live > 0, 'po startu uprostřed představení nic neletí');
    // uvolnění se sleduje přímo na objektech ohňostroje, celkové počty kolísají s okolím
    await page.evaluate(() => {
      window.__freed = 0;
      window.game.attractions.newYear.show.group.traverse((o) => {
        if (o.geometry && o.material) for (const part of [o.geometry, o.material]) part.addEventListener('dispose', () => window.__freed++);
      });
    });
    const programs = () => page.evaluate(() => window.game.renderer.info.programs.filter((p) => p.name.startsWith('newyear-')).length);
    const compiled = await programs();
    assert.ok(compiled > 0, 'programy ohňostroje se nepřeložily');
    // karta schovaná minutu
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.__clock += 60_000;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await wait(page, 2);
    await flying(page);
    const back = await state(page);
    console.log('návrat po minutě', JSON.stringify(back));
    assert.ok(back.t > mid.t + 59 && back.live > 0, 'po návratu na kartu neběží se správným časem');
    await page.evaluate(() => { window.__clock += 640_000; });
    await wait(page, 2);
    const after = await state(page);
    console.log('po konci', JSON.stringify(after));
    assert.equal(after.live, null, 'efekt po konci zůstal');
    assert.equal(after.flash, 0);
    const freed = await page.evaluate(() => window.__freed), left = await programs();
    console.log(`uvolněno ${freed}/8 geometrií a materiálů, programy ohňostroje ${compiled} → ${left}`);
    assert.equal(freed, 8, 'geometrie a materiály ohňostroje se neuvolnily');
    assert.equal(left, 0, 'programy ohňostroje zůstaly');
  } else if (only === 'frames') {
    const page = await open(560);
    if (quality === 'ultra') await setQuality(page, 'ultra');
    const [ex, ez] = toLocal(50.08655, 14.41125), [lx, lz] = toLocal(50.0928, 14.4054);
    await page.evaluate(({ ex, ez, lx, lz, auto }) => {
      const g = window.game;
      if (auto) { g.settings.autoQuality = true; g.applySettings(); }
      g.time.setDate(2027, 1, 1); g.time.seconds = 570; g.time.paused = true;
      const deck = g.attractions.deps.bridges.deckAt(ex, ez), water = g.terrain.waterLevelAt(lx, -550);
      const y = deck?.y ?? deck ?? g.collision.groundAt(ex, ez, Infinity).y;
      g.player.pos.set(ex, y, ez);
      g.rig.update = () => { g.camera.position.set(ex, y + 2.4, ez); g.camera.lookAt(lx, water + 120, lz); g.camera.fov = 62; g.camera.updateProjectionMatrix(); };
    }, { ex, ez, lx, lz, auto: quality === 'auto' });
    await page.waitForFunction(() => window.game.attractions.newYear.crowdsBuilt, null, { timeout: 240_000 * T }).catch(() => console.log('dav se nepostavil'));
    await wait(page, 4);
    const sample = async (on) => {
      await page.evaluate((on) => { const r = window.game.attractions.newYear.runner; r.enabled = on; }, on);
      await wait(page, 2);
      return page.evaluate((n) => new Promise((resolve) => {
        const times = [];
        let last = null;
        const step = (now) => {
          if (last !== null) times.push(now - last);
          last = now;
          if (times.length < n) return requestAnimationFrame(step);
          times.sort((a, b) => a - b);
          const g = window.game, i = g.renderer.info.render;
          resolve({ ms: times[times.length >> 1], calls: i.calls, triangles: i.triangles, quality: g.settings.quality, auto: g.settings.autoQuality });
        };
        requestAnimationFrame(step);
      }), frames);
    };
    const runs = { on: [], off: [] };
    for (let k = 0; k < 3; k++) for (const on of [false, true]) {
      const s = await sample(on);
      runs[on ? 'on' : 'off'].push(s);
      console.log(`${quality} ${on ? 's ohňostrojem' : 'bez'}: ${s.ms.toFixed(1)} ms, volání ${s.calls}, trojúhelníky ${s.triangles}, úroveň ${s.quality}${s.auto ? ' auto' : ''}`);
    }
    const mid = (a) => a.map((s) => s.ms).sort((x, y) => x - y)[1];
    console.log(`${quality}: medián ${mid(runs.off).toFixed(1)} → ${mid(runs.on).toFixed(1)} ms, poměr ${(mid(runs.on) / mid(runs.off)).toFixed(3)}`);
  } else {
    const page = await open(100);
    await wait(page, 1);
    await setQuality(page, 'ultra');
    await wait(page, 3);
    const before = await state(page);
    // v softwarovém vykreslení trvá přepnutí dlouho, proto skok na čas finále, ne o pevný kus dopředu
    await page.evaluate(() => { window.__clock += (545 - window.game.time.seconds) * 1000; });
    // jen pár snímků: simulované sekundy by v softwarovém Ultra trvaly minuty skutečného času a představení by skončilo
    await page.evaluate(() => new Promise((resolve) => { let n = 0; const step = () => ++n < 5 ? requestAnimationFrame(step) : resolve(); requestAnimationFrame(step); }));
    const later = await state(page);
    console.log('po přepnutí', JSON.stringify(before), 've finále', JSON.stringify(later));
    assert.equal(await page.evaluate(() => window.game.attractions.newYear.show.group.children.length), 3);
    assert.ok(later.programs <= before.programs, 'během představení se překládal nový program');
  }
} finally {
  await browser.close();
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('OK', only, quality);
