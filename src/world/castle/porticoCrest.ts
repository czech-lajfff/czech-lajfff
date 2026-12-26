// Portikus Ústavu šlechtičen, předloha Diego Delso, Commons, č. 12 v docs/ultra-hrad.md.
// Na snímku mají oba štítonoši křídla. V nízkém reliéfu ponecháváme obrys, hřívu a křídlo.
import type { P2, Plate } from './castlePlan';

const dark = '#786c60', stone = '#998978', light = '#b5a28a';
export function porticoCrest(c: P2, a: number): Plate[] {
  const out: Plate[] = [];
  const relief = (pts: P2[], color: string, z1: number, z0?: number) => out.push({ c, a, pts, color, z1, z0 });
  const oval = (r: number, h: number, y: number): P2[] => Array.from({ length: 16 }, (_, i) =>
    [r * Math.cos(i * Math.PI / 8), y + h * Math.sin(i * Math.PI / 8)]);
  relief([[-3.1, 78.1], [3.1, 78.1], [2.85, 78.65], [-2.85, 78.65]], '#638e83', 4.12, 3.65);
  relief([[-2.9, 78.65], [2.9, 78.65], [2.9, 78.8], [-2.9, 78.8]], dark, 4.19, 3.65);
  for (const sign of [-1, 1]) {
    const mirror = (p: P2[]): P2[] => sign === 1 ? p : p.map(([x, y]): P2 => [-x, y]).reverse();
    // Ležící gryf. Hlava se zobákem, hrudník, dlouhý hřbet a skrčená zadní noha.
    relief(mirror([[0.63, 78.8], [0.98, 79.16], [1.01, 79.63], [0.91, 80.03],
      [0.72, 80.11], [0.82, 80.24], [1.03, 80.28], [1.18, 80.47], [1.23, 80.28],
      [1.38, 80.17], [1.46, 79.74], [1.72, 79.56], [2.26, 79.4], [2.57, 79.27],
      [2.71, 79.01], [2.82, 78.8], [2.08, 78.8], [1.89, 78.96], [1.47, 79.01],
      [1.27, 78.8]]), stone, 4.06, 3.75);
    relief(mirror([[1.36, 79.47], [1.54, 80.24], [1.72, 80.1], [1.97, 79.76],
      [2.22, 79.55], [1.91, 79.61], [2.08, 79.38], [1.7, 79.45], [1.8, 79.29]]), dark, 4.1);
    relief(mirror([[1.5, 79.65], [1.59, 80.04], [1.88, 79.68], [1.69, 79.74], [1.78, 79.56]]), light, 4.13);
    relief(mirror([[0.83, 80.17], [1.12, 80.27], [1.31, 80.1], [1.14, 79.91], [1.06, 80.09]]), light, 4.12);
    relief(mirror([[2.03, 78.81], [2.17, 79.14], [2.36, 79.27], [2.52, 79.14], [2.42, 78.93], [2.58, 78.81]]), light, 4.13);
    relief(mirror([[2.4, 79.32], [2.67, 79.27], [2.81, 79.08], [2.86, 78.86],
      [2.68, 78.81], [2.72, 79.04], [2.57, 79.19]]), dark, 4.15);
    relief(mirror([[0.55, 78.85], [0.7, 79.25], [0.63, 79.85], [0.74, 80.02],
      [0.85, 79.97], [0.79, 79.81], [0.85, 79.36], [0.75, 79.04]]), light, 4.18);
  }
  relief(oval(0.66, 0.79, 79.56), dark, 4.15, 3.76);
  relief(oval(0.59, 0.72, 79.56), light, 4.19);
  relief(oval(0.52, 0.65, 79.56), stone, 4.22);
  relief(oval(0.2, 0.28, 79.56), dark, 4.25);
  relief([[-0.41, 80.16], [-0.64, 80.45], [-0.59, 80.59], [-0.42, 80.64], [-0.2, 80.59],
    [0, 80.71], [0.2, 80.59], [0.42, 80.64], [0.59, 80.59], [0.64, 80.45], [0.41, 80.16]], dark, 4.26, 3.87);
  relief([[-0.45, 80.21], [-0.47, 80.32], [0.47, 80.32], [0.45, 80.21]], light, 4.29);
  return out;
}
