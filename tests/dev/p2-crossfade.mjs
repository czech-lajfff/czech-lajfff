// Diagnostika odhadu trojúhelníků dávek IPR (Praha 2): celá geometrie dlaždice (LOD0 s římsami
// a bez nich, blok LOD1) a vykreslení z kamery v pásu prolnutí LOD0/LOD1, kde se kreslí obě úrovně
// najednou. Mez dávky platí pro každou úroveň zvlášť (varianta B, docs/IPR-3D-PRAHA2.md), součet
// v prolnutí jen informuje. Dvě načtení: --mode=bez (BINy oddílů p2-* vrací 404, náhradní geometrie
// OSM) a --mode=s; rozdíl souborů po dlaždicích = ΔLOD0 a ΔLOD1. --tiles='2,4;3,3' omezí dlaždice.
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/p2-crossfade.mjs --mode=s --out=test-results/p2-crossfade/s.json
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { countTile, crossfadeView, tileGeometry } from './lib/ipr-tile-count.mjs';

const opt = (key, fallback) => process.argv.find(a => a.startsWith(`--${key}=`))?.split('=')[1] ?? fallback;
const mode = opt('mode', 's');
assert.ok(['s', 'bez'].includes(mode));
const out = opt('out', `test-results/p2-crossfade/${mode}.json`);
const altitude = Number(opt('altitude', '250'));
const parts = JSON.parse(readFileSync(new URL('../../src/data/iprCatalogParts.json', import.meta.url), 'utf8'));
const files = Object.entries(parts).filter(([, part]) => part.startsWith('p2-')).map(([file]) => file).sort();
const only = opt('tiles', '');
const tiles = files.map(file => file.match(/^t_(-?\d+)_(-?\d+)\.bin$/).slice(1).map(Number))
  .filter(([x, z]) => !only || only.split(';').includes(`${x},${z}`));

const url = gameUrl();
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
const result = { mode, altitude, tiles: {} };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !(mode === 'bez' && /404/.test(m.text()))) errors.push(m.text()); });
  if (mode === 'bez') for (const file of files) await page.route(`**/ipr-3d/${file}`, route => route.fulfill({ status: 404 }));
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg, seconds = 90) => page.waitForFunction(fn, arg, { timeout: seconds * 1000 * T });
  await until(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    g.player.avatar.root.visible = false;
  });
  const settle = key => (x, z) => until(([x, z, key]) => {
    const g = window.game;
    return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
  }, [x, z, key]);

  for (const tile of tiles) {
    const key = tile.join(',');
    const camera = await crossfadeView(page, tile, { altitude, settle: settle(key) });
    const row = result.tiles[key] = {
      ...await tileGeometry(page, key), camera, end: await page.evaluate(() => window.game.buildings.doorEnd),
      ...await countTile(page, key),
    };
    console.log(`${key}: geometrie LOD0 ${row.lod0} (tělo ${row.lod0Body}), LOD1 ${row.lod1}; ` +
      `z kamery LOD0 ${row.lod0Tris}, LOD1 ${row.lod1Tris}, prolnutí ${row.state.fading && row.state.lod1}, ${row.tileCalls} volání`);
  }
  assert.deepEqual(errors, [], 'Chyby prohlížeče');
} finally {
  await browser.close();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
