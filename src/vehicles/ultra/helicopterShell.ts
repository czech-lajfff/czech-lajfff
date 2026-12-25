// Lehký čtyřmístný vrtulník: jedna hladká plocha trupu od přídě po konec ocasu s vyříznutým prosklením, dveřmi a pruhem,
// kabina, lyžiny, ocasní plochy a hlava rotoru. Obecný tvar bez značky. Země je v y = 0, příď míří k +z, levá strana je +x.
// Čistá logika bez DOM; `fine` = Ultra, jinak úsporný model pro ostatní úrovně. Rotory za letu kreslí helicopterModel.ts.
import * as THREE from 'three';
import { convex, Surface, type Field2, type Field3, type Patch } from './meshCutter';
import { MAT, Parts, type MatId } from './parts';

export type V3 = readonly [number, number, number];

/** sedák předních sedadel; pilot sedí vpravo (−x), pasažér vlevo */
export const HELI_SEAT = { x: 0.37, y: 0.98, z: 0.75 } as const;
export const HELI_FLOOR = 0.62;
/** hlava hlavního a střed vyrovnávacího rotoru a jejich poloměry */
export const MAIN_ROTOR = { at: [0, 2.86, 0] as V3, r: 5 } as const;
export const TAIL_ROTOR = { at: [0.27, 1.64, -6.02] as V3, r: 0.74 } as const;
/** cyklická páka mezi koleny a kolektiv po levém boku pilota: konce rukojetí */
export const CYCLIC: V3 = [-0.39, 1.24, 1.13], COLLECTIVE: V3 = [-0.075, 1.03, 1.0], PEDALS = { y: 0.74, z: 1.56 } as const;
/** poziční světla, ocasní světlo, maják a přistávací světlomet */
export const HELI_LAMPS = { side: [0.745, 0.86, -0.62] as V3, tail: [0, 1.66, -6.47] as V3, beacon: [0, 1.86, -3.3] as V3, landing: [0.13, 0.86, 2.3] as V3 } as const;

/** průřez trupu: podél osy, spodek, vršek, poloviční šířka, hranatost (1 = elipsa) a výška nejširšího místa */
type Ring = readonly [z: number, low: number, top: number, half: number, round: number, mid: number];
const HULL: readonly Ring[] = [
  [2.42, 1.02, 1.02, 0, 1, 1.02], [2.37, 0.82, 1.24, 0.27, 0.95, 1.01], [2.18, 0.67, 1.5, 0.47, 0.88, 1.02], [1.84, 0.565, 1.79, 0.61, 0.8, 1.05],
  [1.36, 0.51, 1.98, 0.69, 0.72, 1.09], [0.85, 0.49, 2.075, 0.73, 0.66, 1.12], [0.25, 0.485, 2.1, 0.74, 0.62, 1.14], [-0.4, 0.5, 2.1, 0.735, 0.62, 1.15],
  [-0.95, 0.575, 2.07, 0.69, 0.66, 1.2], [-1.45, 0.76, 2.0, 0.57, 0.74, 1.3], [-1.95, 1.03, 1.9, 0.4, 0.84, 1.45], [-2.45, 1.24, 1.83, 0.265, 0.92, 1.54],
  [-3.1, 1.36, 1.79, 0.2, 0.96, 1.585], [-4, 1.43, 1.77, 0.162, 1, 1.605], [-5, 1.495, 1.755, 0.125, 1, 1.63], [-6, 1.55, 1.735, 0.09, 1, 1.645], [-6.38, 1.59, 1.71, 0.058, 1, 1.65], [-6.46, 1.65, 1.65, 0, 1, 1.65],
];
const smooth = (t: number, a: number, b: number) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
/** hřbet s převodovkou, který ze střechy plynule vystoupí ke stožáru a dozadu zase splyne */
const ridge = (z: number) => 0.33 * smooth(-z, -0.56, 0.06) * (1 - smooth(-z, 0.35, 1.9));

/** průřez v místě `s` tabulky; příď i konec ocasu se zaoblí díky zrcadlovému sousedovi */
function ringOf(s: number): number[] {
  const last = HULL.length - 1, i = Math.min(last - 1, Math.floor(s)), t = s - i;
  const flip = (r: Ring): number[] => [r[0], r[2], r[1], -r[3], r[4], r[5]];
  const at = (k: number): readonly number[] => (k < 0 ? flip(HULL[1]) : k > last ? flip(HULL[last - 1]) : HULL[k]);
  const p = at(i - 1), a = at(i), b = at(i + 1), q = at(i + 2);
  return a.map((v, k) => {
    // sklon podle skutečných vzdáleností bodů, aby plocha mezi různě hustými průřezy nevlnila
    const gap = (m: readonly number[], n: readonly number[]) => Math.max(0.05, Math.hypot(m[0] - n[0], m[3] - n[3], m[2] - n[2]));
    const d0 = gap(p, a), d1 = gap(a, b), d2 = gap(b, q);
    const m0 = ((v - p[k]) / d0 * d1 + (b[k] - v) / d1 * d0) / (d0 + d1) * d1, m1 = ((b[k] - v) / d1 * d2 + (q[k] - b[k]) / d2 * d1) / (d1 + d2) * d1;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * v + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * m1;
  });
}
/** bod levé poloviny trupu: `s` = místo v tabulce, `k` = 0 dole uprostřed až 1 nahoře uprostřed */
function hullAt(s: number, k: number): V3 {
  const [z, low, top, half, round, mid] = ringOf(s), a = (k - 0.5) * Math.PI, sq = (v: number) => Math.sign(v) * Math.abs(v) ** Math.max(0.3, round);
  const x = Math.max(0, half) * sq(Math.max(0, Math.cos(a))), h = sq(Math.sin(a));
  return [x, mid + (h < 0 ? mid - low : top - mid) * h + (h > 0 ? ridge(z) * (1 - smooth(x, 0.03, 0.34)) : 0), z];
}
function bisect(f: (t: number) => boolean, a: number, b: number): number { for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (f(m)) a = m; else b = m; } return (a + b) / 2; }
const stationOf = (z: number) => bisect((s) => ringOf(s)[0] > z, 0, HULL.length - 1);
/** bod boku trupu v dané výšce; mimo rozsah průřezu jeho spodek nebo vršek */
export function hullSide(z: number, y: number): V3 { const s = stationOf(z); return hullAt(s, bisect((k) => hullAt(s, k)[1] < y, 0, 1)); }
function hullNormal(z: number, y: number): THREE.Vector3 {
  const e = 0.01, v = (p: V3) => new THREE.Vector3(...p), n = v(hullSide(z + e, y)).sub(v(hullSide(z - e, y))).cross(v(hullSide(z, y + e)).sub(v(hullSide(z, y - e)))).normalize();
  return n.x < 0 ? n.negate() : n;
}

