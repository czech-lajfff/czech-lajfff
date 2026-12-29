// A/B G02 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const tile = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-7,-11';
const coords = tile.split(',').map(Number);
if (coords.length !== 2 || ![[-7, -11], [-8, -11], [-9, -11]].some(t => t[0] === coords[0] && t[1] === coords[1])) {
  throw new Error('Zadejte jednu z dlaždic G02: --tile=-7,-11, --tile=-8,-11 nebo --tile=-9,-11.');
}
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const [tx, tz] = coords;
const center = [tx * 500 + 250, tz * 500 + 250];
const eastEdge = tx * 500 + 500 - 10;
const views = [
  ['den', [center[0], null, center[1]], [center[0] + 20, 15, center[1]]],
  ['strechy', [center[0] + 30, 85, center[1] + 25], [center[0], 18, center[1]]],
  ['dalky', [center[0] - 190, 180, center[1] - 100], [center[0], 20, center[1]]],
  ['letadlo', [center[0], 320, center[1]], [center[0], 0, center[1]]],
  ['hranice', [eastEdge, null, -5148], [eastEdge + 30, 18, -5148]],
];

const route = [[-3516.9, -5157.7], [-3498.9, -5144.6], [-3480, -5130]];
const entrances = coords[0] === -7 ? [
  { osm: 137969766, type: 'shop' },
  { osm: 1871505716, type: 'restaurant' },
  { osm: 2066527198, type: 'fast_food' },
] : undefined;

if (tx === -9) {
  // −9/−11 má jeden obrys, který neprošel IoU; nemá dávku ani LOD1 slot.
  // Sdílený helper vyžaduje LOD1 záznam, proto se zde porovnává přímo náhradní geometrie.
  assert.ok(['main', 'davka', 'chybi', 'chybny-hash'].includes(mode));
  const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/psuch-g02-${tx}_${tz}/${mode}`;
  mkdirSync(out, { recursive: true });
  const url = gameUrl(), tileFile = 't_-9_-11.bin', tileKey = '-9,-11';
  url.searchParams.set('quality', 'medium');
  if (process.argv.includes('--no-multidraw')) url.searchParams.set('multidraw', '0');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    const errors = [], targetRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && !/404/.test(message.text())) errors.push(message.text()); });
    page.on('request', request => { if (request.url().includes(`/ipr-3d/${tileFile}`)) targetRequests.push(request.url()); });
    await fixClock(page, [2026, 6, 15]);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60_000 * T });
    await page.waitForFunction(() => window.game?.started, undefined, { timeout: 55_000 * T });
    await clearWeather(page);
    await page.evaluate(() => {
      const g = window.game; g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
      g.city.weather.snowCover = g.city.weather.wet = 0;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(element => { element.style.visibility = 'hidden'; });
    });
    const counts = {}, signatures = [];
    for (const [view, eye, look] of views) {
      await page.evaluate(([x, y, z, look]) => {
        const g = window.game; g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
        const eyeY = y ?? g.terrain.heightAt(x, z) + 1.65;
        g.rig.update = () => { g.camera.position.set(x, eyeY, z); g.camera.lookAt(...look); };
        g.player.avatar.root.visible = false;
      }, [...eye, look]);
      await page.waitForFunction(([x, z, key]) => window.game.world.isAreaLoaded(x, z, 600) &&
        window.game.world.pendingApply === 0 && window.game.world.lodDone && window.game.buildings.tiles.has(key) &&
        !window.game.terrain.uploading, [eye[0], eye[2], tileKey], { timeout: 55_000 * T });
      await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
      const measured = await page.evaluate(async key => {
        const g = window.game, renderer = g.renderer, tile = g.buildings.tiles.get(key);
        const meshes = tile.meshes, visible = meshes.map(mesh => mesh.visible), auto = renderer.shadowMap.autoUpdate;
        const draw = () => { renderer.render(g.scene, g.camera); return [renderer.info.render.calls, renderer.info.render.triangles]; };
        renderer.shadowMap.autoUpdate = false;
        try {
          const [calls, triangles] = draw(); meshes.forEach(mesh => { mesh.visible = false; });
          const [restCalls, rest] = draw();
          const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
            value => value.toString(16).padStart(2, '0')).join('');
          return { calls, tileCalls: calls - restCalls, tris: triangles, tileTris: triangles - rest,
            lod0: meshes.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0),
            shapes: await Promise.all(meshes.map(mesh => sha(mesh.geometry.attributes.position.array))) };
        } finally { meshes.forEach((mesh, i) => { mesh.visible = visible[i]; }); renderer.shadowMap.autoUpdate = auto; }
      }, tileKey);
      measured.shapes = await measured.shapes;
      counts[view] = { calls: measured.calls, tileCalls: measured.tileCalls,
        tileTris: measured.tileTris, lod0: measured.lod0 };
      signatures.push(measured.shapes);
      if (mode === 'davka' && !process.argv.includes('--no-multidraw'))
        await page.screenshot({ path: `${out}/${mode}-${view}.jpg`, type: 'jpeg', quality: 87 });
    }
    assert.deepEqual(new Set(signatures.map(value => JSON.stringify(value))).size, 1, 'Geometrie bez IPR je stejná v pěti pohledech.');
    assert.equal(targetRequests.length, 0, 'Bez vydané střechy se nepožaduje IPR BIN cílové dlaždice.');
    assert.deepEqual(errors, [], 'Prohlížeč nesmí hlásit chyby.');
    const result = { mode, tile: coords, noIprSelection: true, counts, signatures };
    const baseline = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
    if (baseline) {
      const signature = counts => Object.fromEntries(Object.entries(counts).map(([view, row]) =>
        [view, { tileCalls: row.tileCalls, tileTris: row.tileTris, lod0: row.lod0 }]));
      assert.deepEqual(signature(result.counts), signature(JSON.parse(readFileSync(baseline, 'utf8')).counts));
    }
    writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result));
  } finally { await browser.close(); }
} else await checkIprBuildingBatch({
  label: `psuch-g02-${tx}_${tz}`, tile: coords, previous: [], views,
  // Ulice Návazná překračuje hranici x = −3 500 mezi dlaždicemi −8/−11 a −7/−11.
  routes: coords[0] === -7 ? [route] : [],
  entrances,
});
