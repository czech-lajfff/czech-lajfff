// Mostek „Pod Karlovým mostem“ na Kampu má vlastní vozovku i předpolí (world/kampaPaving.ts). Pásy ulic pod ní by z ní
// vyčnívaly, proto se z nich její plocha vyřízne: napojí se kolmo na osu 7,8 m za oběma konci mostku.
import { KAMPA_AXIS, KAMPA_END } from '../world/kampaPaving';
import { deckFrame } from '../world/bridgeEdges';
import type { Point } from './platformProfile';

const BRIDGE = 28702005;
/** Přechod kreslí model mostku. */
export const KAMPA_CROSSING = 1446735349;

const { length: L, ux, uz } = deckFrame(KAMPA_AXIS.ax, KAMPA_AXIS.az, KAMPA_AXIS.bx, KAMPA_AXIS.bz);
/** jižní předpolí je široké jako mostek, severní na západ 3,85 m a na východ 3,55 m (kampaNorth.ts) */
const SOUTH = 3, WEST = -3.85, EAST = 3.55;
const quad = (s0: number, s1: number, n0: number, n1: number): Point[] =>
  [[s0, n0], [s1, n0], [s1, n1], [s0, n1]].map(([s, n]) => [KAMPA_AXIS.ax + s * ux - n * uz, KAMPA_AXIS.az + s * uz + n * ux]);

/** hrana koryta Čertovky pod Karlovým mostem (OSM 19221) a šířka koruny zdi se zábradlím */
const WALL = { ax: -971.5, az: 69.4, bx: -949.3, bz: 43.3 }, CROWN = 0.4;
/** Schody 487536673 a pěšina 1446735348 vedou po hraně koryta, jejich pás by přečníval přes korunu zdi nad vodu. */
const WALL_PATHS: readonly number[] = [487536673, 1446735348];

/** Plochy, které na mostku a předpolích kreslí jeho model; jen v dlaždici s mostkem. */
export function kampaCuts(roads: readonly { id: number }[]): Point[][] {
  if (!roads.some(r => r.id === BRIDGE)) return [];
  // půl metru přesahu na mostek: osa ulice se u jeho konců láme
  return [quad(-KAMPA_END, 0.5, -SOUTH, SOUTH), quad(L - 0.5, L + KAMPA_END, WEST, EAST)];
}

/** Pruh od koruny zdi nad vodu, kam pěší cesty nesmějí. */
export function kampaWallCut(roads: readonly { id: number }[]): Point[] | null {
  if (!roads.some(r => WALL_PATHS.includes(r.id))) return null;
  const { length, ux: wx, uz: wz } = deckFrame(WALL.ax, WALL.az, WALL.bx, WALL.bz);
  const at = (s: number, n: number): Point => [WALL.ax + s * wx - n * wz, WALL.az + s * wz + n * wx];
  // vlevo od směru hrany je souš
  return [at(length - 16, -CROWN), at(length, -CROWN), at(length, 4), at(length - 16, 4)];
}