/** bod těsně nad povrchem; úsečka mezi dvěma takovými body se do vypouklé plochy nezanoří */
function lifted(z: number, y: number, h: number): V3 { const p = hullSide(z, y), n = hullNormal(z, y); return [p[0] + n.x * h, p[1] + n.y * h, p[2] + n.z * h]; }

/** výřez se zaoblenými rohy; `corner` = pole, podle kterého se síť zjemní jen v rozích (rovnou hranu řez trefí i na hrubé síti) */
interface Cutout { f: Field2; corner: Field2 }
const cutout = (points: readonly (readonly [number, number])[], round: number): Cutout => {
  const f = convex(points, round);
  return { f, corner: (a, b) => Math.max(Math.abs(f(a, b)), Math.min(...points.map(([u, v]) => Math.hypot(a - u, b - v))) - round * 1.5) };
};
/** okna a dveře v bočním pohledu (z, y) */
const SCREEN = cutout([[3, 0.98], [3, 2.7], [0.6, 2.7], [0.6, 2.0], [1.23, 1.09]], 0.05);
/** okénko v podlaze před pedály, v pohledu zdola (z, x) */
const CHIN = cutout([[2.08, 0.1], [2.02, 0.33], [1.62, 0.42], [1.55, 0.1]], 0.07);
const FRONT_WINDOW = cutout([[1.12, 1.12], [0.56, 1.92], [0.02, 1.945], [0.02, 1.12]], 0.09), REAR_WINDOW = cutout([[-0.13, 1.12], [-0.13, 1.945], [-0.56, 1.92], [-0.82, 1.6], [-0.82, 1.12]], 0.11);
const FRONT_DOOR = cutout([[1.17, 0.68], [1.22, 1.05], [0.6, 1.99], [-0.055, 2.02], [-0.055, 0.68]], 0.09), REAR_DOOR = cutout([[-0.055, 0.68], [-0.055, 2.02], [-0.6, 1.99], [-0.9, 1.65], [-0.9, 0.82], [-0.78, 0.68]], 0.09);
/** otvor chlazení motoru s lamelami */
const VENT = cutout([[-1.12, 1.27], [-1.17, 1.62], [-1.5, 1.66], [-1.5, 1.41]], 0.04);
/** spodní hrana barevného pruhu a jeho šířka: od přídě vodorovně, za kabinou stoupá na ocas */
const stripe = (z: number) => 0.955 + 0.03 * smooth(z, 0.6, 2.2) + 0.5 * smooth(-z, 0.7, 2.9) + 0.09 * smooth(-z, 2.9, 6.2), stripeWidth = (z: number) => 0.1 - 0.055 * smooth(-z, 1.2, 3.4);

