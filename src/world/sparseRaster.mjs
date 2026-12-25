// Řídký rastr po blocích: paměť zaberou jen bloky, do kterých se zapsalo. Pro masky, které jsou skoro celé
// prázdné (voda zabírá jednotky procent města). Sdílí ho pipeline i hra, bez three.js a bez DOM.

/** strana bloku v buňkách (32 × 4 m = 128 m) */
const SHIFT = 5, SIDE = 1 << SHIFT, LOW = SIDE - 1, BLOCK = SIDE * SIDE;

export class SparseRaster {
  /**
   * @param nx počet sloupců
   * @param nz počet řádků
   * @param Type typ pole hodnot (Uint8Array, Int16Array, …)
   * @param empty hodnota nezapsaných buněk
   */
  constructor(nx, nz, Type = Uint8Array, empty = 0) {
    this.nx = nx;
    this.nz = nz;
    this.empty = empty;
    this.cols = Math.ceil(nx / SIDE);
    // blok 0 je společný pro všechna prázdná místa a nikdy se do něj nezapisuje
    this.dir = new Int32Array(this.cols * Math.ceil(nz / SIDE));
    this.blocks = 1;
    this.data = new Type(BLOCK * 16).fill(empty);
  }

  /** hodnota buňky; ix a iz musí ležet v rastru */
  at(ix, iz) {
    return this.data[this.dir[(iz >> SHIFT) * this.cols + (ix >> SHIFT)] * BLOCK + ((iz & LOW) << SHIFT) + (ix & LOW)];
  }

  put(ix, iz, v) {
    const d = (iz >> SHIFT) * this.cols + (ix >> SHIFT);
    let b = this.dir[d];
    if (!b) {
      if (v === this.empty) return;
      b = this.dir[d] = this.blocks++;
      if (b * BLOCK === this.data.length) this.resize(this.data.length * 2);
    }
    this.data[b * BLOCK + ((iz & LOW) << SHIFT) + (ix & LOW)] = v;
  }

  /** hodnota podle pořadí po řádcích (iz · nx + ix) */
  get(i) { const ix = i % this.nx; return this.at(ix, (i - ix) / this.nx); }
  set(i, v) { const ix = i % this.nx; this.put(ix, (i - ix) / this.nx, v); }

  /** fn(i, hodnota) pro neprázdné buňky, po blocích (ne po řádcích); fn smí měnit hodnotu už existujících bloků */
  forEach(fn) {
    const rows = Math.ceil(this.nz / SIDE);
    for (let bz = 0; bz < rows; bz++) for (let bx = 0; bx < this.cols; bx++) {
      const b = this.dir[bz * this.cols + bx];
      if (!b) continue;
      const x0 = bx << SHIFT, z0 = bz << SHIFT;
      for (let k = 0; k < BLOCK; k++) {
        const v = this.data[b * BLOCK + k];
        if (v !== this.empty) fn((z0 + (k >> SHIFT)) * this.nx + x0 + (k & LOW), v);
      }
    }
  }

  /** uvolní rezervu po dokončení zápisu */
  trim() { this.resize(this.blocks * BLOCK); return this; }

  /** plný rastr po řádcích (nová kopie) */
  dense() {
    const out = new this.data.constructor(this.nx * this.nz).fill(this.empty);
    this.forEach((i, v) => { out[i] = v; });
    return out;
  }

  resize(length) {
    if (length === this.data.length) return;
    const old = this.data, data = new old.constructor(length);
    data.set(length < old.length ? old.subarray(0, length) : old);
    if (length > old.length) data.fill(this.empty, old.length);
    this.data = data;
  }
}
