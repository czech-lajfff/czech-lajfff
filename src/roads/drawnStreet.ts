// Výška nakreslené vozovky a chodníku. `Collision.groundAt` vrací terén, pásy silnic leží nad ním (surfaceLevels.ts) a na zlomu
// hrubé mřížky i víc; malá kola a boty postav v misi by se bez toho utopily v dlažbě.
import { indexedRoofHeight } from '../world/roofIndex';

export interface DrawnFaces { position: ArrayLike<number>; index: ArrayLike<number>; minX: number; maxX: number; minZ: number; maxZ: number }

/** strana buňky (m); trojúhelníky buňky se vyberou při prvním dotazu do ní */
const CELL = 4;
/** plocha výš nad zemí je most nebo nástupiště nad hlavou (m) */
const REACH = 0.6;

export class DrawnStreet {
  private readonly cells = new Map<number, Float32Array>();

  constructor(private readonly faces: () => Iterable<DrawnFaces>) {}

  /** po výměně dlaždice */
  clear(): void { this.cells.clear(); }

  /** Povrch pod bodem, na kterém by se mělo stát; `ground` = výška terénu, platí mimo silnice. */
  at(x: number, z: number, ground: number): number {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), key = (i + 100000) * 1000000 + j + 100000;
    let cell = this.cells.get(key);
    if (!cell) this.cells.set(key, cell = this.collect(i * CELL, j * CELL));
    let best = ground;
    for (let k = 0; k < cell.length; k += 9) {
      const y = indexedRoofHeight(cell, k, x, z);
      if (y !== undefined && y > best && y < ground + REACH) best = y;
    }
    return best;
  }

  private collect(x0: number, z0: number): Float32Array {
    const out: number[] = [], x1 = x0 + CELL, z1 = z0 + CELL;
    for (const { position: P, index: I, ...b } of this.faces()) {
      if (b.maxX < x0 || b.minX > x1 || b.maxZ < z0 || b.minZ > z1) continue;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 3, c = I[t + 1] * 3, d = I[t + 2] * 3;
        if (Math.max(P[a], P[c], P[d]) < x0 || Math.min(P[a], P[c], P[d]) > x1
          || Math.max(P[a + 2], P[c + 2], P[d + 2]) < z0 || Math.min(P[a + 2], P[c + 2], P[d + 2]) > z1) continue;
        for (const v of [a, c, d]) out.push(P[v], P[v + 1], P[v + 2]);
      }
    }
    return Float32Array.from(out);
  }
}
