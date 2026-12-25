// Řezy v metrech. Vstup [x, y, z], v řezu [staničení, příčná vzdálenost, výška].
// Kladné t od zkoumaného domu k sousedovi; nic se nepřichytává k nejbližší hraně.
const EPS = 1e-8;

export function frame([x, z], [u, v], side) {
  const length = Math.hypot(u - x, v - z);
  if (!Number.isFinite(length) || length <= EPS || ![1, -1].includes(side)) throw new Error('Neplatná osa řezu.');
  const dx = (u - x) / length, dz = (v - z) / length;
  return {
    length,
    local: ([a, y, b]) => [(a - x) * dx + (b - z) * dz, side * ((b - z) * dx - (a - x) * dz), y],
    world: (s, t) => [x + dx * s - side * dz * t, z + dz * s + side * dx * t],
  };
}

function at([a, b], s) {
  const k = (s - a[0]) / (b[0] - a[0]);
  return [a[1] + k * (b[1] - a[1]), a[2] + k * (b[2] - a[2])];
}

// Výstup jsou úsečky [vzdálenost, výška]. Žádná spojnice přes prázdný pás.
// U společného vrcholu stačí jeden bod, u hrany v rovině řezu oba konce.
export function section(triangles, station, along = false) {
  return triangles.flatMap(tri => {
    const p = along ? tri.map(([s, t, y]) => [t, s, y]) : tri;
    const points = [];
    for (const [i, a] of p.entries()) {
      const b = p[(i + 1) % 3];
      if (Math.abs(a[0] - station) < EPS) points.push(a.slice(1));
      else if (Math.abs(b[0] - station) >= EPS && (a[0] < station) !== (b[0] < station)) {
        points.push(at([a, b], station));
      }
    }
    return points.length === 2 ? [points.sort(([a], [b]) => a - b)] : [];
  });
}

export function height(segments, d) {
  const hits = [];
  for (const [[a, y], [b, z]] of segments) {
    if (a - EPS > d || b + EPS < d) continue;
    hits.push(b - a < EPS ? Math.max(y, z) : y + (z - y) * (d - a) / (b - a));
  }
  return hits.length ? Math.max(...hits) : null;
}

// Na obou stranách musí jít o jeden souvislý průmět desek. U rozděleného
// řezu by krajní body mohly patřit jinému křídlu, např. za dvorem.
function rim(edges, s, sign) {
  const hits = edges.filter(([a, b]) => a[0] < s && s < b[0])
    .map(edge => ({ edge, point: at(edge, s) }));
  if (!hits.length) return null;
  hits.sort(({ point: [a, y] }, { point: [b, z] }) => sign * (b - a) || z - y);
  return hits[0].edge;
}

function connected(segments) {
  let end;
  for (const [[a], [b]] of segments.sort((a, b) => a[0][0] - b[0][0])) {
    if (end !== undefined && end + EPS < a) return false;
    end = Math.max(end ?? b, b);
  }
  return end !== undefined;
}

// Do vzdáleného křídla téže budovy řez nepokračuje. Ořízneme už
// průměty, aby mezi staničeními nemohl okraj pásu změnit výsledek.
function inBand(triangles, radius) {
  if (radius === Infinity) return triangles;
  return triangles.flatMap(tri => {
    let ring = tri;
    for (const sign of [-1, 1]) {
      ring = ring.flatMap((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const inside = a[1] * sign <= radius;
        const out = inside ? [a] : [];
        if (inside !== (b[1] * sign <= radius)) {
          const t = (sign * radius - a[1]) / (b[1] - a[1]);
          out.push(a.map((x, j) => x + (b[j] - x) * t));
        }
        return out;
      });
    }
    return ring.slice(2).map((c, i) => [ring[0], ring[i + 1], c]);
  });
}

function edgesOf(triangles) {
  return triangles.flatMap(tri => tri.map((a, i) => {
    const b = tri[(i + 1) % 3];
    return a[0] < b[0] ? [a, b] : [b, a];
  })).filter(([a, b]) => b[0] - a[0] > EPS);
}

// Změna krajní úsečky nebo znaménka může nastat i uvnitř hrany.
// Rozdělit rovněž v průsečících průmětů, nikoli jen ve vrcholech.
function stations(edges, from, to) {
  const cuts = [from, to];
  for (const [i, a] of edges.entries()) {
    for (const [s] of a) if (s > from && s < to) cuts.push(s);
    for (const b of edges.slice(i + 1)) {
      const lo = Math.max(a[0][0], b[0][0], from), hi = Math.min(a[1][0], b[1][0], to);
      if (hi - lo < EPS) continue;
      const delta = s => at(a, s)[0] - at(b, s)[0];
      const d = delta(lo), e = delta(hi);
      if (d * e < 0) cuts.push(lo + (hi - lo) * d / (d - e));
    }
  }
  return cuts.sort((a, b) => a - b).filter((s, i, all) => !i || s - all[i - 1] > EPS);
}

// Dvůr musí být doložen z obrysu, štěrbina dvěma protilehlými okraji
// v ověřeném pásu. Samotná vzdálenost dvou vzorků IPR nedokazuje ani jedno.
export function contact(left, right, from, to, evidence, radius = Infinity) {
  if (!(to > from && radius > 0)) throw new Error('Prázdný pás řezu.');
  left = inBand(left, radius);
  right = inBand(right, radius);
  const a = edgesOf(left), b = edgesOf(right);
  const cuts = stations([...a, ...b], from, to);
  return cuts.slice(1).map((end, i) => {
    const start = cuts[i], mid = (start + end) / 2;
    const l = rim(a, mid, 1), r = rim(b, mid, -1);
    const unknown = 'nezaměřeno';
    if (!l || !r || Math.abs(at(l, mid)[0]) >= radius - EPS || Math.abs(at(r, mid)[0]) >= radius - EPS ||
      !connected(section(left, mid)) || !connected(section(right, mid))) {
      return { start, end, kind: unknown, limits: null };
    }
    const limits = [start, end].map(s => {
      const [left, leftY] = at(l, s), [right, rightY] = at(r, s);
      return { left, right, width: right - left, leftY, rightY };
    });
    const w = (limits[0].width + limits[1].width) / 2;
    const kind = w < -EPS ? 'přesah' : w <= EPS ? 'styk'
      : evidence === 'dvůr' ? 'dvůr' : evidence === 'boky' ? 'štěrbina' : unknown;
    return { start, end, kind, limits };
  });
}
