// --mode=main na výchozích datech; --mode=davka pouze v dočasné kopii se sondou čp. 232.
import { batch } from '../../tools/ipr-3d/candidates/p1-hrad-vychod.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

await checkIprBuildingBatch({
  label: 'p1-hrad-vychod',
  tile: batch.tile,
  previous: [],
  views: [
    ['ulice', [-738, null, -869], [-753, 54, -859]],
    ['vychod', [-726, 63, -845], [-753, 54, -859]],
    ['zapad', [-774, 70, -885], [-753, 54, -859]],
    ['hranice', [-746, 83, -1005], [-753, 53, -859]],
  ],
  ridges: [[-751, 59.7, -859.3]],
  // U čp. 232 nejsou interaktivní dveře. Konec cesty je před severovýchodním průčelím.
  route: [[-765, -876], [-751, -876], [-744, -873], [-741, -870], [-745.5, -867.5]],
});
