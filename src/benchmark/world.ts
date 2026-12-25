// Stálé podmínky benchmarku: datum, čas i náhoda jsou na každém zařízení stejné. Stránka s ?benchmark je jednorázová
// a nic neukládá, proto se hodiny a náhoda smí nahradit pro celou stránku. Musí proběhnout před načtením simulace.

export const BENCHMARK_PARAM = 'benchmark';
export const isBenchmark = (search: string): boolean => new URLSearchParams(search).has(BENCHMARK_PARAM);

/** adresa benchmarku a cesty zpět; vrací se jen v rámci stejné stránky */
export function benchmarkHref(search: string): string {
  const q = new URLSearchParams({ [BENCHMARK_PARAM]: '1' });
  if (search.length > 1) q.set('back', search);
  return `?${q}`;
}
export function backHref(search: string, path: string): string {
  const back = new URLSearchParams(new URLSearchParams(search).get('back') ?? '');
  back.delete(BENCHMARK_PARAM);
  const q = back.toString();
  return path + (q && `?${q}`);
}

export const BENCHMARK_DATE = [2026, 12, 10] as const;
const SEED = 20261210;

/** mulberry32 */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function fixWorld(): void {
  const Real = Date, [y, m, d] = BENCHMARK_DATE, offset = Real.UTC(y, m - 1, d, 11) - Real.now();
  window.Date = class extends Real {
    constructor(...args: unknown[]) {
      if (args.length) super(...(args as [number])); else super(Real.now() + offset);
    }
    static override now(): number { return Real.now() + offset; }
  } as DateConstructor;
  Math.random = seeded(SEED);
}
/** začátek scény: stejná řada náhod bez ohledu na to, kolik jich spotřebovalo načítání */
export function reseed(): void { Math.random = seeded(SEED); }
