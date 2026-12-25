// OSM, ODbL: dva ověřené uzly na Žižkově. Export dlaždic zatím nezahrnuje sport ani leisure.
import { toLocal } from '../geo/proj';
import { tileKey, tileOf } from '../data/worldCodec.mjs';

export const gymDoors = [
  { id: 5168017348, lat: 50.0821569, lon: 14.4573253, k: 'fitness_centre' },
  { id: 1252116716, lat: 50.0857336, lon: 14.4507605, k: 'boxing' },
].map(({id,lat,lon,k}) => {
  const [x,z] = toLocal(lat,lon);
  return { id,x,z,k,tile: tileKey(...tileOf(x,z)), name: undefined };
});
