// Vzor říční pěny pro Ultra: bubliny a krajkové pruhy, hodnoty rozložené rovnoměrně v 0–1. Shader pak pěnu o pokrytí c
// kreslí jako „hodnota nad 1 − c“, takže se rozpadá do ok a cárů a pokryje přesně tolik plochy, kolik má.
import { mulberry32 } from '../../../core/util';

export const FOAM_SIZE = 512;

/** vzdálenost k nejbližšímu a druhému nejbližšímu bodu v opakované mřížce `cells` × `cells` */
function cellular(x: number, y: number, cells: number, points: Float32Array): [number, number] {
  const gx = x * cells, gy = y * cells, ix = Math.floor(gx), iy = Math.floor(gy);
  let a = 9, b = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const k = (((iy + j + cells) % cells) * cells + ((ix + i + cells) % cells)) * 2;
    const d = Math.hypot(ix + i + points[k] - gx, iy + j + points[k + 1] - gy);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return [a, b];
}

export function foamPattern(size = FOAM_SIZE): Uint8Array {
  const rnd = mulberry32(404), octaves = [7, 17, 41].map((cells) => ({ cells, points: Float32Array.from({ length: cells * cells * 2 }, rnd) }));
  const warp = { cells: 5, points: Float32Array.from({ length: 50 }, rnd) }, v = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, w = y / size, [soft] = cellular(u, w, warp.cells, warp.points);
    const s = u + 0.025 * Math.sin(2 * Math.PI * (2 * w + u)), t = w + 0.025 * Math.sin(2 * Math.PI * (3 * u - w));
    let sum = 0.55 * (1 - soft);
    octaves.forEach(({ cells, points }, i) => {
      const [a, b] = cellular(((s % 1) + 1) % 1, ((t % 1) + 1) % 1, cells, points);
      sum += [0.5, 0.42, 0.26][i] * Math.exp(-(b - a) * 5);
    });
    v[y * size + x] = sum;
  }
  // pořadí místo hodnoty: rozložení vyjde rovnoměrné
  const order = Uint32Array.from(v, (_, i) => i).sort((a, b) => v[a] - v[b]), out = new Uint8Array(v.length);
  order.forEach((i, rank) => { out[i] = Math.floor(rank * 256 / v.length); });
  return out;
}
