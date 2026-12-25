// A/B R16 přes sdílenou kontrolu dávek IPR 3D.
// --tile=-8,8 | -11,4 | -5,10 | -10,6; --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { countTile, crossfadeView } from './lib/ipr-tile-count.mjs';

const cases = new Map([
  ['-8,8', {
    views: [
      ['den', [-3750, null, 4250], [-3720, 20, 4250]],
      ['strechy', [-3750, 85, 4250], [-3720, 18, 4250]],
      ['dalky', [-4250, 180, 4250], [-3740, 20, 4250]],
      ['letadlo', [-3750, 320, 4250], [-3750, 0, 4250]],
      ['hranice', [-3780, null, 4492], [-3820, 18, 4510]],
    ],
    // Pěšina 324607034 překračuje severní hranici z = 4 500 mezi −8/8 a −8/9.
    routes: [[[-3715, 4464.5], [-3791.8, 4499.7], [-3829.4, 4512.6]]],
  }],
  ['-11,4', {
    views: [
      ['den', [-5250, null, 2250], [-5220, 20, 2250]],
      ['strechy', [-5250, 85, 2250], [-5220, 18, 2250]],
      ['dalky', [-5750, 180, 2250], [-5240, 20, 2250]],
      ['letadlo', [-5250, 320, 2250], [-5250, 0, 2250]],
      ['hranice', [-5492, null, 2320], [-5520, 18, 2310]],
    ],
    // Pěšina 389071124 překračuje západní hranici x = −5 500 mezi −11/4 a −12/4.
    routes: [[[-5481.6, 2326.5], [-5500.6, 2315.7], [-5523.9, 2314.3]]],
    entrances: [{ osm: 4992641025, type: 'restaurant' }, { osm: 14133789094, type: 'bar' }],
  }],
  ['-5,10', {
    views: [
      ['den', [-2250, null, 5250], [-2220, 20, 5250]],
      ['strechy', [-2250, 85, 5250], [-2220, 18, 5250]],
      ['dalky', [-2750, 180, 5250], [-2240, 20, 5250]],
      ['letadlo', [-2250, 320, 5250], [-2250, 0, 5250]],
      ['hranice', [-2508, null, 5090], [-2530, 18, 5100]],
    ],
    // Pěšina 404297731 překračuje západní hranici x = −2 500 mezi −5/10 a −6/10.
    routes: [[[-2490, 5090.3], [-2499, 5092.1], [-2506.7, 5094.2], [-2513.6, 5099.7]]],
    entrances: [
      { osm: 296711388, type: 'shop' }, { osm: 372657264, type: 'fast_food' },
      { osm: 4438779796, type: 'pub' }, { osm: 5499771358, type: 'restaurant' },
    ],
  }],
  ['-10,6', {
    views: [
      ['den', [-4750, null, 3250], [-4720, 20, 3250]],
      ['strechy', [-4750, 85, 3250], [-4720, 18, 3250]],
      ['dalky', [-5250, 180, 3250], [-4740, 20, 3250]],
      ['letadlo', [-4750, 320, 3250], [-4750, 0, 3250]],
      ['hranice', [-4975, null, 3008], [-4975, 18, 2988]],
    ],
    // Pěšina 164921095 překračuje jižní hranici z = 3 000 mezi −10/6 a −10/5.
    routes: [[[-5000.6, 3004.5], [-4981.4, 2999.1]]],
  }],
]);

const opt = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const tileArg = opt('tile') ?? '-8,8';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá dlaždice R16: ${tileArg}.`);
const mode = opt('mode') ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = opt('out') ?? 'test-results/p5-r16';
const tile = tileArg.split(',').map(Number);
// U −10/6 je terén tak vysoko, že sdílený 250m pohled neleze do LOD pásu;
// zachováme sdílené měření a zkontrolujeme totéž z 50 m nad terénem.
const customCrossfade = tileArg === '-10,6' && ['main', 'davka'].includes(mode) && !noMulti;
if (customCrossfade) process.argv.push('--bez-prolnuti');
const inspect = customCrossfade ? async (page, { key }) => {
  const settle = (x, z) => page.waitForFunction(([x, z, key]) => {
    const g = window.game;
    return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
  }, [x, z, key], { timeout: 90_000 });
  const eye = await crossfadeView(page, tile, { altitude: 50, settle });
  const fade = await page.evaluate(key => {
    const g = window.game, b = g.buildings, t = g.world.tiles.get(key);
    b.updateLod(g.camera.position.clone().set(t.rect.minX - b.doorEnd + 14, 32,
      (t.rect.minZ + t.rect.maxZ) / 2), 1800, b.doorEnd);
    const lod = b.activeDoors.find(d => d.key === key);
    return !!lod && lod.steps > 0 && lod.steps < 16 && b.tiles.get(key).meshes.some(m => m.visible) &&
      window.iprLodBlock(key).visible;
  }, key);
  assert.ok(fade, 'V pásu prolnutí musí být viditelné obě úrovně LOD.');
  const counts = await countTile(page, key);
  return { crossfade: { eye, ...counts, fade } };
} : undefined;
await checkIprBuildingBatch({ label: `p5-r16-${tileArg.replace(',', '_')}`, tile, previous: [], ...test, inspect });

const baselinePath = opt('srovnat');
if (mode === 'davka' && baselinePath) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const result = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const views = Object.fromEntries(Object.keys(result.counts).map(view => [view, {
    calls: result.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: result.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: result.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const geometry = {
    lod0: result.geometry.lod0 - baseline.geometry.lod0,
    lod1: result.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometry.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometry.lod0} > 2 000.`);
  assert.ok(geometry.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometry.lod1} > 2 000.`);
  for (const [view, delta] of Object.entries(views)) {
    assert.equal(delta.calls, 0, `${view}: dávka nesmí přidat draw call.`);
    assert.ok(delta.lod0 <= 2_000, `${view}: ΔLOD0 = ${delta.lod0} > 2 000.`);
    assert.ok(delta.lod1 <= 2_000, `${view}: ΔLOD1 = ${delta.lod1} > 2 000.`);
  }
  console.log('A/B Δ pohledů (draw cally / LOD0 / LOD1):', JSON.stringify(views));
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometry));
  const crossfade = result.crossfade ?? result.observation?.crossfade;
  const baseCrossfade = baseline.crossfade ?? baseline.observation?.crossfade;
  if (crossfade && baseCrossfade) console.log('A/B Δ pásu prolnutí:', JSON.stringify({
    lod0: crossfade.lod0Tris - baseCrossfade.lod0Tris,
    lod1: crossfade.lod1Tris - baseCrossfade.lod1Tris,
    sum: crossfade.tileTris - baseCrossfade.tileTris,
  }));
}