/** řezy křídla: náběžná hrana, hloubka; `upright` = tloušťka napříč */
function airfoil(P: Parts, cuts: readonly { at: V3; chord: number }[], thick: number, n: number, mat: (part: number) => MatId, upright: boolean, both: boolean): void {
  const ts = Array.from({ length: n + 1 }, (_, i) => (1 - Math.cos(i / n * Math.PI)) / 2), h = (t: number) => thick * (1.4845 * Math.sqrt(t) - 0.63 * t - 1.758 * t * t + 1.4215 * t ** 3 - 0.518 * t ** 4);
  const loop = [...ts.map((t) => [t, h(t)] as const), ...ts.slice(1, -1).reverse().map((t) => [t, -h(t)] as const)];
  const rows = cuts.map((c) => loop.map(([t, q]): V3 => (upright ? [c.at[0] + q * c.chord, c.at[1], c.at[2] - t * c.chord] : [c.at[0], c.at[1] + q * c.chord, c.at[2] - t * c.chord])));
  const m = loop.length, last = rows[rows.length - 1], tip = last.map((_, i): V3 => { const o = last[(m - i) % m], p = last[i]; return [(p[0] + o[0]) / 2, (p[1] + o[1]) / 2, p[2]]; });
  [...rows.slice(1), tip].forEach((row, i) => {
    const pos = [...rows[Math.min(i, rows.length - 1)], ...row].flat(), idx: number[] = [];
    for (let k = 0; k < m; k++) { const a = k, b = (k + 1) % m, c = b + m, d = a + m; if (upright) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    P.add(g, mat(Math.min(i, rows.length - 2)), {}, both);
  });
}

/** tahy písmen poznávací značky v rámečku 0–1; Q na začátku trojice skutečné značky nemají */
const GLYPHS: Readonly<Record<string, readonly (readonly (readonly [number, number])[])[]>> = {
  O: [[[0.3, 0], [0.7, 0], [1, 0.25], [1, 0.75], [0.7, 1], [0.3, 1], [0, 0.75], [0, 0.25], [0.3, 0]]], K: [[[0, 0], [0, 1]], [[1, 1], [0, 0.4]], [[0.3, 0.6], [1, 0]]], '-': [[[0.15, 0.5], [0.85, 0.5]]],
  Q: [[[0.3, 0], [0.7, 0], [1, 0.25], [1, 0.75], [0.7, 1], [0.3, 1], [0, 0.75], [0, 0.25], [0.3, 0]], [[0.6, 0.3], [1, -0.05]]], A: [[[0, 0], [0.5, 1], [1, 0]], [[0.2, 0.33], [0.8, 0.33]]], W: [[[0, 1], [0.25, 0], [0.5, 0.75], [0.75, 0], [1, 1]]],
};
export const HELI_MARK = 'OK-QAW';
function mark(P: Parts, fine: boolean): void {
  const high = 0.165, wide = 0.115, step = 0.165, thick = 0.028, y0 = 1.552, z0 = -2.72;
  for (const side of [1, -1]) {
    const pos: number[] = [], idx: number[] = [], at = (v: number, z: number): V3 => { const p = lifted(z, y0 + v + 0.012 * (z0 - z), fine ? 0.005 : 0.035); return [side * p[0], p[1], p[2]]; };
    // čte se zleva doprava z obou stran: na levém boku od přídě, na pravém od ocasu
    const place = (u: number) => (side > 0 ? z0 - u : z0 - step * HELI_MARK.length + u);
    [...HELI_MARK].forEach((ch, i) => {
      for (const line of GLYPHS[ch]) for (let k = 1; k < line.length; k++) {
        const [a, b] = [line[k - 1], line[k]].map(([x, y]) => [i * step + x * wide, y * high]), l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l, n = fine ? Math.max(1, Math.round(l / 0.045)) : 1, base = pos.length / 3;
        for (let j = 0; j <= n; j++) for (const s of [-1, 1]) {
          const q = -thick / 3 + (l + thick / 1.5) * j / n;
          const u = a[0] + dx * q - dy * s * thick / 2, v = a[1] + dy * q + dx * s * thick / 2;
          pos.push(...at(v, place(u)));
        }
        for (let j = 0; j < n; j++) { const c = base + j * 2; idx.push(c, c + 2, c + 1, c + 1, c + 2, c + 3); }
      }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    P.add(g, MAT.LAK_WHITE);
  }
}

/** obrys výřezu v bočním pohledu: hustší body jen tam, kde se zatáčí */
function outline(f: Field2): (readonly [number, number])[] {
  // střed: těžiště vnitřku na hrubé mřížce
  let cz = 0, cy = 0, n = 0;
  for (let z = -1.6; z < 1.5; z += 0.05) for (let y = 0.6; y < 2.05; y += 0.05) if (f(z, y) < 0) { cz += z; cy += y; n++; }
  cz /= n; cy /= n;
  const at = (i: number) => { const a = i / 360 * Math.PI * 2, d = bisect((t) => f(cz + Math.cos(a) * t, cy + Math.sin(a) * t) < 0, 0, 2); return [cz + Math.cos(a) * d, cy + Math.sin(a) * d] as const; };
  const all = Array.from({ length: 361 }, (_, i) => at(i % 360)), out = [all[0]];
  const heading = (i: number) => { const [p, q] = [all[Math.max(0, i - 1)], all[Math.min(360, i + 1)]]; return Math.atan2(q[1] - p[1], q[0] - p[0]); };
  for (let i = 1, last = 0; i <= 360; i++) {
    const turn = Math.abs(Math.atan2(Math.sin(heading(i) - heading(last)), Math.cos(heading(i) - heading(last))));
    if (i === 360 || turn > 0.24 || Math.hypot(all[i][0] - all[last][0], all[i][1] - all[last][1]) > 0.2) { out.push(all[i]); last = i; }
  }
  return out;
}
/** pásek na povrchu podél čáry v bočním pohledu, od `a` do `b` metrů vně od ní */
function ribbon(P: Parts, line: readonly (readonly [number, number])[], a: number, b: number, mat: MatId): void {
  const pos: number[] = [], idx: number[] = [], n = line.length, flip = true, closed = Math.hypot(line[0][0] - line[n - 1][0], line[0][1] - line[n - 1][1]) < 1e-6;
  line.forEach(([z, y], i) => {
    const p = line[i ? i - 1 : closed ? n - 2 : 0], q = line[i < n - 1 ? i + 1 : closed ? 1 : n - 1], dz = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dz, dy) || 1;
    for (const w of [a, b]) { pos.push(...lifted(z + dy / l * w, y - dz / l * w, 0.009)); }
    if (i) { const k = i * 2; if (flip) idx.push(k - 2, k, k - 1, k, k + 1, k - 1); else idx.push(k - 2, k - 1, k, k, k - 1, k + 1); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  P.add(g, mat, {}, true);
}

function hull(P: Parts, fine: boolean): void {
  const S = new Surface(), around = fine ? 20 : 14, stations: number[] = [];
  // hustě u zaoblené přídě a kabiny, řídce podél rovného ocasu
  for (let i = 0; i < HULL.length - 1; i++) { const n = fine ? (i < 2 ? 3 : i < 11 ? 3 : i > 14 ? 2 : i > 12 ? 1 : 3) : i < 2 || (i > 2 && i < 11) ? (i % 2 ? 1 : 2) : 1; for (let j = 0; j < n; j++) stations.push(i + j / n); }
  stations.push(HULL.length - 1);
  // vršek hustěji kvůli hřbetu
  const ks = Array.from({ length: around + 1 }, (_, i) => { const t = i / around; return t + 0.1 * Math.sin(t * Math.PI) * t; });
  stations.forEach((s0) => ks.forEach((k0) => {
    const s = Math.max(0.004, Math.min(HULL.length - 1.004, s0)), k = k0, e = 0.003, p = hullAt(s0, k);
    const a = hullAt(s + e, k), b = hullAt(Math.max(0, s - e), k), c = hullAt(s, Math.min(1, k + e)), d = hullAt(s, Math.max(0, k - e));
    const n = new THREE.Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]).cross(new THREE.Vector3(c[0] - d[0], c[1] - d[1], c[2] - d[2]));
    if (s0 === 0) n.set(0, 0, 1); else if (s0 === HULL.length - 1) n.set(0, 0, -1);
    n.normalize();
    if (s0 > 0 && s0 < HULL.length - 1 && n.x * p[0] + n.y * (p[1] - ringOf(s)[5]) < 0) n.negate();
    if (k === 0 || k === 1) n.x = 0;
    n.normalize(); S.vertex(k === 0 || k === 1 ? 0 : p[0], p[1], p[2], n.x, n.y, n.z);
  }));
  let rest: Patch = [];
  const m = around + 1;
  for (let i = 0; i < stations.length - 1; i++) for (let k = 0; k < around; k++) { const a = i * m + k, b = a + 1, c = b + m, d = a + m; if (i > 0) rest.push(a, d, b); if (i < stations.length - 2) rest.push(b, d, c); else rest.push(b, d, c); }
  const side = (f: Field2): Field3 => (_x: number, y: number, z: number) => f(z, y);
  const cuts = [SCREEN, CHIN, FRONT_WINDOW, REAR_WINDOW];
  // okénko v podlaze se řeže v pohledu zdola, ostatní výřezy z boku
  const below = (f: Field2): Field3 => (x, y, z) => (y < 0.95 ? f(z, x) : 1);
  if (fine) for (const [f, size] of [[side(SCREEN.corner), 0.1], [side(FRONT_WINDOW.corner), 0.09], [side(REAR_WINDOW.corner), 0.09], [below(CHIN.corner), 0.1]] as const) rest = S.refine(rest, f, size);
  const take = (f: Field3, mat: MatId, glass = false) => { const [inside, out] = S.cut(rest, f, true); P.patch(S, inside, mat, {}, glass); rest = out; };
  // sklo a kolem něj černé těsnění; čelní sklo dělí uprostřed úzký sloupek
  for (const { f } of cuts) {
    const post = f === SCREEN.f ? 0.02 : -1, shape = f === CHIN.f ? below(f) : side(f);
    take((x, y, z) => Math.max(shape(x, y, z), post - x), MAT.GLASS, true);
    if (fine && (f === SCREEN.f || f === CHIN.f)) take((x, y, z) => Math.max(shape(x, y, z) - 0.01, post - 0.008 - x), MAT.LAK_DARK);
  }
  if (fine) {
    take(side(VENT.f), MAT.GAP);
    const lamp: Field3 = (x, y, z) => (z > 1.9 ? Math.hypot(x - HELI_LAMPS.landing[0], y - HELI_LAMPS.landing[1]) - 0.052 : 1);
    rest = S.refine(rest, lamp, 0.03);
    take(lamp, MAT.HEAD); take((x, y, z) => lamp(x, y, z) - 0.011, MAT.CHROME);
  }
  if (fine) {
    for (const { f } of [FRONT_WINDOW, REAR_WINDOW]) ribbon(P, outline(f), -0.002, 0.013, MAT.RUBBER);
    for (const { f } of [FRONT_DOOR, REAR_DOOR]) ribbon(P, outline(f), -0.0045, 0.0045, MAT.GAP);
    for (const z of [-1.92, -3.05, -4.25, -5.45]) { const s = stationOf(z); ribbon(P, Array.from({ length: 13 }, (_, k): readonly [number, number] => [z, hullAt(s, k / 12)[1]]), -0.003, 0.003, MAT.GAP); }
  }
  // bílý pruh a nad ním červená linka: dělí se po vodorovných hranách odspodu, úzký pás by se mezi vrcholy sítě ztratil
  const edge = (k: number): Field3 => (_x, y, z) => y - stripe(z) - stripeWidth(z) * k;
  const [under, above] = S.cut(rest, edge(0)), [white, over] = S.cut(above, edge(1)), [red, top] = S.cut(over, edge(1.36));
  P.patch(S, white, MAT.LAK_WHITE); P.patch(S, red, MAT.LAK_RED); P.patch(S, under, MAT.PAINT); P.patch(S, top, MAT.PAINT);
}

function seat(P: Parts, x: number, z: number, fine: boolean, worn: boolean): void {
  const seg = fine ? 1 : 0, { y } = HELI_SEAT, w = 0.45;
  P.box([w - 0.04, y - 0.13 - HELI_FLOOR, 0.42], [x, (y - 0.13 + HELI_FLOOR) / 2, z], MAT.TRIM_DARK, { seg: 0 });
  P.box([w, 0.13, 0.48], [x, y - 0.075, z + 0.02], MAT.LINER, { r: 0.05, seg });
  P.box([w, 0.62, 0.1], [x, y + 0.29, z - 0.27], MAT.LINER, { r: 0.045, seg, rot: [-0.1, 0, 0] });
  P.box([0.24, 0.15, 0.08], [x, y + 0.69, z - 0.31], MAT.LINER, { r: 0.036, seg: fine ? 1 : 0, rot: [-0.06, 0, 0] });
  if (!fine) return;
  for (const s of [-1, 1]) { P.box([0.05, 0.56, 0.115], [x + s * 0.2, y + 0.28, z - 0.262], MAT.LEATHER, { seg: 0, rot: [-0.1, 0, 0] }); P.box([0.05, 0.135, 0.47], [x + s * 0.2, y - 0.073, z + 0.02], MAT.LEATHER, { seg: 0 }); }
  // pás: na prázdném sedadle leží na opěradle a sedáku, na obsazeném vede přes boky; přezka po straně
  const out = Math.sign(x);
  if (!worn) {
    P.tube([[x + out * 0.17, y + 0.6, z - 0.245], [x + out * 0.05, y + 0.36, z - 0.205], [x - out * 0.13, y + 0.02, z - 0.16]], 0.016, MAT.TRIM_DARK, { sides: 4, steps: 8 });
    P.tube([[x + 0.2, y + 0.01, z - 0.12], [x + 0.08, y + 0.005, z - 0.02], [x - 0.08, y + 0.005, z - 0.02], [x - 0.2, y + 0.01, z - 0.12]], 0.016, MAT.TRIM_DARK, { sides: 4, steps: 8 });
  } else P.tube([[x + 0.2, y - 0.01, z - 0.1], [x + 0.18, y + 0.13, z + 0.02], [x, y + 0.16, z + 0.115], [x - 0.18, y + 0.13, z + 0.02], [x - 0.2, y - 0.01, z - 0.1]], 0.016, MAT.TRIM_DARK, { sides: 4, steps: 14 });
  P.box([0.045, 0.03, 0.06], [x - out * 0.2, y + 0.025, z - 0.12], MAT.SIGNAL_RED, { seg: 0 });
}

function panel(P: Parts, w: number, h: number, at: V3, tilt: number, mat: MatId): void { P.add(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).rotateX(tilt).translate(...at), mat); }

function cabin(P: Parts, fine: boolean): void {
  const seg = fine ? 2 : 0, { x, z } = HELI_SEAT;
  P.inner = true;
  P.box([0.98, 0.03, 1.68], [0, HELI_FLOOR - 0.015, 0.44], MAT.FLOOR, { seg: 0 }); P.box([0.84, 0.03, 0.36], [0, HELI_FLOOR - 0.015, -0.58], MAT.FLOOR, { seg: 0 });
  P.box([0.72, 0.03, 0.4], [0, HELI_FLOOR + 0.02, 1.45], MAT.FLOOR, { seg: 0, rot: [-0.13, 0, 0] });
  P.box([1.16, 1.02, 0.04], [0, 1.28, -0.78], MAT.TRIM_SOFT, { r: 0.015, seg: Math.min(seg, 1) }); // přepážka před motorem
  for (const s of [-1, 1]) { seat(P, s * x, z, fine, s < 0); seat(P, s * x, -0.28, fine, false); }
  // pouzdra světlometů: zevnitř kabiny není skrz příď vidět jejich rub
  if (fine) for (const s of [-1, 1]) P.add(new THREE.CylinderGeometry(0.068, 0.05, 0.1, 14).rotateX(Math.PI / 2).translate(s * HELI_LAMPS.landing[0], HELI_LAMPS.landing[1] + 0.004, HELI_LAMPS.landing[2] - 0.075), MAT.TRIM_DARK);
  // středový pult a přístrojová deska se stříškou
  P.box([0.2, 0.46, 0.2], [0, 0.85, 1.52], MAT.TRIM_DARK, { r: 0.03, seg, rot: [0.18, 0, 0] });
  P.box([0.78, 0.25, 0.12], [0, 1.185, 1.56], MAT.TRIM_DARK, { r: 0.05, seg, rot: [0.16, 0, 0] });
  P.box([0.82, 0.03, 0.14], [0, 1.325, 1.56], MAT.DASH, { r: 0.016, seg: Math.min(seg, 1), rot: [0.1, 0, 0] });
  if (fine) {
    panel(P, 0.42, 0.14, [-0.155, 1.195, 1.488], 0.16, MAT.GAUGE); panel(P, 0.25, 0.145, [0.215, 1.195, 1.488], 0.16, MAT.SCREEN);
    // řada vypínačů na středovém pultu
    for (let i = 0; i < 6; i++) P.box([0.016, 0.02, 0.02], [-0.08 + i * 0.032, 1.0, 1.372], i % 3 ? MAT.CHROME : MAT.SIGNAL_RED, { seg: 0 });
    for (let i = 0; i < 3; i++) P.box([0.17, 0.045, 0.014], [0, 0.93 - i * 0.06, 1.362 + 0.012 * i], MAT.GLOSS, { seg: 0 });
    P.tube([[0, 2.0, 0.63], [0, 1.96, 0.7]], 0.012, MAT.TRIM_DARK, { sides: 5 });
  }
  // cyklická páka vyrůstá z podlahy, kolektiv leží vedle sedadla a má otočnou rukojeť
  const sides = fine ? 8 : 4, [cx, cy, cz] = CYCLIC, [lx, ly, lz] = COLLECTIVE;
  P.tube([[cx, HELI_FLOOR, cz + 0.06], [cx, 0.8, cz + 0.13], [cx, 1.02, cz + 0.1], [cx, cy - 0.06, cz + 0.02]], 0.014, MAT.CHROME, { sides, steps: fine ? 8 : 3 });
  P.tube([[cx, cy - 0.075, cz + 0.025], [cx, cy, cz], [cx, cy + 0.06, cz - 0.01]], 0.021, MAT.PLASTIC, { sides, steps: fine ? 4 : 2 });
  P.tube([[lx, 0.8, lz - 0.5], [lx, 0.88, lz - 0.32], [lx, ly - 0.025, lz - 0.06]], 0.015, MAT.CHROME, { sides, steps: fine ? 4 : 2 });
  P.tube([[lx, ly - 0.03, lz - 0.08], [lx, ly, lz], [lx, ly + 0.02, lz + 0.05]], 0.022, MAT.PLASTIC, { sides, steps: fine ? 3 : 2 });
  if (fine) {
    P.add(new THREE.CylinderGeometry(0.05, 0.075, 0.09, 14).translate(cx, HELI_FLOOR + 0.045, cz + 0.07), MAT.RUBBER);
    P.box([0.012, 0.012, 0.012], [cx, cy + 0.062, cz - 0.026], MAT.SIGNAL_RED, { r: 0.004, seg: 1 });
    P.box([0.06, 0.035, 0.05], [lx, ly + 0.03, lz + 0.07], MAT.PLASTIC, { r: 0.012, seg: 2 });
  }
  for (const s of fine ? [-1, 1] : []) for (const o of [-1, 1]) {
    const px = s * x + o * 0.085;
    P.tube([[px, HELI_FLOOR + 0.04, PEDALS.z - 0.02], [px, PEDALS.y, PEDALS.z + 0.03]], 0.01, MAT.CHROME, { sides: 6, steps: 2 });
    P.box([0.09, 0.075, 0.014], [px, PEDALS.y + 0.02, PEDALS.z + 0.025], MAT.RUBBER, { seg: 0, rot: [0.45, 0, 0] });
  }
  P.inner = false;
}

function outside(P: Parts, fine: boolean): void {
  const sides = fine ? 8 : 5, seg = fine ? 1 : 0;
  // lyžiny se zvednutou špičkou, vzpěry jsou jedna trubka napříč pod břichem
  P.tube([[0.98, 0.042, -1.38], [0.98, 0.04, 0], [0.98, 0.04, 1.35], [0.98, 0.075, 1.7], [0.98, 0.22, 1.98]], 0.036, MAT.LAK_DARK, { both: true, sides, steps: fine ? 16 : 8 });
  if (fine) for (const [y, z] of [[0.042, -1.38], [0.22, 1.98]]) P.add(new THREE.SphereGeometry(0.0358, 8, 6).translate(0.98, y, z), MAT.LAK_DARK, {}, true); // zátky trubek
  for (const z of [-0.72, 1.02]) {
    const belly = hullSide(z, 0)[1] + 0.012;
    P.tube([[0.98, 0.07, z], [0.86, 0.29, z], [0.68, belly - 0.05, z], [0.42, belly, z], [0, belly, z]], 0.034, MAT.PAINT, { both: true, sides, steps: fine ? 12 : 6 });
    if (fine) P.box([0.085, 0.07, 0.11], [0.98, 0.06, z], MAT.STEEL, { r: 0.02, seg, both: true });
  }
  if (fine) {
    P.box([0.2, 0.018, 0.1], [0.86, 0.33, 1.02], MAT.LAK_DARK, { seg: 0, both: true }); // stupačka
    for (const z of [-1.1, 0.2, 1.3]) P.box([0.05, 0.012, 0.22], [0.98, 0.009, z], MAT.STEEL, { seg: 0, both: true }); // vyměnitelné patky
  }
  // výfuk šikmo dolů za motorem
  P.tube([[-0.24, 0.8, -1.12], [-0.25, 0.66, -1.32], [-0.26, 0.6, -1.62]], 0.052, MAT.STEEL, { sides: fine ? 14 : 6, steps: fine ? 12 : 3 });
  if (fine) P.add(new THREE.CircleGeometry(0.046, 14).rotateY(Math.PI).rotateX(-0.2).translate(-0.26, 0.6, -1.622), MAT.GAP);
  // kýlovka nad i pod nosníkem, vodorovné plošky, ostruha chrání vyrovnávací rotor
  const n = fine ? 8 : 4;
  const fin = (ys: readonly number[], lead: (y: number) => number, chord: (y: number) => number) => airfoil(P, ys.map((y) => ({ at: [0, y, lead(y)], chord: chord(y) })), 0.11, n, (i) => (i > 1 ? MAT.LAK_WHITE : MAT.PAINT), true, false);
  fin([1.66, 2.05, 2.3, 2.52, 2.57], (y) => -5.98 - (y - 1.66) * 0.42 - (y > 2.55 ? 0.05 : 0), (y) => 0.46 - (y - 1.66) * 0.14 - (y > 2.55 ? 0.09 : 0));
  // spodní část jde dolů, pořadí řezů obrací plochu, proto se staví od konce
  airfoil(P, [1.02, 1.07, 1.35, 1.64].map((y, i) => ({ at: [0, y, -5.98 - (1.66 - y) * 0.3 - (i ? 0 : 0.05)] as V3, chord: 0.46 - (1.66 - y) * 0.16 - (i ? 0 : 0.09) })), 0.11, n, () => MAT.PAINT, true, false);
  airfoil(P, [0.05, 0.5, 0.78, 0.82].map((x, i) => ({ at: [x, 1.63, -4.72 - x * 0.08 - (i > 2 ? 0.04 : 0)] as V3, chord: 0.36 - x * 0.07 - (i > 2 ? 0.07 : 0) })), 0.12, n, (i) => (i > 0 ? MAT.LAK_WHITE : MAT.PAINT), false, true);
  P.tube([[0, 1.06, -6.2], [0, 0.94, -6.33], [0, 0.84, -6.55], [0, 0.83, -6.72]], 0.017, MAT.STEEL, { sides: fine ? 8 : 4, steps: fine ? 12 : 4 });
  // převodovka vyrovnávacího rotoru a jeho hřídel
  P.add(new THREE.SphereGeometry(0.085, fine ? 14 : 8, fine ? 8 : 6).scale(1, 1, 1.35).translate(0.06, 1.645, TAIL_ROTOR.at[2]), MAT.LAK_GREY);
  P.tube([[0.08, ...TAIL_ROTOR.at.slice(1)] as unknown as V3, [TAIL_ROTOR.at[0] + 0.05, ...TAIL_ROTOR.at.slice(1)] as unknown as V3], 0.024, MAT.STEEL, { sides: fine ? 12 : 5, steps: 1 });
  if (fine) { P.add(new THREE.CylinderGeometry(0.052, 0.052, 0.022, 16).rotateZ(Math.PI / 2).translate(TAIL_ROTOR.at[0] - 0.07, TAIL_ROTOR.at[1], TAIL_ROTOR.at[2]), MAT.STEEL); P.box([0.05, 0.15, 0.05], [TAIL_ROTOR.at[0], TAIL_ROTOR.at[1], TAIL_ROTOR.at[2]], MAT.STEEL, { r: 0.015, seg }); }
  // světla: levé červené, pravé zelené, vzadu bílé, na nosníku rudý maják
  const [sx, sy, sz] = HELI_LAMPS.side, dome = (r: number) => new THREE.SphereGeometry(r, fine ? 10 : 6, fine ? 7 : 4);
  for (const s of [1, -1]) { const p = hullSide(sz, sy); P.add(dome(0.034).scale(0.8, 0.8, 1.5).translate(s * Math.max(sx - 0.02, p[0]), sy, sz), s > 0 ? MAT.SIGNAL_RED : MAT.SIGNAL_GREEN); }
  P.add(dome(0.024).translate(...HELI_LAMPS.tail), MAT.LAK_WHITE);
  P.add(new THREE.CylinderGeometry(0.03, 0.036, 0.05, fine ? 14 : 6).translate(0, 1.8, HELI_LAMPS.beacon[2]), MAT.LAK_DARK); P.add(dome(0.034).scale(1, 1.3, 1).translate(0, 1.835, HELI_LAMPS.beacon[2]), MAT.REFLECTOR);
  if (!fine) return;
  // lamely chlazení motoru: šikmé pásky, horní hrana vystupuje z otvoru
  for (let i = 0; i < 5; i++) {
    const pos: number[] = [], idx: number[] = [], n = 5, y0 = 1.315 + i * 0.066, z1 = -1.12 - i * 0.011;
    for (let k = 0; k <= n; k++) for (const [up, off] of [[0, 0.012], [0.042, -0.012]]) { const z = z1 - (1.5 + z1) * k / n, y = y0 + up + (z1 - z) * 0.2, p = hullSide(z, y); pos.push(p[0] + off, p[1], p[2]); }
    for (let k = 0; k < n; k++) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); P.add(g, MAT.PAINT, {}, true);
  }
  // zátka nádrže, kliky a panty dveří, větrací kryt, antény, Pitotova trubice
  for (const s of [1, -1]) {
    const y = 1.78, z = -1.12, p = hullSide(z, y), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), hullNormal(z, y)), m = new THREE.Matrix4().compose(new THREE.Vector3(...p), q, new THREE.Vector3(1, 1, 1)).premultiply(new THREE.Matrix4().makeScale(1, 1, 1));
    if (s > 0) { P.add(new THREE.CylinderGeometry(0.048, 0.052, 0.018, 16).applyMatrix4(m), MAT.CHROME); P.add(new THREE.CylinderGeometry(0.036, 0.036, 0.026, 14).applyMatrix4(m), MAT.LAK_RED); P.add(new THREE.BoxGeometry(0.056, 0.012, 0.012).translate(0, 0.018, 0).applyMatrix4(m), MAT.CHROME); }
  }
  for (const z of [0.1, -0.2]) { const p = hullSide(z, 0.885); P.box([0.05, 0.024, 0.12], [p[0] + 0.002, 0.885, z], MAT.CHROME, { r: 0.009, seg, both: true }); P.box([0.03, 0.055, 0.16], [p[0] - 0.007, 0.885, z], MAT.GLOSS, { r: 0.008, seg, both: true }); }
  for (const [z, y] of [[1.19, 0.78], [1.21, 0.98], [-0.9, 0.95], [-0.9, 1.45]]) { const p = hullSide(z, y); P.box([0.018, 0.06, 0.03], [p[0] + 0.004, y, z], MAT.LAK_DARK, { seg: 0, both: true }); }
  for (const z of [-2.15, -3.75]) { const y = hullSide(z, 9)[1]; P.tube([[0, y - 0.02, z], [0, y + 0.09, z - 0.045], [0, y + 0.42, z - 0.2]], 0.009, MAT.LAK_WHITE, { sides: 5, steps: 5 }); P.box([0.03, 0.025, 0.11], [0, y + 0.008, z], MAT.LAK_WHITE, { r: 0.01, seg }); }
  P.tube([[0.2, 0.7, 2.12], [0.2, 0.63, 2.2], [0.2, 0.62, 2.42]], 0.008, MAT.CHROME, { sides: 6, steps: 8 });
  P.box([0.17, 0.03, 0.02], [0, ridgeTop(0.42), 0.42], MAT.GAP, { r: 0.01, seg: 1, rot: [0.7, 0, 0] }); // sání chlazení převodovky
}
const ridgeTop = (z: number) => hullSide(z, 9)[1];

