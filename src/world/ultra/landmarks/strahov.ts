// Strahovský klášter podrobně: západní průčelí baziliky Nanebevzetí Panny Marie, dvojice zvonic, závěr s oblou kaplí, průčelí
// Filozofického sálu knihovny a křídla konventu s oběma dvory. Hmota a střechy jsou z modelu IPR (world/strahovMass.ts), rozměry
// průčelí sdílí s běžným modelem world/strahovPlan.ts. Sochy a reliéfy zastupují obecné postavy ze sady `brana`.
import * as THREE from 'three';
import { octagon, rect4 } from '../../klementinumPlan';
import { outset, type XZ } from '../../nationalTheatrePlan';
import { STRAHOV_MASS as MASS } from '../../strahovMass';
import { ANNEX, APSE, BARE_WALLS, CHAPEL, CHURCH_WINDOWS, EAVES, FLECHE, FORECOURT, HIP, LIBRARY, PASSAGE, POND, ROTUNDA, RUNS, TOWER, TOWERS_AT, WEST, forecourt, passage, type Row, type Run } from '../../strahovPlan';
import { CLEAR as GLASS, GOLD, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, yardWater, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, star, turned, volute } from './ornament';
import { V, block, bud, palace, scaled, tr, wallFrame } from './palace';
import { place, type Statues } from './statues';

type P3 = [number, number, number];
/** střed rajského dvora a polovina jeho strany (rohy křídel v `RUNS`) */
const YARD = [-13.95, 8.35] as const, YARD_HALF = 14.45;
const WHITE: Stone = { color: '#ece7dc', layer: LAYER.stucco, soot: 0.14 }, TRIM: Stone = { color: '#e6dfd1', layer: LAYER.stucco, soot: 0.24 }, STUCCO: Stone = { color: '#ddd5c5', soot: 0.34 }, OCHRE: Stone = { color: '#e4dccb', layer: LAYER.stucco, soot: 0.2 }, CREAM: Stone = { color: '#ddd4c3', layer: LAYER.stucco, soot: 0.3 };
const PORTAL: Stone = { color: '#6a5f50', soot: 0.5 }, SAND: Stone = { color: '#97845f', soot: 0.42 }, GREY: Stone = { color: '#a89f8f', soot: 0.4 }, FIGURE: Stone = { color: '#5b554b', soot: 0.6 }, RELIEF: Stone = { color: '#cfc5b1', soot: 0.4 };
const TILE: Stone = { color: '#ab5439', layer: LAYER.tile, rough: 0.7 }, COPPER: Stone = { color: '#2f463f', layer: LAYER.copper, rough: 0.5 }, GREEN: Stone = { color: '#78ab97', layer: LAYER.copper, rough: 0.55 }, BLACK: Stone = { color: '#262a2a', kind: KIND.paint, metal: 0.3, rough: 0.55 };
const DOOR: Stone = { color: '#3b3733', layer: LAYER.wood, rough: 0.55 }, FRAMES: Stone = { color: '#6b5a48', layer: LAYER.wood, rough: 0.6 }, STILL = yardWater('#2b3a36', YARD_HALF, 10.65 - POND.water), SHADE: Stone = { color: '#2c2a28', soot: 0.6, ao: 0.4 }, SILVER: Stone = { color: '#b2b0a8', kind: KIND.paint, metal: 0.5, rough: 0.45 }, BRONZE: Stone = { color: '#6b5a38', kind: KIND.bronze, metal: 0.7, rough: 0.5 };
const white = palace({ rustic: WHITE, trim: TRIM }), Q = 1 / Math.cos(Math.PI / 8), RIM: Profile = [[0, 0], [0, 0.05], [0.1, 0.08], [0.18, 0.08], [0.2, 0]], turn = (a: number) => new THREE.Matrix4().makeRotationZ(a), v3 = (p: P3): THREE.Vector3 => V(...p);
const flatten = (f: THREE.Matrix4, k: number, z: number): THREE.Matrix4 => f.clone().multiply(new THREE.Matrix4().makeScale(k, k, k * z));
const light = (m: Mason, st: Statues, id: string, f: THREE.Matrix4, s = FIGURE): void => { m.fine(() => place(m, st, `${id}~`, f, s)); m.far(() => bud(m, f, 0.8, 1.8, 0.3, s)); };
const figure = (m: Mason, st: Statues, id: string, f: THREE.Matrix4, s = FIGURE): void => { m.fine(() => place(m, st, id, f, s)); m.far(() => place(m, st, `${id}~`, f, s)); };
const bounds = (o: P2[]): [number, number, number, number] => { const x = o.map((p) => p[0]), y = o.map((p) => p[1]); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; };
const shell = (m: Mason, f: THREE.Matrix4, k: number, s: Stone): void => { m.fine(() => { for (let i = 0; i < 7; i++) leaf(m, f.clone().multiply(turn((i - 3) * 0.42)), 0.26 * k, 0.62 * k, 0.2 * k, s); for (const e of [-1, 1]) volute(m, tr(f, e * 0.5 * k, 0.08 * k), 0.2 * k, 0.1 * k, s, 1.3, e); }); m.far(() => bud(m, f, k, 0.6 * k, 0.2 * k, s)); };
const urn = (m: Mason, x: number, y: number, z: number, k: number, s: Stone): void => { m.box(x, z, 0.8 * k, 0.8 * k, y, y + 0.35 * k, s); turned(m, x, z, y + 0.35 * k, [[0.18, 0], [0.12, 0.16], [0.3, 0.36], [0.42, 0.72], [0.44, 0.95], [0.3, 1.1], [0.34, 1.2], [0.24, 1.36], [0.08, 1.5], [0.02, 1.7]], s, 12, k); };

/** okno: špaleta, sklo, příčle; vrací otvor pro stěnu */
function opening(m: Mason, w: THREE.Matrix4, o: P2[], depth: number, wall: Stone, bars: Stone, nx: number, ny: number, t = 0.03, back: Stone = GLASS): P2[] {
  m.reveal(w, o, 0, -depth, wall); m.panel(w, o, -depth + 0.02, back);
  const [x0, x1, y0, y1] = bounds(o), arch = o.length > 4, r = (x1 - x0) / 2, c = (x0 + x1) / 2, spring = y1 - r;
  m.fine(() => {
    for (let i = 1; i < nx; i++) { const x = x0 + (x1 - x0) * i / nx, top = arch ? spring + Math.sqrt(Math.max(0, r * r - (x - c) ** 2)) : y1; block(m, w, x - t, x + t, y0, top, -depth, -depth + 0.06, bars); }
    for (let i = 1; i < ny; i++) { const y = y0 + (y1 - y0) * i / ny, q = arch && y > spring ? Math.sqrt(Math.max(0, r * r - (y - spring) ** 2)) : r; block(m, w, c - q, c + q, y - t, y + t, -depth, -depth + 0.06, bars); }
  });
  return o;
}
const rowHole = (row: Row, x: number): P2[] => row.arch ? shift(roundArch(row.w, row.h - row.w / 2, 12), x, row.y) : shift(slab(row.w, row.y, row.y + row.h), x, 0);

/** trojúhelníky hmoty, které leží ve stěně podle hrany a → b; vrátí i horní obrys stěny [vzdálenost od a, výška] */
class Shell {
  readonly used = new Set<number>();
  private readonly p: P3[][] = [];
  constructor(private readonly low: number) { const { v, wall } = MASS; for (let i = 0; i < wall.length; i += 3) this.p.push([0, 1, 2].map((j): P3 => { const o = wall[i + j] * 3; return [v[o] / 10, v[o + 1] === -999 ? this.low : v[o + 1] / 10, v[o + 2] / 10]; })); }
  take(a: XZ, b: XZ, reach = 0.35): P2[] {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = (b[0] - a[0]) / l, w = (b[1] - a[1]) / l, own: P3[][] = [], cuts = new Set<number>([0, l]);
    this.p.forEach((t, i) => { const q = t.map(([x, y, z]): P3 => [(x - a[0]) * u + (z - a[1]) * w, y, -(x - a[0]) * w + (z - a[1]) * u]); if (!q.every(([s, , d]) => Math.abs(d) < reach && s > -reach && s < l + reach)) return; this.used.add(i); own.push(q); for (const [s] of q) if (s > 0.2 && s < l - 0.2) cuts.add(s); });
    const at = (s: number): number => { let y = -99; for (const t of own) for (let i = 0; i < 3; i++) { const p = t[i], q = t[(i + 1) % 3]; if (Math.abs(p[0] - q[0]) < 1e-3 || (s - p[0]) * (s - q[0]) > 0) continue; y = Math.max(y, p[1] + (q[1] - p[1]) * (s - p[0]) / (q[0] - p[0])); } return y; };
    const list = [...cuts].sort((p, q) => p - q), out: P2[] = [];
    if (!own.length) return out;
    for (let i = 1; i < list.length; i++) { const p = list[i - 1], q = list[i], e = Math.min(0.4, (q - p) / 3), y0 = at(p + e), y1 = at(q - e), k = (y1 - y0) / Math.max(1e-6, q - p - 2 * e); out.push([p, y0 - k * e], [q, y1 + k * e]); }
    return out.filter(([, y], i) => y > this.low + 1 && (!i || Math.hypot(out[i][0] - out[i - 1][0], y - out[i - 1][1]) > 0.03));
  }
  rest(): P3[][] { return this.p.filter((_, i) => !this.used.has(i)); }
}

