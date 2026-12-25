import { pointInRing } from '../core/util';
import type { AreaRec } from '../data/types';

// OSM landuse=grass přímo v dělicím pásu Vinohradské. Nejde o zeleň v okolí
// (parky za chodníkem ani plochy uvnitř obratiště nejsou krytem koleje).
const vinohradska = new Set([854265358, 854265359, 854265362]);

export function grassTrackMask(areas: AreaRec[]) {
  const strips = areas.filter(a => a.k === 'grass' && vinohradska.has(a.id));
  if (!strips.length) return undefined;
  return (x: number, z: number) => strips.some(a => pointInRing(x, z, a.p) && !a.holes?.some(h => pointInRing(x, z, h)));
}
