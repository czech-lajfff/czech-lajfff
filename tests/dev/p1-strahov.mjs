// Strahovská dávka. Reprodukce v dočasné kopii: docs/IPR-p1-strahov.md.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

if (!process.argv.some(arg => arg.startsWith('--mode='))) process.argv.push('--mode=main');

await checkIprBuildingBatch({
  label: 'p1-strahov',
  tile: [-5, 0],
  previous: [],
  views: [
    ['cesta', [-2166, null, 175], [-2174, 108, 164]],
    ['zahrada', [-2187, 115, 177], [-2174, 109, 164]],
    ['valba', [-2159, 133, 149], [-2174, 109, 164]],
    ['hrana', [-2160, 153, -8], [-2174, 109, 164]],
  ],
  ridges: [[-2172.7, 112.3, 165.4]],
  routes: [
    [[-2177.9, 159.2], [-2174, 156], [-2170.6, 160.7]], // Opravená kratší pěšina podél kláštera k domu.
    [[-2158.9, 136], [-2141.6, 155.7], [-2137.5, 165.9]],
  ],
  entrances: [{ osm: 3393811969, type: 'cafe' }, { osm: 3393811967, type: 'cafe' }],
});
