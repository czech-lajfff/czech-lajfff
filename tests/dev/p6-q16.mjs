// A/B Q16 přes sdílenou kontrolu dávek IPR 3D; vyžaduje --tile=x,z, --mode=... a volitelně --srovnat=….
import { startGame } from '../lib/start-game.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { countTile, crossfadeView } from './lib/ipr-tile-count.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const CASES = new Map([
  ['-5,-10', {
    tile: [-5, -10], center: [-2250, -4750],
    views: [
      ['den', [-2250, null, -4750], [-2220, 20, -4750]],
      ['strechy', [-2250, 85, -4750], [-2225, 18, -4760]],
      ['dalky', [-2430, 170, -4930], [-2250, 20, -4750]],
      ['letadlo', [-2250, 320, -4750], [-2250, 0, -4750]],
      ['hranice', [-2250, null, -4985], [-2250, 18, -5015]],
    ],
    routes: [[[-2250, -4990], [-2250, -5010]]],
    entrances: [{ osm: 1740300072, type: 'cafe' }, { osm: 14272916662, type: 'shop' }],
  }],
  ['-10,-5', {
    tile: [-10, -5], center: [-4750, -2250],
    views: [
      ['den', [-4750, null, -2250], [-4720, 20, -2250]],
      ['strechy', [-4750, 85, -2250], [-4725, 18, -2260]],
      ['dalky', [-4930, 170, -2430], [-4750, 20, -2250]],
      ['letadlo', [-4750, 320, -2250], [-4750, 0, -2250]],
      ['hranice', [-4985, null, -2250], [-5015, 18, -2250]],
    ],
    routes: [[[-4990, -2250], [-5010, -2250]]],
    entrances: [
      { osm: 8811002917, type: 'restaurant' }, { osm: 8811002918, type: 'restaurant' },
      { osm: 13970697409, type: 'restaurant' },
    ],
  }],
  ['-11,-1', {
    tile: [-11, -1], center: [-5250, -250],
    views: [
      ['den', [-5250, null, -250], [-5220, 20, -250]],
      ['strechy', [-5250, 85, -250], [-5225, 18, -260]],
      ['dalky', [-5430, 170, -430], [-5250, 20, -250]],
      ['letadlo', [-5250, 320, -250], [-5250, 0, -250]],
      ['hranice', [-5015, null, -250], [-4985, 18, -250]],
    ],
    routes: [[[-5010, -250], [-4990, -250]]],
    entrances: [{ osm: 2879531117, type: 'restaurant' }, { osm: 13279345262, type: 'cafe' }],
  }],
  ['-11,0', {
    tile: [-11, 0], center: [-5250, 250],
    views: [
      ['den', [-5250, null, 250], [-5220, 20, 250]],
      ['strechy', [-5250, 85, 250], [-5225, 18, 240]],
      ['dalky', [-5430, 430, 430], [-5250, 20, 250]],
      ['letadlo', [-5250, 320, 250], [-5250, 0, 250]],
      ['hranice', [-5415, null, 10], [-5415, 18, -10]],
    ],
    routes: [[[-5420, -16], [-5413, 4]]],
    entrances: [{ osm: 3681899840, type: 'cafe' }, { osm: 772607658, type: 'restaurant' }],
  }],
]);

const requested = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
if (!CASES.has(requested)) throw new Error('Zadejte --tile=-5,-10, -10,-5, -11,-1 nebo -11,0.');
const test = CASES.get(requested);
const suffix = test.tile.map(value => value < 0 ? `m${-value}` : `p${value}`).join('_');

if (process.argv.includes('--fade-only')) {
  const option = key => process.argv.find(arg => arg.startsWith('--' + key + '='))?.slice(key.length + 3);
  const mode = option('mode') ?? 'davka';
  if (!['main', 'davka'].includes(mode)) throw new Error('--fade-only podporuje pouze --mode=main nebo --mode=davka.');
  const out = option('out') ?? ('test-results/p6-q16-' + suffix + '-fade');
  const url = gameUrl(), key = test.tile.join(','), batch = 't_' + test.tile[0] + '_' + test.tile[1] + '.bin';
  mkdirSync(out, { recursive: true });
  url.searchParams.set('quality', 'medium');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    await installIprLodProbe(page);
    await fixClock(page, [2026, 6, 15]);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !(mode === 'main' && /404/.test(message.text()))) errors.push(message.text());
    });
    if (mode === 'main') await page.route('**/ipr-3d/' + batch, route => route.fulfill({ status: 404 }));
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60_000 * T });
    await page.waitForFunction(() => window.game?.started, null, { timeout: 60_000 * T });
    await clearWeather(page);
    await page.evaluate(() => {
      const g = window.game;
      g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
      g.city.weather.snowCover = g.city.weather.wet = 0;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(element => { element.style.visibility = 'hidden'; });
    });
    const cx = test.tile[0] * 500 + 250, cz = test.tile[1] * 500 + 250;
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    }, [cx, cz]);
    await page.waitForFunction(([x, z, key]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
    }, [cx, cz, key], { timeout: 90_000 * T });
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    // Nízký pohled 40 m nad terénem udrží vyvýšené dlaždice v dosahu pásu prolnutí.
    const altitude = 40;
    const settle = (x, z) => page.waitForFunction(([x, z, key]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
    }, [x, z, key], { timeout: 90_000 * T });
    const eye = await crossfadeView(page, test.tile, { altitude, settle });
    const count = await countTile(page, key);
    if (!count.state.fading || !count.state.lod0 || !count.state.lod1) {
      throw new Error('Pás prolnutí nebyl současně viditelný: ' + JSON.stringify(count.state));
    }
    await page.screenshot({ path: out + '/' + mode + '-fade.jpg', type: 'jpeg', quality: 87 });
    const result = { tile: test.tile, mode, altitude, eye, ...count };
    writeFileSync(out + '/' + mode + '-fade.json', JSON.stringify(result, null, 2) + '\n');
    console.log('Pás prolnutí ' + mode + ' ' + test.tile.join('/') + ': ' + JSON.stringify(result));
    if (errors.length) throw new Error('Chyby prohlížeče: ' + errors.join(' | '));
  } finally {
    await browser.close();
  }
} else {
  await checkIprBuildingBatch({
    label: `p6-q16-${suffix}`, tile: test.tile, previous: [], views: test.views,
    routes: test.routes, entrances: test.entrances,
  });
}
