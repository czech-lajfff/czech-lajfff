// Odříznutí přední části modelu vozu rovinou z = `front`: kabinu pracovního vozu nahradí z místa řidiče kabina Ultra.
import * as THREE from 'three';

/** nechá jen části za rovinou (z ≤ `front`); kola s čepem v `aWheel` zůstanou celá. Vstup se nemění, atributy se na řezu dopočítají. */
export function clipFront(src: THREE.BufferGeometry, front: number): THREE.BufferGeometry {
  const names = Object.keys(src.attributes), attrs = names.map((n) => src.attributes[n] as THREE.BufferAttribute), out: number[][] = names.map(() => []);
  const pos = src.attributes.position, pivot = src.attributes.aWheel as THREE.BufferAttribute | undefined, idx = src.index, index: number[] = [];
  let count = 0;
  const kept = new Map<number, number>();
  const copy = (v: number): number => {
    let k = kept.get(v);
    if (k === undefined) { k = count++; kept.set(v, k); attrs.forEach((a, i) => { for (let c = 0; c < a.itemSize; c++) out[i].push(a.getComponent(v, c)); }); }
    return k;
  };
  const between = (a: number, b: number): number => {
    const t = (front - pos.getZ(a)) / (pos.getZ(b) - pos.getZ(a));
    attrs.forEach((at, i) => { for (let c = 0; c < at.itemSize; c++) { const p = at.getComponent(a, c); out[i].push(p + (at.getComponent(b, c) - p) * t); } });
    return count++;
  };
  for (let i = 0, n = idx ? idx.count : pos.count; i < n; i += 3) {
    const tri = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k)), whole = !!pivot && pivot.getY(tri[0]) > 0;
    const inside = (v: number) => whole || pos.getZ(v) <= front, poly: number[] = [];
    if (!tri.some(inside)) continue;
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3];
      if (inside(a)) poly.push(copy(a));
      if (inside(a) !== inside(b)) poly.push(between(a, b));
    }
    for (let k = 2; k < poly.length; k++) index.push(poly[0], poly[k - 1], poly[k]);
  }
  const g = new THREE.BufferGeometry();
  names.forEach((n, i) => g.setAttribute(n, new THREE.Float32BufferAttribute(out[i], attrs[i].itemSize)));
  g.setIndex(index);
  return g;
}
