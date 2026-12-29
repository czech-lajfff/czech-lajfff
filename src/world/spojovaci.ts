// Spojovací pod nádražím Praha-Libeň. Společná osa mezi vozovkami OSM
// 27994517 a 24558439. Niveleta interpolovaná mezi příjezdy v DMR.
// Hrubá mřížka prokládá vozovku náspem. Zářez musí končit před opěrami
// železnice, jinak by se snížily i nájezdy na železniční mosty.
const along = (x: number, z: number) => 0.802 * (x - 4544) + 0.597 * (z + 1642);
const across = (x: number, z: number) => 0.597 * (x - 4544) - 0.802 * (z + 1642);
export const inSpojovaci = (x: number, z: number) => x > 4470 && x < 4620 && z > -1700 && z < -1580;

export function spojovaciFloor(x: number, z: number, original: number) {
  const s = along(x, z), d = Math.abs(across(x, z));
  const weight = Math.max(0, Math.min(1, (18 - d) / 4, (68 - Math.abs(s)) / 20));
  return original + Math.min(0, 15.6 + 0.012 * s - original) * weight;
}

type Point = { x: number; z: number };
export const spojovaciArea = {
  x0: 4470, x1: 4620, z0: -1700, z1: -1580,
  cuts: [
    ...[-18, -14, 14, 18].map(d => (p: Point) => across(p.x, p.z) - d),
    ...[-68, -48, 48, 68].map(s => (p: Point) => along(p.x, p.z) - s),
  ],
};

// Krátké úseky kolejí začínají výhybkou nad vozovkou. Jejich koncové
// výšky se řídí sousedními průběžnými kolejemi, nikoli dnem zářezu.
export function libenRailHeight(x: number, z: number, original: number) {
  const d = Math.abs(across(x, z));
  if (d >= 18 || Math.abs(along(x, z)) > 68) return original;
  return original + Math.max(0, 22.2 - original) * Math.min(1, (18 - d) / 4);
}