/** stěna křídla s okny, římsou a krytinou přes okap */
function wing(m: Mason, sh: Shell, r: Run, wall: Stone, trim: Stone, o: { cornice?: number; mullions?: Stone; church?: boolean; top?: (s: number) => number; gate?: [number, number, number, number] } = {}): void {
  const { f, m: w } = wallFrame(r.a, r.b), low = -m.under, from = r.from ?? 0, len = (r.to ?? f.len) - from, line = sh.take(r.a, r.b);
  const top: P2[] = line.length > 1 ? line : Array.from({ length: 9 }, (_, i): P2 => [i / 8 * f.len, o.top?.(i / 8 * f.len) ?? Math.max(...r.rows.map((q) => q.y + q.h)) + 1.2]);
  const holes: P2[][] = [], bars = o.mullions ?? FRAMES; if (o.gate) { const [s0, s1, y0, y1] = o.gate; holes.push([[-s1, y0], [-s0, y0], [-s0, y1], [-s1, y1]]); }
  for (const row of r.rows) for (let i = 0; i < r.n; i++) {
    if (row.skip?.includes(i)) continue;
    const x = -(from + (i + 0.5) / r.n * len), q = rowHole(row, x), big = row.h > 3; holes.push(opening(m, w, q, big ? 0.45 : 0.28, wall, bars, big ? 4 : 2, big ? Math.round(row.h / 0.75) : 3, big ? 0.028 : 0.035));
    if (row.arch) m.trim(w, jambs(q), o.church ? [[0, 0], [0, 0.07], [0.14, 0.12], [0.26, 0.1], [0.28, 0]] : [[0, 0], [0, 0.05], [0.18, 0.06], [0.2, 0]], trim); else m.trim(w, q, [[0, 0], [0, 0.035], [0.17, 0.035], [0.18, 0]], trim, true);
    block(m, w, x - row.w / 2 - 0.24, x + row.w / 2 + 0.24, row.y - 0.2, row.y - 0.06, 0, 0.14, trim);
    if (o.church) { shell(m, tr(w, x, row.y + row.h + 0.35, 0.08), 0.8, STUCCO); m.fine(() => { for (const e of [-1, 1]) block(m, w, x + e * (row.w / 2 + 0.3) - 0.16, x + e * (row.w / 2 + 0.3) + 0.16, row.y + row.h - row.w / 2 - 0.12, row.y + row.h - row.w / 2 + 0.1, 0, 0.16, trim); }); }
  }
  m.wall(w, [[-f.len, low], [0, low], ...top.map(([s, y]): P2 => [-s, y])], holes, wall);
  // římsa s krytinou po úsecích stejné výšky (vikýře a štíty hranu přerušují)
  const c = o.cornice ?? 0.32, paths: P2[][] = [[]]; for (const [s, y] of top) { const last = paths[paths.length - 1], e = last[last.length - 1]; if (e && Math.abs(e[1] - y) > 0.3 && Math.abs(e[0] + s) < 0.3) paths.push([[-s, y]]); else last.push([-s, y]); }
  for (const path of paths) { if (path.length < 2) continue; m.trim(w, path, [[-1.7 * c, 0], [-1.6 * c, 0.05], [-1.1 * c, 0.08], [-0.9 * c, 0.6 * c], [-0.4 * c, 0.8 * c], [-0.3 * c, 1.2 * c], [-0.05, 1.3 * c], [0, 0]], trim); m.trim(w, path, [[-0.06, 0.1], [-0.12, 1.55 * c], [-0.03, 1.6 * c], [0.1, 0]], TILE); }
  for (const y of r.band ?? []) { block(m, w, -f.len, 0, y - 0.18, y, 0, 0.12, trim); block(m, w, -f.len, 0, y, y + 0.1, 0, 0.2, trim); }
  if (r.pilasters) for (let i = 0; i <= r.n; i += 2) { const s = Math.min(f.len - 0.5, Math.max(0.5, from + i / r.n * len)); block(m, w, -s - 0.42, -s + 0.42, low, (r.band ?? [8])[0] - 0.18, 0, 0.1, trim); }
}

function doors(m: Mason, w: THREE.Matrix4, o: P2[], depth: number, wall: Stone): P2[] {
  m.reveal(w, o, 0, -depth, wall); m.panel(w, o, -depth + 0.02, DOOR); const [x0, x1, y0, y1] = bounds(o), c = (x0 + x1) / 2, r = (x1 - x0) / 2, z = -depth + 0.02;
  m.fine(() => { block(m, w, c - 0.035, c + 0.035, y0, y1, z, z + 0.05, SILVER); for (const y of [y0 + (y1 - y0) * 0.4, y1 - r]) block(m, w, x0, x1, y - 0.03, y + 0.03, z, z + 0.05, SILVER); const n = Math.round((y1 - y0) / 0.34); for (let j = 0; j < n; j++) for (let i = 0; i < 6; i++) { const x = x0 + (i + 0.5) / 6 * 2 * r, y = y0 + (j + 0.5) / n * (y1 - y0); if (y > y1 - r && Math.hypot(x - c, y - y1 + r) > r - 0.12) continue; star(m, tr(w, x, y, z), 0.085, SILVER, 4, 0.55); } });
  return o;
}

/** kompozitní hlavice pilastru */
function capital(m: Mason, f: THREE.Matrix4, w: number, y0: number, y1: number, z: number): void {
  const h = y1 - y0; block(m, f, -w * 0.62, w * 0.62, y1 - 0.16, y1, 0, z + 0.2, TRIM); block(m, f, -w / 2, w / 2, y0, y1 - 0.16, 0, z, STUCCO); block(m, f, -w * 0.56, w * 0.56, y0 - 0.1, y0, 0, z + 0.06, TRIM);
  m.fine(() => { const c = tr(f, 0, y0, z); for (const e of [-1, 1]) volute(m, tr(c, e * w * 0.4, h * 0.68), w * 0.23, 0.14, STUCCO, 1.5, e); for (const [x, k, q] of [[-0.33, 0.6, 0.42], [0, 0.66, 0.46], [0.33, 0.6, 0.42], [-0.17, 0.85, 0.36], [0.17, 0.85, 0.36]]) leaf(m, tr(c, x * w, 0, k > 0.8 ? -0.03 : 0), w * q, h * k * 0.9, 0.16, STUCCO); });
}
/** pilastr vysokého řádu na soklu */
const giant = (m: Mason, f: THREE.Matrix4, s: number, w: number, y0: number, y1: number, z: number, cap: number): void => { const g = tr(f, s, 0); block(m, g, -w / 2 - 0.12, w / 2 + 0.12, y0, y0 + 0.4, 0, z + 0.14, TRIM); block(m, g, -w / 2 - 0.05, w / 2 + 0.05, y0 + 0.4, y0 + 0.62, 0, z + 0.07, TRIM); block(m, g, -w / 2, w / 2, y0 + 0.62, y1 - cap, 0, z, WHITE); capital(m, g, w, y1 - cap, y1, z); };

