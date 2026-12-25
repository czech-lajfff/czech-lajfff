// Lobkowiczký palác v Ultra (#1411, docs/ultra-hrad.md): plášť s kamennými šambránami, okrovým soklem a nárožími, dvě lodžie
// s kuželkovým zábradlím, portály do Jiřské, kovaný podokapní pás a vikýře. Stojí 0,34 m před hmotou z castle/lobkowiczPlan.ts.
//
// Rámec úseku jako v castle.ts: x = u − střed, z = v − střed, y = výška nad hladinou. Bez erbu, plakátů a nápisů.
import * as THREE from 'three';
import { lobkowiczPortals } from '../../castle/castleMesh';
import { CASTLE_ULTRA, type P2 as Plan } from '../../castle/castlePlan';
import { LOB, LOB_AXES, LOB_NORTH, LOB_PORTALS, LOB_SOUTH, LOGGIA, lobkowicz } from '../../castle/lobkowiczPlan';
import { archway, band, box2, chimney, face, field, hatch, paint, proud, raise, runs, sash, stucco, tr, V, type Run } from './castle';
import { KIND, LAYER, jambs, roundArch, shift, type Mason, type P2, type Stone } from './mason';
import { BALUSTER, turned, volute } from './ornament';

const D = 0.34;
const WALL = stucco('#e9dfc8'), OCHRE = stucco('#d3a863', KIND.plain, 0.05), QUOIN = stucco('#d9b476'), LINE = stucco('#d8b36c');
const STONE: Stone = { color: '#b59d7e', layer: LAYER.stucco, kind: KIND.plain, rough: 0.85, soot: 0.12 }, ASHLAR: Stone = { ...STONE, color: '#9f8b73', soot: 0.25 };
const FRAME = paint('#6d4222'), IRON = paint('#25272a', 0.6), GUTTER = paint('#4a4038', 0.55), LEAF = paint('#23252a', 0.45), LEAF2 = paint('#2d3036', 0.45);
const TILE: Stone = { color: '#a14c31', layer: LAYER.tile, rough: 0.85 };

/** okno s kamennou šambránou s uchy, podokenní a nadokenní římsou; otvor vrací pro pole stěny */
function window(m: Mason, f: THREE.Matrix4, x: number, y: number, hw: number, hh: number, wall: Stone): P2[] {
  const hole = sash(m, f, x, y, hw, hh, wall, { frame: FRAME, trim: STONE, cross: 0.5, bars: 3, sill: false, surround: [[0, D], [0, D + 0.04], [0.1, D + 0.05], [0.12, D + 0.08], [0.19, D + 0.08], [0.2, D]] });
  jamb(m, f, x, y, hw, hh);
  return hole;
}
function jamb(m: Mason, f: THREE.Matrix4, x: number, y: number, hw: number, hh: number): void {
  m.fine(() => {
    for (const e of [-1, 1]) { const a = x + e * (hw + 0.19), b = x + e * (hw + 0.28); raise(m, f, Math.min(a, b), Math.max(a, b), y + hh - 0.24, y + hh + 0.2, D, D + 0.08, STONE); }
    raise(m, f, x - hw - 0.3, x + hw + 0.3, y + hh + 0.2, y + hh + 0.29, D, D + 0.14, STONE);
    raise(m, f, x - hw - 0.28, x + hw + 0.28, y - hh - 0.16, y - hh, D, D + 0.16, STONE);
  });
}
/** slepé okno: jen šambrána na hladké stěně */
function blind(m: Mason, f: THREE.Matrix4, x: number, y: number, hw: number, hh: number): void {
  m.trim(f, box2(x - hw, x + hw, y - hh, y + hh), [[0, D], [0, D + 0.05], [0.19, D + 0.08], [0.2, D]], STONE, true); jamb(m, f, x, y, hw, hh);
}
/** malé okno s kamenným rámem a kovanou mříží */
function barred(m: Mason, f: THREE.Matrix4, x: number, y: number, hw: number, hh: number, wall: Stone): P2[] {
  const hole = sash(m, f, x, y, hw, hh, wall, { frame: FRAME, trim: STONE, bars: 1, sill: false, surround: [[0, D], [0, D + 0.06], [0.16, D + 0.06], [0.17, D]] });
  m.fine(() => {
    const P = (a: number, b: number) => V(x + a, y + b, D - 0.04).applyMatrix4(f), n = Math.max(2, Math.round(hw / 0.13));
    for (let i = 1; i < n; i++) { const a = -hw + 2 * hw * i / n; m.rod(P(a, -hh), P(a, hh), 0.012, IRON, 4); }
    for (let b = -hh + 0.22; b < hh; b += 0.24) m.rod(P(-hw, b), P(hw, b), 0.012, IRON, 4);
  });
  return hole;
}

