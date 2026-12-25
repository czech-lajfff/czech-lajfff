// Herní stanoviště (lokální metry); na mostě podél severního parapetu, mimo osu chůze.
export const BUSKERS = [
  { act: 'jazz', x: -684, z: 114.6, heading: -0.18, tip: 50 },
  { act: 'portrait', x: -888, z: 73.4, heading: -0.28, tip: 20 },
  { act: 'puppet', x: 10, z: 16, heading: -1.5, tip: 10 },
  { act: 'guitar', x: -118.5, z: -183, heading: -1.2, tip: 20 },
] as const;
export type Stand = typeof BUSKERS[number];
export const TRIO_SPACING = 1.18;
export const STAND_RADIUS = 52;

/** Umělci přicházejí postupně; v chladných měsících je sezóna kratší.
 * Srážky pod setinu jsou jen doznívání interpolace počasí. */
export function performing(act: Stand['act'], hour: number, month: number, precipitation: number): boolean {
  const summer = month >= 4 && month <= 10;
  if (precipitation >= 0.01 || hour < (summer ? 9 : 11) || hour >= (summer ? 20 : 16)) return false;
  switch (act) {
    case 'portrait': return true;
    case 'jazz': return hour >= 12;
    case 'puppet': return summer && hour >= 11 && hour < 18;
    case 'guitar': return hour >= 10 && summer;
  }
}
