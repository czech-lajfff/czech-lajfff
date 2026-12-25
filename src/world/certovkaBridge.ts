import type { DeckSeg } from './bridgeEdges';

export const CERTOVKA_BRIDGE = 27629454;

type Point = readonly [x: number, z: number];

// Středy čel a kóty pochozích hran ze ZPS Praha. Místní metry a m Bpv, viz docs/IPR-3D-CERTOVKA.md.
const WEST: Point = [-983.79, 148.52];
const EAST: Point = [-973.99, 148.66];
const WEST_BANK: Point = [-998.8, 148.12];
const EAST_EDGE: Point = [-970.45, 148.30];
const EAST_BANK: Point = [-967.3, 147.4];

export function certovkaBridgeProfile(datum: number, ground: (x: number, z: number) => number) {
  const way = CERTOVKA_BRIDGE;
  const segment = ([ax, az]: Point, [bx, bz]: Point, ha: number, hb: number, hw = 1.25): DeckSeg => (
    { ax, az, bx, bz, ha, hb, hw, way }
  );
  const west = 188.60 - datum, east = 188.40 - datum, eastEdge = 188.23 - datum;
  return {
    span: segment(WEST, EAST, west, east, 2.15),
    west: segment(WEST_BANK, WEST, ground(...WEST_BANK) + 0.03, west),
    east: [
      segment(EAST, EAST_EDGE, east, eastEdge),
      segment(EAST_EDGE, EAST_BANK, eastEdge, ground(...EAST_BANK) + 0.03),
    ],
    // Herní náhrada podhledu pod nižším čelem. Vychází z rozměru člunu, viz doklad světlosti.
    underside: east - 0.20,
  };
}