/** západní průčelí baziliky; místní x míří k jihu */
function west(m: Mason, st: Statues, sh: Shell): void {
  const W = WEST, low = -m.under, side = at(W.face, 0, W.axis, -Math.PI / 2), mid = tr(side, 0, 0, W.face - W.mid), ground = m.ground(W.face - 1, W.axis), I = W.inner, H = W.half; sh.take([W.face + 0.15, W.axis + H], [W.face + 0.15, W.axis - H], 0.45);
  const ENT: Profile = [[-0.95, 0], [-0.92, 0.08], [-0.7, 0.1], [-0.66, 0.16], [-0.45, 0.18], [-0.4, 0.34], [-0.28, 0.4], [-0.22, 0.6], [-0.05, 0.66], [0, 0.7], [0.02, 0]];
  for (const e of [-1, 1]) {
    const c = e * (I + H) / 2, x = e * W.side.at, D = W.side, o = shift(roundArch(D.w, D.h - D.w / 2, 16), x, D.y), X = (a: number, b: number): [number, number] => e > 0 ? [a, b] : [-b, -a];
    const hole = opening(m, side, o, 0.6, WHITE, BLACK, 5, 9, 0.022); m.wall(side, [[X(I, H)[0], low], [X(I, H)[1], low], [X(I, H)[1], W.eaves], [X(I, H)[0], W.eaves]], [hole], WHITE);
    // šambrána s ušními pilastry a prohnutou římsou
    m.trim(side, jambs(o), [[0, 0], [0, 0.06], [0.1, 0.1], [0.2, 0.1], [0.22, 0]], TRIM); for (const q of [-1, 1]) { block(m, side, x + q * 1.55 - 0.22, x + q * 1.55 + 0.22, D.y, D.y + D.h - 1, 0, 0.12, TRIM); block(m, side, x + q * 1.55 - 0.3, x + q * 1.55 + 0.3, D.y + D.h - 1, D.y + D.h - 0.75, 0, 0.2, TRIM); m.fine(() => volute(m, tr(side, x + q * 1.5, D.y + D.h - 1.2, 0.12), 0.2, 0.1, STUCCO, 1.4, q)); }
    const hood: P2[] = [[-1.95, 0], [-1.25, 0], ...Array.from({ length: 9 }, (_, i): P2 => { const t = i / 8 * 2 - 1; return [t * 1.1, 0.1 + 0.62 * Math.sqrt(1 - t * t * 0.85)]; }), [1.25, 0], [1.95, 0]].map(([a, b]): P2 => [x - a, D.y + D.h + 0.25 + b]); m.trim(side, hood, [[-0.12, 0], [-0.1, 0.12], [0, 0.26], [0.1, 0.3], [0.12, 0]], TRIM); shell(m, tr(side, x, D.y + D.h + 0.18, 0.1), 0.75, STUCCO);
    block(m, side, x - 1.95, x + 1.95, D.y - 0.28, D.y - 0.08, 0, 0.26, TRIM); { const a = shift([[-1.5, 3.2], [1.5, 3.2], [1.5, 4.6], [0.85, 4.6], [0.6, 4.3], [-0.6, 4.3], [-0.85, 4.6], [-1.5, 4.6]] as P2[], x, 0); m.trim(side, a, [[0, 0], [0, 0.05], [0.06, 0.06], [0.08, 0]], TRIM, true); m.fine(() => { for (const q of [-0.22, 0, 0.22]) block(m, side, x + q - 0.05, x + q + 0.05, 3.6, 4.1, 0, 0.05, STUCCO); }); }
    giant(m, side, e * (H - 0.75), 1.25, W.plinth, W.cornice, 0.2, 1.4); giant(m, side, e * (I + 0.75), 1.0, W.plinth, W.cornice, 0.2, 1.4);
    for (const s of [I - 0.7, I - 2.1]) giant(m, mid, e * s, 1.15, W.plinth, W.cornice, 0.22, 1.4);
    // hlavní římsa, krytina, atika s poli
    { const [a, b] = X(I, H + 0.35); m.trim(side, [[b, W.eaves], [a, W.eaves]], ENT, TRIM); m.trim(side, [[b, W.eaves], [a, W.eaves]], [[0, 0.1], [-0.04, 0.8], [0.05, 0.82], [0.25, 0]], TILE); m.fine(() => { for (let i = 0; i < 26; i++) { const q = a + (i + 0.5) / 26 * (b - a); m.rod(V(q, W.eaves + 0.03, 0.84).applyMatrix4(side), V(q, W.eaves + 0.27, 0.02).applyMatrix4(side), 0.06, TILE, 4); } }); }
    { const [a, b] = X(I, H); block(m, side, a, b, W.eaves, W.attic - 0.25, -0.7, -0.12, WHITE); block(m, side, a, b, W.attic - 0.25, W.attic, -0.75, 0.02, TRIM); for (const [p, q] of [[I + 0.5, 9.2], [10, H - 1.5]]) { const [s0, s1] = X(p, q); m.trim(tr(side, 0, 0, -0.12), [[s0, 13.95], [s1, 13.95], [s1, 14.8], [s0, 14.8]], [[0, 0], [0, 0.06], [0.08, 0.06], [0.1, 0]], TRIM, true); } }
    block(m, side, e * (H - 0.7) - 0.65, e * (H - 0.7) + 0.65, W.eaves, W.attic + 0.25, -0.8, 0.1, STUCCO); figure(m, st, e < 0 ? 'biskup' : 'kral', scaled(tr(side, e * (H - 0.7), W.attic + 0.25, -0.35), 1.32)); { const q = V(e * 9.6, 0, -0.38).applyMatrix4(side); urn(m, q.x, W.attic, q.z, 0.95, STUCCO); }
  }
  // sokl a patní profil přes celou šířku mimo portál
  { const BASE: Profile = [[0, 0], [0.12, 0], [0.12, 0.1], [0.05, 0.3], [0.1, 0.4], [0, 0.5]], y = W.plinth; for (const e of [-1, 1]) for (const [f, a, b] of [[side, I, H], [mid, 3.15, I]] as const) { const p = e * a, q = e * b, x0 = Math.min(p, q), x1 = Math.max(p, q); block(m, f, x0, x1, low, y - 0.02, 0, 0.1, WHITE); m.trim(f, [[x1, y], [x0, y]], BASE, TRIM); } }
  // boky průčelí
  for (const e of [-1, 1]) { const q: XZ[] = e > 0 ? [[W.face, W.axis + H], [W.face + 0.6, W.axis + H]] : [[W.face + 0.6, W.axis - H], [W.face, W.axis - H]], g = wallFrame(q[1], q[0]).m; m.panel(g, [[-0.6, low], [0, low], [0, W.eaves], [-0.6, W.eaves]], 0, WHITE); }
  // rizalit s portálem, výklenkem a velkým oknem, nad ním trojúhelný štít
  const D = W.door, door = doors(m, mid, shift(roundArch(D.w, D.h - D.w / 2, 16), 0, ground), 0.7, PORTAL), niche = shift(roundArch(W.niche.w, W.niche.h - W.niche.w / 2, 14), 0, W.niche.y), big = shift(roundArch(W.window.w, W.window.h - W.window.w / 2, 16), 0, W.window.y);
  m.reveal(mid, niche, 0, -0.6, TRIM); m.panel(mid, niche, -0.58, STUCCO); opening(m, mid, big, 0.55, WHITE, BLACK, 5, 6, 0.022);
  m.wall(mid, [[-I, low], [I, low], [I, W.eaves], [0, W.apex - 0.4], [-I, W.eaves]], [door, niche, big], WHITE); for (const e of [-1, 1]) block(m, side, e > 0 ? I - 0.02 : -I, e > 0 ? I : -I + 0.02, low, W.eaves, 0, 0.5, WHITE);
  m.fine(() => { m.panel(mid, shift(slab(0.7, W.window.y + 0.7, W.window.y + 2.4), 0, 0), -0.5, { color: '#8a3b30', kind: KIND.glass, rough: 0.15 }); });
  for (const e of [-1, 1]) { block(m, mid, e * 1.45 - 0.2, e * 1.45 + 0.2, W.window.y, 13.1, 0, 0.14, TRIM); m.fine(() => { volute(m, tr(mid, e * 1.42, 13.2, 0.16), 0.26, 0.14, STUCCO, 1.5, e); for (let i = 0; i < 6; i++) m.ball(...(V(e * 1.45, 12.6 - i * 0.2, 0.18).applyMatrix4(mid).toArray() as P3), 0.08 - i * 0.008, STUCCO, 6); }); block(m, mid, e * 1.1 - 0.17, e * 1.1 + 0.17, W.niche.y - 0.3, W.niche.y + 2.4, 0, 0.12, TRIM); m.fine(() => volute(m, tr(mid, e * 1.1, W.niche.y + 2.35, 0.14), 0.2, 0.12, STUCCO, 1.5, e)); }
  { const sill: P2[] = [[2, 0], [1.05, 0], ...Array.from({ length: 7 }, (_, i): P2 => { const t = 1 - i / 3; return [t * 0.9, 0.34 * Math.sqrt(1 - t * t * 0.9)]; }), [-1.05, 0], [-2, 0]].map(([a, b]): P2 => [a, b + W.window.y - 0.25]); m.trim(mid, sill, [[-0.16, 0], [-0.12, 0.12], [0, 0.28], [0.08, 0.3], [0.1, 0]], TRIM); }
  shell(m, tr(mid, 0, 14.0, 0.12), 1, STUCCO); shell(m, tr(mid, 0, W.niche.y + 2.45, 0.1), 0.6, STUCCO); m.trim(mid, jambs(niche), RIM, TRIM);
  { const f = scaled(tr(mid, 0, W.niche.y + 0.02, -0.1), 1.2); block(m, mid, -0.55, 0.55, W.niche.y - 0.35, W.niche.y, -0.3, 0.35, STUCCO); figure(m, st, 'svetice', f, FIGURE); m.fine(() => { const g = tr(f, 0, 2.05, -0.1); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; star(m, tr(g, 0.27 * Math.sin(a), 0.27 * Math.cos(a)), 0.045, GOLD, 5, 0.45); } }); }
  // štít: spodní římsa se nad oknem vzdouvá do oblouku
  { const arc = Array.from({ length: 11 }, (_, i): P2 => { const t = 1 - i / 5; return [t * 2.35, W.eaves + 1.15 * (0.5 + 0.5 * Math.cos(t * Math.PI))]; }), path: P2[] = [[I + 0.3, W.eaves], ...arc, [-I - 0.3, W.eaves]]; m.trim(mid, path, ENT.map(([a, b]): P2 => [a * 0.85, b * 0.85]), TRIM); const rake: P2[] = [[I + 0.65, W.eaves], [0, W.apex], [-I - 0.65, W.eaves]]; m.trim(mid, rake, ENT.map(([a, b]): P2 => [a * 0.9, b * 1.05]), TRIM); m.trim(mid, rake, [[0, -0.5], [-0.02, 0.86], [0.12, 0.86], [0.14, -0.5]], TILE); shell(m, tr(mid, 0, 15.2, 0.1), 0.95, STUCCO); }
  // portál s dvojicemi sloupů a sousoším
  { const P = W.portal; for (const e of [-1, 1]) { block(m, mid, e * 2.1 - 0.85, e * 2.1 + 0.85, ground - 1, ground + 1.3, 0, 0.95, PORTAL); block(m, mid, e * 2.1 - 0.92, e * 2.1 + 0.92, ground + 1.3, ground + 1.45, 0, 1.02, PORTAL); for (const s of [1.68, 2.52]) { const c = V(e * s, 0, 0.62).applyMatrix4(mid); m.loft(c.x, c.z, [[0.33, ground + 1.45], [0.33, ground + 1.58], [0.25, ground + 1.7], [0.24, ground + 2.4], [0.2, 4.35], [0.22, 4.4], [0.3, 4.62], [0.32, 4.75]], 16, PORTAL, 0, true); }
      block(m, mid, e * 2.1 - 0.85, e * 2.1 + 0.85, 4.75, 5.45, 0, 0.92, PORTAL); block(m, mid, e * 2.1 - 1.05, e * 2.1 + 1.05, 5.45, P.top, 0, 1.15, PORTAL);
      const sweep = Array.from({ length: 9 }, (_, i): P2 => { const t = i / 8; return [e * (3.1 - 1.75 * t), P.top + 0.05 + 1.15 * (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2)]; }); m.trim(mid, e > 0 ? sweep : [...sweep].reverse(), [[-0.3, 0], [-0.25, 0.75], [-0.05, 1], [0.08, 1.02], [0.1, 0]], TRIM); m.fine(() => volute(m, tr(mid, e * 1.42, P.top + 0.95, 0.5), 0.3, 0.5, STUCCO, 1.6, -e)); light(m, st, 'andel', scaled(tr(mid, e * 2.0, P.top + 0.95, 0.5).multiply(at(0, 0, 0, -e * 0.7)), 0.98), FIGURE); }
    block(m, mid, -1.25, 1.25, 5.2, P.top - 0.1, 0, 0.55, PORTAL); const arch = Array.from({ length: 9 }, (_, i): P2 => { const t = 1 - i / 4; return [t * 1.35, P.top + 0.62 * Math.sqrt(1 - t * t * 0.96)]; }); m.trim(mid, arch, [[-0.2, 0], [-0.16, 0.6], [0, 0.85], [0.1, 0.88], [0.12, 0]], TRIM); m.panel(mid, [[1.3, P.top - 0.1], ...arch, [-1.3, P.top - 0.1]], 0.3, STUCCO); shell(m, tr(mid, 0, 5.5, 0.58), 0.8, STUCCO); m.trim(mid, jambs(shift(roundArch(D.w, D.h - D.w / 2, 16), 0, ground)), [[0, 0], [0, 0.2], [0.2, 0.26], [0.3, 0.2], [0.34, 0]], PORTAL); }
  // nástavec: volutová křídla, dvojice pilastrů, zlacené slunce a segmentový štít se sochou
  const G = W.gable, up = tr(side, 0, 0, -0.35), arc = Array.from({ length: 17 }, (_, i): P2 => { const t = 1 - i / 8; return [t * (G.half - 0.05), G.cornice + 0.1 + (G.top - G.cornice - 0.3) * Math.sqrt(1 - t * t * 0.97)]; });
  m.plate(up, [[-G.wing, W.eaves], [G.wing, W.eaves], [G.wing, W.wing], [G.half + 0.95, W.wing], [G.half + 0.1, W.wing + 1.25], [G.half, W.wing + 1.6], ...arc, [-G.half, W.wing + 1.6], [-G.half - 0.1, W.wing + 1.25], [-G.half - 0.95, W.wing], [-G.wing, W.wing]], [], -0.7, 0, WHITE, true);
  m.trim(up, [...arc], [[-0.32, 0], [-0.28, 0.18], [-0.1, 0.24], [0, 0.5], [0.12, 0.54], [0.14, -0.9]], TRIM); m.trim(up, arc.map(([a, b]): P2 => [a * 0.62, b - 0.62]), [[-0.05, 0], [0, 0.05], [0.05, 0]], STUCCO);
  for (const e of [-1, 1]) { block(m, up, e * 2.55 - 0.85, e * 2.55 + 0.85, W.wing - 0.1, W.wing + 0.35, 0, 0.16, TRIM); for (const s of [2.95, 2.1]) { block(m, up, e * s - 0.34, e * s + 0.34, W.wing + 0.35, G.cornice - 0.85, 0, 0.12, WHITE); block(m, up, e * s - 0.36, e * s + 0.36, G.cornice - 0.85, G.cornice - 0.45, 0, 0.18, STUCCO); m.fine(() => { for (let i = 0; i < 5; i++) block(m, up, e * s - 0.27 + i * 0.13, e * s - 0.2 + i * 0.13, G.cornice - 0.8, G.cornice - 0.5, 0.18, 0.21, TRIM); leaf(m, tr(up, e * s, G.cornice - 1.7, 0.12), 0.22, 0.5, 0.08, STUCCO); }); } block(m, up, e * 2.5 - 1, e * 2.5 + 1, G.cornice - 0.45, G.cornice - 0.2, 0, 0.3, TRIM); block(m, up, e * 2.5 - 1.12, e * 2.5 + 1.12, G.cornice - 0.2, G.cornice, -0.7, 0.48, TRIM);
    volute(m, tr(up, e * (G.half + 0.85), W.wing + 0.42, 0.02), 0.46, 0.14, STUCCO, 2, -e); block(m, up, e > 0 ? I - 2 : -G.wing - 0.1, e > 0 ? G.wing + 0.1 : -I + 2, W.wing - 0.22, W.wing, -0.75, 0.16, TRIM); m.fine(() => volute(m, tr(up, e * (G.wing + 0.15), W.wing - 1.1, 0), 0.34, 0.3, STUCCO, 1.8, e)); block(m, up, e * 5.2 - 0.42, e * 5.2 + 0.42, W.wing, W.wing + 0.2, -0.65, 0.1, STUCCO); figure(m, st, e < 0 ? 'josef' : 'kniha', scaled(tr(up, e * 5.2, W.wing + 0.2, -0.3), 1.2)); }
  shell(m, tr(up, 0, G.top - 1.35, 0.1), 0.9, STUCCO); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(up, e * 0.85, G.top - 1.35, 0.05), 0.26, 0.12, STUCCO, 1.6, e); leaf(m, tr(up, e * 1.0, G.top - 1.5, 0.05).multiply(turn(-e * 1.6)), 0.24, 0.6, 0.1, STUCCO); } });
  { const g = tr(up, 0, W.sun, 0.12), n = 32; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r = i % 2 ? 1.08 : 1.32, p = g.clone().multiply(turn(-a)); m.quad(V(-0.045, 0.6, 0.02).applyMatrix4(p), V(0.045, 0.6, 0.02).applyMatrix4(p), V(0.075, r, 0.06).applyMatrix4(p), V(-0.075, r, 0.06).applyMatrix4(p), GOLD); } m.trim(g, ellipse(0, 0, 0.52, 0.52, 24), [[0, 0], [0, 0.08], [0.09, 0.08], [0.1, 0]], GOLD, true); m.panel(g, ellipse(0, 0, 0.52, 0.52, 24), 0.02, STUCCO); lettering(m, tr(g, 0, -0.24, 0.05), 'M', 0.5, GOLD, 0.16); lettering(m, tr(g, 0, -0.1, 0.06), 'A', 0.42, GOLD, 0.16); }
  { const f = tr(up, 0, G.top - 0.05, -0.35); block(m, f, -0.6, 0.6, 0, 0.35, -0.4, 0.4, STUCCO); figure(m, st, 'svetice', scaled(tr(f, 0, 0.35), 0.95)); const g = tr(f, 0, 1.55, 0); m.mesh(new THREE.TorusGeometry(1.1, 0.045, 5, 40), g, GOLD, true); m.fine(() => { for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; star(m, tr(g, 1.1 * Math.sin(a), 1.1 * Math.cos(a)), 0.11, GOLD, 6, 0.4); } }); const q = tr(f, -1.5, 0.1); m.rod(V(0, 0, 0).applyMatrix4(q), V(0, 1.5, 0).applyMatrix4(q), 0.05, GOLD, 6); star(m, tr(q, 0, 1.75), 0.42, GOLD, 8, 0.3); }
}

