// A/B Q11 přes sdílenou kontrolu dávek IPR 3D; jednu dlaždici na běh.
// --q11-baseline= soubor main.json zapíná srovnání celé dlaždice (nejen viditelného výřezu).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { T } from '../lib/browser.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { countTile, crossfadeView } from './lib/ipr-tile-count.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const cases = new Map([
  ['-9,1', {
    views: [
      ['den', [-4_250, null, 750], [-4_220, 20, 750]],
      ['strechy', [-4_250, 85, 750], [-4_220, 18, 750]],
      ['dalky', [-4_650, 180, 1_150], [-4_250, 20, 750]],
      ['letadlo', [-4_250, 320, 750], [-4_250, 0, 750]],
      ['hranice', [-4_005, null, 854], [-3_985, 18, 854]],
    ],
    // Pěší cesta OSM 140137285 protíná x = −4 000 mezi dlaždicemi −9/1 a −8/1.
    routes: [[[-4_012, 855], [-3_993, 854.4]]],
    entrances: [
      { osm: 672996284, type: 'restaurant' },
      { osm: 10267840061, type: 'shop' },
    ],
  }],
  ['-5,-8', {
    views: [
      ['den', [-2_250, null, -3_750], [-2_220, 20, -3_750]],
      ['strechy', [-2_250, 85, -3_750], [-2_220, 18, -3_750]],
      ['dalky', [-2_650, 180, -3_350], [-2_250, 20, -3_750]],
      ['letadlo', [-2_250, 320, -3_750], [-2_250, 0, -3_750]],
      ['hranice', [-2_005, null, -3_718], [-1_985, 18, -3_718]],
    ],
    // Silnice V Podbabě (OSM 101290232) protíná x = −2 000; její průchod prověřuje Q11.
    routes: [],
    entrances: [{ osm: 4899604787, type: 'restaurant' }],
  }],
  ['-8,-5', {
    views: [
      ['den', [-3_750, null, -2_250], [-3_720, 20, -2_250]],
      ['strechy', [-3_750, 85, -2_250], [-3_720, 18, -2_250]],
      ['dalky', [-4_150, 180, -1_850], [-3_750, 20, -2_250]],
      ['letadlo', [-3_750, 320, -2_250], [-3_750, 0, -2_250]],
      ['hranice', [-3_505, null, -2_055], [-3_485, 18, -2_055]],
    ],
    // Cesta Na Ladách (OSM 8587876) vede přes x = −3 500 do sousední dlaždice.
    routes: [],
  }],
  ['-9,-3', {
    views: [
      ['den', [-4_250, null, -1_250], [-4_220, 20, -1_250]],
      ['strechy', [-4_250, 85, -1_250], [-4_220, 18, -1_250]],
      ['dalky', [-4_650, 180, -850], [-4_250, 20, -1_250]],
      ['letadlo', [-4_250, 320, -1_250], [-4_250, 0, -1_250]],
      ['hranice', [-4_005, null, -1_135], [-3_985, 18, -1_135]],
    ],
    // Ulice Kladenská (OSM 7647517/7647519) protíná x = −4 000.
    routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-9,1';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p6-q11';

// Q11 leží na vyvýšeném terénu. Výška 250 m nad terénem posouvá první dlaždici
// nad práh LOD0; společnou kameru prolnutí proto umísťujeme 100 m nad terén.
const inspect = async (page, { key }) => {
  if (!['main', 'davka'].includes(mode) || noMulti) return undefined;
  const settle = (x, z) => page.waitForFunction(([x, z, key]) => {
    const g = window.game;
    return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
  }, [x, z, key], { timeout: 90_000 * T });
  await crossfadeView(page, tile, {
    altitude: 100,
    settle,
  });
  // DoorEnd může změnit maximum LOD0 mezi přípravnou a koncovou kamerou.
  // Přepočítáme polohu podle právě platného limitu a skutečné vzdálenosti dlaždice.
  let position;
  for (let i = 0; i < 3; i++) {
    position = await page.evaluate(([tx, tz, altitude]) => {
      const g = window.game, x = tx * 500 + 250, z = tz * 500 + 250;
      const ground = g.terrain.heightAt(x, z), y = ground + altitude;
      const target = g.buildings.doorEnd - 14, dy = Math.max(0, y - 30);
      if (target <= dy) throw new Error(`Výška ${altitude} m je nad koncem LOD0 ${g.buildings.doorEnd} m.`);
      const ez = (tz + 1) * 500 + Math.sqrt(target ** 2 - dy ** 2);
      g.rig.update = () => { g.camera.position.set(x, y, ez); g.camera.lookAt(x, ground, z); };
      return [x, ez];
    }, [...tile, 100]);
    await settle(...position);
    await waitForSim(page, .3, Math.max(30_000, (.3) * 6000));
    const state = await page.evaluate(([tx, tz]) => {
      const g = window.game, d = g.buildings.tileDist(tx, tz, g.camera.position);
      return { distance: d, end: g.buildings.doorEnd };
    }, tile);
    if (Math.abs(state.distance - (state.end - 14)) < 1) break;
  }
  const measured = await countTile(page, key);
  assert.ok(measured.state.fading && measured.state.lod1, 'V pásu prolnutí musí být současně vidět LOD0 i LOD1.');
  console.log(`Pás prolnutí ${tileArg}: LOD0 ${measured.lod0Tris}, LOD1 ${measured.lod1Tris}, +${measured.tileCalls} draw callů.`);
  return { crossfade: { position, ...measured } };
};

await checkIprBuildingBatch({ label: `p6-q11-${tileArg.replace(',', '_')}`, tile, previous: [], ...test, inspect });

const baselinePath = process.argv.find(arg => arg.startsWith('--q11-baseline='))?.slice(15);
if (baselinePath) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const resultName = mode === 'davka' && noMulti ? 'davka-fallback' : mode;
  const batch = JSON.parse(readFileSync(`${out}/${resultName}.json`, 'utf8'));
  assert.deepEqual(batch.previous, baseline.previous, 'Geometrie dřívějších dávek je stejná.');
  assert.deepEqual(batch.door, baseline.door, 'Stávající vchod i jeho kóta zůstaly stejné.');
  if (mode === 'davka') {
    assert.notDeepEqual(batch.shape.near, baseline.shape.near, 'Dávka se musí projevit v LOD0.');
    assert.notEqual(batch.shape.far, baseline.shape.far, 'Dávka se musí projevit v LOD1.');
    const deltas = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
      calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
      lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
      lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
    }]));
    for (const [view, delta] of Object.entries(deltas)) assert.equal(delta.calls, 0, `${view}: změna draw callů`);
    console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(deltas));
    const geometryDelta = {
      lod0: batch.geometry.lod0 - baseline.geometry.lod0,
      lod1: batch.geometry.lod1 - baseline.geometry.lod1,
    };
    assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
    assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
    console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
    if (batch.observation?.crossfade && baseline.observation?.crossfade) {
      const base = baseline.observation.crossfade, measured = batch.observation.crossfade;
      const crossfade = { calls: measured.tileCalls - base.tileCalls,
        lod0: measured.lod0Tris - base.lod0Tris, lod1: measured.lod1Tris - base.lod1Tris };
      assert.equal(crossfade.calls, 0, 'Pás prolnutí: změna draw callů');
      console.log('A/B Δ pás prolnutí (draw cally / LOD0 / LOD1; mimo mez varianty B):', JSON.stringify(crossfade));
    }
  } else if (mode === 'chybi' || mode === 'chybny-hash') {
    assert.deepEqual(batch.shape, baseline.shape, 'Při výpadku se použije stejná náhradní geometrie jako na main.');
    assert.deepEqual(batch.geometry, baseline.geometry, 'Při výpadku zůstane geometrie dlaždice jako na main.');
  }
}
