// Stažené vlasy Ultra (čistá logika nad vrcholy): plný drdol místo otevřené skořápky z dat, vlasová hranice o kus níž na čele
// a vzdálenost od ní, podle které shader okraj zjemní.
import * as THREE from 'three';
import { atOnce } from './ultraPace';
import { Nearest } from './ultraNearest';
import type { Points } from './ultraScalp';

type Hair = { geometry: THREE.BufferGeometry; index: ArrayLike<number> };

/** tři celá čísla v rozsahu ±65 536 v jednom klíči mapy */
const packed = (a: number, b: number, c: number): number => ((a + 65536) * 131072 + b + 65536) * 131072 + c + 65536;
/** souřadnice všech vrcholů za sebou, čtení přes atribut je u velkých smyček několikrát pomalejší */
function coords(p: Points): Float64Array {
  const out = new Float64Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { out[i * 3] = p.getX(i); out[i * 3 + 1] = p.getY(i); out[i * 3 + 2] = p.getZ(i); }
  return out;
}

/** souvislé kusy sítě (seznamy vrcholů); vrcholy ve stejném místě patří k sobě */
export function hairPieces(p: Points, index: ArrayLike<number>): number[][] {
  const root = Array.from({ length: p.count }, (_, i) => i), of = new Map<number, number>();
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < p.count; i++) {
    const k = packed(Math.round(p.getX(i) * 6e3), Math.round(p.getY(i) * 6e3), Math.round(p.getZ(i) * 6e3)), same = of.get(k);
    if (same === undefined) of.set(k, i); else root[find(i)] = find(same);
  }
  for (let i = 0; i < index.length; i += 3) { root[find(index[i])] = find(index[i + 1]); root[find(index[i + 1])] = find(index[i + 2]); }
  const pieces = new Map<number, number[]>();
  for (let i = 0; i < p.count; i++) { const r = find(i), l = pieces.get(r); if (l) l.push(i); else pieces.set(r, [i]); }
  return [...pieces.values()];
}

/** drdol v násobcích poloviční rozteče očí: střed proti očím, poloměr, poloviční tloušťka, sklon osy nahoru (rad), závity a hloubka rýh mezi nimi */
const BUN = { y: 1.92, z: -5.76, r: 1.36, half: 1.02, tilt: 0.42, turns: 1.6, groove: 0.11 } as const;
/** bod povrchu drdolu: `a` kolem osy, `t` od vršku (0) k týlu hlavy (1); splývavý pramen se stáčí od středu ven */
function bunPoint(a: number, t: number, out: THREE.Vector3): THREE.Vector3 {
  const polar = Math.PI * t, coil = a / (Math.PI * 2) + BUN.turns * t, s = Math.sin(polar);
  // na pólech rýhy mizí, jinak by se tam hrany sbíhaly do hrotu
  const k = 1 - BUN.groove * (0.5 + 0.5 * Math.cos(coil * Math.PI * 4)) * THREE.MathUtils.smoothstep(s, 0.05, 0.5), w = BUN.r * k * s ** 0.85, d = BUN.half * k * Math.cos(polar);
  const x = Math.cos(a) * w, v = Math.sin(a) * w, c = Math.cos(BUN.tilt), n = Math.sin(BUN.tilt);
  return out.set(x, v * c + d * n, v * n - d * c);
}

/**
 * Drdol je v datech skořápka otevřená k hlavě a visí za ní na tenké stopce: zepředu do ní bylo vidět. Její vrcholy se
 * přeskládají do uzavřeného stočeného drdolu přisazeného k temeni; stopka zůstane uvnitř. Vrátí nový index, bez drdolu původní.
 */
