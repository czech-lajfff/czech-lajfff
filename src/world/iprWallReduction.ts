import type { GeoArrays } from './buildingGeometry';
import { packBuildingStrips, type BuildingStrip } from './buildingStrips';
import type { CapRange } from './roofCapRange';

interface Body {
  pos: Float32Array;
  idx: Uint32Array;
  caps: CapRange[];
  i: number;
  v: number;
}

/** Jen ve workeru při stavbě kvadrantu LOD0. Posouváme celé trojice indexů,
 * nikoli vrcholy: ani u otvorů a štítů se nemění hrany, vinutí či interpolace. */
export class IprWallReduction {
  private readonly spans: [number, number][] = [];

  /** Po přidání těla domu s IPR, ještě před společným balením krytů.
   * Ze skutečných souřadnic ve Float32, nikoli ze zaokrouhlené normály.
   * Rub, svislé detaily i sebemenší spád ponechat mezi stěnami. */
  add({ pos: p, idx, caps, i, v }: Body, firstIndex: number, firstVertex: number): void {
    this.spans.push([firstVertex, v]);
    for (let k = firstIndex; k < i; k += 3) {
      const a = 3 * idx[k], b = 3 * idx[k + 1], c = 3 * idx[k + 2];
      const y = p[a + 1];
      if (y !== p[b + 1] || y !== p[c + 1]) continue;
      const ny = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
      if (!(ny > 0)) continue;
      const last = caps.at(-1);
      if (k > firstIndex && last?.end === k && last.y === y) last.end += 3;
      else caps.push({ start: k, end: k + 3, y });
    }
  }

  /** Mezi kryty a římsami jsou po finish jen těla domů. Husté sítě IPR
   * oddělíme před běžné pásy, aby je neblokovaly vzdálené domy z téhož
   * sloupce. O viditelnosti dál rozhoduje stripCuller podle celých obálek. */
  pack(g: GeoArrays, midX: number, midZ: number): BuildingStrip[] | undefined {
    if (!this.spans.length) return packBuildingStrips(g);
    const { position: p, index } = g;
    const ipr = new Uint8Array(p.length / 3);
    for (const [from, to] of this.spans) ipr.fill(1, from, to);

    const start = g.capLevels?.at(-1)?.end ?? 0;
    const end = g.detail?.start ?? index.length;
    const bins = new Map<number, number[]>();
    // Šikmé pásy napříč kvadrantem: od okraje v Z k okraji v X. Jejich
    // příčné dělení po 32 m zmenší osové obálky. Klíč určuje jen pořadí,
    // obálka níže vždy zahrnuje i přesahy dlouhých stěn přes hranice pásů.
    const x = (v: number) => Math.abs(p[3 * v] - midX);
    const diagonal = (v: number) => Math.abs(p[3 * v + 2] - midZ) - x(v);
    for (let i = start; i < end; i += 3) {
      const a = index[i], b = index[i + 1], c = index[i + 2];
      if (!ipr[a]) continue;
      const band = Math.floor(Math.min(diagonal(a), diagonal(b), diagonal(c)) / 16);
      const key = band * 1024 + Math.floor((x(a) + x(b) + x(c)) / (3 * 32));
      let list = bins.get(key);
      if (!list) bins.set(key, list = []);
      list.push(a, b, c);
    }
    if (!bins.size) return packBuildingStrips(g);

    // Zprava uvolníme místo pro IPR bez změny vzájemného pořadí ostatních domů.
    for (let i = end, j = end; i > start;) {
      i -= 3;
      if (ipr[index[i]]) continue;
      j -= 3;
      index.copyWithin(j, i, i + 3);
    }
    const strips: BuildingStrip[] = [];
    let cursor = start;
    for (const key of [...bins.keys()].sort((a, b) => b - a)) {
      const list = bins.get(key)!;
      const strip: BuildingStrip = { start: cursor, end: cursor + list.length,
        min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      for (const v of list) for (let axis = 0; axis < 3; axis++) {
        const t = p[3 * v + axis];
        strip.min[axis] = Math.min(strip.min[axis], t);
        strip.max[axis] = Math.max(strip.max[axis], t);
      }
      index.set(list, cursor);
      cursor = strip.end;
      strips.push(strip);
    }
    const rest = packBuildingStrips({ index: index.subarray(cursor, end), position: p, sphere: g.sphere });
    for (const s of rest ?? []) strips.push({ ...s, start: cursor + s.start, end: cursor + s.end });
    return strips;
  }
}