/** zaoblený profil báně (Catmull–Rom přes body plánu; krátké úseky jsou římsy a zůstávají ostré) */
const curve = (list: readonly XZ[]): XZ[] => list.flatMap((p, i): XZ[] => { const q = list[i + 1]; if (!q) return [p]; if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.55) return [p]; const a = list[i - 1] ?? p, b = list[i + 2] ?? q, sharp = (u: XZ, v: XZ): boolean => Math.hypot(u[0] - v[0], u[1] - v[1]) < 0.55, t0 = sharp(a, p) ? [q[0] - p[0], q[1] - p[1]] : [(q[0] - a[0]) / 2, (q[1] - a[1]) / 2], t1 = sharp(q, b) ? [q[0] - p[0], q[1] - p[1]] : [(b[0] - p[0]) / 2, (b[1] - p[1]) / 2]; return [0, 0.25, 0.5, 0.75].map((t): XZ => { const h = (k: 0 | 1): number => (2 * t ** 3 - 3 * t * t + 1) * p[k] + (t ** 3 - 2 * t * t + t) * t0[k] + (3 * t * t - 2 * t ** 3) * q[k] + (t ** 3 - t * t) * t1[k]; return [h(0), h(1)]; }); });
/** plechová báň po osmi stranách s žebry na hranách */
function bulb(m: Mason, x: number, z: number, plan: readonly XZ[], s: Stone, t: number): void {
  const list = curve(plan);
  m.loft(x, z, list.map(([r, y]): P2 => [r * Q, y]), 8, s); m.fine(() => { for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, P = ([r, y]: XZ): THREE.Vector3 => V(x + r * Q * Math.sin(a), y, z + r * Q * Math.cos(a)); for (let j = 1; j < list.length; j++) m.rod(P(list[j - 1]), P(list[j]), t, s, 4); } });
}
function lantern(m: Mason, x: number, z: number, [r, y0, y1]: P3 | number[], s: Stone): void {
  const p = octagon(x, z, r); m.loft(x, z, [[r * 0.35, y0], [r * 0.35, y1]], 6, SHADE); for (let i = 0; i < 8; i++) { const { f, m: w } = wallFrame(p[i], p[(i + 1) % 8]), h = y1 - y0; m.plate(tr(w, -f.len / 2, 0), slab(f.len, y0, y1), [shift(roundArch(f.len * 0.62, h * 0.55, 8), 0, y0 + h * 0.12)], -0.12, 0, s, true); const a = (i + 0.5) * Math.PI / 4; m.box(x + r * Q * Math.sin(a), z + r * Q * Math.cos(a), r * 0.18, r * 0.18, y0, y1, s, a); }
  for (const [y, o, h] of [[y0 - 0.12, 0.3, 0.24], [y1 - 0.2, 0.4, 0.26]]) m.course(p as P2[], [[-0.05, 0], [o * r * 0.4, h * 0.2], [o * r, h * 0.6], [o * r, h], [-0.05, h * 1.4]], y, s);
}
/** kovaný kříž s paprsky na zlacené kouli */
function cross(m: Mason, x: number, z: number, ball: number, tip: number, r: number, k: number): void {
  turned(m, x, z, ball - r * 1.4, [[0.12, 0], [0.75, 0.45], [1, 1.15], [0.92, 1.6], [0.55, 2.1], [0.12, 2.4]], GOLD, 14, r); m.rod(V(x, ball - r, z), V(x, tip, z), 0.05 * k, GOLD, 6);
  const f = at(x, tip - 0.75 * k, z, Math.PI / 2); m.rod(V(0, 0, -0).applyMatrix4(tr(f, -0.7 * k, 0)), V(0.7 * k, 0, 0).applyMatrix4(f), 0.045 * k, GOLD, 6); m.fine(() => { star(m, f, 0.55 * k, GOLD, 8, 0.12); for (const [a, b] of [[-0.7, 0], [0.7, 0], [0, 0.75]]) star(m, tr(f, a * k, b * k), 0.16 * k, GOLD, 4, 0.6); for (const e of [-1, 1]) { volute(m, tr(f, e * 0.2 * k, -1.05 * k), 0.2 * k, 0.03, GOLD, 1.6, e); volute(m, tr(f, e * 0.16 * k, -1.5 * k), 0.17 * k, 0.03, GOLD, 1.6, -e); } });
}

