// Typy pro řídký rastr sparseRaster.mjs (pipeline i runtime).
type Cells = Uint8Array | Int16Array;
export class SparseRaster<T extends Cells = Uint8Array> {
  constructor(nx: number, nz: number, Type?: new (length: number) => T, empty?: number);
  readonly nx: number;
  readonly nz: number;
  readonly empty: number;
  readonly dir: Int32Array;
  readonly data: T;
  /** hodnota buňky; ix a iz musí ležet v rastru */
  at(ix: number, iz: number): number;
  put(ix: number, iz: number, v: number): void;
  /** hodnota podle pořadí po řádcích (iz · nx + ix) */
  get(i: number): number;
  set(i: number, v: number): void;
  /** neprázdné buňky, po blocích (ne po řádcích) */
  forEach(fn: (i: number, v: number) => void): void;
  /** uvolní rezervu po dokončení zápisu */
  trim(): this;
  /** plný rastr po řádcích (nová kopie) */
  dense(): T;
}
