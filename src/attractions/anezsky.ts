import type { Places } from '../activities/Places';
import { t } from '../i18n';
import type { Attractions } from './Attractions';
import { buildAnezskyConvent } from '../interiors/anezskyConvent';

/** OSM tourism=museum node for the National Gallery’s Convent of St Agnes. */
const ANEZSKY_POI = 3926969670;
const ANEZSKY_POINT = { lat: 50.0922573, lon: 14.4239939 } as const;
const ANEZSKY_INTERIOR = 'anezsky';

export function registerAnezsky(a: Attractions, places: Places): void {
  a.deps.interiors.custom.set(ANEZSKY_INTERIOR, buildAnezskyConvent(a.ctx));
  places.venueDoors.set(ANEZSKY_POI, {
    ...ANEZSKY_POINT,
    snap: true,
    name: () => t('anezh.name'),
    open: (door) => a.openDoor({
      venue: 'anezsky',
      ...ANEZSKY_POINT,
      interior: ANEZSKY_INTERIOR,
      x: door.x,
      z: door.z,
    }),
  });
}