function towers(m: Mason): void {
  const T = TOWER, h = T.half, low = -m.under;
  for (const [x, z] of TOWERS_AT) {
    const p = rect4(x - h, x + h, z - h, z + h);
    for (let i = 0; i < 4; i++) {
      const { f, m: w } = wallFrame(p[i], p[(i + 1) % 4]), c = -f.len / 2, o = shift(roundArch(1.75, 2.75, 16), c, 22.95), e0 = shift(ellipse(0, 0, 0.55, 0.62, 20), c, 20.4);
      m.reveal(w, o, 0, -0.5, TRIM); m.panel(w, o, -0.48, SHADE); m.fine(() => { block(m, w, c - 0.05, c + 0.05, 22.95, 26.5, -0.45, -0.3, BLACK); for (let j = 0; j < 15; j++) block(m, w, c - 0.86, c + 0.86, 23.05 + j * 0.2, 23.1 + j * 0.2, -0.46, -0.24, FRAMES); }); m.reveal(w, e0, 0, -0.45, TRIM); m.panel(w, e0, -0.43, SHADE); m.trim(w, e0, [[0, 0], [0, 0.08], [0.14, 0.12], [0.2, 0]], TRIM, true);
      const top = Array.from({ length: 11 }, (_, j): P2 => { const t = 1 - j / 5; return [c + t * 1.75, T.cornice + 1.3 * Math.sqrt(1 - t * t * 0.98)]; }); m.wall(w, [[-f.len, low], [0, low], [0, T.cornice], ...top, [-f.len, T.cornice]], [o, e0], WHITE);
      // šambrána, vzduté nadokenní římsy a rámy polí
      m.trim(w, jambs(o), [[0, 0], [0, 0.06], [0.14, 0.09], [0.28, 0.08], [0.3, 0]], TRIM); block(m, w, c - 1.5, c + 1.5, 22.68, 22.88, 0, 0.24, TRIM); const hood: P2[] = [[1.75, 0], [1.2, 0], ...Array.from({ length: 7 }, (_, j): P2 => { const t = 1 - j / 3; return [t * 1.05, 0.12 + 0.5 * Math.sqrt(1 - t * t * 0.9)]; }), [-1.2, 0], [-1.75, 0]].map(([a, b]): P2 => [c + a, 26.7 + b]); m.trim(w, hood, [[-0.1, 0], [-0.08, 0.1], [0, 0.26], [0.09, 0.28], [0.1, 0]], TRIM); shell(m, tr(w, c, 26.62, 0.08), 0.7, STUCCO); shell(m, tr(w, c, 29.35, 0.1), 0.95, STUCCO); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(w, c + e * 0.75, 29.3, 0.06), 0.24, 0.12, STUCCO, 1.6, e); leaf(m, tr(w, c + e * 0.6, 28.9, 0.05).multiply(turn(-e * 2.2)), 0.26, 0.6, 0.1, STUCCO); } });
      const pane: P2[] = [[-1.05, 21.25], [1.05, 21.25], [1.05, 21.95], [0.85, 22.2], [-0.85, 22.2], [-1.05, 21.95]].map(([a, b]): P2 => [c + a, b]); m.trim(w, pane, [[0, 0], [0, 0.04], [0.06, 0.05], [0.08, 0]], TRIM, true);
      for (const s of [0.72, f.len - 0.72]) { const g = tr(w, -s, 0); block(m, g, -0.5, 0.5, T.base - 0.9, T.base, 0, 0.2, TRIM); block(m, g, -0.44, 0.44, T.base, 27.1, 0, 0.14, WHITE); capital(m, g, 0.88, 27.1, 28.15, 0.14); block(m, g, -0.52, 0.52, 28.15, T.cornice - 0.45, 0, 0.18, TRIM); block(m, g, -0.44, 0.44, T.foot + 0.6, T.base - 1.6, 0, 0.12, WHITE); }
      // hlavní římsa se nad osou vzdouvá
      const run: P2[] = [[0.62, T.cornice], ...top, [-f.len - 0.62, T.cornice]]; m.trim(w, run, [[-0.75, 0], [-0.7, 0.08], [-0.5, 0.12], [-0.45, 0.3], [-0.3, 0.36], [-0.22, 0.56], [-0.04, 0.6], [0, 0.62], [0.02, 0]], TRIM); m.trim(w, run, [[-0.02, 0.1], [-0.03, 0.7], [0.05, 0.72], [0.12, -1.6]], COPPER);
    }
    for (const y of [T.foot, T.base - 1.1]) m.course(p as P2[], [[0, 0], [0.12, 0.05], [0.16, 0.25], [0.3, 0.32], [0.32, 0.46], [0, 0.6]], y, TRIM);
    const roof = rect4(x - h - 0.55, x + h + 0.55, z - h - 0.55, z + h + 0.55), P = octagon(x, z, 4.05); for (let i = 0; i < 8; i++) { const a = P[i], b = P[(i + 1) % 8], q = roof.map((c): [number, XZ] => [Math.hypot(c[0] - (a[0] + b[0]) / 2, c[1] - (a[1] + b[1]) / 2), c]).sort((s, t) => s[0] - t[0])[0][1]; m.tri(V(a[0], 30.9, a[1]), V(b[0], 30.9, b[1]), V(q[0], T.cornice + 0.05, q[1]), COPPER); }
    for (let i = 0; i < 4; i++) { const a = roof[i], b = roof[(i + 1) % 4], q = [...P].sort((s, t) => Math.hypot(s[0] - (a[0] + b[0]) / 2, s[1] - (a[1] + b[1]) / 2) - Math.hypot(t[0] - (a[0] + b[0]) / 2, t[1] - (a[1] + b[1]) / 2)).slice(0, 2).sort((s, t) => Math.hypot(s[0] - a[0], s[1] - a[1]) - Math.hypot(t[0] - a[0], t[1] - a[1])); m.quad(V(a[0], T.cornice + 0.05, a[1]), V(q[0][0], 30.9, q[0][1]), V(q[1][0], 30.9, q[1][1]), V(b[0], T.cornice + 0.05, b[1]), COPPER); }
    bulb(m, x, z, T.bulb, COPPER, 0.06); lantern(m, x, z, T.lantern, COPPER); bulb(m, x, z, T.cap, COPPER, 0.045); cross(m, x, z, T.ball, T.tip, 0.5, 1.15);
    m.fine(() => { for (let i = 0; i < 2; i++) { const y = 23.6 + i * 1.2, r = 0.7 - i * 0.2; m.loft(x, z, [[r * 1.1, y], [r, y + 0.15], [r * 0.7, y + 0.6], [r * 0.5, y + 1], [0.02, y + 1.15]], 14, BRONZE, 0, true); } });
  }
}

