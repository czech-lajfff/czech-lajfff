// DTM Praha 2, ZPS 100021437293 a 100026044103. Hrana horního
// chodníku, jehož výšku v DMR po 10 m stáhne dolní náplavka.
type Point = { x: number; z: number };
const offset = ({ x, z }: Point) => x + 455.4 - (z - 2258) * 0.16;
export const vytonBankArea = {
  x0: -480,
  x1: -420,
  z0: 2220,
  z1: 2300,
  cuts: [
    ...[-3.4, -2, 2, 5].map((d) => (p: Point) => offset(p) - d),
    (p: Point) => p.z - 2240,
    (p: Point) => p.z - 2280,
  ],
};
export function vytonBank(x: number, z: number, y: number) {
  const d = offset({ x, z });
  const w = Math.min(1, (z - 2220) / 20, (2300 - z) / 20, (d + 3.4) / 1.4, (5 - d) / 3);
  return w > 0 ? y + w * (7.1 - y) : y;
}

// Západní řez sleduje osu mezi X −880 a −870. Hrany středního metru
// odpovídají rozhraní obou výšek v první řadě mostovky.
const across = (x: number, z: number) => z - 2389.9 + 0.74 * (x + 880);
export const smichovJoinArea = {
  x0: -890,
  x1: -870,
  z0: 2370,
  z1: 2410,
  cuts: [-8, -5.6, -0.5, 0.5, 5.6, 8].map((d) => (p: Point) => across(p.x, p.z) - d),
};
export function smichovJoin(x: number, z: number, y: number, north: number, south: number) {
  const u = across(x, z);
  const weight = Math.min(1 - Math.abs(x + 880) / 10, (8 - Math.abs(u)) / 2.4);
  const target = north + Math.max(0, Math.min(1, u + 0.5)) * (south - north);
  return weight > 0 ? y + weight * (target - y) : y;
}
