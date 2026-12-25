// Věžička nebo výtahová nástavba v modelu IPR, kterou má OSM jako samostatný dům v otvoru obrysu. Oba podklady bývají proti
// sobě posunuté, takže ořez podle otvoru z ní nechal jen pár stěn: hladkou desku nad střechou (Křižíkovy pavilony, #1419).
import { pointInRing } from '../core/util';
import type { IprFace } from '../data/ipr3d';
import { roofNormal } from './iprPanelCut';

type Triangle = IprFace['points'];

/** od jakého podílu strop roztržené nástavby patří do otvoru */
const SHARE = 0.25, STEPS = 8;

/** Vrátí nástavby `kept` bez těch, které otvor roztrhl a které z podstatné části stojí nad ním. */
export function dropTornDetails(all: readonly Triangle[], kept: Triangle[], holes: readonly ArrayLike<number>[] | undefined): Triangle[] {
  if (!holes?.length || !kept.length || kept.length === all.length) return kept;
  // společný vrchol (na decimetr, jako v podkladu) spojuje trojúhelníky do jedné nástavby
  const owner = all.map((_, i) => i), at = new Map<string, number>();
  const root = (i: number): number => { while (owner[i] !== i) i = owner[i] = owner[owner[i]]; return i; };
  all.forEach((t, i) => t.forEach((p) => {
    const key = p.map((v) => Math.round(v * 10)).join(), other = at.get(key);
    if (other === undefined) at.set(key, i); else owner[root(i)] = root(other);
  }));
  const survives = new Set(kept), parts = new Map<number, { torn: boolean; top: number; over: number }>();
  const inHole = (x: number, z: number) => holes.some((h) => pointInRing(x, z, h));
  all.forEach((t, i) => {
    const key = root(i), part = parts.get(key) ?? { torn: false, top: 0, over: 0 }, plan = Math.abs(roofNormal(t)[1]);
    parts.set(key, part);
    if (!survives.has(t) && t.some(([x, , z]) => inHole(x, z))) part.torn = true;
    if (plan < 0.15) return;
    for (let u = 1; u < STEPS; u++) for (let v = 1; v < STEPS - u; v++) {
      const b = u / STEPS, c = v / STEPS, a = 1 - b - c;
      part.top += plan;
      if (inHole(t[0][0] * a + t[1][0] * b + t[2][0] * c, t[0][2] * a + t[1][2] * b + t[2][2] * c)) part.over += plan;
    }
  });
  const gone = (i: number) => { const { torn, top, over } = parts.get(root(i))!; return torn && over >= top * SHARE && over > 0; };
  return all.some((_, i) => gone(i)) ? kept.filter((t) => !gone(all.indexOf(t))) : kept;
}
