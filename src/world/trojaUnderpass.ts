// Druhá cyklostezka 305916019 vede pod stejným nájezdem jako 394315787.
// Osa podle OSM (© přispěvatelé OpenStreetMap, ODbL). Mřížka DMR po 10 m
// v sobě mísí dno s náspem. Výška dna je odhad pro průchod pod kolejemi.
type Point = { x: number; z: number };
function axis(x: number) {
  if (x < 999.4) return -2888.5 - (x - 999.4) * 1.4 / 8.7;
  if (x > 1035.4) return -2898.9 - (x - 1035.4) * 11 / 37.1;
  return -2888.5 - (x - 999.4) * 10.4 / 36;
}

export const inTrojaUnderpass = (x: number, z: number) =>
  x > 991 && x < 1065 && z > -2913 && z < -2882 && Math.abs(z - axis(x)) < 4.5;

export function trojaFloor(x: number, z: number, ground: number) {
  const weight = Math.min(1, (x - 991) / 9, (1065 - x) / 29, (4.5 - Math.abs(z - axis(x))) / 2.7);
  return ground + Math.max(0, weight) * Math.min(0, -3.85 - ground);
}

export const trojaUnderpassArea = {
  x0: 990, x1: 1070, z0: -2920, z1: -2880,
  cuts: [
    ...[991, 996, 999.4, 1000, 1035.4, 1036, 1045, 1055, 1065].map(x => (p: Point) => p.x - x),
    ...[-4.5, -1.8, 1.8, 4.5].map(d => (p: Point) => p.z - axis(p.x) - d),
  ],
};
