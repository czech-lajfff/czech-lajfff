import { EDGE } from '../../src/data/roadCodec.mjs';

/** Směr pro kola vůči pořadí uzlů OSM. Výslovný režim kola má přednost. */
export function bicycleDirections(tags, roadOneway) {
  switch (tags['oneway:bicycle']) {
    case 'yes':
    case '1':
    case 'true':
      return EDGE.BIKE_F;
    case '-1':
    case 'reverse':
      return EDGE.BIKE_B;
    case 'no':
      return EDGE.BIKE_F | EDGE.BIKE_B;
  }
  // Starší značení protisměrného pruhu na téže cestě.
  const legacyContraflow = [tags.cycleway, tags['cycleway:left'], tags['cycleway:right']]
    .some(value => /^opposite(?:_|$)/.test(value ?? ''));
  if (legacyContraflow || roadOneway === 0) return EDGE.BIKE_F | EDGE.BIKE_B;
  return roadOneway === 1 ? EDGE.BIKE_F : EDGE.BIKE_B;
}