/** hlava rotoru kolem počátku: stožár, deska cykliky, táhla, závěs a objímky listů podél ±x */
function rotorHead(fine: boolean): Parts {
  const P = new Parts(), sides = fine ? 12 : 6, base = ridgeTop(0) - MAIN_ROTOR.at[1] - 0.04, cyl = (r0: number, r1: number, h: number, y: number, mat: MatId) => P.add(new THREE.CylinderGeometry(r1, r0, h, sides).translate(0, y, 0), mat);
  cyl(0.085, 0.05, 0.14, base + 0.08, MAT.PLASTIC); cyl(0.036, 0.036, -base, base / 2, MAT.STEEL);
  cyl(0.13, 0.13, 0.024, base + 0.19, MAT.STEEL); if (fine) { cyl(0.145, 0.145, 0.02, base + 0.165, MAT.LAK_DARK); cyl(0.06, 0.06, 0.07, base + 0.18, MAT.CHROME); }
  P.box([0.2, 0.1, 0.12], [0, 0, 0], MAT.STEEL, { r: 0.03, seg: fine ? 2 : 0 });
  if (fine) { P.add(new THREE.CylinderGeometry(0.026, 0.026, 0.2, 14).rotateX(Math.PI / 2), MAT.CHROME); P.box([0.07, 0.035, 0.07], [0, 0.06, 0], MAT.LAK_DARK, { r: 0.012, seg: 1 }); }
  for (const s of [1, -1]) {
    // objímka s ložiskem, páka nastavení a táhlo k desce cykliky
    P.add(new THREE.CylinderGeometry(0.036, 0.05, 0.26, sides).rotateZ(-s * Math.PI / 2).translate(s * 0.21, 0, 0), MAT.STEEL);
    P.box([0.16, 0.026, 0.17], [s * 0.38, 0, 0], MAT.LAK_GREY, { r: 0.012, seg: fine ? 1 : 0 });
    if (!fine) continue;
    for (const o of [-0.045, 0.045]) P.add(new THREE.CylinderGeometry(0.013, 0.013, 0.045, 8).translate(s * 0.4, 0, o), MAT.CHROME);
    P.box([0.05, 0.026, 0.15], [s * 0.2, 0, s * 0.1], MAT.LAK_DARK, { r: 0.01, seg: 1 });
    P.tube([[s * 0.2, -0.01, s * 0.165], [s * 0.125, base + 0.2, s * 0.05]], 0.0085, MAT.CHROME, { sides: 7, steps: 1 });
    for (const t of [0.12, 0.88]) P.add(new THREE.SphereGeometry(0.014, 6, 4).translate(s * (0.2 - 0.075 * t), -0.01 + (base + 0.21) * t, s * (0.165 - 0.115 * t)), MAT.STEEL);
  }
  return P;
}

