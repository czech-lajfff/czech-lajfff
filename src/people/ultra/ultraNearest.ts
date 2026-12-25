// Nejbližší body sítě přes mřížku (čistá logika). Výsledek je stejný jako při projití všech bodů od prvního k poslednímu,
// i při shodné vzdálenosti, kterou mají zdvojené vrcholy na švech textury.
import type { Points } from './ultraScalp';

const id = (x: number, y: number, z: number): number => ((x + 1024) * 2048 + y + 1024) * 2048 + z + 1024;

export class Nearest {
  private readonly cells = new Map<number, number[]>();
  /** nalezené body od nejbližšího a čtverce jejich vzdáleností; platí `count` prvních */
  readonly index: number[] = [];
  readonly square: number[] = [];
  count = 0;

  constructor(private readonly p: Points, list: Iterable<number>, private readonly cell = 0.012) {
    for (const i of list) {
      const k = id(Math.floor(p.getX(i) / cell), Math.floor(p.getY(i) / cell), Math.floor(p.getZ(i) / cell)), c = this.cells.get(k);
      if (c) c.push(i); else this.cells.set(k, [i]);
    }
  }

  /** najde nejvýš `n` bodů; když ani první není do `within` (m), vrátí `false` a seznam neplatí */
  find(x: number, y: number, z: number, n: number, within = 2): boolean {
    const { p, cell, index, square } = this, cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    this.count = 0;
    for (let r = 0; ; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        // jen slupka krychle, vnitřek už je hotový
        const step = Math.abs(a) === r || Math.abs(b) === r ? 1 : 2 * r;
        for (let c = -r; c <= r; c += step) {
          const list = this.cells.get(id(cx + a, cy + b, cz + c));
          if (!list) continue;
          for (const i of list) {
            const d = (p.getX(i) - x) ** 2 + (p.getY(i) - y) ** 2 + (p.getZ(i) - z) ** 2;
            let k = this.count;
            if (k === n) { if (d > square[n - 1] || d === square[n - 1] && i > index[n - 1]) continue; k--; } else this.count++;
            for (; k > 0 && (square[k - 1] > d || square[k - 1] === d && index[k - 1] > i); k--) { square[k] = square[k - 1]; index[k] = index[k - 1]; }
            square[k] = d; index[k] = i;
          }
        }
      }
      // všechno mimo prošlou krychli je dál než její nejbližší stěna
      const done = r * cell, near = this.count ? square[0] : Infinity;
      if (this.count === n && square[n - 1] < done * done) return near <= within * within;
      if (done > within) return near <= within * within;
    }
  }
}
