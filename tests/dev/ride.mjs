// Režim Jízda (#1809): snímky výběru ve třech velikostech a dvou jazycích, pak start každého prostředku.
// GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a node tests/dev/ride.mjs [VÝSTUP] [--only=id,id] [--shots]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/ride';
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const shotsOnly = process.argv.includes('--shots');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: false });
const results = [];
let failed = false;

async function open(viewport, lang, touch) {
  const context = await browser.newContext({ viewport, locale: lang === 'cs' ? 'cs-CZ' : 'en-GB', hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  page.setDefaultTimeout(300000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); if (m.text().startsWith('ride:')) console.log(m.text()); });
  await page.addInitScript(() => { localStorage.removeItem('prague-life-ride-save'); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('rideTrial', '1');
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('lang', lang);
  await page.goto(url.href);
  await checkRenderer(page);
  // zkušební vstup startuje rovnou, bez tlačítka Hrát
  const from = Date.now();
  await page.waitForSelector('#ride-picker[open]', { timeout: 420000 });
  console.log(`načtení ${((Date.now() - from) / 1000).toFixed(0)} s`);
  return { context, page, errors };
}

console.log(describe(browser));
try {
  for (const [touch, sizes] of [[false, [['pocitac', 1280, 720]]], [true, [['320x640', 320, 640], ['640x320', 640, 320]]]])
    for (const lang of ['cs', 'en']) {
      if (only) continue;
      const { context, page, errors } = await open({ width: sizes[0][1], height: sizes[0][2] }, lang, touch);
      for (const [name, width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.screenshot({ path: `${out}/vyber-${name}-${lang}.png` });
        const fit = await page.evaluate(() => { const p = document.querySelector('#ride-picker'); return { wide: p.scrollWidth > p.clientWidth, cards: p.querySelectorAll('li button').length }; });
        console.log(`výběr ${name} ${lang}: ${JSON.stringify(fit)} chyby ${errors.length}`);
        if (fit.wide || errors.length) { failed = true; console.log(errors.slice(0, 5)); }
      }
      await context.close();
    }
  if (!shotsOnly) {
    const { page, errors } = await open({ width: 1280, height: 720 }, 'cs', false);
    // nejdřív druhy bez jízdního testu; letadlo nakonec (staví letiště)
    const all = ['escooter', 'taxi', 'van', 'ambulance', 'police', 'responseVan', 'boat', 'paddle', 'kayak', 'fire', 'paddleboard', 'rowboat',
      'ebike', 'cargoBike', 'scooter', 'skateboard', 'hatchback', 'estate', 'sedan', 'liftback', 'coupe', 'mpv', 'suv', 'plane'];
    for (const id of only ?? all) {
      const before = errors.length, started = Date.now();
      let row;
      try {
        await page.click(`#ride-picker button[data-ride="${id}"]`);
        await page.waitForFunction(() => !document.querySelector('#ride-picker').open ||
          /nenašlo|No suitable/.test(document.querySelector('#ride-picker output').textContent));
        const chosen = await page.evaluate(() => !document.querySelector('#ride-picker').open);
        await page.evaluate(() => window.game.waitSim?.(1));
        const state = () => page.evaluate(() => {
          const g = window.game, v = g.vehicles.current, p = v ? v.pos : g.player.pos;
          return { kind: v ? v.kind : g.skateboard.motion ? g.skateboard.kind : null, body: v?.carSpec?.body, x: p.x, y: p.y, z: p.z,
            water: g.collision.groundAt(p.x, p.z, v?.spec.water ? -Infinity : p.y + 0.5).water,
            vehicles: g.vehicles.vehicles.filter(q => q.godSummoned).length };
        });
        const a = await state();
        await page.screenshot({ path: `${out}/start-${id}.png` });
        const gas = id === 'plane' ? 'ShiftLeft' : 'w';
        await page.keyboard.down(gas);
        await page.evaluate(seconds => window.game.waitSim(seconds), id === 'plane' ? 6 : 3);
        await page.keyboard.up(gas);
        const b = await state();
        row = { id, chosen, ...a, moved: Math.hypot(b.x - a.x, b.z - a.z), s: (Date.now() - started) / 1000, errors: errors.slice(before) };
        if (!chosen || !a.kind || row.moved < 1 || row.errors.length) failed = true;
      } catch (error) {
        row = { id, error: String(error).slice(0, 300), errors: errors.slice(before) };
        failed = true;
      }
      results.push(row);
      console.log(JSON.stringify(row));
      writeFileSync(`${out}/starty.json`, JSON.stringify(results, null, 1));
      // zpět pěšky na Staroměstské náměstí a znovu otevřít výběr (výměna za jízdy je až další větev)
      await page.evaluate(async () => {
        const g = window.game;
        g.skateboard.stop();
        const v = g.vehicles.current;
        if (v) { v.speed = 0; v.airborne = false; g.vehicles.tryExit(); }
        if (g.vehicles.current) g.vehicles.leaveVehicle(g.vehicles.current, { x: g.player.pos.x, z: g.player.pos.z, yHint: g.player.pos.y, swim: false });
        for (const q of [...g.vehicles.vehicles]) if (q.godSummoned) g.vehicles.removeVehicle(q);
        g.player.swimming = false;
        g.player.spawn(0, 0, 0);
        const start = Date.now();
        while (!g.world.travelReady(0, 0, 45) && Date.now() - start < 60000) await new Promise(r => setTimeout(r, 100));
        g.rideMode.start();
      });
    }
  }
} finally {
  await browser.close();
}
console.log(failed ? 'RIDE: CHYBY' : 'RIDE: OK');
process.exit(failed ? 1 : 0);
