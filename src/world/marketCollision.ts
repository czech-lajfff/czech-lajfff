// Kolize vánočního trhu na Staroměstském náměstí: stěny stánků a kmen stromu, jen když trh stojí. V režimu God stojí
// trh celý rok a mimo sezónu je skrytý, kolize se proto zapíná a vypíná podle `MarketSite.shown`.
import type { CameraBox } from '../player/cameraObstruction';
import type { Collision, Seg } from './Collision';

const KEY = 'christmas-market';
/** půlka šířky a hloubky stěn; u stánku (3,6 × 2,5 m se střechou) 1,6 a 1,1 m, pult přečnívá a hráč k němu dojde na dosah */
const halfW = (s: CameraBox) => s.width / 2 - 0.2, halfD = (s: CameraBox) => s.length / 2 - 0.15;
/** nižší než paprsek světla lamp (3,2 m nad patou lampy), stánky proto dál nevrhají stín do mapy osvětlení */
const HUT_TOP = 2.6;
const TRUNK_R = 0.4, TRUNK_SIDES = 8;
/** poloměr hráče s rezervou */
const BODY = 0.45;

export interface MarketObstacles { stalls: readonly CameraBox[]; tree: { x: number; y: number; z: number } }

/** obvod stánků a kmene; stěny začínají pod dlažbou, náměstí se svažuje */
export function marketSegments({ stalls, tree }: MarketObstacles): Seg[] {
  const out: Seg[] = [], ring = (pts: readonly (readonly [number, number])[], y: number, top: number) =>
    pts.forEach(([ax, az], i) => { const [bx, bz] = pts[(i + 1) % pts.length]; out.push({ ax, az, bx, bz, base: y - 1, top: y + top, id: -1, temporary: true }); });
  for (const s of stalls) {
    const sn = Math.sin(s.heading), cs = Math.cos(s.heading);
    ring(([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) => [s.x + cs * u * halfW(s) + sn * v * halfD(s), s.z - sn * u * halfW(s) + cs * v * halfD(s)]), s.y, HUT_TOP);
  }
  ring(Array.from({ length: TRUNK_SIDES }, (_, i) => { const a = i / TRUNK_SIDES * Math.PI * 2; return [tree.x + Math.sin(a) * TRUNK_R, tree.z + Math.cos(a) * TRUNK_R] as const; }), tree.y, 6);
  return out;
}

/** hráč uvnitř stánku (uložená hra, začátek sezóny) se postaví před pult, z kmene vedle něj; jinak null */
export function marketExit({ stalls, tree }: MarketObstacles, x: number, z: number): { x: number; z: number } | null {
  for (const s of stalls) {
    const dx = x - s.x, dz = z - s.z, sn = Math.sin(s.heading), cs = Math.cos(s.heading), u = cs * dx - sn * dz, v = sn * dx + cs * dz;
    if (Math.abs(u) >= halfW(s) || Math.abs(v) >= halfD(s)) continue;
    const front = halfD(s) + BODY;
    return { x: s.x + cs * u + sn * front, z: s.z - sn * u + cs * front };
  }
  const dx = x - tree.x, dz = z - tree.z, d = Math.hypot(dx, dz);
  if (d >= TRUNK_R * Math.cos(Math.PI / TRUNK_SIDES)) return null;
  const r = TRUNK_R + BODY;
  return d < 1e-3 ? { x: tree.x, z: tree.z + r } : { x: tree.x + dx / d * r, z: tree.z + dz / d * r };
}

export class MarketCollision {
  /** stánky, které mají stěny v kolizi */
  private built: readonly CameraBox[] | null = null;

  /** `ultra` = stánky, pódium, občerstvení a betlém v úrovni Ultra; `changed` se zavolá po změně stěn */
  constructor(private collision: Pick<Collision, 'addSegs' | 'removeTile'>, private market: MarketObstacles & { shown(): boolean; ultra?: readonly CameraBox[] | null }, private changed: () => void = () => {}) {}

  /** každý snímek venku; vrátí, kam přesunout pěšího hráče, který zůstal uvnitř stěn */
  update(x: number, z: number, y: number): { x: number; z: number } | null {
    const { tree } = this.market, stalls = this.market.shown() ? this.market.ultra ?? this.market.stalls : null;
    if (stalls !== this.built) {
      if (this.built) this.collision.removeTile(KEY);
      this.built = stalls;
      if (stalls) this.collision.addSegs(KEY, marketSegments({ stalls, tree }));
      this.changed();
    }
    // na střeše stánku nebo výš hráč stát může
    return stalls && y < tree.y + 2 ? marketExit({ stalls, tree }, x, z) : null;
  }
}
