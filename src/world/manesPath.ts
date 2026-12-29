// Osa kryté stezky 1150751902 a navazujících cest 1135711048, 28701759
// (© přispěvatelé OpenStreetMap, ODbL). Výška je modelová, OSM maxheight neuvádí.
type Point = { x: number; z: number };
export const inManesPath = (x: number, z: number) => x > -720 && x < -680 && z > -283.8 && z < -225.2 && Math.abs(x - axis(z)) < 2.9;
function axis(z: number) {
  if (z < -262.2) return -696.9 - (z + 262.2) * 4.6 / 12.6;
  if (z > -243) return -705.2 - (z + 243) * 6.2 / 17.8;
  return -696.9 - (z + 262.2) * 8.3 / 19.2;
}
// U západního nástupu chodníku 195740885 začíná deska až za uzlem.
// Západní svah proto končí pod deskou, dno průchodu si zachová šířku.
function westEdge(z: number) {
  return -2.9 + 0.6 * Math.max(0, Math.min(1, (z + 251) / 3, (-243 - z) / 3));
}
export const manesPathArea = {
  x0: -720, x1: -680, z0: -290, z1: -220,
  cuts: [
    ...[-283.8, -274.8, -265.6, -262.2, -251, -248, -246, -243, -234, -225.2].map(z => (p: Point) => p.z - z),
    (p: Point) => p.x - axis(p.z) - westEdge(p.z),
    ...[-2.9, -1.65, 1.65, 2.9].map(x => (p: Point) => p.x - axis(p.z) - x),
  ],
};
export function manesPathHeight(x: number, z: number, ground: number) {
  const offset = x - axis(z), west = westEdge(z);
  const blend = Math.min(1, (z + 283.8) / 21.6, (-225.2 - z) / 17.8,
    (offset - west) / (-1.65 - west), (2.9 - offset) / 1.25);
  return blend > 0 ? ground + blend * (0.18 - ground) : ground;
}
