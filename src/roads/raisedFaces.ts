// Výběr ploch silnic nad terénem pro `Collision.groundAt` (world/raisedRoads.ts). Bez three.js, běží ve workeru silnic.
import { BANK_CROWN, BANK_EDGE, KIND, RAIL_HEAD, terrainSurface, TRAM_LIFT, type RoadGeo, type TerrainGrid } from './roadGeometry';
import { sampleHeight } from '../world/heightfield';
import { streetNear } from '../world/streetCut';
import { RAISED_GRID, type RaisedFaces } from '../world/raisedRoads';
import { buildRoofIndex } from '../world/roofIndex';
import { carriageLift, CROSSING_LIFT, FOOTWAY_LIFT, PEDESTRIAN_LIFT, SIDEWALK_LIFT } from './surfaceLevels';

/** plocha o tolik nad obvyklým odstupem od terénu už se počítá (m) */
const RAISED = 0.02;

/** odstup pásu od terénu, který si volající přičítají sami; třídu vozovky geometrie nenese, střed je do 1,4 cm */
const ROAD = (carriageLift('motorway') + carriageLift('service')) / 2;
const LIFT: Record<number, number> = {
  [KIND.carriage]: ROAD, [KIND.nonAsphalt]: ROAD, [KIND.sidewalk]: ROAD + SIDEWALK_LIFT, [KIND.mosaic]: ROAD + SIDEWALK_LIFT,
  [KIND.tram]: TRAM_LIFT, [KIND.footway]: FOOTWAY_LIFT, [KIND.pedestrian]: PEDESTRIAN_LIFT,
  // Přechod přesahuje vozovku k obrubníku a v křižovatce může být jedinou plochou nad terénem.
  [KIND.zebra]: CROSSING_LIFT,
};

/** odstup koruny opěrné zídky, stejný jako u chodníku; pod ní je už zem ulice, bez ní by postava na zídce propadla */
const CROWN = ROAD + SIDEWALK_LIFT, SUNK = 0.4;

/** střed hlavy kolejnice a polovina její šířky napříč pásem (m) */
const HEAD = (RAIL_HEAD.from + RAIL_HEAD.to) / 2, HEAD_HALF = (RAIL_HEAD.to - RAIL_HEAD.from) / 2 + 0.01;

/** těžiště, vrcholy a středy hran trojúhelníku */
const PROBES = [[1, 0], [0, 1], [0, 0], [0.5, 0.5], [0.5, 0], [0, 0.5], [1 / 3, 1 / 3]] as const;

/** hlava kolejnice je jen kresba, jezdí se po pásu pod ní */
export const railHead = (kind: number, u: number): boolean => kind === KIND.tram && Math.abs(Math.abs(u) - HEAD) < HEAD_HALF;
/** koruna opěrné zídky nebo dlážděný okraj na jejím místě */
const bankCrown = (g: RoadGeo, t: number): boolean => { const code = g.road[g.index[t] * 4 + 3]; const kind = (code >> 8) & 15; return kind === KIND.curb && (code & 7) === BANK_CROWN || kind === KIND.sidewalk && (code & 7) === BANK_EDGE; };

/**
 * Odstup kreslené plochy od výšky, kterou má z trojúhelníku `t` `Collision.groundAt`; undefined = plocha ve výběru není. Vybírá
 * se jen u ulic se srovnanou výškou, kde má zem v kolizích nakreslenou výšku; jinde by na kraji plochy byl schod, který není vidět.
 * Koruna opěrné zídky se vybírá i mimo ně, kromě míst, kde je zem v kolizích hluboko pod nakreslenou.
 */
export function raisedLift(g: RoadGeo, t: number, grid: TerrainGrid): number | undefined {
  const P = g.position, I = g.index, v0 = I[t] * 4, kind = (g.road[v0 + 3] >> 8) & 15, crown = bankCrown(g, t), lift = crown ? CROWN : LIFT[kind];
  if (lift === undefined || railHead(kind, g.road[v0])) return undefined;
  const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
  // svislé čelo není plocha k chůzi
  if (Math.abs((P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2])) < 1e-4) return undefined;
  const near = Math.min(streetNear(grid.cut, P[a], P[a + 2]), streetNear(grid.cut, P[b], P[b + 2]), streetNear(grid.cut, P[c], P[c + 2]));
  if (!crown && near < 1) return undefined;
  let own: number | undefined;
  for (const [u, v] of PROBES) {
    const w = 1 - u - v, y = P[a + 1] * u + P[b + 1] * v + P[c + 1] * w - lift - RAISED, x = P[a] * u + P[b] * v + P[c] * w, z = P[a + 2] * u + P[b + 2] * v + P[c + 2] * w;
    if (!crown) { if (y > terrainSurface(grid, x, z)) return lift; continue; }
    const ground = sampleHeight(grid, x, z);
    // kde zem v kolizích leží hluboko pod nakreslenou, byl by vedle koruny schod, který není vidět
    if (near < 1 && terrainSurface(grid, x, z) - ground > SUNK) return undefined;
    if (y > ground) own = lift;
  }
  return own;
}

export function raisedFaces(geo: readonly (RoadGeo | null)[], grid: TerrainGrid): RaisedFaces | null {
  const out: number[] = [], crowns: number[] = [];
  for (const g of geo) if (g) {
    const P = g.position, I = g.index;
    for (let t = 0; t < I.length; t += 3) {
      const lift = raisedLift(g, t, grid);
      if (lift !== undefined) for (let k = 0; k < 3; k++) { const a = I[t + k] * 3; (bankCrown(g, t) ? crowns : out).push(P[a], P[a + 1] - lift, P[a + 2]); }
    }
  }
  if (!out.length && !crowns.length) return null;
  const faces = new Float32Array(out.length + crowns.length);
  faces.set(out); faces.set(crowns, out.length);
  return { faces, crowns: out.length, index: buildRoofIndex(faces, RAISED_GRID) };
}
