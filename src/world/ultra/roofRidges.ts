// Hřebeny a nároží střech Ultra: vzdálenost bodu střechy od nejvýš tří hran, na kterých se lámou dvě krytiny.
// Ukládá se do atributů štítů (gableFrames.ts), které vrcholy střech jinak nevyužijí; tvar střech ani počet trojúhelníků se nemění.
import { COVER } from '../roofDetails';
import type { GableFrames } from './gableFrames';

/** aGab.z vrcholu střechy s hřebenem; štíty tu mají kladnou šířku. aGab.w vodorovné střechy je směr nejdelšího kraje v násobcích π (0 = neznámý) */
export const RIDGE_MARK = -1;
/** vzdálenost, která znamená „tady žádná hrana není“ (m) */
const FAR = 60;
const MIN_LEN = 0.7, COS_FLAT = 0.985;

interface Line { px: number; py: number; pz: number; ix: number; iy: number; iz: number; len: number }

export function addRoofRidges(position: ArrayLike<number>, normal: ArrayLike<number>, fac: ArrayLike<number>, index: ArrayLike<number>, frames: GableFrames): number {
  const n = position.length / 3, parent = new Int32Array(n).fill(-1);
  const roof = (v: number): boolean => fac[v * 4 + 1] < 0 && fac[v * 4 + 2] > COVER.tile - 0.5 && fac[v * 4 + 2] < COVER.copper + 0.5 && normal[v * 3 + 1] > 0.2;
  const find = (a: number): number => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  const tris: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    if (!roof(a) || !roof(b) || !roof(c)) continue;
    for (const v of [a, b, c]) if (parent[v] < 0) parent[v] = v;
    parent[find(b)] = find(a); parent[find(c)] = find(a);
    tris.push(a, b, c);
  }
  // hrana podle koncových bodů na 2 cm
  const ids = new Map<string, number>(), at = new Int32Array(n).fill(-1);
  const point = (v: number): number => {
    if (at[v] >= 0) return at[v];
    const k = `${Math.round(position[v * 3] * 50)},${Math.round(position[v * 3 + 1] * 50)},${Math.round(position[v * 3 + 2] * 50)}`;
    let id = ids.get(k);
    if (id === undefined) ids.set(k, id = ids.size);
    return at[v] = id;
  };
  const edges = new Map<number, number>(), lines = new Map<number, Line[]>(), size = n + 1;
  const add = (a: number, b: number, inside: number): void => {
    const ex = position[b * 3] - position[a * 3], ey = position[b * 3 + 1] - position[a * 3 + 1], ez = position[b * 3 + 2] - position[a * 3 + 2], len = Math.hypot(ex, ey, ez);
    const nx = normal[a * 3], ny = normal[a * 3 + 1], nz = normal[a * 3 + 2];
    // směr v rovině střechy kolmo od hrany dovnitř
    let ix = (ey * nz - ez * ny) / len, iy = (ez * nx - ex * nz) / len, iz = (ex * ny - ey * nx) / len;
    const d = (position[inside * 3] - position[a * 3]) * ix + (position[inside * 3 + 1] - position[a * 3 + 1]) * iy + (position[inside * 3 + 2] - position[a * 3 + 2]) * iz;
    if (d < 0) { ix = -ix; iy = -iy; iz = -iz; }
    const root = find(a), list = lines.get(root) ?? [];
    list.push({ px: position[a * 3], py: position[a * 3 + 1], pz: position[a * 3 + 2], ix, iy, iz, len });
    lines.set(root, list);
  };
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = tris[i + k], b = tris[i + (k + 1) % 3], c = tris[i + (k + 2) % 3], pa = point(a), pb = point(b);
    if (pa === pb) continue;
    const key = Math.min(pa, pb) * size + Math.max(pa, pb), other = edges.get(key);
    if (other === undefined) { edges.set(key, i + k); continue; }
    const oa = tris[other], oi = other - other % 3, ob = tris[oi + (other - oi + 1) % 3], oc = tris[oi + (other - oi + 2) % 3];
    if (Math.hypot(position[a * 3] - position[b * 3], position[a * 3 + 1] - position[b * 3 + 1], position[a * 3 + 2] - position[b * 3 + 2]) < MIN_LEN) continue;
    const dot = normal[a * 3] * normal[oa * 3] + normal[a * 3 + 1] * normal[oa * 3 + 1] + normal[a * 3 + 2] * normal[oa * 3 + 2];
    if (dot > COS_FLAT) continue;
    // vypuklá hrana: protější vrchol leží pod rovinou souseda; úžlabí hřebenáče nemá
    const below = normal[a * 3] * (position[oc * 3] - position[a * 3]) + normal[a * 3 + 1] * (position[oc * 3 + 1] - position[a * 3 + 1]) + normal[a * 3 + 2] * (position[oc * 3 + 2] - position[a * 3 + 2]);
    if (below > -0.05) continue;
    add(a, b, c); add(oa, ob, oc);
  }
  // Vodorovná náhradní střecha (capPolygon) nemá hřeben: lemují ji nejdelší kraje, za které už plocha nikde nepřesahuje.
  // Bez lemu by se dva díly jedné střechy stýkaly holou čarou. Směr nejdelšího kraje určuje směr řad krytiny.
  const members = new Map<number, number[]>(), turn = new Map<number, number>();
  for (let v = 0; v < n; v++) {
    if (parent[v] < 0 || normal[v * 3 + 1] < 0.9995 || Math.abs(fac[v * 4] - position[v * 3]) > 0.01) continue;
    const root = find(v), list = members.get(root);
    if (list) list.push(v); else members.set(root, [v]);
  }
  const borders = new Map<number, [number, number, number][]>(), used = new Map<string, number>();
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < tris.length; i += 3) {
    const root = find(tris[i]);
    if (!members.has(root)) continue;
    for (let k = 0; k < 3; k++) {
      const a = tris[i + k], b = tris[i + (k + 1) % 3], lo = Math.min(point(a), point(b)), hi = Math.max(point(a), point(b)), key = `${root}:${lo}:${hi}`;
      if (lo === hi) continue;
      if (!pass) { used.set(key, (used.get(key) ?? 0) + 1); continue; }
      if (used.get(key) !== 1) continue;
      const list = borders.get(root) ?? [];
      list.push([a, b, tris[i + (k + 2) % 3]]); borders.set(root, list);
    }
  }
  const length = ([a, b]: [number, number, number]): number => Math.hypot(position[a * 3] - position[b * 3], position[a * 3 + 2] - position[b * 3 + 2]);
  for (const [root, list] of borders) {
    list.sort((p, q) => length(q) - length(p));
    const [a, b] = list[0], angle = Math.atan2(position[b * 3 + 2] - position[a * 3 + 2], position[b * 3] - position[a * 3]) / Math.PI;
    turn.set(root, Math.max(1e-4, ((angle % 1) + 1) % 1));
    if (!lines.has(root)) lines.set(root, []);
    for (const edge of list) {
      if (lines.get(root)!.length >= 3 || length(edge) < 3) break;
      add(...edge);
      const l = lines.get(root)!.at(-1)!;
      if (members.get(root)!.some((v) => (position[v * 3] - l.px) * l.ix + (position[v * 3 + 2] - l.pz) * l.iz < -0.05)) lines.get(root)!.pop();
    }
  }
  let count = 0;
  for (const list of lines.values()) { list.sort((a, b) => b.len - a.len); count += Math.min(3, list.length); }
  if (!count && !turn.size) return 0;
  for (let v = 0; v < n; v++) {
    const list = parent[v] < 0 ? undefined : lines.get(find(v));
    if (!list) continue;
    const d = [FAR, FAR, FAR];
    for (let k = 0; k < Math.min(3, list.length); k++) { const l = list[k]; d[k] = (position[v * 3] - l.px) * l.ix + (position[v * 3 + 1] - l.py) * l.iy + (position[v * 3 + 2] - l.pz) * l.iz; }
    frames.main.set([d[0], d[1], RIDGE_MARK, turn.get(find(v)) ?? 0], v * 4);
    frames.ends[v * 3] = d[2];
  }
  return count;
}
