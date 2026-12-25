import type { GardenRec } from '../data/gardenCodec.mjs';
import { pointInRing } from '../core/util';

/**
 * Pruh kolem zeleně a dvorů z katastru. Jejich zjednodušený obrys nechává mezeru u zdi domu a u sousední zahrady, proto se
 * barva i maska přetáhnou o 0,6 m ven. Pruh smí jen tam, kde takovou mezeru opravdu zavírá: na volném prostranství
 * a tam, kde hrana leží pod domem (parcela sahá až k uličnímu průčelí), by obarvil chodník.
 */
export const MARGIN = 1.2;
const STEP = 1, CELL = 16;

type Ring = ArrayLike<number>;

/** Obrysy v mřížce: rychlý dotaz, jestli v některém bod leží. */
class Rings {
  private readonly cells = new Map<string, Ring[]>();
  constructor(rings: Iterable<Ring>, near: (minX: number, minZ: number, maxX: number, maxZ: number) => boolean) {
    for (const p of rings) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); }
      if (!near(a, b, c, d)) continue;
      for (let x = Math.floor(a / CELL); x <= Math.floor(c / CELL); x++) for (let z = Math.floor(b / CELL); z <= Math.floor(d / CELL); z++) {
        const key = `${x},${z}`, list = this.cells.get(key);
        if (list) list.push(p); else this.cells.set(key, [p]);
      }
    }
  }
  has(x: number, z: number, except?: Ring): boolean {
    return this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)?.some((p) => p !== except && pointInRing(x, z, p)) ?? false;
  }
}

const area = (p: Ring): number => { let s = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1]; return s; };

export interface GardenMargin {
  /** úseky obrysu [x, z, x, z], kolem kterých se zeleň přetáhne o 0,6 m ven */
  spread: number[][];
  /** úseky těsně za uličním průčelím: tady se zeleň naopak odmaže, bod textury má 0,5 m a rozpil by se na chodník */
  retreat: number[][];
}
/** pruh odmazání sahá od 0,2 m před hranou do 0,8 m za ni */
export const RETREAT = 1, RETREAT_IN = 0.3;

export function gardenMargins(gardens: readonly GardenRec[], all: readonly GardenRec[], buildings: readonly Ring[]): GardenMargin[] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const { p } of gardens) for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  const near = (a: number, b: number, c: number, d: number) => c > x0 - 2 && a < x1 + 2 && d > z0 - 2 && b < z1 + 2;
  const houses = new Rings(buildings, near), plots = new Rings(all.map((g) => g.p), near);
  return gardens.map((g) => {
    const out: GardenMargin = { spread: [], retreat: [] };
    [g.p, ...g.holes].forEach((p, r) => {
      const side = (area(p) > 0 ? 1 : -1) * (r ? -1 : 1);
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
        if (len < 1e-3) continue;
        const nx = side * dz / len, nz = -side * dx / len, n = Math.max(1, Math.round(len / STEP));
        const plot = (x: number, z: number) => plots.has(x, z, r ? undefined : p);
        const kind = (k: number): keyof GardenMargin | undefined => {
          const x = p[i] + dx * (k + 0.5) / n, z = p[i + 1] + dz * (k + 0.5) / n;
          const house = (d: number) => houses.has(x + nx * d, z + nz * d), next = (d: number) => plot(x + nx * d, z + nz * d);
          // hrana pod domem nebo těsně před ním a venku volno: uliční průčelí
          if ([-0.05, -0.3, -0.55].some(house)) return house(0.8) || [0.4, 0.8].some(next) ? undefined : 'retreat';
          // zeď hned za hranou, nebo sousední plocha za mezerou nejvýš dvojnásobnou (pruh má i ona)
          return [0.15, 0.35, 0.55].some(house) || [0.1, 0.4, 0.7, 1, 1.2].some(next) ? 'spread' : undefined;
        };
        for (let k = 0, from = 0, last = kind(0); k < n; k++) {
          const now = k + 1 < n ? kind(k + 1) : undefined;
          if (k + 1 < n && now === last) continue;
          if (last) {
            const o = last === 'retreat' ? -RETREAT_IN : 0, a = from / n, b = (k + 1) / n;
            out[last].push([p[i] + dx * a + nx * o, p[i + 1] + dz * a + nz * o, p[i] + dx * b + nx * o, p[i + 1] + dz * b + nz * o]);
          }
          from = k + 1; last = now;
        }
      }
    });
    return out;
  });
}
