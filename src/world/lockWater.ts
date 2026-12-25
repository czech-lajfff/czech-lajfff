import type { BufferAttribute } from 'three';
import { inLock, partitionLock, type LockSite } from './lockSites';

/** Rozdělení hladiny po vratech a aktualizace jen vrcholů uvnitř komor, bez dalšího meshe či shaderu. */
export class LockWater {
  private readonly rows: { first: number; count: number }[][];
  private position?: BufferAttribute;
  private readonly levels: number[];
  private readonly regions: { shape: Parameters<typeof inLock>[0]; level: () => number; chamber?: number }[];
  private dirty = false;

  constructor(private readonly sites: readonly LockSite[]) {
    this.rows = sites.map(() => []);
    this.levels = sites.map((s) => s.low);
    this.regions = sites.map((s, i) => ({ shape: s, level: () => this.levels[i], chamber: i }));
    for (const s of sites) for (const a of s.approaches) this.regions.push({ shape: a, level: () => a.level });
  }

  /** Stejné obrysy a hladiny jako u vrcholů vodní plochy, včetně pevné rejdy z vnější strany vrat. */
  levelAt = (x: number, z: number): number | undefined => {
    for (const r of this.regions) if (inLock(r.shape, x, z)) return r.level();
    return undefined;
  };

  append(poly: number[], y: number, tag: number, pos: number[], foam: number[], idx: number[], pool = 0, pools: number[] = []): void {
    const append = (p: number[], height: number, waterTag = tag) => {
      const first = pos.length / 3, n = p.length / 2;
      for (let i = 0; i < p.length; i += 2) { pos.push(p[i], height, p[i + 1]); foam.push(waterTag); pools.push(pool); }
      for (let i = 1; i + 1 < n; i++) idx.push(first, first + i, first + i + 1);
      return { first, count: n };
    };
    if (!this.regions.length) { append(poly, y); return; }
    let xa = Infinity, za = Infinity, xb = -Infinity, zb = -Infinity;
    for (let j = 0; j < poly.length; j += 2) {
      xa = Math.min(xa, poly[j]); xb = Math.max(xb, poly[j]);
      za = Math.min(za, poly[j + 1]); zb = Math.max(zb, poly[j + 1]);
    }
    let outside = [poly];
    for (const { shape, level, chamber } of this.regions) {
      const [x0, z0, x1, z1] = shape.box;
      if (x1 < xa || x0 > xb || z1 < za || z0 > zb) continue;
      outside = outside.flatMap((p) => {
        const part = partitionLock(p, shape);
        if (part.inside.length) {
          const row = append(part.inside, level(), 0);
          if (chamber !== undefined) this.rows[chamber].push(row);
        }
        return part.outside;
      });
    }
    for (const p of outside) append(p, y);
  }

  /** Řezy rastru zůstávají, ale starý neprůhledný pás už v modelované komoře nesmí nahrazovat vrata.
   *  U Štvanice ponecháme zbytek společného řezu mimo plavební ramena (elektrárna). */
  skipFace = (name: string, x: number, z: number): boolean => this.sites.some((s) => {
    if (s.kind === 'smichov') return name === 'plavební komora Smíchov';
    if (s.kind === 'manes') return name === 'plavební komora Mánes';
    return name === 'plavební komory a MVE Štvanice' && inLock(s, x, z, 0.6);
  });

  bind(pos: BufferAttribute): void { this.position = pos; }

  setLevel(i: number, height: number): void {
    const pos = this.position;
    if (this.levels[i] === height) return;
    this.levels[i] = height;
    if (!pos || !this.rows[i].length) return;
    for (const { first, count } of this.rows[i]) {
      for (let j = first; j < first + count; j++) pos.setY(j, height);
    }
    this.dirty = true;
  }

  flush(): void {
    const pos = this.position;
    if (!pos || !this.dirty) return;
    this.dirty = false;
    // Když se hladina mimo kameru nekreslí, nepřidáváme stejné rozsahy každý snímek.
    if (!pos.updateRanges.length) {
      for (const rows of this.rows) for (const { first, count } of rows) pos.addUpdateRange(first * 3, count * 3);
    }
    pos.needsUpdate = true;
  }
}