/** průčelí knihovny (I. Palliardi, 1783): vysoké pilastry, vstup s oválným oknem, nápis a segmentový štít s reliéfem */
function library(m: Mason, st: Statues, sh: Shell): void {
  const L = LIBRARY, { f, m: w } = wallFrame(L.a, L.b), low = -m.under, c = -f.len / 2, g = tr(w, c, 0), y0 = m.ground(L.a[0] + f.u * f.len / 2 + f.v, L.a[1] + f.v * f.len / 2 - f.u) + 0.05, hw = f.len / 2, holes: P2[][] = []; sh.take(L.a, L.b);
  const door = shift(roundArch(2.15, 1.95, 14, 0.4), 0, y0), oval = shift(ellipse(0, 0, 0.48, 0.72, 22), 0, 7.05), mid = shift(roundArch(1.55, 2.2, 14), 0, 9.1); holes.push(doors(m, g, door, 0.5, SAND), opening(m, g, oval, 0.35, CREAM, BLACK, 5, 7, 0.016), opening(m, g, mid, 0.4, CREAM, FRAMES, 4, 6, 0.024));
  for (const e of [-1, 1]) { const x = e * 5.4; holes.push(opening(m, g, shift(slab(1.15, y0 + 1.2, y0 + 3), x, 0), 0.35, CREAM, BLACK, 4, 6, 0.018), opening(m, g, shift(slab(1.15, 9.4, 11.4), x, 0), 0.35, CREAM, FRAMES, 4, 6, 0.022));
    for (const [a, b] of [[y0 + 1.2, y0 + 3], [9.4, 11.4]]) m.trim(g, shift(slab(1.15, a, b), x, 0), [[0, 0], [0, 0.06], [0.16, 0.1], [0.2, 0]], CREAM, true);
    // nadokenní římsa s kartuší, festony pod oknem, růžice a pole nad přízemím
    block(m, g, x - 0.8, x + 0.8, 11.75, 12.05, 0, 0.18, CREAM); block(m, g, x - 0.95, x + 0.95, 12.05, 12.22, 0, 0.32, CREAM); shell(m, tr(g, x, 12.25, 0.14), 0.95, RELIEF); m.fine(() => { for (const q of [-1, 1]) { leaf(m, tr(g, x + q * 0.68, 11.75, 0.05).multiply(turn(Math.PI)), 0.24, 0.7, 0.1, RELIEF); volute(m, tr(g, x + q * 0.3, 8.75, 0.07), 0.2, 0.08, RELIEF, 1.4, q); leaf(m, tr(g, x + q * 0.55, 8.95, 0.06).multiply(turn(Math.PI)), 0.2, 0.5, 0.08, RELIEF); } }); m.trim(g, shift(slab(1.5, 8.35, 9.05), x, 0), [[0, 0], [0, 0.06], [0.08, 0.06], [0.1, 0]], CREAM, true); block(m, g, x - 0.85, x + 0.85, 9.1, 9.24, 0, 0.2, CREAM);
    m.trim(g, shift(slab(1.5, 6.4, 7.9), x, 0), [[0, 0], [0, 0.05], [0.07, 0.05], [0.09, 0]], CREAM, true); star(m, tr(g, x, 7.15, 0.02), 0.45, RELIEF, 10, 0.7); star(m, tr(g, x, 7.15, 0.08), 0.22, RELIEF, 8, 0.5); block(m, g, x - 0.85, x + 0.85, y0 + 3.3, y0 + 4, 0, 0.12, CREAM); block(m, g, x - 1, x + 1, y0 + 4, y0 + 4.16, 0, 0.26, CREAM); m.fine(() => { for (let i = 0; i < 7; i++) block(m, g, x - 0.66 + i * 0.2, x - 0.56 + i * 0.2, y0 + 3.4, y0 + 3.9, 0.12, 0.17, RELIEF); });
    // zalomené křídlo štítu nad vchodem
    const sweep = Array.from({ length: 7 }, (_, i): P2 => { const t = i / 6; return [e * (2.75 - 1.15 * t), 6.0 + 0.85 * Math.sin(t * Math.PI / 2)]; }); m.trim(g, e > 0 ? sweep : [...sweep].reverse(), [[-0.32, 0], [-0.26, 0.3], [-0.05, 0.55], [0.08, 0.58], [0.1, 0]], CREAM); block(m, g, e * 2.15 - 0.42, e * 2.15 + 0.42, y0, 5.5, 0, 0.16, CREAM); block(m, g, e * 2.15 - 0.36, e * 2.15 + 0.36, 5.1, 5.85, 0, 0.3, CREAM); m.fine(() => { for (let i = 0; i < 4; i++) block(m, g, e * 2.15 - 0.28 + i * 0.16, e * 2.15 - 0.2 + i * 0.16, 5.2, 5.75, 0.3, 0.35, RELIEF); volute(m, tr(g, e * 1.0, 8.35, 0.12), 0.3, 0.16, CREAM, 1.6, e); leaf(m, tr(g, e * 1.12, 8.2, 0.08).multiply(turn(Math.PI)), 0.3, 1.1, 0.12, RELIEF); for (let i = 0; i < 7; i++) m.ball(...(V(e * 1.18, 12.3 - i * 0.22, 0.1).applyMatrix4(g).toArray() as P3), 0.1 - i * 0.008, RELIEF, 6); }); }
  m.trim(g, jambs(door), [[0, 0], [0, 0.12], [0.3, 0.16], [0.42, 0.1], [0.44, 0]], SAND); m.trim(g, oval, [[0, 0], [0, 0.08], [0.18, 0.12], [0.3, 0.08], [0.32, 0]], CREAM, true); m.trim(g, jambs(mid), [[0, 0], [0, 0.06], [0.16, 0.1], [0.24, 0.08], [0.26, 0]], CREAM); block(m, g, -1.45, 1.45, 8.75, 8.95, 0, 0.45, CREAM); block(m, g, -1.3, 1.3, 8.5, 8.75, 0, 0.25, CREAM); shell(m, tr(g, 0, 5.4, 0.12), 0.75, RELIEF);
  { const hood = Array.from({ length: 11 }, (_, i): P2 => { const t = 1 - i / 5; return [t * 1.6, 12.55 + 0.75 * (0.5 + 0.5 * Math.cos(t * Math.PI))]; }); m.trim(g, hood, [[-0.16, 0], [-0.12, 0.16], [0, 0.36], [0.1, 0.4], [0.12, 0]], CREAM); shell(m, tr(g, 0, 12.35, 0.12), 1.15, RELIEF); shell(m, tr(g, 0, 13.4, 0.1), 0.7, RELIEF); m.fine(() => { for (const e of [-1, 1]) leaf(m, tr(g, e * 1.15, 12.5, 0.1).multiply(turn(-e * 0.5)), 0.4, 0.8, 0.16, RELIEF); }); }
  m.wall(g, [[-hw, low], [hw, low], [hw, L.eaves], [-hw, L.eaves]], holes, OCHRE); block(m, g, -hw - 0.02, -1.5, low, y0 + 0.75, 0, 0.18, GREY); block(m, g, 1.5, hw + 0.02, low, y0 + 0.75, 0, 0.18, GREY);
  // vysoký řád s triglyfovými hlavicemi, vlys s nápisem na pěti polích
  const ORDER = [-7.35, -3.5, 3.5, 7.35]; for (const s of ORDER) { const q = tr(g, s, 0), n = Math.abs(s) > 5 ? 0.72 : 0.8; block(m, q, -n, n, y0 + 0.75, 13.5, 0, 0.14, CREAM); block(m, q, -n - 0.1, n + 0.1, 13.5, 13.72, 0, 0.26, CREAM); block(m, q, -n - 0.18, n + 0.18, 13.72, 13.95, 0, 0.36, CREAM); m.fine(() => { for (let i = 0; i < 7; i++) m.ball(...(V((i - 3) * 0.2, 13.42, 0.18).applyMatrix4(q).toArray() as P3), 0.05, RELIEF, 5); }); }
  m.fine(() => { for (let i = 0; i < 30; i++) { const x = -2.45 + i * 0.169; if (Math.abs(Math.abs(x) - 1.25) < 0.38) continue; block(m, g, x - 0.05, x + 0.05, 13.55, 14.15, 0, 0.06, RELIEF); } for (const e of [-1, 1]) star(m, tr(g, e * 1.25, 13.85, 0.02), 0.3, RELIEF, 8, 0.65); });
  block(m, g, -hw - 0.1, hw + 0.1, 14.3, 14.5, 0, 0.3, CREAM); block(m, g, -hw, hw, 14.5, 15.75, 0, 0.12, CREAM);
  ['RELIGIONI', 'PATRIAE', 'SIONEORVM', 'PROFECTVI', 'A·MDCCLXXXIII'].forEach((t, i) => lettering(m, tr(g, (i - 2) * 3.12, 15, 0.125), t, i === 4 ? 0.23 : 0.29, BLACK, 0.13, 0.004)); for (let i = 0; i < 4; i++) m.fine(() => { const x = (i - 1.5) * 3.12; for (let j = 0; j < 4; j++) block(m, g, x - 0.22 + j * 0.12, x - 0.14 + j * 0.12, 14.6, 15.65, 0.12, 0.18, RELIEF); });
  const HEAD: Profile = [[-0.75, 0], [-0.7, 0.14], [-0.5, 0.2], [-0.42, 0.44], [-0.28, 0.5], [-0.2, 0.74], [-0.04, 0.8], [0, 0.8], [0.02, 0]]; m.trim(g, [[hw + 0.5, L.eaves], [-hw - 0.5, L.eaves]], HEAD, CREAM);
  { const n = 24, half = hw + 0.65, arc = Array.from({ length: n + 1 }, (_, i): P2 => { const t = 1 - 2 * i / n; return [t * half, L.eaves + (L.top - L.eaves) * (1 - t * t)]; }); m.plate(g, [[-half, L.eaves - 0.02], ...[...arc].reverse()], [], -0.9, 0, OCHRE, true); m.trim(g, arc, HEAD, CREAM); m.trim(g, arc, [[0, -0.95], [-0.03, 0.9], [0.1, 0.92], [0.12, -0.95]], TILE);
    // reliéf věd a umění kolem zlaceného medailonu
    const o = tr(g, 0, L.eaves + 1.35, 0); m.trim(o, ellipse(0, 0, 0.72, 0.8, 26), [[-0.05, 0], [0, 0.22], [0.14, 0.24], [0.2, 0]], RELIEF, true); m.panel(o, ellipse(0, 0, 0.7, 0.78, 26), 0.06, GOLD); m.mesh(new THREE.SphereGeometry(0.3, 14, 10), tr(o, 0, 0.12, 0.08).multiply(new THREE.Matrix4().makeScale(0.8, 1.15, 0.6)), GOLD, true); m.mesh(new THREE.SphereGeometry(0.42, 14, 8), tr(o, 0, -0.42, 0.04).multiply(new THREE.Matrix4().makeScale(1.05, 0.55, 0.5)), GOLD, true);
    m.fine(() => { const ids = ['kniha', 'josef', 'svetice', 'andel', 'biskup', 'andel']; for (const e of [-1, 1]) { ids.forEach((id, i) => { const x = 1.35 + i * 0.72, k = 0.72 - i * 0.075; place(m, st, `${id}~`, flatten(tr(g, e * x, L.eaves + 0.12, 0.03).multiply(at(0, 0, 0, -e * 0.4)), k, 0.45), RELIEF); }); for (let i = 0; i < 9; i++) volute(m, tr(g, e * (1.2 + i * 0.5), L.eaves + 0.3 + (i % 3) * 0.15, 0.02), 0.2, 0.08, RELIEF, 1.3, i % 2 ? 1 : -1); } for (const e of [-1, 1]) for (let i = 0; i < 4; i++) leaf(m, tr(o, e * 0.2, 0.95, 0.08).multiply(turn(-e * (0.7 + i * 0.25))), 0.3, 0.85, 0.12, GOLD); }); }
  // sousoší na vrcholu a vázy
  { const q = tr(g, 0, L.top + 0.05, -0.4); block(m, q, -1.9, 1.9, 0, 0.35, -0.5, 0.5, GREY); m.fine(() => { for (let i = 0; i < 18; i++) { const x = (i / 17 * 2 - 1) * 1.6, k = 0.4 + 0.12 * Math.sin(i * 5); m.mesh(new THREE.SphereGeometry(k, 8, 6), tr(q, x, 0.4 + (1 - Math.abs(x) / 1.8) * 0.6, 0.1 * Math.sin(i * 3)), GREY, true); } }); m.far(() => bud(m, tr(q, 0, 0.3), 3.4, 1.3, 0.6, GREY)); for (const [x, y, id] of [[-0.75, 0.75, 'svetice'], [0.75, 0.75, 'kniha'], [0, 1.05, 'salvator']] as const) light(m, st, id, scaled(tr(q, x, y, 0.1), 0.78), GREY); }
  for (const e of [-1, 1]) { const q = V(e * (hw - 1.5), 0, -1.75).applyMatrix4(g); m.box(q.x, q.z, 1.1, 1.1, L.eaves - 0.5, L.eaves + 1.4, CREAM, f.yaw); urn(m, q.x, L.eaves + 1.4, q.z, 1, GREY); }
}

