import { toLocal } from '../geo/proj';
import type { BeerGardenId } from './beerGardenLogic';

interface Piece { x: number; z: number; h: number }
interface GardenPlace {
  id: BeerGardenId;
  stall: Piece;
  tables: Piece[];
}

function place(id: BeerGardenId, lat: number, lon: number, heading: number, stall: [number, number, number], rows: readonly [number, number, number, number?][]): GardenPlace {
  const [x, z] = toLocal(lat, lon);
  return {
    id, stall: { x: x + stall[0], z: z + stall[1], h: stall[2] },
    tables: rows.flatMap(([dx, dz, n, first = 0]) => Array.from({ length: n }, (_, i) => ({
      x: x + dx + (first + i) * 2.9 * Math.cos(heading), z: z + dz - (first + i) * 2.9 * Math.sin(heading), h: heading,
    }))),
  };
}

// Letenské sady: mezi zámečkem (OSM 25401471), kioskem a jižní pěšinou.
// Riegrovy sady: jižní dvůr, mimo průchod 312378767 a stávající stolky severozápadně od cesty 172996213.
export const BEER_GARDENS = [
  place('letna', 50.09618, 14.42530, 0.18, [-5, -6.5, 0.18], [
    [0, -4.5, 8], [-5, 0, 5], [12, -0.5, 5], [-5, 5.2, 8], [-4, 10.4, 6],
  ]),
  place('riegrovy', 50.08049, 14.44264, 0.31, [18.5, 31.7, Math.PI + 0.31], [
    // V řadách po stranách průchodu 312378767 jsou mezery; 4. hodnota posouvá začátek řady.
    [-6, 12, 3], [-1, 16, 2], [3, 21, 1], [6.5, 26, 1], [10, 31, 2],
    [28, 11, 1, 1], [28, 16, 2, 1], [28, 21, 2, 2], [25, 30, 5], [24, 35, 5],
  ]),
];

/** Původní zahrádka z OSM v západní části areálu v Riegrových sadech. Její výbavu neměníme. */
export function beerTerraceAt(x: number, z: number): BeerGardenId | undefined {
  const [cx, cz] = RIEGROVY_TERRACE;
  if (x >= cx - 25 && x <= cx + 4 && z >= cz - 15 && z <= cz + 5) return 'riegrovy';
}

const RIEGROVY_TERRACE = toLocal(50.08049, 14.44264);
