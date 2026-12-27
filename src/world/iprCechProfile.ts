// DTM hl. m. Prahy, JVF 1.5.0.2, veřejný výdej IS DMVS 30. 11. 2026.
// Datový podklad © IPR Praha, CC BY 4.0; otisky DI/ZPS_KR pro MČ 500054
// a 500186: docs/IPR-STEFANIK-PROFIL.md#vstupy. Jen jednotlivé kóty Bpv,
// EPSG:5514 → tools/ipr-3d/projection.mjs → staničení historické desky.
// Mosty 3D 1000519: IoU 0,791, odstup 0,99 m, ale horní obálka v s=82
// má 195,36 oproti 194,78 na koleji. Není zdrojem výšek ani konstrukce.
import type { deckFrame, DeckSeg } from './bridgeEdges';

type Axis = ReturnType<typeof deckFrame> & { ax: number; az: number; hw: number };
/** `heightAt` = výška ulice, na kterou deska navazuje, mimo ulici zem */
type Terrain = { waterLevelAsl: number; heightAt(x: number, z: number): number };
type Point = [number, number, number];

// Jedna niveleta pro oba směry včetně chodníků. Kóty os vozovek DI
// 1000414277003 a 1000414275591, na jihu 1000414275301 a 1000414275960.
// Uprostřed kontrola kolejemi 1000428539488 a 1000428539949 a hranami dopravních
// ploch ZPS 100021913463, 100021913465, na severu 100021917847 a 100021918975.
// Křižovatka: DI 1000414275941, 1000414277204 (přejezdy TT), nikoliv
// spodní 1000414275890. Mezi řezy lineárně, nikoli od místní hladiny.
const grade = [
  [-30.72, 192.45], [-16.74, 192.69], [-7.97, 192.90], [-0.9, 193.05],
  [26.82, 193.66], [80.59, 194.73], [127.78, 195.71], [165.22, 196.41],
  [172.66, 196.44], [186.61, 196.40], [189.5, 196.39],
] as const;

const EPS = 1e-6;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** s od Pařížské na Letnou, u kladné proti proudu. Šířky a dojezdy
 * jsou herní přechody na DMR 5G © ČÚZK, nikoliv další zaměřené kóty. */
