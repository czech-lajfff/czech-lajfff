// Nezapojená kontrola, nikoli součást registru nebo převodníku. Viz docs/IPR-STRAHOV-ZAPAD-TRI.md.
// Datový podklad © IPR Praha (CC BY 4.0); obrysy © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-5, 0], bounds: [-2600, -100, -1900, 600], sheets: ['57-1', '58-1'] };
export const candidates = [];
export const excluded = [
  { id: 34686721, iprId: 78238, exclude: 'Sever čp. 130, po osazení nepravý štít proti 34686722.' },
  { id: 34686722, iprId: 78408, exclude: 'Jih čp. 130, propad společného hřebene o 2,77 m.' },
  { id: 34686723, iprId: 78465, exclude: 'Díl čp. 132, překryv desek a otevřený styk u vikýře.' },
];

// Kolmý řez krytinami po Float32. Na konkávním sousedovi nás zajímá
// přilehlá část, ne protější strana dvora. Vzdálenost roste od A k B.
function edgeAt(triangles, x, z, nx, nz, side) {
  const segments = [];
  for (const tri of triangles) {
    const hits = [];
    for (const [i, [a, h, b]] of tri.entries()) {
      const [c, k, d] = tri[(i + 1) % 3];
      const u = (a - x) * nz - (b - z) * nx;
      const v = (c - x) * nz - (d - z) * nx;
      if ((u > 0) === (v > 0)) continue;
      const t = u / (u - v);
      const s = ((a - x + t * (c - a)) * nx + (b - z + t * (d - b)) * nz) * side;
      hits.push({ s, y: h + t * (k - h) });
    }
    if (hits.length === 2) segments.push(hits.sort((a, b) => a.s - b.s));
  }
  // Sonda metr dovnitř. Rozšiřovat jen po navazujících průmětech.
  let edge = null;
  for (const [start, end] of segments.sort((a, b) => a[0].s - b[0].s)) {
    if (start.s > (edge?.s ?? -1) + 1e-8) break;
    if (end.s >= -1 && (!edge || end.s > edge.s)) edge = end;
  }
  return edge;
}

export function section(a, b, { from, to, towardB: [nx, nz] }, fraction) {
  const [x, z] = from.map((v, i) => v + fraction * (to[i] - v));
  const left = edgeAt(a, x, z, nx, nz, 1);
  const right = edgeAt(b, x, z, nx, nz, -1);
  if (!left || !right) return null;
  return { gap: -right.s - left.s, step: right.y - left.y };
}
