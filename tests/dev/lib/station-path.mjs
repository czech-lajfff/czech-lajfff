// Dráha vozu ze stanice na ulici: jízda jen dopředu s daným poloměrem otáčení a rezervou kolem vozu.
const corners = (x, z, h, l, w) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + Math.sin(h) * a * l / 2 + Math.cos(h) * b * w / 2, z + Math.cos(h) * a * l / 2 - Math.sin(h) * b * w / 2]);
const toSegment = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };
/** Překrývají se dva konvexní obrysy? */
function overlap(A, B) {
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], nx = b[1] - a[1], nz = a[0] - b[0], u = A.map(q => q[0] * nx + q[1] * nz), v = B.map(q => q[0] * nx + q[1] * nz);
    if (Math.max(...u) <= Math.min(...v) || Math.max(...v) <= Math.min(...u)) return false;
  }
  return true;
}
/** Mezera dvou vozů { x, z, h, length, width }; 0 = dotyk. */
export function gap(a, b) {
  const A = corners(a.x, a.z, a.h, a.length, a.width), B = corners(b.x, b.z, b.h, b.length, b.width);
  if (overlap(A, B)) return 0;
  return Math.min(...A.flatMap(p => B.map((q, i) => toSegment(p, q, B[(i + 1) % 4]))), ...B.flatMap(p => A.map((q, i) => toSegment(p, q, A[(i + 1) % 4]))));
}

/** Nejmenší poloměr otáčení vozu při pomalé jízdě (m), stejně jako ve Vehicles.ts. */
export const turnRadius = (spec, speed = 2.2) => spec.wheelbase / Math.tan(spec.maxSteerAngleRad / (1 + speed * 0.04));

/** null = vůz jen dopředu na vozovku nevyjede a nesrovná se do jejího směru; `walls` jsou úsečky [ax, az, bx, bz], `roads` osy se šířkou [ax, az, bx, bz, w] */
export function exitPath(truck, cars, walls, roads, { radius, margin = 0.5 }) {
  const length = truck.length + 2 * margin, width = truck.width + 2 * margin, step = 0.5, seen = new Set();
  const boxes = cars.map(c => ({ c, box: corners(c.x, c.z, c.h, c.length, c.width) }));
  const hit = (x, z, h) => {
    const own = corners(x, z, h, length, width);
    return boxes.some(({ c, box }) => Math.hypot(c.x - x, c.z - z) < 10 && overlap(own, box)) || walls.some(([a, b, c, d]) => overlap(own, [[a, b], [c, d]]));
  };
  const onRoad = n => roads.some(([a, b, c, d, w]) => toSegment([n.x, n.z], [a, b], [c, d]) < w / 2 - 1
    && Math.abs(Math.sin(n.h - Math.atan2(c - a, d - b))) < 0.2);
  let open = [{ x: truck.x, z: truck.z, h: truck.h, from: null }];
  while (open.length) {
    const next = [];
    for (const n of open) {
      if (onRoad(n)) { const path = []; for (let p = n; p; p = p.from) path.unshift({ x: p.x, z: p.z, h: p.h }); return path; }
      for (const k of [0, 0.5, -0.5, 1, -1]) {
        const h = n.h + step * k / radius, m = (n.h + h) / 2;
        const x = n.x + Math.sin(m) * step, z = n.z + Math.cos(m) * step, key = `${Math.round(x * 5)},${Math.round(z * 5)},${Math.round(h * 50)}`;
        if (seen.has(key) || Math.hypot(x - truck.x, z - truck.z) > 25 || hit(x, z, h)) continue;
        seen.add(key); next.push({ x, z, h, from: n });
      }
    }
    open = next;
  }
  return null;
}
