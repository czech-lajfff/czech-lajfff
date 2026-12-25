// A/B T02 pro jedinou dlaždici Prahy 3; samotné kontroly provádí sdílený runner.
// Režimy: --mode=main|davka|chybi|chybny-hash, jednorázově také --no-multidraw.
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tile = [3, 0];
const data = decodeTile(readFileSync(new URL('../../public/data/world/t_3_0.bin', import.meta.url)));
const typeByKind = {
  shop: 'shop', cafe: 'cafe', restaurant: 'restaurant', hotel: 'hotel', hostel: 'hotel',
  pub: 'pub', bar: 'pub', fast_food: 'fast_food', museum: 'museum', theatre: 'theatre',
};
const entrances = data.pois.flatMap(poi => typeByKind[poi.k]
  ? [{ osm: poi.id, type: typeByKind[poi.k] }] : []);

await checkIprBuildingBatch({
  label: 'p3-t02',
  tile,
  previous: [],
  views: [
    ['den', [1790, null, 245], [1825, 20, 245]],
    ['strechy', [1790, 85, 245], [1825, 18, 245]],
    ['dalky', [1340, 180, 350], [1810, 20, 350]],
    ['letadlo', [1790, 320, 245], [1790, 0, 245]],
    ['hranice', [1985, null, 80], [2015, 18, 80]],
  ],
  routes: [[[1992.2, 82.2], [2005.4, 78.9]]],
  entrances,
});
