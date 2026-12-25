// Jen pokus nad dvěma vlastníky. Pořadí odpovědí nesmí určovat pořadí
// desek: 1615 se osazuje jednou nad celým obrysem z 1/0, nikoli nad 2/0.
export function roofFaces(west, east, neighbour) {
  return [
    west?.length && east?.length ? [...west, ...east] : null,
    neighbour?.length ? neighbour : null,
  ];
}

// Základ je k dispozici hned. Chybějící obrys není náhradní střecha.
// Po vyložení blízké dlaždice může zůstat pouze vzdálený blok.
// Zpráva nese obě úrovně jednoho vlastníka. Výměna je zde jen výběr
// odkazů před snímkem, nikoli postupné zápisy do společného BatchedMesh.
export class RoofPair {
  #base = [null, null];
  #pending = [null, null];
  #generation = 0;
  #reserve;

  constructor(reserve) {
    this.#reserve = reserve;
  }

  get generation() { return this.#generation; }

  reset() {
    this.#generation++;
    this.#pending = [null, null];
  }

  world(side, geometry) {
    this.reset();
    this.#base[side] = geometry;
  }

  offer(generation, side, geometry) {
    if (generation !== this.#generation) return 'zastaralé';
    const base = this.#base[side];
    if (!base?.near?.some(Boolean) || !base.far) return 'bez obrysu';
    if (this.#pending[side]) return 'duplicitní';
    if (!geometry?.near?.some(Boolean) || !geometry.far) return 'neúplné';
    if (geometry.far.position.length / 3 > base.far.position.length / 3 + this.#reserve.vertices ||
        geometry.far.index.length > base.far.index.length + this.#reserve.indices) return 'rezerva';
    this.#pending[side] = geometry;
    return 'přijato';
  }

  view(independent = false) {
    const ready = independent || this.#pending.every(Boolean);
    return this.#base.map((base, side) => ready ? this.#pending[side] ?? base : base);
  }
}

// SCREEN_DOOR: oba domy testují tentýž rank pixelu, nikoli dvě
// nezávislé náhody. Výsledkem je počet pixelů pro každou dvojici LOD.
export function lodPairs(west, east) {
  if (![west, east].every(n => Number.isInteger(n) && n >= 0 && n <= 16)) {
    throw new RangeError('Krok prolnutí musí být celé číslo 0–16.');
  }
  const bothFar = Math.min(west, east);
  return { '00': 16 - Math.max(west, east), '01': east - bothFar, '10': west - bothFar, '11': bothFar };
}
