import assert from 'node:assert/strict';
import { coverage } from './roof-overlap.mjs';
import { cross } from './geometry.mjs';
import { patchSurface } from './patch-surface.mjs';

const same = (p, q) => p[0] === q[0] && p[2] === q[2];
const area = points => -cross(points)[1];
const mm = .001;

// Dvě krátké strany klínu se v průmětu vracejí přes sousední desku.
// Místo opakovaného dělení obou stran v téměř shodných bodech převezmeme
// zlom přímo z protější cesty. Nezasahujeme do okapu ani otvoru.
function align(faces, i) {
  const { points: t } = faces[i];
  for (let j = 0; j < 3; j++) {
    const a = t[j], b = t[(j + 1) % 3], c = t[(j + 2) % 3];
    const x = b[0] - a[0], z = b[2] - a[2], length = Math.hypot(x, z);
    const u = ((c[0] - a[0]) * x + (c[2] - a[2]) * z) / (length * length);
    // Zdrojové mm, dva půlkroky v každé ose. Odchylka výšky
    // od základny i od roviny souseda nesmí převýšit jeden mm.
    if (!(u > 0 && u < 1) || area(t) > length * Math.SQRT2 * mm ||
        Math.abs(c[1] - a[1] - (b[1] - a[1]) * u) > mm) continue;
    const mates = t.map((p, k) => {
      const q = t[(k + 1) % 3];
      const matches = faces.filter((g, h) => h !== i && g.kind === 1 &&
        g.points.some(v => same(v, p)) && g.points.some(v => same(v, q)));
      if (matches.length !== 1) return;
      const [g] = matches;
      const l = g.points.findIndex(v => same(v, p));
      if (l < 0 || area(g.points) < .02) return;
      const next = g.points[(l + 1) % 3];
      if (!same(next, q)) return;
      // Kóta se může lišit jen na vzdáleném konci kratší strany.
      if ((k === j || p === c) && g.points[l][1] !== p[1]) return;
      if ((k === j || q === c) && next[1] !== q[1]) return;
      return g;
    });
    if (mates.includes(undefined) || new Set(mates).size !== 3) continue;
    const base = mates[j], w = base.points.find(p => !same(p, a) && !same(p, b));
    const [nx, ny, nz] = cross(base.points);
    // Rozdíl obou rovin je afinní. V A a B je nulový,
    // uvnitř klínu ho tedy shora omezuje odchylka v C.
    const delta = c[1] - a[1] + (nx * (c[0] - a[0]) + nz * (c[2] - a[2])) / ny;
    if (Math.abs(delta) > mm) continue;
    const r = [a, c, w], s = [c, b, w];
    if (Math.min(area(r), area(s)) < .02) continue;
    faces[faces.indexOf(base)] = { kind: 1, points: r };
    faces[i] = { kind: 1, points: s };
    return;
  }
}

export function alignedSurface(input, units, heightScale) {
  const faces = input.slice();
  for (const [i, f] of faces.entries()) {
    if (f.kind === 1 && area(f.points) > 0 && area(f.points) < .02) align(faces, i);
  }
  // Dvě sousední desky se mohou v C pouze dotknout. Bez pokrytí
  // klínu mezi nimi by přerozdělení otevřelo mezeru.
  const skin = fs => fs.filter(f => f.kind === 1).map(f => f.points);
  const old = coverage(skin(input));
  const result = patchSurface(faces, units, heightScale);
  const { gap, outside, overlap } = coverage(skin(result), old.shape);
  assert(gap + outside + overlap < 1e-8, 'Změna pokrytí u výškového stupně.');
  return result;
}
