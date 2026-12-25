// Jen offline nad jedním domem. Souřadnice přesně tak, jak je čte index
// (vrcholy sousedních trojúhelníků nemusejí sdílet čísla ani normály).
import { cross } from './geometry.mjs';

export function indexedFaces({ position, index }) {
  if (!(position instanceof Float32Array)) throw new Error('Očekávány skutečné polohy Float32.');
  return Array.from({ length: index.length / 3 }, (_, face) => {
    const indices = Array.from(index.subarray(face * 3, face * 3 + 3));
    const points = indices.map(i => Array.from(position.subarray(i * 3, i * 3 + 3)));
    return { face, indices, points };
  });
}

export function measure(points) {
  const vector = cross(points), length = Math.hypot(...vector);
  return {
    points, vector, projected: vector[1] / 2, area: length / 2,
    normal: length ? vector.map(v => v / length) : null,
  };
}

const same = (p, q) => p.every((v, i) => v === q[i]);
const upright = (a, b) => a[0] === b[0] && a[2] === b[2];

// Celá hrana AB musí mít právě jeden protějšek. Na svislici připouštíme,
// že protější hrana pokračuje níž k okapu. I částečný další překryv vadí.
function support(a, b, others) {
  const axis = a.findIndex((v, i) => v !== b[i]);
  const along = p => (p[axis] - a[axis]) * Math.sign(b[axis] - a[axis]);
  const end = along(b);
  const inline = p => cross([a, b, p]).every(v => v === 0);
  const edges = [];
  for (const { face, indices, points } of others) {
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, p = points[i], q = points[j];
      if (!inline(p) || !inline(q)) continue;
      const u = along(p), v = along(q);
      if (Math.max(0, Math.min(u, v)) >= Math.min(end, Math.max(u, v))) continue;
      const [nx, ny, nz] = cross(points);
      const opposite = upright(a, b)
        ? u >= end && v <= 0 && ny === 0 && (nx !== 0 || nz !== 0)
        : same(p, b) && same(q, a) && ny > 0;
      edges.push({ face, indices: [indices[i], indices[j]], points: [p, q], opposite });
    }
  }
  return edges;
}

function evaluate(item, others) {
  const { indices, before, after, stored } = item;
  if (!after.area) return 'zánik 3D';
  if (after.projected < 0) return 'obrat';
  const { points } = after;
  if (!points.some((p, i) => upright(p, points[(i + 1) % 3]))) return 'bez svislé hrany';

  item.edges = points.map((a, i) => support(a, points[(i + 1) % 3], others));
  if (!item.edges.every(e => e.length === 1 && e[0].opposite)) return 'nedoložený styk';
  if (others.some(t => t.indices.some(i => indices.includes(i)))) return 'sdílený index';
  if (stored.every(n => same(n, after.normal.map(Math.fround)))) return 'již opraveno';
  if (!stored.every(n => same(n, before.normal.map(Math.fround)))) return 'jiné normály';
  return 'oprava normály';
}

/** Porovná pouze původně horní plochy krytiny (near/far) se skutečnou sítí.
 * Při prokázaném svislém styku opraví v kopii pouze normály, nikoli indexy,
 * UV, polohy či výšky. Samotné nulové ny nikdy neopravňuje ke smazání. */
export function correctCollapsedNormals(geometry, surface) {
  const faces = indexedFaces(geometry);
  const cases = [];
  const normal = geometry.normal.slice();
  for (const [source, triangle] of surface.entries()) {
    if (!(cross(triangle)[1] > 0)) continue;
    const rounded = triangle.map(p => p.map(Math.fround));
    if (cross(rounded)[1] > 0) continue;
    const matches = faces.filter(t => t.points.every((p, i) => same(p, rounded[i])));
    if (matches.length !== 1) throw new Error('Chybí jednoznačná vazba krytiny na indexy.');
    const [{ face, indices, points }] = matches;
    const before = measure(triangle), after = measure(points);
    const stored = indices.map(i => Array.from(geometry.normal.subarray(3 * i, 3 * i + 3)));
    const item = { source, face, indices, before, after, stored };
    if (cases.some(t => t.face === face)) throw new Error('Dvě plochy krytiny na témže indexu.');
    item.result = evaluate(item, faces.filter(t => t.face !== face));
    if (item.result === 'oprava normály') {
      for (const i of indices) normal.set(after.normal, 3 * i);
    }
    cases.push(item);
  }
  return { geometry: { ...geometry, normal }, cases };
}