export function fullBun({ geometry: g, index }: Hair, eye: readonly number[]): ArrayLike<number> {
  const u = eye[0], p = g.getAttribute('position'), normal = g.getAttribute('normal'), uv = g.getAttribute('uv');
  // drdol je největší kus, který leží celý za hlavou
  const piece = hairPieces(p, index).filter((l) => l.every((i) => p.getZ(i) < eye[2] - 4.3 * u)).sort((a, b) => b.length - a.length)[0];
  if (!piece || piece.length < 60) return index;
  const across = Math.floor(Math.sqrt(piece.length * 1.25)), down = Math.floor(piece.length / across) - 1, w = across - 1;
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), own = new Set(piece), out: number[] = [];
  for (let i = 0; i < index.length; i += 3) if (!own.has(index[i])) out.push(index[i], index[i + 1], index[i + 2]);
  for (let r = 0; r <= down; r++) for (let c = 0; c <= w; c++) {
    const i = piece[r * across + c], t = r / down, turn = ((c % w) / w) * Math.PI * 2;
    bunPoint(turn, t, v);
    p.setXYZ(i, v.x * u, eye[1] + (BUN.y + v.y) * u, eye[2] + (BUN.z + v.z) * u);
    const inner = Math.min(1 - 0.02, Math.max(0.02, t));
    bunPoint(turn + 0.02, inner, a).sub(bunPoint(turn - 0.02, inner, b));
    bunPoint(turn, inner + 0.01, v).sub(bunPoint(turn, inner - 0.01, b));
    a.cross(v).normalize(); normal.setXYZ(i, a.x, a.y, a.z);
    // napříč pramenem běží textura tam a zpátky, takže navazuje i přes šev a mezi závity
    const coil = (turn / Math.PI) + 2 * BUN.turns * t, zig = Math.abs((coil % 2) - 1);
    uv.setXY(i, 0.482 + 0.026 * zig, 0.67 + 0.18 * t);
    if (r < down && c < w) { const e = piece[r * across + c + 1], f = piece[(r + 1) * across + c], h = piece[(r + 1) * across + c + 1]; if (r) out.push(i, e, f); if (r < down - 1) out.push(e, h, f); }
  }
  for (let k = (down + 1) * across; k < piece.length; k++) p.setXYZ(piece[k], 0, eye[1] + BUN.y * u, eye[2] + BUN.z * u);
  return out;
}

/** jak daleko od vlasové hranice je účes plný (m); v atributu `aEdge` hodnota 200 */
export const EDGE_REACH = 0.03;
export interface PulledCap {
  /** vlasová hranice hlavního kusu nad čelem, na spáncích a nad ušima, body po 2 mm */ rim: number[];
  /** vzdálenost každého vrcholu od ní (m) */ far: Float32Array;
  /** vzdálenost od konce vlasů pro řídnutí (m): od hranice u obličeje i na zátylku, u culíku od jeho špičky */ soft: Float32Array;
  /** 1 = hlavní kus, 0,7 = vlásky na týlu, 0,2 = drdol, 0 = culík, −1 = prameny přes temeno, které se nekreslí */ kind: Float32Array;
}
/** čtverec vzdálenosti bodu od nejbližšího bodu čáry, nejvýš 1 */
function nearest(line: Float64Array, x: number, y: number, z: number): number {
  let d = 1;
  for (let k = 0; k < line.length; k += 3) { const a = line[k] - x, b = line[k + 1] - y, c = line[k + 2] - z, e = a * a + b * b + c * c; if (e < d) d = e; }
  return d;
}
/** kusy účesu: hlavní, a druh každého vrcholu (`PulledCap.kind`) s výškou konce kusu, od které řídne culík */
function sortPieces(at: Float64Array, pieces: readonly number[][], eye: readonly number[]): { main: number[]; kind: Float32Array; tail: { list: number[]; end: number }[] } {
  const u = eye[0], kind = new Float32Array(at.length / 3), tail: { list: number[]; end: number }[] = [];
  const size = pieces.map((l) => { let front = -Infinity, end = Infinity, top = -Infinity; for (const i of l) { front = Math.max(front, at[i * 3 + 2]); end = Math.min(end, at[i * 3 + 1]); top = Math.max(top, at[i * 3 + 1]); } return { front, end, top }; });
  let main: number[] = [];
  pieces.forEach((l, k) => { if (size[k].front > eye[2] - u && l.length > main.length) main = l; });
  pieces.forEach((l, k) => {
    const reach = (size[k].front - eye[2]) / u, { end } = size[k], tall = size[k].top - end;
    // prameny z dat přes temeno jsou jen tenké pásky těsně nad účesem: na vlasech z nich zbyly tmavé tečky a škrábance
    const front = l === main ? 1 : reach > -2.5 ? -1 : reach > -3.4 ? 0.7 : l.length >= 60 && tall < 3.2 * u ? 0.2 : 0;
    for (const i of l) kind[i] = front;
    if (front === 0 && tall > 4 * u) tail.push({ list: l, end });
  });
  return { main, kind, tail };
}
/** hlavní kus stažených vlasů a jeho okraj u obličeje */
export const pulledCap = (hair: Hair, eye: readonly number[]): PulledCap => atOnce(capSteps(hair, eye));

