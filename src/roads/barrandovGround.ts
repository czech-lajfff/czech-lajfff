import type { RoadRec } from '../data/types';

// Na západním konci K Barrandovu už povrch od poslední opěry
// vykresluje deska. Stejný řez potřebuje síť vozovek i malba terénu.
export function barrandovGround(r: RoadRec): RoadRec {
  if (r.id === 1276552595) return { ...r, p: r.p.slice(0, 8) };
  if (r.id === 962420209) return { ...r, p: r.p.slice(4) };
  if (r.id === 926293978) return { ...r, bridge: 1 };
  return r;
}
