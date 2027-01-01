/**
 * Souvislé plochy na opěrných zdech u okruhu na Malovance: ulice Na Malovance s chodníky (navazuje na most Parléřovy)
 * a plošina u výtahu na zastávku. Mřížka terénu má krok 10 m a svislou zeď neumí, plocha proto nahrazuje terén nad
 * zářezem. Řada = [z, x západního okraje, výška, x východního okraje, výška]; bez východní výšky leží okraj na terénu.
 */
type Row = readonly [z: number, west: number, westY: number, east: number, eastY?: number];
export interface Plate { rows: readonly Row[]; axes: readonly (readonly number[])[] }
export const MALOVANKA_PLATES: readonly Plate[] = [
  {
    rows: [
      [-1.5, -2833, 93.6, -2828.5], [1.55, -2845.7, 94.6, -2828.5], [4.6, -2845.7, 94.6, -2829.5], [7.8, -2845.7, 94.6, -2829.5], [10.5, -2845.7, 94.6, -2829.5], [13, -2845.7, 94.6, -2829.5],
      [13.1, -2846.6, 94.6, -2829.5], [15.3, -2846.6, 94.9, -2831], [17.5, -2846.7, 95.3, -2834], [20, -2848.8, 95.77, -2836.75], [21.5, -2849.6, 96, -2837.5],
      [23.5, -2850.5, 96.25, -2838], [26, -2851.1, 96.5, -2838.3], [28.3, -2851.6, 96.7, -2838.7], [30, -2852.2, 96.85, -2839], [31.6, -2852.7, 96.95, -2839.2],
      [34, -2852.4, 97.15, -2839.4], [36.1, -2852, 97.3, -2839.6], [38, -2851.6, 97.45, -2839.8], [40, -2850.6, 97.5, -2840],
    ],
    // osy vozovek 6,5 m podle OSM: Parléřova (913425027) a Na Malovance (8069390, 868041059)
    axes: [[-2845.7, 7.8, -2832.1, 8.8, -2829.6, 8.8], [-2832.1, 8.8, -2840.6, 18.1, -2843.3, 25.2, -2844.3, 29.6, -2844.6, 33.7, -2845.1, 40]],
  },
  {
    rows: [[-12.4, -2867.8, 90.08, -2859.4], [-11.1, -2867.8, 90.08, -2859.4], [-10, -2867.8, 90.08, -2859.4], [-7.9, -2867.8, 90.08, -2859.4, 90.08], [-5.4, -2867.8, 90.08, -2859.4, 90.08],
      // Krytý chodník 566457575 a 902678824 pod lávkou k výtahu; schody z lávky zůstávají vedle.
      [-5.35, -2864.6, 90.08, -2859.4, 90.08], [1.4, -2864.6, 90.08, -2859.4, 90.08]],
    axes: [],
  },
];
const STEP = 2.2;

/** Síť vrcholů plochy: [řada][sloupec] = [x, y, z], nikde neleží pod terénem. */
export function plateGrid({ rows }: Plate, ground: (x: number, z: number) => number): [number, number, number][][] {
  const columns = Math.ceil(Math.max(...rows.map((r) => r[3] - r[1])) / STEP);
  return rows.map(([z, west, westY, east, eastY]) => {
    const end = eastY ?? ground(east, z) + 0.03;
    return Array.from({ length: columns + 1 }, (_, k): [number, number, number] => {
      const t = k / columns, x = west + (east - west) * t;
      return [x, Math.max(westY + (end - westY) * t, ground(x, z) + 0.03), z];
    });
  });
}

/** Řada a poloha mezi jejími okraji, null mimo plochu. */
function locate(rows: readonly Row[], x: number, z: number): { i: number; v: number; t: number } | null {
  if (!(z >= rows[0][0] && z <= rows[rows.length - 1][0])) return null;
  let i = 0;
  while (i < rows.length - 2 && z > rows[i + 1][0]) i++;
  const a = rows[i], b = rows[i + 1], v = (z - a[0]) / (b[0] - a[0]);
  const west = a[1] + (b[1] - a[1]) * v, east = a[3] + (b[3] - a[3]) * v, t = (x - west) / (east - west);
  return t >= 0 && t <= 1 ? { i, v, t } : null;
}
export const onMalovankaPlate = (x: number, z: number): boolean => x > -2870 && x < -2828 && z > -13 && z < 41 && MALOVANKA_PLATES.some((p) => locate(p.rows, x, z));

/** Výška plochy v bodě (null mimo ni), stejná jako kreslená síť s přesností na zlom trojúhelníku. */
export function plateFloor(plate: Plate, grid: [number, number, number][][]): (x: number, z: number) => number | null {
  return (x, z) => {
    const q = locate(plate.rows, x, z);
    if (!q) return null;
    const n = grid[0].length - 1, k = Math.min(n - 1, Math.floor(q.t * n)), u = q.t * n - k, a = grid[q.i], b = grid[q.i + 1];
    // úhlopříčka vede z levého dolního do pravého horního vrcholu, stejně jako v indexech sítě
    return u >= q.v
      ? a[k][1] + (a[k + 1][1] - a[k][1]) * u + (b[k + 1][1] - a[k + 1][1]) * q.v
      : a[k][1] + (b[k][1] - a[k][1]) * q.v + (b[k + 1][1] - b[k][1]) * u;
  };
}

/** Výška povrchu ulice na ploše; pás přesahující její okraj (nejvýš o metr a půl) drží výšku okraje, jinde platí `ground`. */
export function plateSurface(ground: (x: number, z: number) => number): (x: number, z: number) => number {
  const plates = MALOVANKA_PLATES.map((plate) => ({ rows: plate.rows, floor: plateFloor(plate, plateGrid(plate, ground)) }));
  return (x, z) => {
    for (const { rows, floor } of plates) {
      const first = rows[0][0], last = rows[rows.length - 1][0], zz = Math.max(first, Math.min(last, z));
      if (Math.abs(zz - z) > 1.5) continue;
      let i = 0;
      while (i < rows.length - 2 && zz > rows[i + 1][0]) i++;
      const a = rows[i], b = rows[i + 1], v = (zz - a[0]) / (b[0] - a[0]);
      const west = a[1] + (b[1] - a[1]) * v, east = a[3] + (b[3] - a[3]) * v;
      if (x < west - 1.5 || x > east + 1.5) continue;
      const y = floor(Math.max(west + 1e-4, Math.min(east - 1e-4, x)), zz);
      if (y !== null) return y;
    }
    return ground(x, z);
  };
}

/** Obvod plochy po směru: jižní okraj, východ, sever, západ (uzavřený, vrcholy sítě). */
export function plateOutline(grid: [number, number, number][][]): [number, number, number][] {
  const n = grid.length - 1, m = grid[0].length - 1;
  return [...grid[0], ...grid.slice(1).map((r) => r[m]), ...grid[n].slice(0, m).reverse(), ...grid.slice(1, n).map((r) => r[0]).reverse(), grid[0][0]];
}