// Při úpravě čela se vrcholy ještě posouvají. Sdílíme až výsledek pro hotový účes.
type CapData = Omit<PulledCap, 'rim'>;
let capBytes = 0;
let caps = new WeakMap<THREE.BufferGeometry, { eye: readonly number[]; index: Hair['index']; cap: CapData }>();
export function* pulledCapSteps(hair: Hair, eye: readonly number[]): Generator<void, CapData> {
  const cached = caps.get(hair.geometry);
  if (cached?.eye === eye && cached.index === hair.index) return cached.cap;
  const { far, kind, soft } = yield* capSteps(hair, eye);
  const ready = caps.get(hair.geometry);
  if (ready?.eye === eye && ready.index === hair.index) return ready.cap;
  const cap = { far, kind, soft };
  // Počítáme i mezitím uvolněné účesy. Zbytek do 1 MB necháme na režii mapy.
  const bytes = far.byteLength + kind.byteLength + soft.byteLength;
  if (bytes > 750_000) return cap;
  if (capBytes + bytes > 750_000) { caps = new WeakMap(); capBytes = 0; }
  capBytes += bytes;
  caps.set(hair.geometry, { eye, index: hair.index, cap });
  return cap;
}

function* capSteps({ geometry, index }: Hair, eye: readonly number[]): Generator<void, PulledCap> {
  const p = geometry.getAttribute('position'), at = coords(p), n = p.count, u = eye[0], { main, kind, tail } = sortPieces(at, hairPieces(p, index), eye), on = new Uint8Array(n);
  yield;
  for (const i of main) on[i] = 1;
  // vrcholy ve stejném místě mají jedno číslo, hrana je dvojice čísel
  const places = new Map<number, number>(), place = new Int32Array(n), uses = new Map<number, [number, number, number]>();
  for (let i = 0; i < n; i++) { const k = packed(Math.round(at[i * 3] * 1e4), Math.round(at[i * 3 + 1] * 1e4), Math.round(at[i * 3 + 2] * 1e4)); let id = places.get(k); if (id === undefined) places.set(k, id = places.size); place[i] = id; }
  for (let i = 0; i < index.length; i++) {
    if (i % 2048 === 0) yield;
    const a = index[i], b = index[i - (i % 3) + ((i + 1) % 3)];
    if (!on[a]) continue;
    const k = Math.min(place[a], place[b]) * n + Math.max(place[a], place[b]), e = uses.get(k);
    if (e) e[2]++; else uses.set(k, [a, b, 1]);
  }
  const rim: number[] = [], nape: number[] = [], face = (i: number) => at[i * 3 + 2] > eye[2] - 0.08 && at[i * 3 + 1] > eye[1] - 0.03, low = (i: number) => at[i * 3 + 2] < eye[2] - 2.6 * u && at[i * 3 + 1] < eye[1] - 0.6 * u;
  let edges = 0;
  for (const [a, b, count] of uses.values()) {
    if (++edges % 1024 === 0) yield;
    const line = count > 1 ? null : face(a) && face(b) ? rim : low(a) && low(b) ? nape : null;
    if (!line) continue;
    const steps = Math.max(1, Math.ceil(Math.hypot(at[a * 3] - at[b * 3], at[a * 3 + 1] - at[b * 3 + 1], at[a * 3 + 2] - at[b * 3 + 2]) / 0.002));
    for (let s = 0; s <= steps; s++) for (const c of [0, 1, 2]) line.push(at[a * 3 + c] + (at[b * 3 + c] - at[a * 3 + c]) * (s / steps));
  }
  const far = new Float32Array(n).fill(1), soft = new Float32Array(n).fill(1), front = Float64Array.from(rim), back = Float64Array.from(nape);
  for (let i = 0; i < n; i++) {
    if (i % 128 === 0) yield;
    if (kind[i] <= 0.5) continue;
    const x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2];
    far[i] = Math.sqrt(nearest(front, x, y, z)); soft[i] = Math.min(far[i], Math.sqrt(nearest(back, x, y, z)));
  }
  for (const { list, end } of tail) for (const i of list) soft[i] = (at[i * 3 + 1] - end) / 7;
  return { rim, far, soft, kind };
}