/** závěr kostela s vysokými okny a oblá kaple */
function chancel(m: Mason, sh: Shell): void {
  const low = -m.under, side = (list: XZ[], i: number): { f: { len: number }; w: THREE.Matrix4 } => { const { f, m: w } = wallFrame(list[i + 1], list[i]); return { f, w }; };
  for (let i = 0; i < APSE.length - 1; i++) { sh.take(APSE[i + 1], APSE[i], 0.25); const { f, w } = side(APSE, i), c = -f.len / 2, holes: P2[][] = []; if (f.len > 2.1 && f.len < 4.7) { const o = shift(roundArch(1.3, 10.2, 14), c, 4); holes.push(opening(m, w, o, 0.5, WHITE, BLACK, 4, 15, 0.022)); m.trim(w, jambs(o), [[0, 0], [0, 0.03], [0.22, 0.05], [0.26, 0]], TRIM); block(m, w, c - 0.85, c + 0.85, 3.75, 3.95, 0, 0.14, TRIM); }
    m.wall(w, [[-f.len, low], [0, low], [0, EAVES.apse], [-f.len, EAVES.apse]], holes, WHITE); for (const s of [0.24, f.len - 0.24]) { block(m, w, -s - 0.24, -s + 0.24, low, 5.2, 0, 0.3, WHITE); block(m, w, -s - 0.2, -s + 0.2, 5.2, EAVES.apse - 0.9, 0, 0.16, TRIM); block(m, w, -s - 0.28, -s + 0.28, 5.2, 5.34, 0, 0.36, TRIM); }
    block(m, w, -f.len, 0, low, 1.2, 0, 0.18, GREY); m.trim(w, [[0.12, EAVES.apse], [-f.len - 0.12, EAVES.apse]], [[-0.8, 0], [-0.76, 0.12], [-0.6, 0.14], [-0.35, 0.18], [-0.3, 0.45], [-0.02, 0.5], [0, 0]], TRIM); m.trim(w, [[0.2, EAVES.apse], [-f.len - 0.2, EAVES.apse]], [[-0.05, 0.1], [-0.12, 0.62], [-0.02, 0.66], [0.12, 0]], TILE); m.fine(() => { const n = Math.round(f.len / 0.38); for (let j = 0; j < n; j++) { const x = -(j + 0.5) / n * f.len; block(m, w, x - 0.09, x + 0.09, EAVES.apse - 0.58, EAVES.apse - 0.33, 0.14, 0.38, TRIM); } }); }
  for (let i = 0; i < ROTUNDA.length - 1; i++) { sh.take(ROTUNDA[i], ROTUNDA[i + 1], 0.3); const { f, m: w } = wallFrame(ROTUNDA[i], ROTUNDA[i + 1]), out = wallFrame(ROTUNDA[i + 1], ROTUNDA[i]), g = f.v * (ROTUNDA[i][0] - 5) - f.u * (ROTUNDA[i][1] + 17.5) > 0 ? w : out.m, c = -f.len / 2, holes: P2[][] = [];
    if (f.len > 2) { const o = shift(slab(1, 7.3, 8.7), c, 0), r = shift(ellipse(0, 0, 0.55, 0.55, 20), c, 3.6); holes.push(opening(m, g, o, 0.25, WHITE, FRAMES, 2, 3)); m.trim(g, o, [[0, 0], [0, 0.03], [0.14, 0.03], [0.15, 0]], TRIM, true); if (i % 2) { holes.push(opening(m, g, r, 0.6, WHITE, BLACK, 5, 5, 0.018)); m.trim(g, r, [[0, 0], [0, 0.05], [0.35, 0.09], [0.4, 0]], TRIM, true); } }
    m.wall(g, [[-f.len, low], [0, low], [0, EAVES.rotunda], [-f.len, EAVES.rotunda]], holes, WHITE); block(m, g, -f.len, 0, 5.4, 5.6, 0, 0.16, TRIM); m.trim(g, [[0.1, EAVES.rotunda], [-f.len - 0.1, EAVES.rotunda]], [[-0.5, 0], [-0.4, 0.12], [-0.15, 0.32], [0, 0.34], [0.02, 0]], TRIM); m.trim(g, [[0.1, EAVES.rotunda], [-f.len - 0.1, EAVES.rotunda]], [[-0.05, 0.05], [-0.1, 0.45], [0, 0.48], [0.12, 0]], TILE); }
}

/** výška střechy IPR v bodě */
function height(x: number, z: number): number {
  const { v, roof } = MASS; let y = -99;
  for (let i = 0; i < roof.length; i += 3) { const [a, b, c] = [0, 1, 2].map((j) => { const o = roof[i + j] * 3; return [v[o] / 10, v[o + 1] / 10, v[o + 2] / 10]; }), d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-6) continue; const s = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, t = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d; if (s >= -1e-3 && t >= -1e-3 && s + t <= 1.001) y = Math.max(y, s * a[1] + t * b[1] + (1 - s - t) * c[1]); }
  return y;
}
/** střechy z modelu IPR s hřebenáči, komíny a vikýři */
function roofs(m: Mason): void {
  const { v, roof } = MASS, P = (i: number): P3 => { const o = i * 3; return v[o] < -535 && v[o + 1] === 235 ? [HIP.x, HIP.y, HIP.z] : [v[o] / 10, v[o + 1] / 10, v[o + 2] / 10]; }, edges = new Map<string, { a: number; b: number; n: THREE.Vector3; o: THREE.Vector3 }[]>();
  for (let i = 0; i < roof.length; i += 3) { const id = [roof[i], roof[i + 1], roof[i + 2]], t = id.map((q) => v3(P(q))), n = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).normalize(); m.tri(t[0], t[1], t[2], TILE); for (let j = 0; j < 3; j++) { const a = id[j], b = id[(j + 1) % 3], k = `${Math.min(a, b)},${Math.max(a, b)}`; edges.set(k, [...(edges.get(k) ?? []), { a, b, n, o: t[(j + 2) % 3] }]); } }
  m.tri(V(-54.1, WEST.eaves, WEST.axis - WEST.half), V(-54.1, WEST.eaves, WEST.axis + WEST.half), v3([HIP.x, HIP.y, HIP.z]), TILE);
  for (const e of edges.values()) { if (e.length !== 2) continue; const [p, q] = e, a = v3(P(p.a)), b = v3(P(p.b)); if (p.n.dot(q.n) > 0.96 || q.o.clone().sub(a).dot(p.n) > -0.05 || a.distanceTo(b) < 1) continue; m.rod(a, b, 0.15, TILE, 6); }
  // nízké vikýře nad vnějšími křídly
  for (const r of RUNS.slice(0, 9)) { const { f, m: w } = wallFrame(r.a, r.b), n = Math.max(2, Math.round(f.len / 6.5)); for (let i = 0; i < n; i++) { const s = (i + 0.5) / n * f.len, q = V(-s, 0, -2.6).applyMatrix4(w), y = height(q.x, q.z), back = V(-s, 0, -4.6).applyMatrix4(w), y1 = height(back.x, back.z); if (y < 5 || y1 < y + 0.4) continue; const d = tr(w, -s, y, -2.6); m.panel(d, slab(1.1, -0.1, 0.55), 0.02, SHADE); const R = (x: number, yy: number, z: number): THREE.Vector3 => V(x, yy, z).applyMatrix4(d); m.quad(R(-0.75, 0.6, 0.25), R(0.75, 0.6, 0.25), R(0.75, y1 - y + 0.02, -2), R(-0.75, y1 - y + 0.02, -2), TILE); for (const e of [-1, 1]) { const a = R(e * 0.6, -0.1, 0.02), b = R(e * 0.6, 0.6, 0.02), c = R(e * 0.6, y1 - y, -2); if (e > 0) m.tri(a, c, b, TILE); else m.tri(a, b, c, TILE); } } }
  // komíny podle půdorysů IPR: x, z, rozměry a horní hrana
  for (const [x, z, w, d, y] of [[6.75, 27.1, 0.9, 2.4, 21.9], [50.7, 14.2, 1.6, 1.6, 20.1], [-28.5, 33.6, 1.7, 1.1, 22], [40.6, 13.9, 1.2, 2.8, 20.5], [41, 21.4, 1.3, 1.2, 20.3], [54.9, 33.4, 2.3, 1, 20.1], [63.3, 33.3, 2.5, 1, 20.1], [51.4, 5.5, 1.4, 2.2, 15.4]]) { m.box(x, z, w, d, y - 5.5, y, WHITE); m.box(x, z, w + 0.24, d + 0.24, y - 0.3, y - 0.12, TRIM); m.box(x, z, w * 0.75, d * 0.75, y, y + 0.25, { ...TILE, ao: 0.6 }); }
}

