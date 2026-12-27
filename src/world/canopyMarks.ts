import type { RoadRec, TileData } from '../data/types';
import { FURN_KINDS } from '../data/worldCodec.mjs';
import type { PlacedBuilding } from './buildingGeometry';
import { canopyPosts, isOpenCanopy, standsUnder } from './openCanopy';

const SHELTER = FURN_KINDS.indexOf('shelter');

/**
 * Střechy bez stěn: sloupky mimo cesty, koleje a zdi domů. Přístřešek z mobiliáře na témže místě má přednost.
 * `passages` = průjezdy celého města: cesta pod střechou bývá uložená v sousední dlaždici, kterou worker při stavbě nemá.
 */
export function markCanopies(t: Pick<TileData, 'roads' | 'rails' | 'furn'>, placed: PlacedBuilding[], inOther: (x: number, z: number, self: number) => boolean, passages: readonly RoadRec[], floor?: (x: number, z: number) => number | null): void {
  const f = t.furn, ways = [...t.roads, ...passages, ...t.rails.filter((r) => r.t !== 'platform').map((r) => ({ ...r, w: 3 }))];
  placed.forEach((info, i) => {
    if (!isOpenCanopy(info.rec)) return;
    let twin = false;
    if (f) for (let k = 0; k + 3 < f.length && !twin; k += 4) twin = f[k + 2] === SHELTER && standsUnder(info.rec.p, f[k], f[k + 1]);
    const terrain = info.streetHeight;
    if (floor && terrain && !twin) info.streetHeight = (x, z) => floor(x, z) ?? terrain(x, z);
    info.canopyPosts = twin ? null : canopyPosts(info.rec, ways, (x, z) => inOther(x, z, i));
  });
}
