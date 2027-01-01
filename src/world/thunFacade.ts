import { Color } from 'three';
import { triangulateBuildingShape } from './buildingTriangulation';
import type { DecoContext } from './lichtensteinFacade';

type Point = readonly [number, number];
type Opening = DecoContext['openings'][number];

const sandstone = new Color('#b6a48a');
const sculpture = new Color('#95826a');
const dark = new Color('#3c362d');
const iron = new Color('#403f3c');
const reveal = new Color('#8e7c63');
const coatOfArms = new Color('#494746');
// Od západu. Tvar nad středním oknem je součástí heraldické výzdoby portálu.
const peaked = [false, true, false, true, true, true, false, true, true, true, false, true, false];

export function addThunDetail({ gb, bay, height, wallTop, wall, trim, openings }: DecoContext, lower: number,
  street: (s: number) => number): void {
  const ground = openings.filter(o => o.row === 0);
  const first = openings.filter(o => o.row === 1).sort((a, b) => a.left - b.left);
  const doors = openings.filter(o => o.row >= 3).sort((a, b) => a.left - b.left);
  const mid = (o: Opening) => (o.left + o.right) * 0.5;
  const flat = (c: Color, l: number, r: number, a: number, b: number, d: number) => {
    gb.setColor(c);
    bay.flat(l, r, a, b, d);
  };
  const fill = (colour: Color, ring: readonly Point[], d: number) => {
    gb.setColor(colour);
    for (const [i, j, k] of triangulateBuildingShape(ring.map(([x, y]) => ({ x, y })), [])) {
      const [a, b, c] = [ring[i], ring[j], ring[k]];
      bay.quad([a[0], a[1], d], [b[0], b[1], d], [c[0], c[1], d], [c[0], c[1], d], [0, 0, 1]);
    }
  };
  const strip = (colour: Color, a: Point, b: Point, thick: number, d: number) => {
    gb.setColor(colour);
    bay.quad([a[0], a[1], d], [b[0], b[1], d], [b[0], b[1] + thick, d], [a[0], a[1] + thick, d], [0, 0, 1]);
  };
  const cornice = (l: number, r: number, y: number, d: number, h: number) => {
    flat(reveal, l, r, y - h, y, d - 0.04);
    flat(trim, l, r, y, y + 0.14, d);
    bay.quad([l, y + 0.14, 0], [r, y + 0.14, 0], [r, y + 0.14, d], [l, y + 0.14, d], [0, 1, 0]);
  };
  const arch = (x: number, y: number, w: number, rise: number, n: number): Point[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const u = i * 2 / n - 1;
      return [x + w * u, y + rise * (1 - u * u)];
    });

  // Kamenná podezdívka drží stejnou kótu jako parapety přízemí. Ve svahu
  // se zvětšuje její viditelná výška a v místě tří dveří se přeruší.
  const plinth = 0.105 * height - 0.16;
  bay.surface('ashlar');
  let l = -bay.half;
  for (const opening of doors) {
    // Líc soklu je za lemem portálu, takže se s ním v hloubce nekříží.
    // Vytažená krycí hrana končí před vnějším okrajem ostění (0,13 m).
    flat(sandstone, l, opening.left - 0.04, lower, plinth, 0.012);
    flat(trim, l === -bay.half ? l : l + 0.10, opening.left - 0.14, plinth - 0.10, plinth + 0.04, 0.075);
    l = opening.right + 0.04;
  }
  flat(sandstone, l, bay.half, lower, plinth, 0.012);
  flat(trim, l + 0.10, bay.half, plinth - 0.10, plinth + 0.04, 0.075);
  bay.surface();

  for (const o of ground) {
    const x = mid(o), y = Math.min(plinth - 0.36, Math.max(street(x) + 0.18, plinth - 1.10));
    if (y > street(x)) {
      flat(reveal, x - 0.48, x + 0.48, y - 0.065, y + 0.34, 0.035);
      flat(dark, x - 0.33, x + 0.33, y, y + 0.25, 0.039);
    }
    // Černé mříže jsou v zapuštěném přízemním okně před jeho sklem.
    for (const shift of [-0.38, 0.38]) flat(iron, x + shift - 0.025, x + shift + 0.025, o.lo + 0.05, o.hi - 0.05, -0.07);
    for (const ratio of [0.26, 0.49, 0.72]) {
      const rung = o.lo + (o.hi - o.lo) * ratio;
      flat(iron, o.left + 0.045, o.right - 0.045, rung, rung + 0.042, -0.065);
    }
  }
  for (const [i, o] of first.entries()) {
    const x = mid(o), y = o.hi + 0.19, w = (o.right - o.left) * 0.62;
    const ridge: Point[] = peaked[i] ? [[x - w, y], [x, y + 0.50], [x + w, y]] : arch(x, y, w, 0.40, 4);
    fill(sandstone, [[x - w, y - 0.08], [x + w, y - 0.08], ...ridge.slice().reverse()], 0.055);
    for (let k = 1; k < ridge.length; k++) strip(trim, ridge[k - 1], ridge[k], 0.13, 0.14);
  }

  // Vyšší koruna středního rizalitu nese vlastní štít. Menší štíty křídel
  // sedí na průběžné korunní římse a splývají s mansardou za nimi.
  for (const [axis, w, risalit, rise] of [[0.123, 2.85, 0.12, 0.93], [0.5, 3.65, 0.88, 1.24], [0.877, 2.85, 0.12, 0.93]]) {
    const x = (2 * axis - 1) * bay.half, y = wallTop + risalit;
    // Při pohledu zdola musí čelo překrývat stěnu za ním. Lem oblouku
    // a jeho výplň sdílejí rovinu, aby se mezi nimi neukázala obloha.
    const depth = 0.09;
    if (axis === 0.5) {
      const w = 6.1;
      flat(wall, x - w, x + w, wallTop - 0.64, y - 0.07, depth);
      cornice(x - w, x + w, y - 0.08, 0.32, 0.19);
    } else flat(wall, x - w, x + w, wallTop - 0.50, y - 0.07, depth);
    const curve = arch(x, y + 0.06, w, rise, 8);
    fill(wall, curve, depth);
    for (let k = 1; k < curve.length; k++) strip(trim, curve[k - 1], curve[k], 0.13, depth);
    flat(trim, x - w, x + w, y - 0.07, y + 0.06, depth);
    const cap = y + rise + 0.17;
    fill(sculpture, [[x - 0.20, cap], [x + 0.20, cap], [x + 0.21, cap + 0.26], [x + 0.11, cap + 0.42],
      [x + 0.17, cap + 0.55], [x - 0.17, cap + 0.55], [x - 0.11, cap + 0.42], [x - 0.21, cap + 0.26]], 0.15);
  }

  const main = doors.find(o => o.row === 4);
  if (!main) return;
  const x = mid(main), y = main.hi;
  for (const door of doors) {
    if (door === main) continue;
    const s = mid(door), centre = door.hi + 0.83;
    const oval = (w: number, h: number) => Array.from({ length: 10 }, (_, k): Point => {
      const angle = k * Math.PI / 5;
      return [s + w * Math.cos(angle), centre + h * Math.sin(angle)];
    });
    fill(trim, oval(0.65, 0.78), 0.035);
    fill(reveal, oval(0.55, 0.68), 0.040);
    fill(dark, oval(0.46, 0.59), 0.045);
    flat(iron, s - 0.025, s + 0.025, centre - 0.58, centre + 0.58, 0.052);
  }
  cornice(x - 2.85, x + 2.85, y + 0.71, 0.30, 0.16);
  for (const side of [-1, 1]) {
    const s = x + side * 1.98;
    // Hlava míří k oblouku, zvednuté křídlo je na vnější straně.
    // Kamenné orlice sahají zpod konzol až pod patu oblouku.
    const relief = (colour: Color, ox: number, oy: number, outline: readonly Point[], d: number) =>
      fill(colour, outline.map(([u, v]) => [ox + side * u, oy + v]), d);
    relief(sculpture, s, y, [[-0.61, 0.25], [-0.48, 0.46], [-0.30, 0.49], [-0.14, 0.37], [-0.12, 0.13],
      [0.12, 0.06], [0.23, 0.38], [0.53, 0.55], [0.62, 0.38], [0.56, 0.08], [0.43, -0.19],
      [0.38, -0.47], [0.27, -0.58], [0.21, -0.90], [0.28, -1.17], [0.18, -1.49],
      [-0.10, -1.73], [-0.38, -1.75], [-0.31, -1.42], [-0.44, -1.31], [-0.34, -1.06],
      [-0.54, -0.81], [-0.49, -0.43], [-0.27, -0.19], [-0.28, 0.11], [-0.51, 0.10]], 0.26);
    relief(sandstone, s, y, [[-0.51, 0.24], [-0.37, 0.38], [-0.23, 0.28], [-0.27, 0.18]], 0.29);
    relief(reveal, s, y, [[0.10, -0.64], [0.40, 0.14], [0.53, 0.38], [0.37, -0.18]], 0.282);
    relief(sculpture, s, y + 0.86, [[-0.48, 0], [0.47, 0], [0.38, 0.33], [0.10, 0.48],
      [0.16, 0.81], [0.07, 0.98], [-0.14, 0.98], [-0.25, 0.78], [-0.22, 0.57], [-0.48, 0.29]], 0.24);
    relief(coatOfArms, x + side * 0.50, height * 0.76, [[-0.40, 0.43], [0.40, 0.43], [0.31, -0.16],
      [0, -0.45], [-0.31, -0.16]], 0.25);
  }
}
