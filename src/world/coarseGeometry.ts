import { BufferAttribute, BufferGeometry } from 'three';

/**
 * Hrubá podoba geometrie (position, normal, color, index) pro velkou vzdálenost. Vrcholy v jedné buňce (`cell` m vodorovně,
 * `rise` m svisle) splynou do svého průměru, zborcené a zdvojené trojúhelníky zmizí. Navazující plochy tak zůstanou
 * souvislé. Protilehlé kraje úzké mostovky se neslijí, lávka si tak drží šířku. Barvy a směry ploch se nemísí.
 */
export function coarseGeometry(geo: BufferGeometry, cell: number, rise: number): BufferGeometry {
  const pos = geo.attributes.position.array, nor = geo.attributes.normal.array, col = geo.attributes.color.array, index = geo.index!.array;
  const n = pos.length / 3, spots = new Map<number, number>(), corners = new Map<number, number>(), seen = new Set<number>();
  const spotOf = new Int32Array(n), cornerOf = new Int32Array(n), sums: number[] = [], from: number[] = [], out: number[] = [];
  const HALF = 2 ** 14, tone = (v: number) => (v <= 0 ? 0 : v >= 1 ? 63 : Math.round(v * 63));
  const { inward, under } = deckSides(pos, nor, index), sideX: number[] = [], sideZ: number[] = [], twin: number[] = [];
  const open = () => { sums.push(0, 0, 0, 0); sideX.push(0); sideZ.push(0); twin.push(-1); return twin.length - 1; };
  for (let i = 0; i < n; i++) {
    const p = i * 3, x = pos[p], y = pos[p + 1], z = pos[p + 2], ix = inward[i * 2], iz = inward[i * 2 + 1];
    const key = ((Math.round(x / cell) + HALF) * HALF * 2 + Math.round(y / rise) + HALF) * HALF * 2 + Math.round(z / cell) + HALF + (under[i] ? 2 ** 46 : 0);
    let spot = spots.get(key);
    if (spot === undefined) spots.set(key, spot = open());
    if (ix || iz) {
      if (!sideX[spot] && !sideZ[spot]) { sideX[spot] = ix; sideZ[spot] = iz; }
      else if (sideX[spot] * ix + sideZ[spot] * iz < 0) spot = twin[spot] < 0 ? (twin[spot] = open()) : twin[spot];
    }
    spotOf[i] = spot;
    const at = spot * 4;
    sums[at] += x; sums[at + 1] += y; sums[at + 2] += z; sums[at + 3]++;
    const side = ((Math.round(nor[p]) + 1) * 3 + Math.round(nor[p + 1]) + 1) * 3 + Math.round(nor[p + 2]) + 1;
    const face = ((((spot * 27 + side) * 64 + tone(col[p])) * 64 + tone(col[p + 1])) * 64) + tone(col[p + 2]);
    let corner = corners.get(face);
    if (corner === undefined) { corners.set(face, corner = from.length); from.push(i); }
    cornerOf[i] = corner;
  }
  for (let t = 0; t < index.length; t += 3) {
    const u = index[t], v = index[t + 1], w = index[t + 2], a = spotOf[u], b = spotOf[v], c = spotOf[w];
    if (a === b || b === c || a === c) continue;
    // od nejmenšího vrcholu, směr obíhání zůstává: rub desky není totéž co líc
    const m = twin.length, key = a < b && a < c ? (a * m + b) * m + c : b < c ? (b * m + c) * m + a : (c * m + a) * m + b;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cornerOf[u], cornerOf[v], cornerOf[w]);
  }
  const position = new Float32Array(from.length * 3), normal = new Float32Array(from.length * 3), color = new Float32Array(from.length * 3);
  for (let at = 0; at < from.length; at++) {
    const i = from[at] * 3, spot = spotOf[from[at]] * 4, p = at * 3;
    for (let k = 0; k < 3; k++) {
      position[p + k] = sums[spot + k] / sums[spot + 3];
      normal[p + k] = nor[i + k];
      color[p + k] = col[i + k];
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3));
  g.setAttribute('color', new BufferAttribute(color, 3));
  g.setIndex(out);
  return g;
}

