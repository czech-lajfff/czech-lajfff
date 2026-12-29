// Pásy tramvajových kolejí, přes které chodci nechodí: souřadnice celé sítě v jednom poli čísel, objekt úseku vzniká
// až při prvním dotazu v jeho okolí (sto tisíc objektů s volnými čísly by na telefonu stálo asi 10 MB).
import { GridIndex } from './spatial';

export interface TrackBand { ax: number; az: number; bx: number; bz: number; r: number }

const STRIDE = 5;

export class TrackIndex {
  private readonly grid: GridIndex<number>;
  private readonly data: number[] = [];
  private readonly made: (TrackBand | undefined)[] = [];
  private readonly ids: number[] = [];
  constructor(cell: number) { this.grid = new GridIndex<number>(cell); }

  add(chunk: string, s: TrackBand, x0: number, z0: number, x1 = x0, z1 = z0): void {
    const id = this.made.length;
    this.made.push(undefined);
    this.data.push(s.ax, s.az, s.bx, s.bz, s.r);
    this.grid.add(chunk, id, x0, z0, x1, z1);
  }

  /** jako `GridIndex.query`; tentýž úsek vrací pokaždé jako tentýž objekt */
  query(x: number, z: number, r: number, out: TrackBand[] = [], dedupe = true): TrackBand[] {
    this.ids.length = 0;
    for (const id of this.grid.query(x, z, r, this.ids, dedupe)) {
      let s = this.made[id];
      if (!s) {
        const d = this.data, i = id * STRIDE;
        s = this.made[id] = { ax: d[i], az: d[i + 1], bx: d[i + 2], bz: d[i + 3], r: d[i + 4] };
      }
      out.push(s);
    }
    return out;
  }
}
