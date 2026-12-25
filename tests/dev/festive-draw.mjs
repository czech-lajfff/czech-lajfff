// Draw cally a trojúhelníky davu na Staroměstském náměstí v den s maskami proti běžnému dni (kvalita medium). Masky přidávají zblízka vlastní
// geometrie a bez WEBGL_multi_draw je každá draw call navíc.
// --rain: místo masek tentýž prosincový dav za sucha a v dešti (deštníky, kapuce). --shots=složka uloží i snímek náměstí.
// Použití: PW_BROWSER=firefox PW_GL=mesa GAME_URL=… xvfb-run -a node tests/dev/festive-draw.mjs [--rounds=3] [--rain] [--shots=složka]
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { checkQuality } from '../lib/quality.mjs';
import { prepareBudget, waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { capsFor, checkScene, formatCheck } from '../e2e/sceneBudget.mjs';

const rounds = Number(process.argv.find((a) => a.startsWith('--rounds='))?.slice(9) ?? 3);
const rain = process.argv.includes('--rain'), shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const DAYS = rain ? [['sucho 4. 12.', [2026, 12, 4], 'clear'], ['déšť 4. 12.', [2026, 12, 4], 'rain']] : [['běžný den 4. 12.', [2026, 12, 4], 'clear'], ['Mikuláš 5. 12.', [2026, 12, 5], 'clear']];
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 0.25 }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 12, 4]);
  const url = gameUrl();
  for (const [k, v] of [['quality', 'medium'], ['title', '0'], ['mode', 'real-life']]) url.searchParams.set(k, v);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.loadStats.bootMs > 0, null, { timeout: 300_000, polling: 100 });
  await checkQuality(page, 'medium');
  const sample = await prepareBudget(page), [x, z] = toLocal(50.08745, 14.42095);
  await page.evaluate(([x, z]) => { const g = window.game; g.player.spawn(x, z, 0); g.rig.pitch = 0.2; g.rig.snap(); }, [x, z]);
  await waitForBudgetTiles(page);
  await page.waitForFunction(() => { const { lamps } = window.game.city; lamps.pump(Infinity); return lamps.pending === 0; }, null, { timeout: 240_000 });
  console.log('náhrada multi_draw:', await page.evaluate(() => window.game.multiDrawFallback.active));
  for (let r = 0; r < rounds; r++) for (const [name, date, sky] of DAYS) {
    // nový dav: kdo už na náměstí je, si oblečení nechá
    await page.evaluate(([date, sky]) => { const g = window.game; g.time.setDate(...date); g.time.seconds = 17.5 * 3600; g.time.paused = true; g.city.weather.force(sky, 48, true); g.city.peds.peds = []; }, [date, sky]);
    const end = await page.evaluate(() => window.game.simTime + 15);
    await page.waitForFunction((end) => window.game.simTime >= end, end, { timeout: 240_000 * T });
    const m = await sample(12), crowd = await page.evaluate(() => {
      const why = {}, archs = new Set();
      for (const p of window.game.city.peds.list) { why[p.occasion] = (why[p.occasion] ?? 0) + 1; archs.add(p.look.arch); }
      return { lidi: window.game.city.peds.list.length, destniku: window.game.city.peds.list.filter((p) => p.umbrella).length, archetypu: archs.size, why };
    });
    await checkQuality(page, 'medium');
    const res = checkScene(m, capsFor('night', 'night:old-town'));
    console.log(`${res.ok ? '✓' : '✗'} ${name} (${r + 1}): ${formatCheck(res)}; postavy ${m.peopleTris} tr.; ${JSON.stringify(crowd)}`);
    if (!res.ok) process.exitCode = 1;
    if (shots && !r) {
      await page.setViewportSize({ width: 5120, height: 2880 }); await page.waitForTimeout(3000);
      await page.screenshot({ path: `${shots}/namesti-${sky}-${date[2]}.png` }); await page.setViewportSize({ width: 1280, height: 720 });
    }
  }
  if (errors.length) { console.log('✗ chyby v konzoli:', errors.slice(0, 5)); process.exitCode = 1; }
} finally { await browser.close(); }
