// Výběr ploch silnic nad terénem pro `Collision.groundAt` (world/raisedRoads.ts). Bez three.js, běží ve workeru silnic.
import { BANK_CROWN, BANK_EDGE, KIND, RAIL_HEAD, terrainSurface, TRAM_LIFT, type RoadGeo, type TerrainGrid } from './roadGeometry';
import { sampleHeight } from '../world/heightfield';
import { streetNear } from '../world/streetCut';
import { RaisedRoads, RAISED_GRID, REACH, type RaisedFaces } from '../world/raisedRoads';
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

/** o kolik se smí lišit výška nového a původního trojúhelníku téže plochy (m); přestavba krytu pásy posouvá o pár cm, odříznuté leží 40 cm nad ním */
const SAME = 0.2;
/** o kolik smí být původní plocha pod novým pásem: předmostí pásy zvedá až o 0,5 m a nakreslený pás nikdy není neviditelná plocha (m) */
const BELOW = 0.6;
/** o kolik smí ponechaná koruna zídky čnít nad kryt (m) */
const ABOVE = 0.05;
/** okraj kolem krytu, za kterým se pásy nemění (m), a strana čtverců, po kterých se to zjišťuje */
const MARGIN = 8, SQUARE = 4;
/** trojúhelníků pásů v jednom kroku, asi 2 ms i ve studeném běhu */
const STEP = 2500;
/** původních ploch v kroku: každá se ptá krytu až ve čtyřech bodech */
const STEP_OLD = 700;

/** kryt mostu nakreslený nad pásy: trojúhelníky, odstup kresby od výšky chůze a tatáž výška v bodě */
export interface Cover { faces: Float32Array; lift: number; at(x: number, z: number): number | null }

/**
 * Plochy po úpravě pásů v hlavním vlákně (kryt Štefánikova mostu). U krytu zůstanou jen trojúhelníky nových pásů
 * s těžištěm na původní ploše (na odříznutých by postavy stály nad kresbou) a k nim sám kryt, aby pod ním nikdo nepropadl.
 * Dál od krytu se pásy nemění a původní plochy se jen přepíšou.
 * Běží v hlavním vlákně, proto po krocích (jeden za snímek); kolize mezitím drží celé původní plochy a nové dostanou najednou.
 */
export function* redrawnFaces(old: RaisedFaces, geo: readonly (RoadGeo | null)[], cover: Cover): Generator<void, RaisedFaces> {
  // čtverce, které kryt i s okrajem zasahuje; kryt je šikmý a úzký, jeho obdélník by vzal dvakrát víc pásů
  const C = cover.faces;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < C.length; i += 3) { minX = Math.min(minX, C[i]); maxX = Math.max(maxX, C[i]); minZ = Math.min(minZ, C[i + 2]); maxZ = Math.max(maxZ, C[i + 2]); }
  minX -= MARGIN; minZ -= MARGIN;
  const nx = Math.ceil((maxX + MARGIN - minX) / SQUARE), nz = Math.ceil((maxZ + MARGIN - minZ) / SQUARE), near = new Uint8Array(nx * nz);
  for (let a = 0; a < C.length; a += 9) {
    const x1 = Math.floor((Math.max(C[a], C[a + 3], C[a + 6]) + MARGIN - minX) / SQUARE), z1 = Math.floor((Math.max(C[a + 2], C[a + 5], C[a + 8]) + MARGIN - minZ) / SQUARE);
    for (let z = Math.floor((Math.min(C[a + 2], C[a + 5], C[a + 8]) - MARGIN - minZ) / SQUARE); z <= Math.min(z1, nz - 1); z++)
      for (let x = Math.floor((Math.min(C[a], C[a + 3], C[a + 6]) - MARGIN - minX) / SQUARE); x <= Math.min(x1, nx - 1); x++) near[z * nx + x] = 1;
  }
  const inside = (x: number, z: number) => {
    const i = Math.floor((x - minX) / SQUARE), k = Math.floor((z - minZ) / SQUARE);
    return i >= 0 && k >= 0 && i < nx && k < nz && near[k * nx + i] === 1;
  };
  yield;
  const was = new RaisedRoads();
  was.add('', old);
  yield;
  const F = old.faces, end = old.crowns ?? F.length, out: number[] = [], crowns: number[] = [];
  let left = STEP;
  yield;
  for (const g of geo) if (g) {
    const P = g.position, I = g.index;
    for (let t = 0; t < I.length; t += 3) {
      if (!left--) { left = STEP; yield; }
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      if (!inside(P[a], P[a + 2]) && !inside(P[b], P[b + 2]) && !inside(P[c], P[c + 2])) continue;
      const x = (P[a] + P[b] + P[c]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
      const v = I[t] * 4, kind = (g.road[v + 3] >> 8) & 15, lift = LIFT[kind];
      if (lift === undefined || bankCrown(g, t) || railHead(kind, g.road[v])) continue;
      const y = (P[a + 1] + P[b + 1] + P[c + 1]) / 3 - lift;
      // `at` vrací nejvyšší plochu, na kterou ze zadané výšky dosáhne: právě tu od `y` − BELOW do `y` + SAME
      if (was.at(x, z, y + SAME - REACH, false) < y - BELOW) continue;
      for (let k = 0; k < 3; k++) { const i = I[t + k] * 3; out.push(P[i], P[i + 1] - lift, P[i + 2]); }
    }
  }
  yield;
  // čnít nad kryt smí plocha jen o pár cm: co je výš, patří odříznutému pásu nebo zakryté zídce a postavy by na tom stály nad kresbou
  const above = (x: number, y: number, z: number) => { const top = cover.at(x, z); return top !== null && y > top + ABOVE; };
  // kus pod krytem, kam auto ze svého dosahu spadne, je zbytek nahrazeného pásu; spodní silnice pod mostem leží hlouběji
  const sunk = (x: number, y: number, z: number) => { const top = cover.at(x, z); return top !== null && y < top - SAME && y > top - REACH; };
  left = STEP_OLD;
  for (let a = 0; a < F.length; a += 9) {
    if (!left--) { left = STEP_OLD; yield; }
    if ((inside(F[a], F[a + 2]) || inside(F[a + 3], F[a + 5]) || inside(F[a + 6], F[a + 8])) && (above(F[a], F[a + 1], F[a + 2]) || above(F[a + 3], F[a + 4], F[a + 5]) || above(F[a + 6], F[a + 7], F[a + 8])
      || above((F[a] + F[a + 3] + F[a + 6]) / 3, (F[a + 1] + F[a + 4] + F[a + 7]) / 3, (F[a + 2] + F[a + 5] + F[a + 8]) / 3))) continue;
    // jen celá pod krytem: plocha přes hranu krytu překlenuje spáru mezi pásem a krytem
    if (a < end && sunk(F[a], F[a + 1], F[a + 2]) && sunk(F[a + 3], F[a + 4], F[a + 5]) && sunk(F[a + 6], F[a + 7], F[a + 8])) continue;
    const list = a < end ? out : crowns;
    for (let k = 0; k < 9; k++) list.push(F[a + k]);
  }
  for (let i = 0; i < cover.faces.length; i += 3) out.push(cover.faces[i], cover.faces[i + 1] - cover.lift, cover.faces[i + 2]);
  yield;
  const faces = new Float32Array(out.length + crowns.length);
  faces.set(out); faces.set(crowns, out.length);
  return { faces, crowns: out.length, index: buildRoofIndex(faces, RAISED_GRID) };
}