/** Geometrie bez ploch obrácených dolů a bez vrcholů, které po nich zbyly. */
export function withoutUndersides(geo: BufferGeometry): BufferGeometry {
  const nor = geo.attributes.normal.array, index = geo.index!.array, at = new Int32Array(nor.length / 3).fill(-1), from: number[] = [], out: number[] = [];
  const down = (i: number) => nor[i * 3 + 1] < -0.7;
  for (let t = 0; t < index.length; t += 3) {
    if (down(index[t]) && down(index[t + 1]) && down(index[t + 2])) continue;
    for (let k = t; k < t + 3; k++) {
      const i = index[k];
      if (at[i] < 0) { at[i] = from.length; from.push(i); }
      out.push(at[i]);
    }
  }
  const g = new BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const a = geo.attributes[name].array, b = new Float32Array(from.length * 3);
    from.forEach((i, k) => { b[k * 3] = a[i * 3]; b[k * 3 + 1] = a[i * 3 + 1]; b[k * 3 + 2] = a[i * 3 + 2]; });
    g.setAttribute(name, new BufferAttribute(b, 3));
  }
  g.setIndex(out);
  return g;
}

/** Pro vrcholy vodorovných ploch směr dovnitř plochy (x, z). Na kraji mostovky míří napříč, uvnitř se příspěvky vyruší na nulu. */
function deckSides(pos: ArrayLike<number>, nor: ArrayLike<number>, index: ArrayLike<number>): { inward: Float32Array; under: Uint8Array } {
  const n = pos.length / 3, at = new Int32Array(n).fill(-1), welded = new Map<number, number>(), sum: number[] = [], inward = new Float32Array(n * 2), under = new Uint8Array(n);
  const weld = (i: number) => {
    if (at[i] >= 0) return at[i];
    const key = ((Math.round(pos[i * 3] * 20) + 2 ** 18) * 2 ** 19 + Math.round(pos[i * 3 + 2] * 20) + 2 ** 18) * 2 ** 14 + Math.round(pos[i * 3 + 1] * 20) + 2 ** 13;
    let id = welded.get(key);
    if (id === undefined) { welded.set(key, id = welded.size); sum.push(0, 0, 0); }
    return (at[i] = id);
  };
  for (let t = 0; t < index.length; t += 3) {
    if (Math.abs(nor[index[t] * 3 + 1]) < 0.7) continue;
    for (let k = 0; k < 3; k++) {
      const i = index[t + k], u = index[t + (k + 1) % 3], v = index[t + (k + 2) % 3], x = pos[i * 3], z = pos[i * 3 + 2];
      const ax = pos[u * 3] - x, az = pos[u * 3 + 2] - z, bx = pos[v * 3] - x, bz = pos[v * 3 + 2] - z;
      const al = Math.hypot(ax, az), bl = Math.hypot(bx, bz);
      if (al < 1e-3 || bl < 1e-3) continue;
      // integrál směru přes úhel trojúhelníku u vrcholu: součet kolem vnitřního vrcholu je přesně nula
      const s = Math.sign(ax * bz - az * bx), id = weld(i) * 3;
      sum[id] += s * (bz / bl - az / al); sum[id + 1] += s * (ax / al - bx / bl); sum[id + 2] += nor[i * 3 + 1];
    }
  }
  for (let i = 0; i < n; i++) {
    const id = weld(i) * 3, x = sum[id], z = sum[id + 1];
    if (Math.hypot(x, z) > 0.5) { inward[i * 2] = x; inward[i * 2 + 1] = z; }
    if (sum[id + 2] < 0) under[i] = 1;
  }
  return { inward, under };
}
