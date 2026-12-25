import { cross } from './geometry.mjs';

// Podklad má souřadnice v mm. Na každé ose se mohou zaokrouhlení
// mezibodu a úsečky lišit až o dva půlkroky. Tuto mez používá pouze
// převod připnutých vstupů D93, nikoliv test pokrytí nebo osazení.
const MM = 0.001;
const sameXZ = (p, q) => p[0] === q[0] && p[2] === q[2];
const same = (p, q) => sameXZ(p, q) && p[1] === q[1];
const area2 = t => -cross(t)[1];
const edges = ([a, b, c]) => [[a, b, c], [b, c, a], [c, a, b]];

// Kóta na dlouhé hraně. Půdorys mezibodu je vždy převzatý z kratších hran.
function interior(a, b, p) {
  const x = b[0] - a[0], z = b[2] - a[2];
  const t = ((p[0] - a[0]) * x + (p[2] - a[2]) * z) / (x * x + z * z);
  if (!(t > 0 && t < 1) || Math.hypot(a[0] + x * t - p[0], a[2] + z * t - p[2]) > Math.SQRT2 * MM) return;
  return [p[0], a[1] + (b[1] - a[1]) * t, p[2]];
}

// Velmi úzký klín může mít opačnou projekci. Hledáme přesně jeden
// protějšek v XYZ a přerozdělíme celou dvojici podle jeho orientace.
// Obvod čtyřúhelníku zůstane stejný, žádný líc se pouze neotočí.
function changeDiagonal(mesh, i) {
  const t = mesh[i];
  if (area2(t) >= 0.02) return;
  for (const [a, b, c] of edges(t)) {
    const h = interior(a, b, c);
    if (!h || Math.abs(h[1] - c[1]) > MM) continue;
    const matches = [];
    for (const [j, face] of mesh.entries()) {
      if (j === i) continue;
      for (const [u, v, d] of edges(face)) {
        if ((same(u, b) && same(v, a)) || (area2(t) < 0 && same(u, a) && same(v, b))) {
          matches.push({ j, u, v, d });
        }
      }
    }
    if (matches.length !== 1) continue;
    const [{ j, u, v, d }] = matches;
    const [nx, ny, nz] = cross(mesh[j]);
    if (!(ny < 0)) continue;
    const dy = c[1] - a[1] + (nx * (c[0] - a[0]) + nz * (c[2] - a[2])) / ny;
    if (Math.abs(dy) > MM) continue;
    const p = [v, d, c], q = [c, d, u];
    // Stejná mez dvojnásobku průmětu jako u nosných desek ve fitIprRoof.
    if (Math.min(area2(p), area2(q)) < 0.02) continue;
    mesh[i] = p;
    mesh[j] = q;
    return;
  }
}

function boundary(mesh) {
  const all = mesh.flatMap((t, i) => edges(t).map(([a, b, c]) => ({ i, a, b, c })));
  return all.filter(e => !all.some(f => sameXZ(e.a, f.b) && sameXZ(e.b, f.a)));
}

// Na stupni hledáme protisměrnou dvojici b→m→a s přesným stykem
// včetně výšky v m. Nevytváříme spojnici mezi dvěma volnými konci.
function splitSteps(mesh) {
  let rim = boundary(mesh);
  const originalCount = mesh.length;
  for (let i = 0; i < originalCount; i++) {
    for (const { a, b, c } of rim.filter(e => e.i === i)) {
      const first = rim.filter(f => f.i !== i && sameXZ(a, f.b) && interior(a, b, f.a));
      if (first.length !== 1) continue;
      const [f] = first;
      const second = rim.filter(g => sameXZ(g.a, b) && same(g.b, f.a));
      if (second.length !== 1 || second[0].i === f.i || second[0].i === i) continue;
      const h = interior(a, b, f.a);
      const delta = h[1] - f.a[1];
      if ((a[1] - f.b[1]) * delta < 0 || (b[1] - second[0].a[1]) * delta < 0) continue;
      const p = [a, h, c], q = [h, b, c];
      if (Math.min(area2(p), area2(q)) < 0.02) continue;
      mesh[i] = p;
      mesh.push(q);
      // Znovu určit i protější hrany, původní úsečka už není k dispozici.
      rim = boundary(mesh);
      break;
    }
  }
}

export function repairSkin(faces) {
  const mesh = faces.filter(f => f.kind === 1).map(f => f.points);
  for (let i = 0; i < mesh.length; i++) changeDiagonal(mesh, i);
  splitSteps(mesh);
  let i = 0;
  const result = faces.map(f => f.kind === 1 ? { kind: 1, points: mesh[i++] } : f);
  for (const points of mesh.slice(i)) result.push({ kind: 1, points });
  return result;
}
