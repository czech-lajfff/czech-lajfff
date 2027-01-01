import type { Pair } from 'polygon-clipping';
import { pointInRing } from '../core/util';

export const PASSAGE_H = 3.6;
// Značky v aFac: bez oken, ale se světlem z applyLampLight; svítidlo samo v noci září.
export const PASSAGE_PLASTER: [number, number] = [-10, -2];
/** aFac.w zaměřeného líce: výška vůči hraně soklu v metrech, nebo samotná omítka. */
// Potřebuje Float32: Float16 má kolem 260 krok 0,25 m a slije obě strany hrany soklu.
export const SURVEYED_WALL = { plinth: 260, plaster: 320, below: 20, above: 40 } as const;
/** aFac.w omítky obyčejného průjezdu = tolik + metry pod stropem (Ultra podle nich kreslí sokl); Hrad tam má výšku nad dlažbou + 1, portály nulu */
export const PASSAGE_DEPTH = 100;
export const PASSAGE_FIXTURE: [number, number] = [-10, -3];
/** Boky pilastrů a pasů v chodbách Hradu: značka ve vFac.z a ztmavení barvy. Bez zastínění koutů by ve stínu splynuly s lícem, v Ultra ho proto shader omítky zase odečte. */
export const PASSAGE_SIDE = { mark: 0.1, tone: 0.87 } as const;
/**
 * Podmínka shaderu pro plochu průchodu. Samotné `vFac.y` nestačí: na střeše je to vzdálenost po spádu, takže by krytina
 * 1 až 2 m nad okapem v noci svítila jako svítidlo. Značka průchodu má stálé x a místo kódu krytiny nulu.
 */
export const passageGLSL = ([x, y]: [number, number]): string =>
  `(abs(vFac.x + ${(-x).toFixed(1)}) < 0.1 && abs(vFac.y + ${(-y).toFixed(1)}) < 0.1 && abs(vFac.z) < 0.5)`;
/** Kámen portálů má stejnou značku a ve čtvrté složce aFac tuto hodnotu plus výšku nad patou (mezi omítkou Hradu a PASSAGE_DEPTH); v Ultra podle ní dostane pískovec, kvádry i spáry. */
export const PORTAL_STONE = { plain: 60, ashlar: 80 } as const;
/** Třetí složka aFac kamene portálů: natočení plochy k boku, od 0 na čele po tuto hodnotu (značka průchodu ji snese do 0,5). */
export const PORTAL_SIDE = 0.4;
export const portalStoneGLSL = `(${passageGLSL(PASSAGE_PLASTER)} && vWal.z > ${(PORTAL_STONE.plain - 1).toFixed(1)} && vWal.z < ${(PASSAGE_DEPTH - 1).toFixed(1)})`;
/**
 * Strop podloubí: holá plocha (y = −1 jako ostatní bez oken), o kousek níž, aby ho světlo lamp poznalo. Dostává jen odraz od dlažby.
 * Shader Ultra bere obě hodnoty stejně (tolerance 0,1).
 */
export const ARCADE_CEILING: [number, number, number] = [0, -1.05, 0];
export const arcadeCeilingGLSL = `(abs(vFac.x) < 0.1 && abs(vFac.y + ${(-ARCADE_CEILING[1]).toFixed(2)}) < 0.02 && abs(vFac.z) < 0.5)`;
export const PASSAGE_EPS = 0.0001;
type Span = [number, number];
export interface PassageWall { a: Pair; b: Pair; ay: number; by: number }
export interface PassagePlan {
  /** Funkční otvor v novodobé budově bez obložení, portálu a svítidel. */
  plain?: true;
  /** výřezy v jednotlivých hranách prstenců, v metrech od začátku hrany */
  opens: Record<number, Span[]>[];
  walls: PassageWall[];
  /** první prstenec je obvod volného prostoru, další jsou jeho ostrůvky */
  floors: number[][][];
  lights: { x: number; z: number; y: number }[];
}

export function inPassage(plan: PassagePlan, x: number, z: number): boolean {
  return plan.floors.some(([outer, ...holes]) => pointInRing(x, z, outer) && !holes.some((h) => pointInRing(x, z, h)));
}

/** Rozdělí hranu na plné úseky a otvory; seřazené překrývající se intervaly se sjednotí. */
export function wallPieces(len: number, openings: Span[]): [number, number, boolean][] {
  const out: [number, number, boolean][] = [];
  let end = 0;
  for (const [a, b] of openings) {
    if (b <= a + PASSAGE_EPS) continue;
    if (a <= end + PASSAGE_EPS && out.length && out[out.length - 1][2]) out[out.length - 1][1] = Math.max(end, b);
    else {
      if (a > end + PASSAGE_EPS) out.push([end, a, false]);
      out.push([a, b, true]);
    }
    end = Math.max(end, b);
  }
  if (end < len - PASSAGE_EPS) out.push([end, len, false]);
  return out;
}

