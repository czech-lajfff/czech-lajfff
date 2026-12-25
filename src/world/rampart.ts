// Hradby navazující na vyšehradské brány: cihlová zeď podél lomené čáry a za ní zatravněný násep, který klesá do terénu
// pevnosti. Vedení je odhad z DMR 5G (ten svislé zdi rozmazává do svahu), z hranic pozemků v OSM a z fotografií.
export type XZ = [number, number];
/** `line`: líc zdi, pevnost leží vlevo od směru čáry (+x ven, z podél). Výšky jsou v rámci brány. */
export interface Rampart {
  line: XZ[];
  /** koruna zdi, pata pod terénem a výška náspu ve vzdálenosti `deep` od líce v každém vrcholu */
  top: number[]; foot: number; deep: number; end: number[];
  /** převýšení trávy nad korunou uprostřed náspu, společné nebo v každém vrcholu */
  swell: number | number[];
  /** líc a kolizi zdi dodává těleso brány (průchod pro pěší) */
  open?: boolean;
}
/** vzdálenosti řad trávy od líce (podíl hloubky) a podíl převýšení */
const ROWS: [number, number][] = [[0.6, 0], [1.6, 0.45], [4.2, 1], [7, 0.85]];

/** vrcholy čáry posunuté o `d` do pevnosti, rohy na pokos */
export function offset(line: XZ[], d: number): XZ[] {
  const dir = line.slice(1).map((b, i): XZ => { const a = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
  return line.map(([x, z], i) => {
    const f = dir[Math.max(0, i - 1)], g = dir[Math.min(dir.length - 1, i)], nx = -(f[1] + g[1]), nz = f[0] + g[0], k = d / Math.max(0.5, 1 + f[0] * g[0] + f[1] * g[1]);
    return [x + nx * k, z + nz * k];
  });
}
/** řady bodů trávy [x, y, z] od zdi do pevnosti */
export function lawnRows(r: Rampart, far = false): [number, number, number][][] {
  const list = (far ? [ROWS[0], ROWS[2]] : ROWS).filter(([d]) => d < r.deep - 0.5), rows = list.map(([d, s]) => offset(r.line, d).map(([x, z], i): [number, number, number] => [x, r.top[i] + 0.04 + s * (typeof r.swell === 'number' ? r.swell : r.swell[i]), z]));
  rows.push(offset(r.line, r.deep).map(([x, z], i) => [x, r.end[i], z]));
  return rows;
}
/** čtyřúhelníky trávy orientované vzhůru */
export function lawn(r: Rampart, far = false): number[][] {
  const rows = lawnRows(r, far), out: number[][] = [];
  for (let j = 1; j < rows.length; j++) for (let i = 1; i < r.line.length; i++) out.push([...rows[j - 1][i - 1], ...rows[j][i - 1], ...rows[j][i], ...rows[j - 1][i]]);
  return out;
}
/** příčný řez na začátku a na konci náspu: body od líce do pevnosti */
export const ends = (r: Rampart): [number, number, number][][] => { const rows = lawnRows(r); return [0, r.line.length - 1].map((i) => rows.map((q) => q[i])); };

/** výška trávy v bodě, nebo nic mimo násep; `y` je výška tázajícího (kdo je pod náspem, nestojí na něm) */
export function crown(list: Rampart[]): (x: number, z: number, y: number) => number | undefined {
  const tris = list.flatMap((r) => lawn(r).flatMap((q) => [[0, 3, 6], [0, 6, 9]].map((t) => t.map((i) => [q[i], q[i + 1], q[i + 2]]))));
  const xs = tris.flat().map((p) => p[0]), zs = tris.flat().map((p) => p[2]), box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return (x, z, y) => {
    if (x < box[0] || x > box[1] || z < box[2] || z > box[3]) return undefined;
    let best: number | undefined;
    for (const [a, b, c] of tris) {
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const h = u * a[1] + v * b[1] + (1 - u - v) * c[1];
      if (y > h - 1.2 && (best === undefined || h > best)) best = h;
    }
    return best;
  };
}
/** pěšina na trávě: pás šířky `w` podél lomených čar vyříznutý z ploch náspu, takže leží přesně na nich; mimo něj nic nekreslí */
export function walkQuads(list: Rampart[], walks: XZ[][], far = false, w = 1.8): number[][] {
  type P = [number, number, number];
  const tris = list.flatMap((r) => lawn(r, far).flatMap((q) => [[0, 3, 6], [0, 6, 9]].map((t) => t.map((i): P => [q[i], q[i + 1], q[i + 2]])))), out: number[][] = [];
  for (const line of walks) {
    const a = offset(line, w / 2), b = offset(line, -w / 2);
    for (let i = 1; i < line.length; i++) {
      const strip = [a[i - 1], b[i - 1], b[i], a[i]];
      for (const tri of tris) {
        let poly = tri;
        for (let e = 0; e < 4 && poly.length; e++) {
          const p = strip[e], q = strip[(e + 1) % 4], side = (v: P) => (q[0] - p[0]) * (v[2] - p[1]) - (q[1] - p[1]) * (v[0] - p[0]);
          poly = poly.flatMap((v, n) => {
            const u = poly[(n + poly.length - 1) % poly.length], su = side(u), sv = side(v), t = su / (su - sv), cut: P[] = su * sv < 0 ? [[u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t]] : [];
            return sv >= 0 ? [...cut, v] : cut;
          });
        }
        for (let n = 1; n + 1 < poly.length; n += 2) out.push([poly[0], poly[n], poly[n + 1], poly[Math.min(n + 2, poly.length - 1)]].flatMap(([x, y, z]) => [x, y + 0.05, z]));
      }
    }
  }
  return out;
}
/** obrys náspu pro výsadbu: uvnitř nemají náhodně vysazené stromy co dělat */
export const outline = (r: Rampart, margin: number, depth: number): XZ[] => [...offset(r.line, -margin), ...offset(r.line, depth).reverse()];