/** průhyb stojícího listu na konci (m) */
export const BLADE_DROOP = 0.34;
/** listy obou stojících rotorů v souřadnicích vrtulníku: zkroucený profil, hlavní se prohýbají vlastní vahou */
function blades(fine: boolean): Parts {
  const P = new Parts(), n = fine ? 6 : 3, spans = fine ? 10 : 4;
  const blade = (r0: number, r1: number, chord: number, thick: number, pitch: (t: number) => number, droop: number, place: (r: number, up: number, along: number) => V3, mat: (t: number) => MatId, flip: boolean) => {
    const ts = Array.from({ length: n + 1 }, (_, i) => (1 - Math.cos(i / n * Math.PI)) / 2), h = (t: number) => thick * (1.4845 * Math.sqrt(t) - 0.63 * t - 1.758 * t * t + 1.4215 * t ** 3 - 0.518 * t ** 4) * chord;
    const loop = [...ts.map((t) => [(0.25 - t) * chord, h(t)] as const), ...ts.slice(1, -1).reverse().map((t) => [(0.25 - t) * chord, -h(t)] as const)], m = loop.length;
    const row = (t: number, k = 1): V3[] => { const r = r0 + (r1 - r0) * t, a = pitch(t), dy = -droop * t * t; return loop.map(([c, q]) => place(r, dy + (c * Math.sin(a) + q * Math.cos(a)) * k, (c * Math.cos(a) - q * Math.sin(a)) * k)); };
    const rows = [...Array.from({ length: spans + 1 }, (_, i) => row(i / spans)), row(1, 0.02)];
    for (let i = 1; i < rows.length; i++) {
      const idx: number[] = []; for (let k = 0; k < m; k++) { const a = k, b = (k + 1) % m, c = b + m, d = a + m; if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...rows[i - 1], ...rows[i]].flat(), 3)); g.setIndex(idx); g.computeVertexNormals(); P.add(g, mat((i - 0.5) / spans));
    }
  };
  const [mx, my, mz] = MAIN_ROTOR.at, [tx, ty, tz] = TAIL_ROTOR.at;
  // odstavený rotor stojí listy podél trupu
  for (const s of [1, -1]) blade(0.36, MAIN_ROTOR.r, 0.25, 0.12, (t) => 0.12 - 0.14 * t, BLADE_DROOP, (r, up, c) => [mx + s * c, my + up, mz + s * r], (t) => (t > 0.94 ? MAT.POLE : MAT.LAK_GREY), true);
  for (const s of [1, -1]) blade(0.09, TAIL_ROTOR.r, 0.115, 0.12, (t) => 0.2 - 0.1 * t, 0, (r, up, c) => [tx + up, ty + s * r * 0.94 + s * c * 0.34, tz + s * r * 0.34 - s * c * 0.94], (t) => (Math.floor(t * 7) % 2 ? MAT.LAK_WHITE : MAT.LAK_DARK), false);
  return P;
}

export interface HelicopterShell { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; head: THREE.BufferGeometry; blades: THREE.BufferGeometry }
export function helicopterShell(fine: boolean): HelicopterShell {
  const P = new Parts();
  hull(P, fine); mark(P, fine); outside(P, fine); cabin(P, fine);
  return { body: P.solid.build(), glass: P.glass.build(), head: rotorHead(fine).solid.build(), blades: blades(fine).solid.build() };
}
