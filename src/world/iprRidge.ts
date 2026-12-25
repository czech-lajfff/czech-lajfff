import type { IprFace, RoofPoint } from '../data/ipr3d';
import type { Pair } from 'polygon-clipping';
import polygon from 'polygon-clipping';
import { cutPanels, roofNormal } from './iprPanelCut';

type Triangle = IprFace['points'];
const key = (p: RoofPoint) => p.map(Math.fround).join();
const area = (t: Triangle) => roofNormal(t.map(p => p.map(Math.fround)) as Triangle)[1];

/** Dvě samostatné fasády, jediný vnější obvod. Dělicí stěna musí být
 * společnou opěrnou přímkou obou domů. Každý průsečík počítáme jednou,
 * v XYZ, až na hotové krytině včetně obvodových výplní. */
export function divideRidge(rings: Pair[][], panels: Triangle[]) {
  const [a, b] = rings;
  const same = (p: Pair, q: Pair) => p[0] === q[0] && p[1] === q[1];
  const edges: number[][] = [];
  for (let i = 0; i < a.length - 1; i++) for (let j = 0; j < b.length - 1; j++) {
    if (same(a[i], b[j + 1]) && same(a[i + 1], b[j])) edges.push([i, j]);
  }
  if (edges.length !== 1) throw Error('Nejednoznačná dělicí stěna.');
  const [i, j] = edges[0];
  const [x, z] = a[i], dx = a[i + 1][0] - x, dz = a[i + 1][1] - z;
  const side = (u: number, v: number) => dx * (v - z) - dz * (u - x);
  const onSide = ([u, , v]: RoofPoint) => side(u, v);
  const outline = polygon.union([a], [b]);
  if (outline.length !== 1 || outline[0].length !== 1 ||
      rings.some((r, k) => r.slice(0, -1).some((p, n) =>
        n !== edges[0][k] && n !== (edges[0][k] + 1) % (r.length - 1) && side(...p) * (k ? -1 : 1) <= 0))) {
    throw Error('Rozhraní není jediným stykem obou domů.');
  }
  const whole = cutPanels(outline[0], panels);
  const points = new Map<string, RoofPoint>();
  function intersect(p: RoofPoint, q: RoofPoint): RoofPoint {
    const id = [String(p), String(q)].sort().join('/');
    const known = points.get(id);
    if (known) return known;
    const t = onSide(p) / (onSide(p) - onSide(q));
    const hit = p.map((c, n) => c + (q[n] - c) * t) as RoofPoint;
    points.set(id, hit);
    return hit;
  }
  const pieces = [i, j].map((internalEdge, k) => {
    const sign = k ? -1 : 1;
    const mesh: Triangle[] = [];
    for (const tri of whole.mesh) {
      const poly: RoofPoint[] = [];
      for (let n = 0; n < 3; n++) {
        const p = tri[n], q = tri[(n + 1) % 3];
        if (onSide(p) * sign >= 0) poly.push(p);
        if (onSide(p) * onSide(q) < 0) poly.push(intersect(p, q));
      }
      // Zaniklý úsek řezu pouze při přesné shodě všech tří GPU souřadnic.
      const cut = poly.filter((p, n) => key(p) !== key(poly[(n + 1) % poly.length]));
      if (cut.length === 3) mesh.push(cut as Triangle);
      if (cut.length === 4) {
        const [p, q, r, s] = cut;
        const first: Triangle[] = [[p, q, r], [p, r, s]], second: Triangle[] = [[q, r, s], [q, s, p]];
        mesh.push(...(Math.min(...first.map(area)) >= Math.min(...second.map(area)) ? first : second));
      }
    }
    const joins = whole.joins.filter(e => (onSide(e.a) + onSide(e.b)) * sign > 0);
    return { mesh, joins, internalEdge, seamWidth: whole.seamWidth };
  });
  // Opačná hrana v druhé polovině musí ve Float32 sedět i výškově.
  // Původní stupně mimo řez uzavírá compoundSteps zvlášť na každé straně.
  const seam = new Set([...points.values()].map(key));
  for (const p of whole.mesh.flat()) if (!onSide(p)) seam.add(key(p));
  const profiles = pieces.map(({ mesh }, k) => mesh.flatMap(t => t.flatMap((p, n) => {
    const u = key(p), v = key(t[(n + 1) % 3]);
    return seam.has(u) && seam.has(v) ? [k ? v + '/' + u : u + '/' + v] : [];
  })).sort());
  if (!profiles[0].length || profiles[0].join(';') !== profiles[1].join(';')) throw Error('Nesouhlas hran hřebene.');
  return pieces;
}
