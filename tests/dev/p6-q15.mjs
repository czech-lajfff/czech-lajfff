// A/B Q15 přes sdílenou kontrolu dávek IPR 3D; přepínače --mode= a --no-multidraw přebírá knihovna.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tiles = [[-7, -8], [-8, -7], [-9, -6], [-10, -4]];
const args = process.argv.slice(2);
const opt = (key, fallback) => args.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;
const mode = opt('mode', 'davka');
const customOut = opt('out', null);
const baseline = opt('srovnat', null);
const carried = args.filter(a => !/^--(?:mode|out|srovnat)=/.test(a));

for (const tile of tiles) {
  const [tx, tz] = tile;
  if (tx === -7 && tz === -8 && mode !== 'main') {
    console.log('Dlaždice -7/−8: žádný kandidát neprošel párováním; dávka ani chybový požadavek neexistují.');
    continue;
  }
  const cx = tx * 500 + 250, cz = tz * 500 + 250;
  const label = `p6-q15-${tx}_${tz}`;
  const out = customOut ? `${customOut}/${tx}_${tz}` : `test-results/p6-q15/${tx}_${tz}`;
  const reference = baseline ?? (mode === 'davka' ? `test-results/p6-q15/${tx}_${tz}/main.json` : null);
  process.argv = [process.argv[0], process.argv[1], ...carried, `--mode=${mode}`, `--out=${out}`,
    ...(reference ? [`--srovnat=${reference}`] : [])];
  const views = [
    ['den', [cx, null, cz], [cx + 25, 20, cz]],
    ['strechy', [cx, 85, cz], [cx + 25, 18, cz]],
    ['dalky', [cx - 450, 180, cz + 220], [cx, 20, cz]],
    ['letadlo', [cx, 320, cz], [cx, 0, cz]],
    ['hranice', [tx * 500 + 490, 20, cz], [tx * 500 + 510, 20, cz]],
  ];
  const isInteriorTile = tx === -10 && tz === -4;
  await checkIprBuildingBatch({
    label, tile, previous: [], views,
    // Cesta U Jenerálky přechází přes x = −4 500 mezi dlaždicemi −10/−4 a −9/−4.
    routes: isInteriorTile ? [[[-4512, -1500], [-4488, -1500]]] : [],
    entrances: isInteriorTile ? [{ osm: 3574206723, type: 'shop' }] : undefined,
  });
  if (mode === 'davka' && reference) {
    const resultName = carried.includes('--no-multidraw') ? 'davka-fallback' : 'davka';
    const result = JSON.parse(readFileSync(`${out}/${resultName}.json`, 'utf8'));
    const main = JSON.parse(readFileSync(reference, 'utf8'));
    const deltaLod0 = result.geometry.lod0 - main.geometry.lod0;
    const deltaLod1 = result.geometry.lod1 - main.geometry.lod1;
    console.log(`Celá dlaždice ${tx}/${tz}: změřeno ΔLOD0 ${deltaLod0}, ΔLOD1 ${deltaLod1}.`);
    assert.ok(Math.max(deltaLod0, deltaLod1) <= 2000,
      `${tx}/${tz}: max(ΔLOD0, ΔLOD1) = ${Math.max(deltaLod0, deltaLod1)} > 2 000`);
  }
}