/** nárožní bosáž: střídavě dlouhé a krátké okrové kvádry */
function corner(m: Mason, r: Run, end: 0 | 1, y0: number, y1: number): void {
  const n = Math.round((y1 - y0) / 0.62), h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const w = i % 2 ? 0.62 : 0.98, a = end ? r.x1 - w : r.x0, b = end ? r.x1 : r.x0 + w;
    raise(m, r.f, a, b, y0 + i * h + 0.02, y0 + (i + 1) * h - 0.02, D, D + 0.035, QUOIN);
  }
}
/** kuželkové zábradlí v rámci úseku mezi x0 a x1, osa v hloubce z */
function balustrade(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y: number, z: number, posts: readonly number[]): void {
  raise(m, f, x0, x1, y, y + 0.17, z - 0.14, z + 0.14, ASHLAR); raise(m, f, x0, x1, y + 0.86, y + 1.04, z - 0.15, z + 0.15, ASHLAR);
  const back = tr(f, 0, 0, z).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
  for (const [a, b] of [[0, 0.17], [0.86, 1.04]]) face(m, back, -x1, -x0, y + a, y + b, 0.14, ASHLAR);
  for (const x of posts) raise(m, f, x - 0.22, x + 0.22, y, y + 0.9, z - 0.13, z + 0.17, ASHLAR);
  const n = Math.round((x1 - x0) / 0.29);
  m.far(() => face(m, f, x0, x1, y + 0.17, y + 0.86, z, { ...ASHLAR, color: '#6f6351' }));
  m.fine(() => { for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * (x1 - x0) / n; if (posts.some((q) => Math.abs(q - x) < 0.3)) continue; const p = V(x, 0, z).applyMatrix4(f); turned(m, p.x, p.z, y + 0.17, BALUSTER.map(([r, h]): P2 => [r * 0.62, h * 0.69 / BALUSTER[BALUSTER.length - 1][1]]), ASHLAR, 7); } });
}

