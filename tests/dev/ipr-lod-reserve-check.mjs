// Hromadná kontrola A (revize 981): rezerva LOD1 po dlaždicích, žádný samostatný mesh.
// Start mimo Prahu 1, po lodDone postupný spawn na střed každé z 35 dlaždic IPR. Po každé
// počkat na vyprázdnění world.iprQueue a ověřit, že žádná pozdní výměna LOD1 nevyrobila
// samostatný objekt lod-blocks:1:* a že počet dětí lodGroup zůstává stálý.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const START = [5500, 5500];
const reserve = JSON.parse(readFileSync(new URL('../../src/data/iprLodReserve.json', import.meta.url)));
const tiles = Object.keys(reserve).map(file => file.slice(2, -4).split('_').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
assert.equal(tiles.length, 35, 'Registr má 35 dlaždic.');
const center = ([tx, tz]) => [(tx + .5) * 500, (tz + .5) * 500];
const key = ([tx, tz]) => `${tx},${tz}`;
// --report: jen zapsat (A/B proti main, kde samostatná LOD1 vzniká), bez selhání.
const report = process.argv.includes('--report');
const check = (fn) => { if (!report) fn(); };
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/ipr-lod-reserve-check.json';

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [], rejected = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => {
  if (m.type() === 'error') errors.push(m.text());
  // Odmítnutá výměna (nevešla se do rezervy) se vrací k OSM jen s varováním.
  else if (m.type() === 'warning' && m.text().includes('Obnova IPR')) rejected.push(m.text());
});
await installIprLodProbe(page);
await page.addInitScript(([x, z]) => {
  Object.defineProperty(window, 'game', {
    configurable: true,
    set(game) {
      Object.defineProperty(window, 'game', { value: game, writable: true, configurable: true });
      const preload = game.preload.bind(game);
      game.preload = (_x, _z, progress) => preload(x, z, progress);
      const startGame = game.start.bind(game);
      game.start = save => {
        startGame(save);
        game.player.spawn(x, z, 0);
        game.rig.target.copy(game.player.pos);
        game.rig.snap();
      };
    },
  });
}, START);
const url = gameUrl();
url.searchParams.set('quality', 'medium');
await fixClock(page, [2026, 6, 15]);
await page.goto(url.href);
await checkRenderer(page);
const until = (fn, arg, seconds = 55) => page.waitForFunction(fn, arg, { timeout: seconds * 1000 * T, polling: 100 });
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 55_000 * T });
await startGame(page);
await until(() => window.game?.started);
await until(() => window.game.world.lodDone);

const baseline = await page.evaluate(() => {
  const b = window.game.buildings;
  return {
    children: b.lodGroup.children.length,
    names: b.lodGroup.children.map(c => c.name),
    overflows: b.lodGroup.children.filter(c => c.name.startsWith('lod-blocks:1:')).length,
  };
});
check(() => assert.equal(baseline.overflows, 0, 'Před návštěvami žádný samostatný LOD1.'));
const rows = [];
for (const tile of tiles) {
  const [x, z] = center(tile);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, [x, z]);
  await until(([x, z]) => window.game.world.isAreaLoaded(x, z, 500) && window.game.world.pendingApply === 0, [x, z]);
  await until(() => window.game.world.iprQueue.size === 0, null, 30);
  await waitForSim(page, .3, Math.max(30_000, (.3) * 6000));
  const row = await page.evaluate(k => {
    const b = window.game.buildings;
    const entry = b.lodTiles.find(t => t.key === k);
    const batch = b.lod[0];
    const range = entry && batch.getGeometryRangeAt(batch.getGeometryIdAt(entry.ids[0]));
    const overflow = b.lodGroup.children.find(c => c.name.startsWith('lod-blocks:1:'));
    return {
      children: b.lodGroup.children.length,
      overflow: overflow?.name ?? null,
      lod1VertexCount: range?.vertexCount ?? 0,
      lod1IndexCount: range?.indexCount ?? 0,
      nearCount: b.tiles.get(k)?.meshes?.length ?? 0,
    };
  }, key(tile));
  check(() => assert.equal(row.overflow, null, `Dlaždice ${key(tile)} vytvořila ${row.overflow}.`));
  check(() => assert.deepEqual(rejected, [], `Dlaždice ${key(tile)}: odmítnutá výměna IPR.`));
  check(() => assert.equal(row.children, baseline.children, `Dlaždice ${key(tile)} změnila počet dětí lodGroup.`));
  check(() => assert.ok(row.lod1VertexCount > 0, `Dlaždice ${key(tile)} nemá LOD1.`));
  rows.push({ tile: key(tile), ...row, rejected: rejected.splice(0) });
  console.log(`✓ ${key(tile)}: LOD1 ${row.lod1VertexCount} vrcholů, ${row.nearCount} LOD0, děti ${row.children}`);
}
const summary = { baseline, tiles: rows };
if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(summary, null, 2)); }
console.log(JSON.stringify({ baseline, checked: rows.length, overflow: rows.filter(r => r.overflow).length, rejected: rows.filter(r => r.rejected.length).length }));
check(() => assert.deepEqual(errors, [], 'Chyby prohlížeče.'));
if (report && errors.length) console.log('chyby:', errors.slice(0, 5));
await browser.close();
