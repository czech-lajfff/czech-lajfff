// O kolik leží nakreslený povrch (chodník, pěší zóna, pěšina, přechod, vozovka) nad výškou z `Collision.groundAt`.
// Podle ní jezdí auta a kola; jen nohy postav si tenhle odstup přičtou (`Collision.footLift`). Mapu dlaždice staví worker
// silnic (roads/footingMap.ts) z trojúhelníků, které se opravdu kreslí.
import type { RoadGeo } from '../roads/roadGeometry';

export const FOOTING_CELL = 0.25;
const TILE = 500, N = TILE / FOOTING_CELL;

/** Řádky buněk 0,25 m: `rows[j]` až `rows[j + 1]` jsou úseky řádku j, úsek = začátek (11 bitů) × 32 + odstup v centimetrech. */
export interface Footing { x0: number; z0: number; rows: Uint32Array; runs: Uint16Array }

export const footingOf = (roads?: readonly (RoadGeo | null)[] | null): Footing | undefined => roads?.find((g) => g?.footing)?.footing;

/** `cells`: odstup v centimetrech (0 až 31) po řádcích, N × N */
export function packFooting(x0: number, z0: number, cells: Uint8Array): Footing {
  const rows = new Uint32Array(N + 1), runs: number[] = [];
  // čtveřice stejných buněk naráz: čtyři miliony buněk dlaždice jsou z velké části prázdné
  const words = cells.byteOffset % 4 ? null : new Uint32Array(cells.buffer, cells.byteOffset, cells.length >> 2);
  for (let j = 0; j < N; j++) {
    for (let i = 0, last = 0, at = j * N; i < N; i++, at++) {
      if (words && !(at & 3)) while (i + 4 <= N && words[at >> 2] === last * 0x01010101) { i += 4; at += 4; }
      if (i >= N) break;
      const c = cells[at]; if (c !== last) { last = c; runs.push(i << 5 | c); }
    }
    rows[j + 1] = runs.length;
  }
  return { x0, z0, rows, runs: Uint16Array.from(runs) };
}

/** odstupy načtených dlaždic; dotaz nic nealokuje */
export class FootingMap {
  private readonly tiles = new Map<number, Footing>();
  private readonly keys = new Map<string, number>();

  set(key: string, footing?: Footing): void {
    this.remove(key);
    if (!footing) return;
    const at = tileAt(footing.x0 + 1, footing.z0 + 1);
    this.tiles.set(at, footing); this.keys.set(key, at);
  }

  remove(key: string): void {
    const at = this.keys.get(key);
    if (at !== undefined) { this.tiles.delete(at); this.keys.delete(key); }
  }

  /** odstup v metrech; mezi středy buněk plynule, takže noha na obrubník vystoupá na čtvrt metru */
  at(x: number, z: number): number {
    const gx = x / FOOTING_CELL - 0.5, gz = z / FOOTING_CELL - 0.5, i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j;
    const top = this.cell(i, j) * (1 - u) + this.cell(i + 1, j) * u, bottom = this.cell(i, j + 1) * (1 - u) + this.cell(i + 1, j + 1) * u;
    return (top * (1 - v) + bottom * v) / 100;
  }

  private cell(i: number, j: number): number {
    const f = this.tiles.get(tileAt((i + 0.5) * FOOTING_CELL, (j + 0.5) * FOOTING_CELL));
    if (!f) return 0;
    const col = i - f.x0 / FOOTING_CELL, row = j - f.z0 / FOOTING_CELL, first = f.rows[row];
    let lo = first, hi = f.rows[row + 1];
    while (lo < hi) { const mid = (lo + hi) >> 1; if (f.runs[mid] >> 5 <= col) lo = mid + 1; else hi = mid; }
    return lo > first ? f.runs[lo - 1] & 31 : 0;
  }
}

const tileAt = (x: number, z: number) => (Math.floor(x / TILE) + 4096) * 8192 + Math.floor(z / TILE) + 4096;
