// Uliční cedule, nápověda kláves a výzva E/F na PC: žádné dva panely se nekryjí.
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const out = process.env.SHOT_DIR ?? 'test-results/street-sign';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(); let bad = 0;
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1000, height: 600 } });
  page.on('pageerror', e => { bad++; console.log('CHYBA', e.message); });
  page.on('console', m => { if (m.type() === 'error') { bad++; console.log('CHYBA', m.text()); } });
  await fixClock(page, [2026, 6, 15, 12]);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await startGame(page, { buttonTimeout: 240000 });
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game, { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    g.player.spawn(0, 0);
    const v = new Vehicle('car', 0, 0, 0, '#aaa', true); g.vehicles.addVehicle(v); g.vehicles.enter(v);
    const set = g.hud.setPlace.bind(g.hud); g.hud.setPlace = () => {};
    window.sign = (name) => { set(null); set(name); };
    const help = document.getElementById('hud-help'); help.removeAttribute('hidden');
    Object.defineProperty(help, 'hidden', { get: () => false, set() {} });
  });
  for (const [w, h] of [[1000, 600], [1024, 768], [1240, 700], [1241, 700], [1280, 720], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const name of ['Pařížská', 'Náměstí Jana Palacha u Staroměstské radnice']) {
      await page.evaluate((n) => { window.sign(n); }, name);
      await waitForSim(page, 0.6, 30_000);
      const seen = await page.evaluate(() => ['hud-place', 'hud-help', 'hud-prompt'].map(id => { const e = document.getElementById(id), b = e.getBoundingClientRect(); return [id, e.checkVisibility(), ...[b.left, b.top, b.right, b.bottom].map(Math.round)].join(' '); }));
      const over = await hudOverlaps(page), id = `${w}x${h}-${name.length > 10 ? 'dlouha' : 'kratka'}`;
      if (over.length || seen.some(s => s.includes('false'))) bad++;
      console.log(id, JSON.stringify({ over, seen }));
      await page.screenshot({ path: `${out}/${id}.jpg`, quality: 90 });
    }
  }
} finally { await browser.close(); }
console.log(bad ? `NEPROŠLO (${bad})` : 'Cedule se s ničím nekryje.'); process.exit(bad ? 1 : 0);
