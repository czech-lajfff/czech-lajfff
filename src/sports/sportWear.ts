// Oblečení soupeře při sportu z generátoru postav: běžecké tričko, kraťasy a tenisky, v chladu mikina na zip a tepláky.
import type { AvatarOpts } from '../player/Avatar';
import { archetypeIndex, CUT } from '../people/archetypes';
import { dressTemp, generatePerson, type DressWeather } from '../people/generator';
import { PART } from '../people/rig';

/** pod touto pocitovou teplotou (°C) se hraje v mikině a teplácích */
export const TRACKSUIT_BELOW = 13;

/** Vzhled dospělého hráče podle semínka; počasí mění jen oblečení, člověk zůstává stejný. */
export function sportLook(seed: number, weather: DressWeather): AvatarOpts {
  const look = generatePerson(seed, { temp: 20 }, 'adult', 'local', 'run'), palette = [...look.palette], warm = dressTemp(weather, false) >= TRACKSUIT_BELOW;
  if (!warm) { palette[PART.SLEEVE] = palette[PART.TOP]; palette[PART.SHIN] = palette[PART.BOTTOM]; }
  return {
    arch: archetypeIndex(look.body, warm ? CUT.CASUAL : CUT.JACKET /* mikina na zip; dlouhý rukáv CASUAL má v Ultra límec a knoflíky */), palette,
    detail: look.wear && { wear: { ...look.wear, fabric: warm ? 'cotton' : 'knit', closed: !warm, pattern: 'plain', tank: false, trousers: 'chino', sock: 'ankle', head: null, sunglasses: false } },
  };
}