const FACADE_CLEARANCE = 0.3;
export const PASSAGE_TABLE_WIDTH = 256;
export type PassageFacadeCut = { lo: number; hi: number; top0: number; top1: number };

/** Výřezy přeneseme do souřadnic souvislého fasádního pásu, i když protínají spoj hran. */
export function passageFacadeCuts(
  ring: ArrayLike<number>, opens: PassagePlan['opens'][number], starts: ArrayLike<number>,
  height: (x: number, z: number) => number, base: number,
): (edge: number) => readonly PassageFacadeCut[] {
  const count = ring.length / 2, cuts = new Map<number, PassageFacadeCut[]>();
  const root = (edge: number): number => {
    while (starts[edge] > 0) edge = (edge + count - 1) % count;
    return edge;
  };
  for (const [key, spans] of Object.entries(opens)) {
    const i = Number(key), a = i * 2, b = (a + 2) % ring.length;
    const dx = ring[b] - ring[a], dz = ring[b + 1] - ring[a + 1], len = Math.hypot(dx, dz);
    if (len < PASSAGE_EPS) continue;
    const y = (u: number) => height(ring[a] + dx * u / len, ring[a + 1] + dz * u / len);
    const list = cuts.get(root(i)) ?? [];
    for (const [lo, hi] of spans) list.push({
      lo: starts[i] + lo, hi: starts[i] + hi,
      top0: y(lo) + PASSAGE_H - base, top1: y(hi) + PASSAGE_H - base,
    });
    cuts.set(root(i), list);
  }
  return edge => cuts.get(root(edge)) ?? [];
}

export function cutsFacadeOpening(cuts: readonly PassageFacadeCut[], centre: number, radius: number, sill: number): boolean {
  return cuts.some(cut => Math.max(cut.top0, cut.top1) + FACADE_CLEARANCE > sill && centre + radius > cut.lo - FACADE_CLEARANCE && centre - radius < cut.hi + FACADE_CLEARANCE);
}

/** Náběh nadpraží a parapetu po svahu porovnáme jen uvnitř jejich společného vodorovného rozsahu. */
export function cutsFacadeWindow(
  cuts: readonly PassageFacadeCut[], centre: number, halfWidth: number, sill: number, slope = 0,
): boolean {
  return cuts.some(cut => {
    const a = Math.max(cut.lo, centre - halfWidth), b = Math.min(cut.hi, centre + halfWidth);
    if (b <= a) return false;
    const rise = (cut.top1 - cut.top0) / (cut.hi - cut.lo);
    const u = rise > slope ? b : a;
    return cut.top0 + rise * (u - cut.lo) > sill + slope * (u - centre);
  });
}

/** Jedna řádka tabulky nese vodorovný rozsah a výšku nadpraží na obou koncích. */
export const passageOpeningGLSL = `
uniform highp sampler2D uPassageCuts;
bool passageCutsOpening(vec2 range, float centre, float radius, float sill) {
  int first = int(range.x), count = int(range.y);
  for (int i = first; i < first + count; ++i) {
    vec4 cut = texelFetch(uPassageCuts, ivec2(i % ${PASSAGE_TABLE_WIDTH}, i / ${PASSAGE_TABLE_WIDTH}), 0);
    if (max(cut.z, cut.w) + ${FACADE_CLEARANCE} > sill && centre + radius > cut.x - ${FACADE_CLEARANCE} && centre - radius < cut.y + ${FACADE_CLEARANCE}) return true;
  }
  return false;
}
bool passageCutsWindow(vec2 range, float centre, float hw, float sill, float slope) {
  int first = int(range.x), count = int(range.y);
  for (int i = first; i < first + count; ++i) {
    vec4 cut = texelFetch(uPassageCuts, ivec2(i % ${PASSAGE_TABLE_WIDTH}, i / ${PASSAGE_TABLE_WIDTH}), 0);
    float a = max(cut.x, centre - hw), b = min(cut.y, centre + hw);
    if (b <= a) continue;
    float rise = (cut.w - cut.z) / (cut.y - cut.x);
    float u = rise > slope ? b : a;
    if (cut.z + rise * (u - cut.x) > sill + slope * (u - centre)) return true;
  }
  return false;
}
`;
