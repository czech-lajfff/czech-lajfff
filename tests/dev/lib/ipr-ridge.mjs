// Revize 981 C: hřeben IPR ve skutečné indexované geometrii, ne jen u nejbližšího vrcholu.
// window.iprHasRidge(geometry, range, [x, y, z]): leží bod hřebene (po Math.fround, jako v bufferu)
// na některém trojúhelníku rozsahu indexů? Do 8 cm vodorovně od trojúhelníku a do 8 cm svisle
// od jeho roviny v nejbližším bodě. range = { indexStart, indexCount } (BatchedMesh má indexy
// absolutní), bez rozsahu celý index geometrie (LOD0).
export const RIDGE_TOLERANCE = 0.08;

/** Samostatná funkce (bez uzávěru), aby šla předat do stránky i otestovat v Node. */
export function makeHasRidge(tolerance) {
  // Nejbližší bod trojúhelníku v průmětu xz a jeho barycentrické souřadnice.
  const closest = (px, pz, a, b, c) => {
    const abx = b[0] - a[0], abz = b[1] - a[1], acx = c[0] - a[0], acz = c[1] - a[1];
    const apx = px - a[0], apz = pz - a[1];
    const d1 = abx * apx + abz * apz, d2 = acx * apx + acz * apz;
    if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
    const bpx = px - b[0], bpz = pz - b[1];
    const d3 = abx * bpx + abz * bpz, d4 = acx * bpx + acz * bpz;
    if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
    const cpx = px - c[0], cpz = pz - c[1];
    const d5 = abx * cpx + abz * cpz, d6 = acx * cpx + acz * cpz;
    if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [0, 1 - w, w]; }
    const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom;
    return [1 - v - w, v, w];
  };
  return (geometry, range, point) => {
    const [x, y, z] = point.map(Math.fround);
    const p = geometry.attributes.position, index = geometry.index;
    const start = range?.indexStart ?? 0, end = start + (range?.indexCount ?? index.count);
    for (let i = start; i + 2 < end; i += 3) {
      const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const xz = v.map(k => [p.getX(k), p.getZ(k)]);
      // Svislé líce nemají v průmětu plochu: hřeben leží na krytině.
      const twice = (xz[1][0] - xz[0][0]) * (xz[2][1] - xz[0][1]) - (xz[2][0] - xz[0][0]) * (xz[1][1] - xz[0][1]);
      if (Math.abs(twice) < 1e-9) continue;
      const [u, s, t] = closest(x, z, ...xz);
      const cx = u * xz[0][0] + s * xz[1][0] + t * xz[2][0], cz = u * xz[0][1] + s * xz[1][1] + t * xz[2][1];
      if (Math.hypot(cx - x, cz - z) > tolerance) continue;
      const cy = u * p.getY(v[0]) + s * p.getY(v[1]) + t * p.getY(v[2]);
      if (Math.abs(cy - y) <= tolerance) return true;
    }
    return false;
  };
}

export function installRidgeProbe(page) {
  return page.addInitScript(`window.iprHasRidge = (${makeHasRidge})(${RIDGE_TOLERANCE});`);
}
