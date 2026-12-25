import { importChmiHourly } from '../../sim/chmiHourly';
import { floodSource, type FloodYear } from './floodSources';
import { spatialFloodReference } from './floodSpatial';
import august2002 from './chuchle-2002.json';
import june2013 from './chuchle-2013.json';

const archives = { 2002: august2002, 2013: june2013 };

/** Průvodce archivem, nikoli scénář připojený ke hře. HH je stav nad místní nulou, nikoli kóta. */
export function floodScenario(year: FloodYear) {
  const definition = floodSource(year);
  const archive = importChmiHourly(archives[year], definition.start, definition.end);
  return { ...definition, hydro: { ...archive, provenance: 'measurement' }, spatial: spatialFloodReference(year) } as const;
}
