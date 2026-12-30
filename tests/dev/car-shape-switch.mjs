// Přepínání kvality za běhu s upravenými tvary aut (#1778): po každém přepnutí zkontroluje dávky aut (číslo geometrie
// u vrcholů pro náhradu multi_draw, počet indexů) a chyby WebGL i konzole.
// Použití: GAME_URL=… node tests/dev/car-shape-switch.mjs  (Chromium i s ?multidraw=0 v adrese, PW_BROWSER=firefox)
import { startGame, checkQuality } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser({ longRun: false });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await fixClock(page, [2026, 6, 15]);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
await startGame(page);
await checkQuality(page, 'medium');
await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
await page.evaluate(() => window.game.waitSim(3));

const steps = [['medium', false], ['low', false], ['medium', false], ['high', false], ['ultra', false], ['ultra', true], ['high', true], ['low', false], ['medium', false]];
let failed = 0;
const seen = {};
for (const [quality, auto] of steps) {
  // Ultra je celá předvolba (applyPreset), jen změněné `quality` by ji nezapnulo
  await page.evaluate(async ([quality, autoQuality]) => {
    const g = window.game, { applyPreset } = await import('/src/settings/Settings.ts');
    g.setSettings({ ...applyPreset(g.settings, quality), autoQuality }); g.applySettings();
  }, [quality, auto]);
  await page.evaluate(() => window.game.waitSim(2));
  const r = await page.evaluate(() => {
    const g = window.game, out = [];
    g.scene.traverse((m) => {
      if (!m.isBatchedMesh || !/car/.test(m.name) || /glass/.test(m.name)) return;
      const tags = m.geometry.getAttribute('aFallbackGeometry'), index = m.geometry.getIndex();
      let indices = 0, wrong = 0;
      for (let id = 0; id < m._geometryCount; id++) {
        const range = m.getGeometryRangeAt(id);
        indices += range.count;
        if (tags) for (let i = range.start; i < range.start + range.count; i++) if (tags.getX(index.getX(i)) !== id) wrong++;
      }
      out.push({ name: m.name, indices, fallback: !!tags, wrong });
    });
    return { quality: g.settings.quality, gl: g.renderer.getContext().getError(), batches: out, calls: g.renderer.info.render.calls };
  });
  // upravený tvar (víc indexů) patří jen střední a vysoké
  const shaped = quality === 'medium' || quality === 'high';
  for (const b of r.batches) {
    const before = seen[b.name] ??= {};
    before[shaped] ??= b.indices;
    if (b.indices !== before[shaped] || (before.true && before.false && before.true <= before.false)) failed++;
  }
  if (r.gl || !r.batches.length || r.batches.some((b) => b.wrong)) failed++;
  console.log(quality, auto ? 'auto' : '', JSON.stringify(r));
}
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 8).join('\n  '));
await browser.close();
console.log(failed || errors.length ? 'NEPROŠLO' : 'OK');
process.exit(failed || errors.length ? 1 : 0);