/** Portál do Jiřské: bosované pilíře s voluty, oblouk, lomený štít a okovaná vrata. */
function portal(m: Mason, f: THREE.Matrix4, x: number, floor: number, half: number, crown: number): P2[] {
  const g = tr(f, x, 0), y0 = floor - 0.4, hole = roundArch(half * 2, crown - y0 - half, 16).map(([a, b]): P2 => [a, b + y0]), w = half * 1.62, front = D + 0.2, k = half / 1.3, cap = crown - 0.35 * k;
  m.reveal(g, hole, front, 0.09, STONE);
  const [l, r, ...arc] = hole, top = crown + 0.72 * k;
  m.wall(g, [r, [w, y0], [w, cap], [half * 0.92, top], [-half * 0.92, top], [-w, cap], [-w, y0], l, ...arc.reverse().slice(0, -1)], [], STONE, front);
  m.trim(g, jambs(hole), [[0, front], [0, front + 0.05], [0.13 * k, front + 0.05], [0.15 * k, front]], STONE);
  // pilíře po kvádrech, hlavice s volutami, kladí
  const ph = cap - 0.62 * k - y0, rows = Math.max(4, Math.round(ph / 0.52));
  for (const e of [-1, 1]) {
    const c = e * (half + w) / 2 + e * 0.05 * k, q = (w - half) / 2 - 0.02;
    raise(m, g, c - q - 0.08, c + q + 0.08, y0, floor + 0.34 * k, D, front + 0.26, ASHLAR);
    for (let i = 0; i < rows; i++) raise(m, g, c - q + (i % 2 ? 0.05 : 0), c + q - (i % 2 ? 0.05 : 0), y0 + i * ph / rows + 0.015, y0 + (i + 1) * ph / rows - 0.015, D, front + (i % 2 ? 0.1 : 0.17), ASHLAR);
    raise(m, g, c - q, c + q, cap - 0.62 * k, cap - 0.3 * k, D, front + 0.12, STONE);
    m.fine(() => { for (const s of [-1, 1]) volute(m, tr(g, c + s * q * 0.72, cap - 0.44 * k, front + 0.12), 0.17 * k, 0.09, STONE, 1.6, s); for (let i = -1; i <= 1; i++) raise(m, g, c + i * 0.11 * k - 0.04, c + i * 0.11 * k + 0.04, cap - 0.42 * k, cap - 0.33 * k, front + 0.12, front + 0.17, STONE); });
    raise(m, g, c - q - 0.06, c + q + 0.06, cap - 0.3 * k, cap - 0.24 * k, D, front + 0.2, STONE); raise(m, g, c - q, c + q, cap - 0.24 * k, cap, D, front + 0.13, STONE);
  }
  // římsa lomeného štítu: vodorovné krátké konce nad pilíři, šikmá ramena a rovný střed
  const path: P2[] = [[w + 0.34 * k, cap], [w - 0.02, cap], [half * 0.92, top], [-half * 0.92, top], [-w + 0.02, cap], [-w - 0.34 * k, cap]];
  m.trim(g, path, [[-0.02, D], [-0.02, front + 0.12], [0.06 * k, front + 0.18], [0.1 * k, front + 0.36], [0.2 * k, front + 0.4], [0.22 * k, front + 0.46], [0.29 * k, front + 0.46], [0.34 * k, D]], STONE);
  // vrata: dvě křídla s lomenými lištami, střední lišta a poutec
  m.panel(g, hole, 0.1, LEAF);
  const ty = crown - half - 0.05;
  raise(m, g, -0.06, 0.06, y0, ty, 0.1, 0.18, LEAF2); raise(m, g, -half, half, ty - 0.08, ty + 0.08, 0.1, 0.19, LEAF2);
  m.fine(() => {
    const strip = (px: number, py: number, len: number, tilt: number) => raise(m, tr(g, px, py).multiply(new THREE.Matrix4().makeRotationZ(tilt)), -len / 2, len / 2, -0.022, 0.022, 0.1, 0.135, LEAF2);
    for (const e of [-1, 1]) for (let y = y0 + 0.6; y < ty - 0.35; y += 0.42 * Math.max(0.7, k)) { strip(e * half * 0.27, y + 0.09 * k, half * 0.34, -e * 0.5); strip(e * half * 0.68, y, half * 0.5, 0); }
    for (const e of [-1, 1]) for (const [t, q] of [[0.3, 0.62], [0.62, 0.36]]) strip(e * half * 0.42 * (1 - t * 0.35), ty + half * t, half * q, e * 0.25);
  });
  return hole;
}

