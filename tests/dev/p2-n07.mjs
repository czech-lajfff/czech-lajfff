// Dávka N07: IPR Praha 2, dlaždice 0/3. Main/dávka/404/hash používají stejné pevné kamery.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

await checkIprBuildingBatch({
  label: 'p2-n07',
  tile: [0, 3],
  previous: [],
  views: [
    ['den-karlovo', [214, null, 1809], [247, 23, 1780]],
    ['den-ustav', [145, 68, 1541], [138, 21, 1508]],
    ['dalky-letadlo', [260, 220, 1770], [256, 8, 1750]],
    ['hranice-vychod', [492, null, 1802], [509, 18, 1802]],
  ],
  routes: [
    [[2, 1746.4], [-9, 1746.4]],
  ],
  entrances: [
    { osm: 359948171, type: 'restaurant' },
    { osm: 3461510156, type: 'hotel' },
    { osm: 3372830199, type: 'cafe' },
    { osm: 13468165523, type: 'restaurant' },
    { osm: 13970682283, type: 'restaurant' },
    { osm: 2865756512, type: 'shop' },
  ],
});
