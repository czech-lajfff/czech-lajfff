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