/** o kolik níž sahá síť vlasů uprostřed čela, v polovičních roztečích očí (dospělí 1,7 cm): data mají čelo příliš vysoké a asi 5 mm okraje ubere řídnutí po vláscích */
const LOWER = 0.56;
/** posune vlasovou hranici po kůži dolů k obličeji; dál než 4,5 cm od okraje se účes nehne */
export function* lowerHairlineSteps(hair: Hair, skin: THREE.BufferGeometry, eye: readonly number[]): Generator<void> {
  const p = hair.geometry.getAttribute('position'), { far, kind } = yield* capSteps(hair, eye), u = eye[0], q = skin.getAttribute('position'), n = skin.getAttribute('normal'), head: number[] = [];
  for (let i = 0; i < q.count; i++) if (q.getY(i) > eye[1] - 0.05 && Math.abs(q.getX(i)) < 0.11) head.push(i);
  const near = new Nearest(q, head), v = new THREE.Vector3(), up = new THREE.Vector3(), dir = new THREE.Vector3();
  const above = () => { near.find(v.x, v.y, v.z, 3); up.set(0, 0, 0); let h = 0, sum = 0; for (let k = 0; k < near.count; k++) { const s = near.index[k], w = 1 / (near.square[k] + 1e-6), nx = n.getX(s), ny = n.getY(s), nz = n.getZ(s); up.x += nx * w; up.y += ny * w; up.z += nz * w; h += w * ((v.x - q.getX(s)) * nx + (v.y - q.getY(s)) * ny + (v.z - q.getZ(s)) * nz); sum += w; } up.normalize(); return h / sum; };
  for (let i = 0; i < p.count; i++) {
    if (i % 256 === 0) yield;
    if (kind[i] < 0.5 || far[i] > 0.045) continue;
    v.fromBufferAttribute(p as THREE.BufferAttribute, i);
    const by = LOWER * u * (1 - THREE.MathUtils.smoothstep(far[i], 0.004, 0.045)) * THREE.MathUtils.lerp(0.12, 1, THREE.MathUtils.smoothstep((v.z - eye[2]) / u, -2.9, -0.7)), clear = Math.max(0.001, above());
    dir.set(0, -1, 0.9); dir.addScaledVector(up, -dir.dot(up)).normalize();
    v.addScaledVector(dir, by); v.addScaledVector(up, clear - above());
    p.setXYZ(i, v.x, v.y, v.z);
  }
}

/** vlasy na zátylku se ohýbají s kůží krku pod nimi: jinak při záklonu hlavy odstávaly jako okraj přilby */
export function bendNape({ geometry, index }: Hair, skin: THREE.BufferGeometry, eye: readonly number[]): void {
  const p = geometry.getAttribute('position'), q = skin.getAttribute('position'), { kind } = sortPieces(coords(p), hairPieces(p, index), eye), list: number[] = [], u = eye[0];
  for (let i = 0; i < q.count; i++) if (q.getY(i) > eye[1] - 0.2 && q.getY(i) < eye[1] + 0.04 && Math.abs(q.getX(i)) < 0.11) list.push(i);
  const near = new Nearest(q, list);
  for (let i = 0; i < p.count; i++) {
    if (kind[i] !== 1 || p.getY(i) > eye[1] + 0.5 * u || p.getZ(i) > eye[2] - 2 * u || !near.find(p.getX(i), p.getY(i), p.getZ(i), 1, 0.03)) continue;
    for (const name of ['skinIndex', 'skinWeight']) for (let c = 0; c < 4; c++) geometry.getAttribute(name).setComponent(i, c, skin.getAttribute(name).getComponent(near.index[0], c));
  }
}

/** zakrytí kůže u obličeje podle hranice účesu (0–1), jinde `null`: barva pod vlasy končí s nimi a na čele nevytvoří pruh */
export function* rimCoverSteps(hair: Hair, eye: readonly number[]): Generator<void, (x: number, y: number, z: number) => number | null> {
  const { geometry, index } = hair;
  const p = geometry.getAttribute('position'), cap = yield* pulledCapSteps(hair, eye), at: number[] = [], far: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    if (i % 192 === 0) yield;
    const t = [index[i], index[i + 1], index[i + 2]];
    if (cap.kind[t[0]] !== 1 || t.every((j) => p.getZ(j) < eye[2] - 0.13)) continue;
    const size = Math.max(...t.map((j, k) => Math.hypot(...[0, 1, 2].map((c) => p.getComponent(j, c) - p.getComponent(t[(k + 1) % 3], c))))), m = Math.max(1, Math.ceil(size / 0.005));
    for (let a = 0; a <= m; a++) for (let b = 0; b <= m - a; b++) { const w = [a / m, b / m, (m - a - b) / m]; for (const c of [0, 1, 2]) at.push(t.reduce((s, j, k) => s + p.getComponent(j, c) * w[k], 0)); far.push(t.reduce((s, j, k) => s + cap.far[j] * w[k], 0)); }
  }
  yield;
  const points: Points = { count: far.length, getX: (i) => at[i * 3], getY: (i) => at[i * 3 + 1], getZ: (i) => at[i * 3 + 2] }, near = new Nearest(points, far.keys());
  return (x, y, z) => {
    if (y < eye[1] - 0.03 || z < eye[2] - 0.115) return null;
    if (!near.find(x, y, z, 1, 0.03)) return 0;
    return THREE.MathUtils.smoothstep(far[near.index[0]] / (1.6 - 0.6 * THREE.MathUtils.smoothstep((y - eye[1]) / eye[0], 0.4, 1.8)), 0.003, 0.018) * (1 - THREE.MathUtils.smoothstep(Math.sqrt(near.square[0]), 0.014, 0.022));
  };
}
