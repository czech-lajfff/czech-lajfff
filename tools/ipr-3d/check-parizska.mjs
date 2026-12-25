// Nezávislá rekonstrukce pixelu 1G z bodů LAZ metodou přirozených sousedů.
// Souřadnice posouváme do středu dotazu před výpočtem ploch.
function closer(poly, [x, y], [u, v]) {
  // Polorovina bodů blíž k (x,y) než k (u,v), rozdíl čtverců vzdáleností.
  const dist = ([a, b]) => 2 * (a * (u - x) + b * (v - y)) + x * x + y * y - u * u - v * v;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], l = dist(a), r = dist(b);
    if (l <= 0) out.push(a);
    if (l * r < 0) out.push(a.map((p, j) => p + (b[j] - p) * l / (l - r)));
  }
  return out;
}

function area(poly) {
  return poly.reduce((sum, [x, y], i) => {
    const [u, v] = poly[(i + 1) % poly.length];
    return sum + x * v - y * u;
  }, 0) / 2;
}

export function naturalHeight(points, east, north) {
  const radius = 14;
  const sites = points.filter(([x, y]) => Math.hypot(x - east, y - north) < radius)
    .map(([x, y, h]) => [x - east, y - north, h]);
  const coincident = sites.filter(([x, y]) => x === 0 && y === 0);
  if (coincident.length > 1) throw Error('Duplicitní bod 1G.');
  const [exact] = coincident;
  if (exact) return { height: exact[2], low: Number(exact[2] < 200) };

  let cell = [[-radius, -radius], [radius, -radius], [radius, radius], [-radius, radius]];
  for (const p of sites) cell = closer(cell, [0, 0], p);
  // Nová buňka má poloměr nejvýše R. Původní nejbližší bod dotazu je
  // nanejvýš 2R daleko, tedy od kteréhokoli místa buňky nanejvýš 3R.
  // Při 4R < radius proto nechybí žádný konkurent ani při dělení plochy.
  const extent = Math.max(...cell.map(p => Math.hypot(...p)));
  if (!cell.length || extent * 4 >= radius) throw Error('Nedostatečné okolí 1G.');
  const total = area(cell);
  let height = 0, low = 0, sum = 0;
  // Váha bodu = podíl nové buňky odkrojený z jeho původní buňky.
  for (const p of sites) {
    if (Math.hypot(p[0], p[1]) > 2 * extent + 1e-8) continue;
    let piece = cell;
    for (const q of sites) {
      if (p !== q) piece = closer(piece, p, q);
      if (!piece.length) break;
    }
    const w = area(piece) / total;
    sum += w;
    height += w * p[2];
    if (p[2] < 200) low += w; // jen rozklad místní bimodální směsi, ne klasifikace budov
  }
  if (!(Math.abs(sum - 1) < 1e-8)) throw Error('Neúplné nebo duplicitní buňky 1G.');
  return { height, low };
}

// Svislý řez všemi deskami, nikoli výběr nejbližšího vrcholu.
export function heights(triangles, x, z) {
  const out = [];
  for (const [a, b, c] of triangles) {
    const det = (p, q) => (p[0] - x) * (q[2] - z) - (p[2] - z) * (q[0] - x);
    const u = det(b, c), v = det(c, a), w = det(a, b), d = u + v + w;
    if (d && Math.min(u / d, v / d, w / d) >= -1e-9) out.push((u * a[1] + v * b[1] + w * c[1]) / d);
  }
  return out;
}