export function strahov(m: Mason, st: Statues): void {
  const low = -m.under - 0.5, sh = new Shell(low), books = (r: Run): boolean => Math.max(r.a[0], r.b[0]) < -62.6;
  const [il, ol, or, ir] = passage(), gates: [XZ, XZ][] = [[or, ol], [il, ir]];
  for (const r of RUNS) {
    const { f } = wallFrame(r.a, r.b), along = (p: XZ): P2 => [(p[0] - r.a[0]) * f.u + (p[1] - r.a[1]) * f.v, Math.abs((p[0] - r.a[0]) * f.v - (p[1] - r.a[1]) * f.u)], g = gates.map((q) => q.map(along)).find((q) => q.every(([s, d]) => d < 0.6 && s > 0 && s < f.len)), ends = g?.map((q) => q[0]).sort((p, q) => p - q);
    wing(m, sh, r, books(r) ? OCHRE : WHITE, books(r) ? CREAM : TRIM, { mullions: r.rows[0].h > 5 ? BLACK : FRAMES, gate: ends && [ends[0], ends[1], -m.under + 0.05, PASSAGE.top], top: (s) => Math.max(...[0.15, 0.5, 0.9].map((d) => height(r.a[0] + f.u * s - f.v * d, r.a[1] + f.v * s + f.u * d) - d * 0.8), PASSAGE.innerTop - 0.5) });
  }
  for (const r of CHURCH_WINDOWS) wing(m, sh, r, WHITE, TRIM, { cornice: 0.42, mullions: BLACK, church: true });
  west(m, st, sh); towers(m); library(m, st, sh); chancel(m, sh);
  for (const [a, b] of ANNEX.walls) m.quad(v3([a[0], -m.under, a[1]]), v3([b[0], -m.under, b[1]]), v3([b[0], ANNEX.top, b[1]]), v3([a[0], ANNEX.top, a[1]]), WHITE);
  // bosované zdi nádvoří po stranách knihovny: pásy omítky, tašková koruna, dveře v kamenném ostění
  for (const g of FORECOURT) {
    const { f, m: w } = wallFrame(g.a, g.b), plan = forecourt(g) as P2[], n = Math.round((g.top - 1.4) / 0.52), h = (g.top - 1.4) / n;
    m.prism(plan, low, g.top, OCHRE, false); m.fine(() => { for (let i = 0; i < n; i++) for (const [p, q] of g.door ? [[-f.len, -g.door - 0.75], [0.75 - g.door, 0]] : [[-f.len, 0]]) block(m, w, p, q, 1.4 + i * h, 1.4 + (i + 1) * h - 0.05, 0, 0.045, OCHRE); });
    m.course(plan, [[0, -0.22], [0.08, -0.16], [0.1, 0]], g.top, CREAM);
    const e = 0.22, o = g.d / 2, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(w); // sedlová koruna
    m.quad(P(-f.len - 0.05, g.top, e), P(0.05, g.top, e), P(0.05, g.top + 0.5, -o), P(-f.len - 0.05, g.top + 0.5, -o), TILE); m.quad(P(0.05, g.top, -g.d - e), P(-f.len - 0.05, g.top, -g.d - e), P(-f.len - 0.05, g.top + 0.5, -o), P(0.05, g.top + 0.5, -o), TILE);
    for (const [x, s] of [[-f.len - 0.05, -1], [0.05, 1]]) m.tri(P(x, g.top, s * e - (s < 0 ? g.d : 0)), P(x, g.top, -s * e - (s < 0 ? 0 : g.d)), P(x, g.top + 0.5, -o), CREAM);
    if (g.door) { const D = tr(w, -g.door, 2.75); m.panel(D, slab(1.05, -1, 2.4), 0.03, FRAMES); m.trim(D, [[-0.525, -1], [-0.525, 2.4], [0.525, 2.4], [0.525, -1]], [[0, 0], [0, 0.09], [0.16, 0.09], [0.18, 0]], SAND); }
  }
  for (const t of sh.rest()) { const x = (t[0][0] + t[1][0] + t[2][0]) / 3; m.tri(v3(t[0]), v3(t[1]), v3(t[2]), x < -62.7 ? OCHRE : WHITE); }
  roofs(m);
  // nádrž v rajském dvoře: kamenná obruba s přesahem a klidná hladina
  { const o = POND.outer, i = outset(o, -POND.rim), n = o.length, P = (p: XZ, y: number) => V(p[0], y, p[1]);
    m.prism(o as P2[], -m.under, POND.top, GREY, false); m.course(o as P2[], [[0, -0.2], [0.08, -0.14], [0.08, 0], [0, 0]], POND.top, GREY);
    for (let a = 0; a < n; a++) { const b = (a + 1) % n; m.quad(P(o[a], POND.top), P(i[a], POND.top), P(i[b], POND.top), P(o[b], POND.top), GREY); m.quad(P(i[a], POND.top), P(i[a], POND.water), P(i[b], POND.water), P(i[b], POND.top), GREY); }
    m.quad(P(i[3], POND.water), P(i[2], POND.water), P(i[1], POND.water), P(i[0], POND.water), STILL, [i[3], i[2], i[1], i[0]].map(([x, z]): P2 => [x - YARD[0], z - YARD[1]]) as [P2, P2, P2, P2]); }
  // průjezd do zahrad: boky, klenba a kamenné ostění
  { const P = PASSAGE, face = (a: XZ, b: XZ, y0: number, y1: number, s = WHITE): void => { const { f, m: w } = wallFrame(a, b); m.panel(w, [[-f.len, y0], [0, y0], [0, y1], [-f.len, y1]], 0, s); };
    for (const [a, b, top] of BARE_WALLS.slice(1)) face(a, b, low, top); m.quad(V(17.8, ANNEX.top, -6.3), V(18.75, ANNEX.top, -6.3), V(18.75, ANNEX.top, -13.2), V(17.8, ANNEX.top, -13.2), TILE); { const [a, b, c, d] = ANNEX.seam.map(([x, z]) => V(x, ANNEX.top, z)); m.quad(a, b, c, d, TILE); }
    face(ir, or, low, P.top); face(ol, il, low, P.top); m.quad(V(il[0], P.top, il[1]), V(ir[0], P.top, ir[1]), V(or[0], P.top, or[1]), V(ol[0], P.top, ol[1]), { ...WHITE, ao: 0.6 });
    for (const [a, b] of [[il, ir], [or, ol]]) { const { f, m: w } = wallFrame(b, a); m.trim(w, [[0, low], [0, P.top], [-f.len, P.top], [-f.len, low]], [[0, 0], [0, 0.1], [0.34, 0.1], [0.36, 0]], SAND); } }
  // severní kaple s bání a sanktusník
  { const C = CHAPEL, F = FLECHE; bulb(m, C.x, C.z, C.dome, GREEN, 0.05); lantern(m, C.x, C.z, C.lantern, STUCCO); bulb(m, C.x, C.z, C.cap, GREEN, 0.03); cross(m, C.x, C.z, C.ball, C.tip, 0.2, 0.45); m.loft(F.x, F.z, [[0.98 * Q, F.base], [0.95 * Q, F.bulb[0][1]]], 8, GREEN); bulb(m, F.x, F.z, F.bulb, GREEN, 0.03); lantern(m, F.x, F.z, F.lantern, GREEN); bulb(m, F.x, F.z, F.cap, GREEN, 0.03); cross(m, F.x, F.z, F.ball, F.tip, 0.24, 0.3); }
}