export function iprCechProfile(axis: Axis, terrain: Terrain) {
  const { ax, az, ux, uz, length, hw } = axis;
  const height = (s: number) => {
    let i = 1;
    while (i < grade.length - 1 && s > grade[i][0]) i++;
    const [a, ha] = grade[i - 1], [b, hb] = grade[i];
    return ha + clamp((s - a) / (b - a)) * (hb - ha) - terrain.waterLevelAsl;
  };
  const breaks = [0, ...grade.map(([s]) => s).filter(s => s > 0 && s < length), length];
  const deck: number[] = [], asphalt: number[] = [], guards: DeckSeg[] = [];
  // Odhad tloušťky severního předmostí nad spodní vozovkou, ne kóta DI.
  const thickness = (north: boolean) => north ? 0.25 : 0.6;

  // Řady od čela ven. Na severu sleduje říční hrana rozvětvení kolejí
  // a pak vede mezi horní vozovkou a ústím podjezdu na nábřeží.
  function approach(north: boolean, columns: number[][]) {
    const bottom = ([x, y, z]: Point): Point => [x, y - thickness(north), z];
    const rows = columns.map(([u, edge]) => {
      const side = Math.abs(u);
      const fade = north ? clamp((80 - side) / 64) : clamp((40 - side) / 28);
      const end = north ? 206 : -34;
      const cuts = north
        ? [edge, (3 * edge + 198) / 4, (edge + 198) / 2, (edge + 3 * 198) / 4, 198, 202, end]
        : [edge, -11, -16.74, -25, end];
      return cuts.map((s): Point => {
        const x = ax + s * ux + u * uz, z = az + s * uz - u * ux;
        const ground = terrain.heightAt(x, z);
        const over = height(s) - ground;
        // Letenská ulice je o 0,4 m výš než kóty desky: přechod se rozloží na celé předpolí, ať v něm není zlom.
        const weight = fade * (!north ? clamp((s - end) / 9) : clamp((end - s) / (over < 0 ? end - length : 8)));
        return [x, ground + weight * (north ? over : Math.max(0, over)), z];
      });
    });
    const bands = rows.slice(1).map((right, i) => {
      const left = rows[i], u0 = columns[i][0], u1 = columns[i + 1][0];
      const side = Math.abs((u0 + u1) / 2);
      const floors: ((x: number, z: number) => number | null)[] = [];
      // Tentýž trojúhelník pro kolizi i vrchní líc.
      function face(out: number[], p: Point, q: Point, r: Point) {
        if (!north) [q, r] = [r, q];
        out.push(...p, ...q, ...r);
        deck.push(...bottom(r), ...bottom(q), ...bottom(p));
        const dx = q[0] - p[0], dz = q[2] - p[2], ex = r[0] - p[0], ez = r[2] - p[2];
        const det = dx * ez - dz * ex;
        floors.push((x, z) => {
          const b = ((x - p[0]) * ez - (z - p[2]) * ex) / det;
          const c = ((z - p[2]) * dx - (x - p[0]) * dz) / det;
          return b >= -1e-7 && c >= -1e-7 && b + c <= 1 + 1e-7
            ? p[1] + b * (q[1] - p[1]) + c * (r[1] - p[1]) : null;
        });
      }
      for (let j = 1; j < left.length; j++) {
        const road = j === 1 ? side <= 5.55 : j < left.length - 1;
        const top = road ? asphalt : deck;
        face(top, left[j - 1], left[j], right[j]);
        face(top, left[j - 1], right[j], right[j - 1]);
      }
      if (side > hw) {
        const [p, q] = north ? [left[0], right[0]] : [right[0], left[0]];
        deck.push(...p, ...q, ...bottom(q), ...p, ...bottom(q), ...bottom(p));
        if (side < (north ? 64 : 32)) guards.push({
          ax: p[0], az: p[2], bx: q[0], bz: q[2], ha: p[1], hb: q[1], hw: 0.1,
        });
      }
      return { u0, u1, floors };
    });
    return (x: number, z: number, u: number) => {
      for (const { u0, u1, floors } of bands) {
        if (u < u0 - EPS || u > u1 + EPS) continue;
        for (const floor of floors) {
          const y = floor(x, z);
          if (y !== null) return y;
        }
      }
      return null;
    };
  }
  const ends = (s: number) => [-hw, -5.55, 0, 5.55, hw].map(u => [u, s]);
  const south = approach(false, [
    [-40, -8], [-32, -8], [-22, -7], [-12, -6], ...ends(0),
    [12, -6], [22, -7], [32, -8], [40, -8],
  ]);
  const north = approach(true, [
    [-80, 178], [-72, 179], [-64, 181], [-48, 184], [-36, 185], [-26, 186], [-21, 186],
    [-16, 179], [-11, 174], ...ends(length), [11, 173], [16, 180],
    [21, 184.4], [26, 184.4], [36, 183.9], [48, 183.5], [64, 183], [80, 182],
  ]);
  function deckAt(x: number, z: number) {
    const s = axis.station(x, z), u = axis.offset(x, z);
    if (s < -34 - EPS || s > 206 + EPS || Math.abs(u) > 80 + EPS) return null;
    if (s < 0) return south(x, z, u);
    if (s > length) return north(x, z, u);
    return Math.abs(u) <= hw ? height(s) : null;
  }
  function approachSoffit(x: number, z: number) {
    const s = axis.station(x, z);
    if (s >= 0 && s <= length) return null;
    const top = deckAt(x, z);
    return top === null ? null : top - thickness(s > length);
  }
  return { height, breaks, deck, asphalt, deckAt, approachSoffit, guards };
}
