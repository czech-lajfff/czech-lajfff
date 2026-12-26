// Portikus Ústavu šlechtičen. Míry výzdoby odhadnuté z fotografie č. 12 v docs/ultra-hrad.md.
// Stejný místní rámec jako porticoPlan.ts, od středu úseku Ústavu.
import { Vector3 } from 'three';
import { KIND, LAYER, type Mason, type Stone } from './mason';

export function porticoDetail(m: Mason, cu: number, cv: number): void {
  const angle = Math.atan2(9, -6), c = Math.cos(angle), s = Math.sin(angle);
  const point = (x: number, d: number, y: number) => new Vector3(144.5 - cu + x * c - d * s, y, 27 - cv + x * s + d * c);
  const limestone: Stone = { color: '#e5d7bf', layer: LAYER.stucco };
  const sandstone: Stone = { color: '#948373', layer: LAYER.stone };
  const box = (x: number, d: number, w: number, depth: number, lo: number, hi: number, stone: Stone) => {
    const p = point(x, d, 0);
    m.box(p.x, p.z, w, depth, lo, hi, stone, -angle);
  };
  m.fine(() => {
    // O dva centimetry před šestnáctibokým vlysem. Každá polovina má v textuře vlastní řádek.
    const plaster: Stone = { color: '#e3ceb5', layer: LAYER.stucco };
    const band: Stone = { ...plaster, kind: KIND.inscription };
    const arc = (i: number, y: number) => point(5.5 * Math.cos(i * Math.PI / 16), 5.5 * Math.sin(i * Math.PI / 16), y);
    // Dva krajní díly na každé straně pokračují až ke zdi. Souřadnice štuku navazují,
    // ale bez masky písma, aby se u kraje neopakoval text z opačné strany.
    for (let i = 16; i > 0; i--) {
      const u = ((i > 8 ? 14 : 8) - i) / 6, end = u + 1 / 6, v = i > 8 ? 0.75 : 0.25;
      m.quad(arc(i, 76.62), arc(i - 1, 76.62), arc(i - 1, 77.5), arc(i, 77.5), i > 14 || i <= 2 ? plaster : band,
        [[u, v - 0.0625], [end, v - 0.0625], [end, v + 0.0625], [u, v + 0.0625]]);
    }
    for (const sign of [-1, 1]) {
      // Pilastry po stranách vstupu a bočních polí, bez zásahu do průchodu.
      for (const x of [1.55 * sign, 4.68 * sign]) {
        box(x, 1.31, 0.44, 0.22, 70, 76, limestone);
        box(x, 1.38, 0.62, 0.34, 67, 70, limestone);
        box(x, 1.38, 0.56, 0.31, 75.72, 76.22, limestone);
        box(x, 1.4, 0.69, 0.4, 76.22, 76.4, limestone);
      }
      const x = 4.53 * sign, p = point(x, 1.28, 0);
      box(x, 1.28, 0.82, 0.82, 77.8, 78.6, sandstone);
      box(x, 1.28, 0.94, 0.94, 78.6, 78.73, limestone);
      m.loft(p.x, p.z, [[0.27, 78.73], [0.29, 78.83], [0.15, 78.96], [0.16, 79.07],
        [0.32, 79.22], [0.37, 79.45], [0.32, 79.59], [0.4, 79.64], [0.39, 79.72],
        [0.23, 79.75], [0.12, 79.94], [0.15, 80.04], [0.02, 80.24]], 12, sandstone, 0, true);
    }
  });
}
