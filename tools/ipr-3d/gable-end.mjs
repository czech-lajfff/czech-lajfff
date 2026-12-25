// Pouze offline. Návrh dalšího Join až NAD hotovou střechou, nikdy vstup do
// výpočtu okapu, rovin ani stupňů. Předpokládá pořadí joinsFor po obvodu.
const f = Math.fround;
const same = (p, q) => p[0] === q[0] && p[2] === q[2];
const finite = p => p.every(Number.isFinite);
const turn = (a, b, p) => (b[0] - a[0]) * (p[2] - a[2]) - (b[2] - a[2]) * (p[0] - a[0]);

// I bodový styk připustit jen ve společném konci. T-spoj uvnitř,
// křížení a kladná společná délka jsou důvod odmítnout návrh.
function conflicts(a, b, p, q) {
  const x = turn(a, b, p), y = turn(a, b, q);
  if (!x && !y) {
    const k = a[0] === b[0] ? 2 : 0;
    const lo = Math.max(Math.min(a[k], b[k]), Math.min(p[k], q[k]));
    const hi = Math.min(Math.max(a[k], b[k]), Math.max(p[k], q[k]));
    if (lo !== hi) return lo < hi;
    return lo !== a[k] && lo !== b[k];
  }
  if (same(a, p) || same(a, q) || same(b, p) || same(b, q)) return false;
  return x * y <= 0 && turn(p, q, a) * turn(p, q, b) <= 0;
}

function coversInterior(t, a, b) {
  if (t.some((p, i) => conflicts(a, b, p, t[(i + 1) % 3]))) return true;
  if (!turn(...t)) return false;
  // Úsečka může celá ležet uvnitř, aniž překříží hranu.
  const m = a.map((v, i) => (v + b[i]) / 2);
  const sides = t.map((p, i) => turn(p, t[(i + 1) % 3], m));
  return sides.every(x => x >= 0) || sides.every(x => x <= 0);
}

function endFor(ring, sign, eave, joins, risers, triangles, details) {
  const gaps = joins.filter((j, i) => !same(j.b.map(f), joins[(i + 1) % joins.length].a.map(f)));
  if (gaps.length !== 1) return null;
  const left = gaps[0], right = joins[(joins.indexOf(left) + 1) % joins.length];
  const a = left.b, b = right.a, u = a.map(f), v = b.map(f);
  // Obě sousední výplně musí skutečně kreslit celou svislici od okapu.
  const visible = j => Math.max(j.a[1], j.b[1]) - eave >= .001;
  const forward = j => (f(j.b[0]) - f(j.a[0])) * j.nz - (f(j.b[2]) - f(j.a[2])) * j.nx;
  if (![left, right].every(j => -sign * forward(j) > 0)) return null;
  if (![u, v].every(finite) || !(u[1] > f(eave) && v[1] > f(eave)) ||
      !visible(left) || !visible(right) || !visible({ a, b })) return null;

  // Právě jeden konec je vrcholem OSM. Druhý musí být uvnitř téže
  // hrany. Normálu určuje obrys, nikoli pořadí vstupních trojúhelníků.
  const corners = ring.filter(p => same(p, a) || same(p, b));
  if (corners.length !== 1) return null;
  const first = same(corners[0], a);
  const i = (ring.indexOf(corners[0]) + (first ? 0 : ring.length - 1)) % ring.length;
  const start = ring[i], end = ring[(i + 1) % ring.length];
  const dx = end[0] - start[0], dz = end[2] - start[2], length = Math.hypot(dx, dz);
  const nx = sign * dz / length, nz = -sign * dx / length;
  const neighbor = first ? right : left;
  const advance = (p, q) => (q[0] - p[0]) * dx + (q[2] - p[2]) * dz;
  if (!(length >= .001 && Math.hypot(b[0] - a[0], b[2] - a[2]) < .001 &&
      advance(u, v) > 0 && neighbor.nx === nx && neighbor.nz === nz)) return null;

  // Potřebujeme celou skutečnou hranu triangulace, nikoli výšku v půli
  // intervalu. Po Float32 smí být uvnitř jen tato jedna horní deska.
  // Znovu promítnout hrany desek podle onEdge a joinsFor (stejné meze).
  // Ani druhá těsně souběžná hrana nesmí mít kladný průnik s intervalem.
  const length2 = dx * dx + dz * dz;
  const project = p => {
    if (Math.abs(turn(start, end, p)) > 1e-4 * Math.sqrt(length2)) return null;
    const t = advance(start, p) / length2;
    return t < -1e-5 || t > 1.00001 ? null : Math.max(0, Math.min(1, t));
  };
  const spans = [];
  let supported = null;
  for (const tri of triangles) {
    const params = tri.map(project);
    for (const [index, s] of params.entries()) {
      const t = params[(index + 1) % 3];
      if (s !== null && t !== null && Math.abs(s - t) >= 1e-6) spans.push([Math.min(s, t), Math.max(s, t)]);
    }
    const t = tri.map(p => p.map(f));
    if (!t.every(finite)) return null;
    for (const p of t) for (const q of [u, v]) if (same(p, q) && p[1] !== q[1]) return null;
    const j = t.findIndex(p => same(p, u)), k = t.findIndex(p => same(p, v));
    if (j < 0 || k < 0) {
      if (coversInterior(t, u, v)) return null;
      continue;
    }
    // Kladné ny krytiny, třetí bod uvnitř. iprWall tak vytvoří
    // protisměrnou horní hranu a obě poloviny budou mít líc ven.
    if (supported || !(turn(...tri) < 0 && turn(...t) < 0 && sign * turn(u, v, t[3 - j - k]) > 0)) return null;
    const s = params[first ? k : j], corner = tri[first ? j : k];
    const cut = first ? b : a;
    // Stejná projekce jako v joinsFor, bez dodatečného přichytávání.
    if (s === null || !(s > 0 && s < 1 && (first ? s : 1 - s) * length < .001) || !same(corner, corners[0]) ||
        start[0] + dx * s !== cut[0] || start[2] + dz * s !== cut[2]) return null;
    supported = first ? [0, s] : [s, 1];
  }
  if (!supported || details.some(t => coversInterior(t.map(p => p.map(f)), u, v))) return null;
  const [lo, hi] = supported;
  const active = spans.filter(([s, t]) => s < hi && t > lo);
  if (active.length !== 1 || active[0][0] !== lo || active[0][1] !== hi) return null;
  for (const j of [...joins, ...risers]) {
    const p = j.a.map(f), q = j.b.map(f);
    if (conflicts(u, v, p, q)) return null;
    if (j !== left && j !== right && [p, q].some(x => same(x, u) || same(x, v))) return null;
  }
  return { a, b, nx, nz };
}

/** Úmyslně jen jedna mezera na jednoduchém obvodu a totožný důkaz v obou LOD. */
export function proposeGableEnd(rec, roof) {
  if (!Number.isFinite(f(roof.eave)) || rec.holes?.length || rec.p.length < 6) return null;
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2 * i], 0, rec.p[2 * i + 1]]);
  const sign = Math.sign(ring.reduce((s, p, i) => s + turn(ring[0], p, ring[(i + 1) % ring.length]), 0));
  if (!sign) return null;
  const near = endFor(ring, sign, roof.eave, roof.joins, roof.risers, roof.near, roof.details);
  if (!near) return null;
  const far = endFor(ring, sign, roof.eave, roof.farJoins, roof.farRisers, roof.far, []);
  if (!far || !['a', 'b'].every(key => near[key].every((x, i) => f(x) === f(far[key][i])))) return null;
  return { near, far };
}
