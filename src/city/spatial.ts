// Jednoduchý prostorový index v mřížce s položkami seskupenými podle klíče dlaždice (addChunk / removeChunk).
export class GridIndex<T> {
  private cells = new Map<number, T[]>();
  /** zápisy dlaždice ve dvou souběžných polích: objekt na zápis by na telefonu stál megabajty (klíč buňky se nevejde do Smi) */
  private byChunk = new Map<string, { cells: number[]; items: T[] }>();
  constructor(readonly cell: number) {}

  /** číselný klíč buňky (řetězcové klíče zdržovaly stavbu tras chodců) */
  private key(ix: number, iz: number): number { return (ix + 32768) * 65536 + (iz + 32768); }

  /** vloží položku do všech buněk, které protíná obdélník [x0,z0]–[x1,z1] */
  add(chunk: string, item: T, x0: number, z0: number, x1 = x0, z1 = z0): void {
    const c = this.cell;
    let list = this.byChunk.get(chunk);
    if (!list) { list = { cells: [], items: [] }; this.byChunk.set(chunk, list); }
    for (let iz = Math.floor(z0 / c); iz <= Math.floor(z1 / c); iz++) {
      for (let ix = Math.floor(x0 / c); ix <= Math.floor(x1 / c); ix++) {
        const k = this.key(ix, iz);
        let arr = this.cells.get(k);
        if (!arr) { arr = []; this.cells.set(k, arr); }
        arr.push(item);
        list.cells.push(k); list.items.push(item);
      }
    }
  }

  removeChunk(chunk: string): T[] {
    const list = this.byChunk.get(chunk);
    if (!list) return [];
    const gone = new Set<T>();
    const touched = new Set<number>();
    for (const item of list.items) gone.add(item);
    for (const cell of list.cells) touched.add(cell);
    for (const k of touched) {
      const arr = this.cells.get(k);
      if (!arr) continue;
      const kept = arr.filter((it) => !gone.has(it));
      if (kept.length) this.cells.set(k, kept); else this.cells.delete(k);
    }
    this.byChunk.delete(chunk);
    return [...gone];
  }

  hasChunk(chunk: string): boolean { return this.byChunk.has(chunk); }
  /** položky jedné dlaždice, každá jednou */
  itemsOf(chunk: string): T[] { return [...new Set(this.byChunk.get(chunk)?.items)]; }

  /** odebere položky splňující podmínku ze všech dlaždic; vrací odebrané (bez duplicit) */
  removeWhere(pred: (it: T) => boolean): T[] {
    const gone = new Set<T>();
    const touched = new Set<number>();
    for (const [chunk, list] of this.byChunk) {
      const kept: { cells: number[]; items: T[] } = { cells: [], items: [] };
      list.items.forEach((item, i) => {
        if (pred(item)) { gone.add(item); touched.add(list.cells[i]); }
        else { kept.cells.push(list.cells[i]); kept.items.push(item); }
      });
      if (kept.items.length !== list.items.length) this.byChunk.set(chunk, kept);
    }
    for (const k of touched) {
      const arr = this.cells.get(k);
      if (!arr) continue;
      const kept = arr.filter((it) => !gone.has(it));
      if (kept.length) this.cells.set(k, kept); else this.cells.delete(k);
    }
    return [...gone];
  }

  /** položky z buněk v okolí bodu (bez deduplikace u položek přes více buněk, pokud dedupe = false) */
  query(x: number, z: number, r: number, out: T[] = [], dedupe = true): T[] {
    const c = this.cell;
    const seen = dedupe ? new Set<T>() : null;
    for (let iz = Math.floor((z - r) / c); iz <= Math.floor((z + r) / c); iz++) {
      for (let ix = Math.floor((x - r) / c); ix <= Math.floor((x + r) / c); ix++) {
        const arr = this.cells.get(this.key(ix, iz));
        if (!arr) continue;
        for (const it of arr) {
          if (seen) { if (seen.has(it)) continue; seen.add(it); }
          out.push(it);
        }
      }
    }
    return out;
  }
}

export function bboxOf(p: ArrayLike<number>): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    if (p[i] < a) a = p[i];
    if (p[i] > c) c = p[i];
    if (p[i + 1] < b) b = p[i + 1];
    if (p[i + 1] > d) d = p[i + 1];
  }
  return [a, b, c, d];
}
