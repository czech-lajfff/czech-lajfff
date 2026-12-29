// Textury všech programů v Ultra v nejhorších kombinacích (noc, déšť, sníh, stíny, odrazy): nejvýš 16 v každém shaderu,
// i když softwarové WebGL dovolí 32. K tomu vypíše počty uniformů. Totéž hlídá ve střední kvalitě tests/e2e/budget.mjs.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/samplers.mjs [--quality=ultra] [--from=15] [--only=část názvu, např. "noc, sníh"] [--out=složka] [--json=soubor.json]
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { atLimit, describeSamplers, describeUniforms, keepShaders, mostUniforms, overLimit, SAMPLER_LIMIT, samplerReport, UNIFORM_LIMIT } from '../lib/samplers.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const quality = arg('quality', 'ultra'), from = Number(arg('from', 15)), out = arg('out'), json = arg('json'), only = arg('only', '');
/** náměstí s auty a dlažbou, nábřeží s vodou a mostem, park se stromy; [x, z, otočení] */
const PLACES = { náměstí: [-20, 40, 0.4], nábřeží: [-640, 120, -1.6], park: [-1631, 445, 0] };
const SCENES = [
  ['náměstí', 'den', 'clear', 12, 0, 0], ['náměstí', 'den, déšť', 'rain', 12, 0, 1], ['náměstí', 'noc', 'clear', 23, 0, 0],
  ['náměstí', 'noc, déšť', 'rain', 23, 0, 1], ['náměstí', 'noc, sníh', 'snow', 23, 1, 0.5],
  ['nábřeží', 'noc, déšť', 'rain', 23, 0, 1], ['nábřeží', 'den, sníh', 'snow', 12, 1, 0.5],
  ['park', 'noc, sníh', 'snow', 23, 1, 0.5], ['park', 'den, déšť', 'rain', 12, 0, 1],
].filter(([place, name]) => `${place}, ${name}`.includes(only));

const browser = await launchBrowser();
console.log('prohlížeč:', describe(browser));
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const page = await (await browser.newContext({ locale: 'cs-CZ', viewport: { width: 320, height: 180 } })).newPage();
page.setDefaultTimeout(120_000 * T);
page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' || /WebGL: INVALID|THREE\.WebGLProgram/.test(m.text())) check(false, `konzole: ${m.text().slice(0, 400)}`); });
await fixClock(page, [2026, 1, 15]);
await keepShaders(page);
const url = gameUrl();
url.searchParams.set('quality', quality);
const all = new Map(), rows = [];
let limits;
try {
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  await startGame(page, { input: 'keyboard' });
  if (quality === 'ultra') await page.evaluate(async () => {
    await window.game.view.ready;
    await (await import('/src/render/ultraMode.ts')).ultraMode.settled();
  });
  let at = '';
  for (const [place, name, weather, hour, snow, wet] of SCENES) {
    const ultra = await page.evaluate(async ({ move, pos: [x, z, yaw], weather, hour, snow, wet }) => {
      const g = window.game, w = g.city.weather;
      if (move) { g.player.spawn(x, z, yaw); g.rig.snap(); for (let i = 0; i < 60; i++) { await g.waitSim(0.1); if (g.world.missingAround(x, z).missing === 0) break; } }
      g.time.seconds = hour * 3600; w.force(weather, 48, true); w.snowCover = snow; w.wet = wet;
      await g.waitSim(1);
      const f = g.renderer.info.render.frame;
      while (g.renderer.info.render.frame < f + 4) await new Promise(requestAnimationFrame);
      return !!g.view.ultra;
    }, { move: place !== at, pos: PLACES[place], weather, hour, snow, wet });
    at = place;
    if (ultra !== (quality === 'ultra')) check(false, `${place}, ${name}: scéna se nekreslí v kvalitě ${quality}`);
    const r = await samplerReport(page), top = r.programs[0];
    limits = r.limits;
    for (const p of r.programs) { const k = `${p.type}|${p.names.join()}`, old = all.get(k); if (!old || old.label === old.type) all.set(k, p); }
    rows.push({ place, name, programs: r.programs.length, fragment: top.fragment, vertex: Math.max(...r.programs.map((p) => p.vertex)), total: Math.max(...r.programs.map((p) => p.vertex + p.fragment)) });
    console.log(`${place}, ${name}: ${r.programs.length} programů, nejvíc ${describeSamplers(top)}\n  uniformy: ${describeUniforms(mostUniforms(r.programs, 1)[0])}`);
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.setViewportSize({ width: 1280, height: 720 });
      await waitForSim(page, 0.05, Math.max(30_000, (0.05) * 6000));
      await page.screenshot({ path: `${out}/${place}-${name.replace(', ', '-')}.jpg`, type: 'jpeg', quality: 92 });
      await page.setViewportSize({ width: 320, height: 180 });
    }
  }
} catch (e) {
  check(false, 'výjimka: ' + String(e).slice(0, 600));
}
const list = [...all.values()].sort((a, b) => b.fragment - a.fragment || b.vertex - a.vertex);
console.log(`\nmeze prohlížeče: ${JSON.stringify(limits)}\nprogramy s ${from} a více texturami ve fragmentu:`);
for (const p of list.filter((p) => p.fragment >= from)) console.log('  ' + describeSamplers(p));
check(SCENES.length > 0 && rows.length === SCENES.length, `změřeno ${rows.length}/${SCENES.length} scén, ${list.length} různých programů`);
console.log(`nejvíc uniformů (WebGL 2 zaručuje ${UNIFORM_LIMIT} vektorů v každém shaderu):\n  ${mostUniforms(list, 6).map(describeUniforms).join('\n  ')}`);
const over = overLimit(list);
check(!over.length, over.length ? `přes ${SAMPLER_LIMIT} textur nebo nesestavené:\n  ${over.map(describeSamplers).join('\n  ')}` : `žádný shader nemá víc než ${SAMPLER_LIMIT} textur`);
for (const p of atLimit(list)) console.log(`⚠ varování, přesně na mezi ${SAMPLER_LIMIT}: ${describeSamplers(p)}`);
if (json) writeFileSync(json, JSON.stringify({ limits, rows, list }, null, 1));
await browser.close();
process.exit(failed ? 1 : 0);
