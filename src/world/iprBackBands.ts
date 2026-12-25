import { Vector3 } from 'three';
import type { GeoArrays } from './buildingGeometry';
import type { BuildingStrip } from './buildingStrips';
import { packRange, type Block } from './iprTrzisteStrips';

// D172. Skalární trojčin vektorů od vrcholů k oku. Posunutí každého
// vrcholu o nejvýše e dává tři lineární členy, tři kvadratické a jeden
// kubický. Pro pevné chyby je součet afinní v poloze oka, stačí tedy
// osm rohů. Mezi horní a dolní mezí interpolujeme konzervativní odhad.
export function backBandClassifier({ position, index }: Pick<GeoArrays, 'position' | 'index'>, box: Block) {
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
  const u = new Vector3(), v = new Vector3(), w = new Vector3(), eye = new Vector3();
  const e = .04;
  const area = (x: Vector3, y: Vector3) => eye.crossVectors(x, y).length();
  return (i: number) => {
    a.fromArray(position, index[i] * 3);
    b.fromArray(position, index[i + 1] * 3);
    c.fromArray(position, index[i + 2] * 3);
    n.crossVectors(u.subVectors(b, a), v.subVectors(c, a));
    let band = 8;
    for (let j = 0; j < 4; j++) {
      let bottom = 0;
      for (let y = 0; y <= 64; y += 64) {
        eye.set(box[0] + (j & 1 ? box[2] : -box[2]), y, box[1] + (j & 2 ? box[3] : -box[3]));
        u.subVectors(eye, a); v.subVectors(eye, b); w.subVectors(eye, c);
        const d = n.dot(u);
        if (!y && !(d < 0)) return 0;
        const upper = d + e * (area(u, v) + area(v, w) + area(w, u)) +
          e * e * (u.length() + v.length() + w.length() + e) + 1e-6;
        if (!y) {
          if (!(upper < 0)) return 0;
          bottom = upper;
        } else {
          while (band && !((8 - band) * bottom + band * upper < 0)) band--;
          if (!band) return 0;
        }
      }
    }
    return band;
  };
}

/** Po původním prostorovém řazení, výhradně v těle aktivní sítě.
 * Pásy začínají na hranicích celých trojúhelníků. Při pohledu zvenčí
 * a ve stínu zůstávají všechny dostupné pro obvyklý ořez. */
export function packBackBands(g: GeoArrays, reverse?: [number, number], step: 8 | 32 = 8) {
  const { position, index, strips, backFaceBox, backFaceEnd: start } = g;
  if (!backFaceBox || !strips || !start) return;
  const end = g.detail?.start ?? index.length;
  const level = backBandClassifier(g, backFaceBox);
  const bins: number[][] = Array.from({ length: 9 }, () => []);
  // Při sdružení sousedních úrovní vždy zaokrouhlit dolů.
  const stride = step / 8;
  for (let i = start; i < end; i += 3) bins[Math.floor(level(i) / stride) * stride].push(i);
  const src = index.slice(start, end);
  const spans = strips.filter(s => s.end <= start);
  let at = start;
  g.backBands = [];
  for (let h = 8; h >= 0; h--) {
    if (!bins[h].length) continue;
    let j = 0, cut = 0;
    let span: BuildingStrip | undefined;
    for (const i of bins[h]) {
      if (!span || i >= cut) {
        while (strips[j].end <= i) j++;
        cut = strips[j].end;
        span = { start: at, end: at, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
        spans.push(span);
      }
      for (let k = 0; k < 3; k++) {
        const p = src[i - start + k];
        index[at++] = p;
        for (let d = 0; d < 3; d++) {
          const value = position[p * 3 + d];
          span.min[d] = Math.min(span.min[d], value);
          span.max[d] = Math.max(span.max[d], value);
        }
      }
      span.end = at;
    }
    if (h === 8) {
      g.backFaceEnd = at;
      // Nová čela pro celou výšku sdílejí původní příčný směr.
      if (reverse) {
        spans.length = 0;
        spans.push(...packRange(g, 0, at, reverse[0], 4, reverse[1], 4)!);
      }
    } else if (h) g.backBands.push({ y: 8 * h, end: at });
  }
  g.strips = spans;
}