export function lobkowiczPalace(m: Mason): void {
  const [cu, cv] = CASTLE_ULTRA.hradLobkowicz.c, local = (p: readonly Plan[]): P2[] => p.map(([u, v]): P2 => [u - cu, v - cv]);
  const { terrace: T, loggia: F } = LOB, S = LOB_SOUTH, A = LOB_AXES, gates = lobkowiczPortals();
  /** dvě horní řady od `y0`; okna `skip` jsou slepá, na terasu vedou vyšší */
  const upper = (r: Run, n: number, y0: number, main: [y: number, hh: number], skip = -1) => {
    const bay = r.len / n;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * bay, a = i ? i * bay : r.x0, b = i < n - 1 ? (i + 1) * bay : r.x1;
      if (i === skip) { face(m, r.f, a, b, y0, 72.95, D, WALL); blind(m, r.f, x, main[0], 0.66, main[1]); blind(m, r.f, x, 70.8, 0.62, 1.1); continue; }
      field(m, r.f, a, b, y0, 68.1, window(m, r.f, x, main[0], 0.66, main[1], WALL), WALL); field(m, r.f, a, b, 68.1, 72.95, window(m, r.f, x, 70.8, 0.62, 1.1, WALL), WALL);
    }
  };
  // jih: horní část ustupuje za terasu, dolní běží v líci lodžií
  const top = local([...S.west, ...S.risalit.slice(1), ...S.terrace.slice(1), ...S.east.slice(1)]), topAxes = [...A.west, ...A.risalit, ...A.terrace, ...A.east], up = runs(top);
  up.forEach((r, k) => { if (k !== up.length - 1) upper(r, topAxes[k], T, k >= 3 && k <= 5 ? [64.5, 2] : [65.1, 1.4]); });
  const low = local([...S.west, ...S.risalit.slice(1), S.loggia[2], ...S.east.slice(1)]), lowAxes = [...A.west, ...A.risalit, 0, ...A.east], down = runs(low);
  down.forEach((r, k) => {
    const n = lowAxes[k], base = 45.5;
    if (!n) {
      // dvě lodžie pod terasou
      const holes = [-1, 1].map((e) => shift(roundArch(LOGGIA.hw * 2 - 0.1, LOGGIA.spring - F, 18), r.len / 2 + e * r.len / 4, F));
      m.wall(r.f, box2(r.x0, r.x1, 54.95, T), holes, WALL, D); face(m, r.f, r.x0, r.x1, base, 54.95, D, OCHRE);
      for (const h of holes) { m.reveal(r.f, h, D, -0.04, WALL); m.trim(r.f, jambs(h), [[0, D], [0, D + 0.05], [0.24, D + 0.05], [0.26, D]], WALL); const c = (h[0][0] + h[1][0]) / 2; balustrade(m, r.f, c - LOGGIA.hw + 0.05, c + LOGGIA.hw - 0.05, F, -0.16, [c - LOGGIA.hw + 0.27, c, c + LOGGIA.hw - 0.27]); }
      return;
    }
    if (k === down.length - 1) return;
    const bay = r.len / n, ochre = k === 0;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * bay, a = i ? i * bay : r.x0, b = i < n - 1 ? (i + 1) * bay : r.x1;
      face(m, r.f, a, b, 61.1, T, D, WALL);
      field(m, r.f, a, b, 54.95, 61.1, window(m, r.f, x, 58.1, 0.55, 0.85, ochre ? OCHRE : WALL), ochre ? OCHRE : WALL);
      field(m, r.f, a, b, base, 54.95, r.len > 22 ? barred(m, r.f, x, 52.6, 0.5, 0.45, OCHRE) : null, OCHRE);
    }
  });
  // terasa: deska, římsa a zábradlí mezi rizalitem a jižním křídlem
  { const q = runs(local([S.loggia[0], S.loggia[2]]))[0], P = (x: number, z: number) => V(x, T + 0.01, z).applyMatrix4(q.f); m.quad(P(0, D + 0.02), P(q.len, D + 0.02), P(q.len, -0.3), P(0, -0.3), ASHLAR); band(m, local([S.loggia[0], S.loggia[2]]), proud([[0, -0.42], [0.06, -0.36], [0.08, -0.2], [0.2, -0.12], [0.24, 0.02], [0, 0.03]]), T, ASHLAR); balustrade(m, q.f, 0.35, q.len - 0.35, T, 0.08, [0.55, q.len / 2, q.len - 0.55]); }
  band(m, low, proud([[0, -0.05], [0.05, -0.04], [0.05, 0.04], [0, 0.06]]), 54.95, QUOIN);
  // bosáž rizalitu a východního bloku
  corner(m, up[2], 0, T, 71.95); corner(m, up[2], 1, T, 71.95); corner(m, down[2], 0, 54.95, T); corner(m, down[2], 1, 54.95, T);
  const e = 9; corner(m, up[e], 0, T, 71.95); corner(m, up[e], 1, T, 71.95); corner(m, up[e + 1], 0, T, 71.95); corner(m, up[e - 1], 1, T, 71.95);
  corner(m, down[7], 0, 54.95, T); corner(m, down[7], 1, 54.95, T); corner(m, down[8], 0, 54.95, T); corner(m, down[6], 1, 54.95, T);

  // sever: Jiřská a líc s průjezdem u Černé věže
  const street = local(LOB_NORTH.street), sr = runs(street), gate = local(LOB_NORTH.gate), gr = runs(gate);
  sr.forEach((r, k) => {
    upper(r, A.north[k], 63.3, [65.4, 1.4], k ? 0 : -1);
    const bay = r.len / A.north[k], x = (i: number) => (i + 0.5) * bay, base = 55.5;
    const holes = k ? [barred(m, r.f, x(1), 61.6, 0.45, 0.9, WALL)] : [barred(m, r.f, x(5), 60.2, 0.45, 0.9, WALL), barred(m, r.f, x(6), 60.2, 0.45, 0.9, WALL), window(m, r.f, x(7), 61.95, 0.42, 0.8, WALL), ...LOB_PORTALS.map((p) => shift(portal(m, r.f, p.s, p.floor, p.half, p.crown), p.s, 0))];
    // Světlo lamp se čte po vrcholech: bez bodů ve stejných osách jako u oken nad ním by na spoji vznikla v noci ostrá hrana.
    // Pásy mezi osami mají nejvýš jeden otvor, při více otvorech dělení plochy body na přímce vyhodí.
    const n = A.north[k], crossed = (q: number) => holes.some((h) => { const xs = h.map((c) => c[0]); return q > Math.min(...xs) - 0.05 && q < Math.max(...xs) + 0.05; });
    const cuts = [r.x0, ...Array.from({ length: n - 1 }, (_, i) => (i + 1) * bay).filter((q) => !crossed(q)), r.x1];
    const axes = [...Array.from({ length: n - 1 }, (_, i) => (i + 1) * bay), ...Array.from({ length: n }, (_, i) => (k && !i ? [] : [x(i) - 0.66, x(i) + 0.66])).flat()].sort((a, b) => a - b);
    cuts.slice(1).forEach((b, i) => {
      const a = cuts[i], mid = axes.filter((q) => q > a + 0.01 && q < b - 0.01), hole = holes.filter((h) => h[0][0] > a && h[0][0] < b);
      if (!hole.length) { [a, ...mid].forEach((q, t) => face(m, r.f, q, [...mid, b][t], base, 63.3, D, WALL)); return; }
      m.wall(r.f, [[a, base], ...mid.map((q): P2 => [q, base]), [b, base], [b, 63.3], ...mid.reverse().map((q): P2 => [q, 63.3]), [a, 63.3]], hole, WALL, D);
    });
  });
  upper(gr[0], 1, 62.6, [65.4, 1.4]); upper(gr[1], 2, 62.6, [65.4, 1.4]); face(m, gr[0].f, gr[0].x0, gr[0].x1, 55.5, 62.6, D, ASHLAR);
  const pass = gates.map((q) => ({ q, r: q.at[0] < 358 ? gr[1] : up[up.length - 1] }));
  for (const { q, r } of pass) {
    const stone = r === gr[1] ? { ...ASHLAR, kind: KIND.ashlar } : WALL, y1 = r === gr[1] ? 62.6 : 63.3, hole = archway(m, r.f, q, { wall: WALL, light: ASHLAR, band: WALL, low: WALL });
    // u kouta s východním blokem sahá otvor až za pokos, zeď proto běží po jeho kraj
    m.wall(r.f, box2(Math.min(r.x0, hole[0][0] - 0.08), Math.max(r.x1, hole[1][0] + 0.08), 55, y1), [hole], stone, D);
  }
  upper(up[up.length - 1], 2, 63.3, [65.1, 1.4]);
  band(m, gate, proud([[0, -0.1], [0.1, -0.06], [0.14, 0.06], [0, 0.12]]), 62.6, ASHLAR);

  // okrové linky pod okapem, vyložený okap s námětkem střechy, žlab a kované držáky
  for (const path of [top, [...gate, ...street.slice(1)]]) {
    for (const y of [72.02, 72.24]) band(m, path, proud([[0, -0.035], [0.025, -0.03], [0.025, 0.03], [0, 0.035]]), y, LINE);
    band(m, path, proud([[0, -0.34], [0.05, -0.3], [0.12, -0.12], [0.5, -0.04], [0.52, 0.06]]), 72.95, WALL);
    band(m, path, [[D + 0.52, 0.06], [D + 0.52, 0.1], [-0.6, 0.9]], 72.95, TILE);
    band(m, path, proud([[0.5, -0.02], [0.6, -0.04], [0.66, 0.04], [0.66, 0.12], [0.5, 0.1]]), 72.95, GUTTER);
    m.fine(() => runs(path).forEach((r) => { const n = Math.round(r.len / 1.35); for (let i = 0; i < n; i++) { const x = (i + 0.5) * r.len / n, P = (y: number, z: number) => V(x, y, z).applyMatrix4(r.f); m.rod(P(72.35, D), P(72.92, D + 0.5), 0.018, IRON, 4); m.rod(P(72.35, D), P(72.6, D + 0.14), 0.03, IRON, 4); } }));
  }
  // svody
  for (const [r, x, y0] of [[up[7], up[7].len - 0.3, 50], [sr[0], 23.7, 58.5], [sr[1], 0.6, 59.6], [gr[1], gr[1].len - 0.35, 57]] as const) m.fine(() => m.rod(V(x, y0, D + 0.1).applyMatrix4(r.f), V(x, 72.9, D + 0.1).applyMatrix4(r.f), 0.055, GUTTER, 7));

  // vikýře na rovinách střech: okapová hrana, bod hřebene a polohy na hraně
  const roof = ([a, b, q]: readonly Plan[], ts: readonly number[]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l, reach = (q[0] - a[0]) * dy - (q[1] - a[1]) * dx, slope = (LOB.ridge - LOB.eave) / reach;
    for (const t of ts) { const d = 1.7 / slope; hatch(m, a[0] + dx * l * t + dy * d - cu, a[1] + dy * l * t - dx * d - cv, LOB.eave + 1.7, Math.atan2(-dy, dx), slope, 1.25); }
  };
  roof([[317.4, 32], [330, 31.2], [335.4, 25.9]], [0.2, 0.72]); roof([[330.4, 34.8], [340.3, 33.6], [335.4, 28.6]], [0.5]); roof([[340.3, 33.6], [352.7, 26.2], [353.2, 20.2]], [0.2, 0.72]);
  roof([[359.4, 33.1], [376.9, 15.8], [361.7, 15.7]], [0.24, 0.5, 0.76]); roof([[376.9, 15.8], [363.7, 7.7], [364.4, 14.2]], [0.5]); roof([[302.9, 34.4], [311.9, 33.4], [307, 27.9]], [0.42]);
  roof([[351.6, 5.6], [316.3, 1.5], [335, 7.3]], [0.16, 0.36, 0.56, 0.76, 0.94]);
  for (const b of lobkowicz().blocks) chimney(m, b.c[0] - cu, b.c[1] - cv, { ...b, cap: undefined });
}
