// Kolejová hala hlavního nádraží podrobně: nýtované příhradové oblouky, sloupy z úhelníků, vaznice, hřebenové světlíky a prosklená čela.
// Rozměry sdílí s běžným modelem (world/stationHallPlan.ts), členění je podle fotografií (docs/visuals/kolejova-hala.md).
// Tabule jsou jednostranné: zvenku špinavé sklo, zevnitř jen příčle, prach v úžlabích a obloha. Název stanice ani reklamy se nekreslí.
import * as THREE from 'three';
import { BOTTOM, COLUMN, CREST, EAVE, EDGE, FOOT, GLASS, GLASS_END, HALF, NAVES, OVERHANG, RIB_R, RIDGE, SKYLIGHTS, WEST_BOTTOM, feet, frames, ribAt, ribHalf, ribTop, roofY } from '../../stationHallPlan';
import { KIND, at, type Mason, type P2, type Stone } from './mason';
import { volute } from './ornament';
import { V } from './palace';

const IRON: Stone = { color: '#a3a19b', kind: KIND.paint, metal: 0.15, rough: 0.55, soot: 0.12 }, DARK: Stone = { color: '#7f8485', kind: KIND.paint, metal: 0.2, rough: 0.5, soot: 0.15 };
const SHEET: Stone = { color: '#a4abae', kind: KIND.paint, metal: 0.3, rough: 0.45, soot: 0.08 }, SEAM: Stone = { ...SHEET, color: '#8f979b' }, LINING: Stone = { color: '#92918c', kind: KIND.paint, rough: 0.75, soot: 0.1 };
const DUST: Stone = { color: '#8a8371', kind: KIND.paint, rough: 0.95 }, LAMP: Stone = { color: '#ece7d6', kind: KIND.glass, rough: 0.15, soot: 0.9 };
/** tabule různě zaprášené; `soot` = podíl záře zevnitř v noci */
// tabulové sklo: `KIND.glass` by od drsnosti 0,07 kreslil olověnou mříž
const PANES: Stone[] = ['#78868d', '#74828a', '#7b878b', '#727f86', '#7c8584'].map((color, i) => ({ color, kind: KIND.pane, rough: 0.2 + (i % 3) * 0.06, soot: 0.12 }));
const pane = (i: number, j: number): Stone => PANES[Math.abs(Math.imul(i * 7919 + j * 104729 + 13, 2654435761) >>> 24) % PANES.length];
type V3 = THREE.Vector3;
const _d = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3();

/** plochá tyč šířky w a tloušťky t mezi dvěma body; `n` je směr její tloušťky; bez konců, ty kryje styčník */
function bar(m: Mason, a: V3, b: V3, w: number, t: number, n: V3, s: Stone): void {
  _d.subVectors(b, a).normalize(); _u.crossVectors(n, _d).normalize().multiplyScalar(w / 2); _w.copy(n).normalize().multiplyScalar(t / 2);
  const P = (p: V3, i: number, j: number) => p.clone().addScaledVector(_u, i).addScaledVector(_w, j), L = a.distanceTo(b);
  const side = (i0: number, j0: number, i1: number, j1: number, h: number) => m.quad(P(a, i0, j0), P(a, i1, j1), P(b, i1, j1), P(b, i0, j0), s, [[0, 0], [h, 0], [h, L], [0, L]]);
  side(-1, 1, 1, 1, w); side(1, -1, -1, -1, w); side(1, 1, 1, -1, t); side(-1, -1, -1, 1, t);
}
/** tenký pás šířky w viditelný z obou stran, kolmý k `n`: výplet, příčle a prvky, u kterých tloušťka není poznat */
function blade(m: Mason, a: V3, b: V3, w: number, n: V3, s: Stone): void {
  _d.subVectors(b, a).normalize(); _u.crossVectors(n, _d).normalize().multiplyScalar(w / 2);
  both(m, a.clone().sub(_u), a.clone().add(_u), b.clone().add(_u), b.clone().sub(_u), s);
}
/** plocha viditelná z obou stran */
const both = (m: Mason, a: V3, b: V3, c: V3, d: V3, s: Stone): void => { m.quad(a, b, c, d, s); m.quad(d, c, b, a, s); };
/** nýtová hlava: čtyřboký jehlánek na ploše s normálou n */
function rivet(m: Mason, p: V3, n: V3, r = 0.028): void {
  const u = Math.abs(n.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0).cross(n).normalize(), v = n.clone().cross(u), top = p.clone().addScaledVector(n, r * 0.8);
  const q = Array.from({ length: 4 }, (_, i) => p.clone().addScaledVector(u, Math.cos(i * Math.PI / 2) * r).addScaledVector(v, Math.sin(i * Math.PI / 2) * r));
  for (let i = 0; i < 4; i++) m.tri(q[i], q[(i + 1) % 4], top, IRON);
}
const steps = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
const AX = V(1, 0, 0), AZ = V(0, 0, 1);

/** příhradový oblouk v rovině x: vnitřní pás z patek, vnější pás pod krytinou a mezi nimi svislice s úhlopříčkami */
function rib(m: Mason, x: number, c: number, s: Stone, nails: boolean): void {
  const N = 18, T = steps(0, Math.PI, N), inner = T.map((t) => { const [u, y] = ribAt(t); return V(x, y, c + u); });
  // vnější bod leží na kolmici k oblouku; u patky je to dřík sloupu
  const outer = T.map((t) => {
    let r = RIB_R; for (let i = 0; i < 24; i++) { const [u, y] = ribAt(t, r + 0.25); if (Math.abs(u) > SPAN_IN || y > roofY(Math.min(EDGE, Math.abs(u))) - 0.35) break; r += 0.25; }
    const [u, y] = ribAt(t, r); return V(x, y, c + u);
  });
  for (let i = 0; i < N; i++) {
    const a = inner[i], b = inner[i + 1], n = V(0, 0, 0).crossVectors(AX, b.clone().sub(a)).normalize();
    // T profil: pásnice zdola a stojina
    bar(m, a, b, 0.36, 0.035, n, s); bar(m, a.clone().addScaledVector(n, -0.17), b.clone().addScaledVector(n, -0.17), 0.32, 0.05, AX, s);
    if (i > 1 && i < N - 2) bar(m, outer[i], outer[i + 1], 0.26, 0.14, AX, s);
    if (i && a.distanceTo(outer[i]) > 0.5) bar(m, a, outer[i], 0.13, 0.12, AX, s);
    const up = i < N / 2, p = up ? inner[i] : outer[i], q = up ? outer[i + 1] : inner[i + 1];
    if (p.distanceTo(q) > 0.6) blade(m, p, q, 0.12, AX, s);
  }
  if (nails) m.fine(() => {
    for (let i = 1; i < N; i++) {
      const a = inner[i], b = inner[i + 1], n = V(0, 0, 0).crossVectors(AX, b.clone().sub(a)).normalize(), low = i < 4 || i >= N - 4, k = low ? 8 : 0;
      // styčníkový plech
      const g = a.clone().addScaledVector(n, -0.34);
      for (const e of [-1, 1]) { const o = V(e * 0.066, 0, 0), t = b.clone().sub(a).normalize(), f = [g.clone().addScaledVector(t, -0.34), g.clone().addScaledVector(t, 0.34), a.clone().addScaledVector(n, -0.72).addScaledVector(t, 0.14), a.clone().addScaledVector(n, -0.72).addScaledVector(t, -0.14)].map((q) => q.add(o)); if (e > 0) m.quad(f[3], f[2], f[1], f[0], s); else m.quad(f[0], f[1], f[2], f[3], s); }
      for (let j = 0; j < k; j++) { const p = a.clone().lerp(b, (j + 0.5) / k); for (const e of [-1, 1]) { rivet(m, p.clone().add(V(e * 0.13, 0, 0)).addScaledVector(n, 0.018), n); rivet(m, p.clone().addScaledVector(n, -0.2).add(V(e * 0.026, 0, 0)), V(e, 0, 0)); } }
    }
  });
}
/** odkud už vnější pás vazby běží po dříku sloupu */
const SPAN_IN = COLUMN - EDGE - 0.12;

/** sloup: nýtovaný plechový sokl, nad ním čtyři úhelníky s křížovou výpletí */
function column(m: Mason, x: number, z: number): void {
  const { w, d, top } = FOOT, a = w / 2, b = d / 2, e = 0.2, f = 0.24, y1 = EAVE - 0.15;
  m.box(x, z, w, d, -m.under, top, IRON); m.box(x, z, w + 0.16, d + 0.16, -m.under, 0.75, DARK); m.box(x, z, w + 0.1, d + 0.1, top - 0.12, top, IRON);
  for (const i of [-1, 1]) for (const j of [-1, 1]) bar(m, V(x + i * (a - 0.1), top, z + j * (b - 0.1)), V(x + i * e, y1, z + j * f), 0.14, 0.14, AX, IRON);
  const n = 9, X = (t: number) => a - 0.1 + (e - a + 0.1) * t, Z = (t: number) => b - 0.1 + (f - b + 0.1) * t, Y = (t: number) => top + (y1 - top) * t;
  for (let i = 0; i < n; i++) { const t = i / n, q = (i + 1) / n, s = i % 2 ? 1 : -1; for (const g of [-1, 1]) {
    blade(m, V(x + g * X(t), Y(t), z - s * Z(t)), V(x + g * X(q), Y(q), z + s * Z(q)), 0.09, AX, IRON);
    blade(m, V(x - s * X(t), Y(t), z + g * Z(t)), V(x + s * X(q), Y(q), z + g * Z(q)), 0.09, AZ, IRON);
  } }
  m.fine(() => {
    for (let y = 0.9; y < top - 0.15; y += 0.25) for (const i of [-1, 1]) for (const j of [-1, 1]) { rivet(m, V(x + i * a, y, z + j * (b - 0.09)), V(i, 0, 0)); rivet(m, V(x + i * (a - 0.09), y, z + j * b), V(0, 0, j)); }
    for (let k = 0; k < 5; k++) for (const j of [-1, 1]) rivet(m, V(x - a + 0.1 + k * (w - 0.2) / 4, 0.45, z + j * (b + 0.08)), V(0, 0, j), 0.036);
  });
  // svítidlo na sloupu nad nástupištěm
  const s = z > 0 ? -1 : z < 0 ? 1 : (Math.round(x / 11.46) % 2 ? 1 : -1);
  bar(m, V(x, 6.3, z), V(x, 6.45, z + s * 1.5), 0.08, 0.08, AX, DARK); m.box(x, z + s * 1.6, 0.34, 0.9, 6.38, 6.52, DARK);
  m.quad(V(x - 0.14, 6.375, z + s * 1.6 - 0.4), V(x + 0.14, 6.375, z + s * 1.6 - 0.4), V(x + 0.14, 6.375, z + s * 1.6 + 0.4), V(x - 0.14, 6.375, z + s * 1.6 + 0.4), LAMP);
}

/** podélník se šikmou výpletí a dvojicí čtvrtkruhových vzpěr mezi sloupy jednoho pole */
function girder(m: Mason, x0: number, x1: number, z: number, arches: boolean): void {
  const y0 = EAVE - 1.6, y1 = EAVE - 0.35, n = 8;
  for (const y of [y0, y1]) bar(m, V(x0, y, z), V(x1, y, z), 0.16, 0.22, AZ, IRON);
  for (let i = 0; i < n; i++) { const a = x0 + (x1 - x0) * i / n, b = x0 + (x1 - x0) * (i + 1) / n; blade(m, V(a, i % 2 ? y1 : y0, z), V(b, i % 2 ? y0 : y1, z), 0.12, AZ, IRON); }
  if (arches) for (const [x, s] of [[x0, 1], [x1, -1]]) for (let i = 0, R = 3.6; i < 7; i++) {
    const P = (k: number) => { const t = k / 7 * Math.PI / 2; return V(x + s * (0.25 + R * (1 - Math.cos(t))), y0 - R + R * Math.sin(t), z); };
    bar(m, P(i), P(i + 1), 0.16, 0.12, AZ, IRON);
  }
}

/** krytina jedné lodi: trapézový plech po stranách a na koncích, uprostřed hřebenové světlíky */
function cover(m: Mason, c: number, X: number[]): void {
  const sheet = (x0: number, x1: number, us: number[]) => { for (let i = 0; i + 1 < us.length; i++) {
    const [u, v] = us[i] < us[i + 1] ? [us[i], us[i + 1]] : [us[i + 1], us[i]], P = (x: number, q: number, d = 0) => V(x, roofY(q) - d, c + q);
    m.quad(P(x0, u), P(x0, v), P(x1, v), P(x1, u), SHEET); m.quad(P(x0, u, 0.1), P(x1, u, 0.1), P(x1, v, 0.1), P(x0, v, 0.1), LINING);
  } };
  // po polích, aby se kreslily jen úseky v záběru
  const cuts = [-HALF, ...X.slice(1, -1), HALF], band = (s: number) => steps(s * GLASS, s * EDGE, 7);
  for (let i = 0; i + 1 < cuts.length; i++) for (const s of [-1, 1]) sheet(cuts[i], cuts[i + 1], band(s));
  for (const s of [-1, 1]) sheet(Math.min(s * GLASS_END, s * HALF), Math.max(s * GLASS_END, s * HALF), steps(-GLASS, GLASS, 12));
  m.fine(() => { for (let x = -HALF + 0.5; x < HALF; x += 1) for (const s of [-1, 1]) { const us = band(s); for (let i = 0; i < 7; i++) for (const [d, e] of [[-0.025, SEAM], [0.13, LINING]] as const) { const a = V(x, roofY(us[i]) - d, c + us[i]), b = V(x, roofY(us[i + 1]) - d, c + us[i + 1]); const w = V(0.05, 0, 0); if ((d < 0) === (s > 0)) m.quad(a.clone().sub(w), b.clone().sub(w), b.clone().add(w), a.clone().add(w), e); else m.quad(a.clone().add(w), b.clone().add(w), b.clone().sub(w), a.clone().sub(w), e); } } });
  // okapní hrana a čelní lem
  for (const s of [-1, 1]) { both(m, V(-HALF, EAVE - 0.28, c + s * EDGE), V(HALF, EAVE - 0.28, c + s * EDGE), V(HALF, EAVE + 0.03, c + s * EDGE), V(-HALF, EAVE + 0.03, c + s * EDGE), DARK); }
  const w = 2 * GLASS_END / SKYLIGHTS, us = steps(-GLASS, GLASS, 8);
  for (let i = 0; i < SKYLIGHTS; i++) {
    const x = -GLASS_END + i * w, h = x + w / 2;
    for (let j = 0; j < 8; j++) {
      const L = (q: number, k: number, up = 0) => V(q, roofY(us[k]) + up, c + us[k]);
      m.quad(L(x, j, 0.12), L(x, j + 1, 0.12), L(h, j + 1, RIDGE), L(h, j, RIDGE), pane(i * 2, j)); m.quad(L(h, j, RIDGE), L(h, j + 1, RIDGE), L(x + w, j + 1, 0.12), L(x + w, j, 0.12), pane(i * 2 + 1, j));
      blade(m, L(h, j, RIDGE), L(h, j + 1, RIDGE), 0.14, AX, IRON);
      // žlab v úžlabí s usazeným prachem
      bar(m, L(x, j, 0.04), L(x, j + 1, 0.04), 0.16, 0.2, AX, IRON); both(m, L(x + 0.1, j, 0.17), L(x + 0.1, j + 1, 0.17), L(x + 0.24, j + 1, 0.32), L(x + 0.24, j, 0.32), DUST);
      m.fine(() => { for (let q = 0; q < 2; q++) { const u = us[j] + (us[j + 1] - us[j]) * q / 2; for (const e of [x, x + w]) { const a = V(e, roofY(u) + 0.1, c + u), b = V(h, roofY(u) + RIDGE - 0.02, c + u), o = V(0, 0, 0.025); both(m, a.clone().sub(o), b.clone().sub(o), b.clone().add(o), a.clone().add(o), IRON); } } });
    }
    for (const s of [-1, 1]) { const y = roofY(GLASS), z = c + s * GLASS, t = [V(x, y, z), V(x + w, y, z), V(h, y + RIDGE, z)]; if (s > 0) m.tri(t[0], t[1], t[2], SHEET); else m.tri(t[1], t[0], t[2], SHEET); }
  }
  for (const s of [-1, 1]) both(m, V(-GLASS_END, roofY(GLASS) - 0.2, c + s * GLASS), V(GLASS_END, roofY(GLASS) - 0.2, c + s * GLASS), V(GLASS_END, roofY(GLASS) + 0.16, c + s * GLASS), V(-GLASS_END, roofY(GLASS) + 0.16, c + s * GLASS), IRON);
  // vaznice s výpletí a mezilehlé krokve
  for (let i = 0; i + 1 < X.length; i++) {
    const a = X[i], b = X[i + 1];
    for (const u of [-15, -12, -GLASS, -6, -3, 0, 3, 6, GLASS, 12, 15]) {
      const y = roofY(u) - 0.2, z = c + u; blade(m, V(a, y, z), V(b, y, z), 0.12, AZ, IRON); bar(m, V(a, y - 0.55, z), V(b, y - 0.55, z), 0.07, 0.1, AZ, IRON);
      m.fine(() => { for (let k = 0; k < 6; k++) { const p = a + (b - a) * k / 6, q = a + (b - a) * (k + 1) / 6; blade(m, V(p, k % 2 ? y : y - 0.55, z), V(q, k % 2 ? y - 0.55 : y, z), 0.05, AZ, IRON); } });
    }
    const v = steps(-EDGE + 0.4, EDGE - 0.4, 10);
    for (const t of [1 / 3, 2 / 3]) for (let j = 0; j < 10; j++) { const x = a + (b - a) * t; bar(m, V(x, roofY(v[j]) - 0.18, c + v[j]), V(x, roofY(v[j + 1]) - 0.18, c + v[j + 1]), 0.14, 0.1, AX, IRON); }
  }
}

/** čelo lodi: příhradový věnec pod přesahem střechy, plechové cípy a prosklená mříž nad spodním nosníkem */
function front(m: Mason, c: number, s: number): void {
  const x = s * (HALF - OVERHANG), P = (z: number, y: number, d = 0) => V(x + s * d, y, c + z);
  const flat = (a: V3, b: V3, d: V3, e: V3, st: Stone) => { if (s > 0) m.quad(a, b, d, e, st); else m.quad(b, a, e, d, st); }; // a–b po +z, d–e nahoře
  const top = ribTop, W = ribHalf(BOTTOM);
  rib(m, x, c, DARK, false);
  // plech mezi obloukem a střechou se dívá ven i dovnitř
  const zs = steps(-EDGE, EDGE, 28);
  for (let i = 0; i < 28; i++) { const [a, b] = [zs[i], zs[i + 1]], y = (z: number) => Math.abs(z) >= W ? BOTTOM : top(z); both(m, P(b, y(b), -0.1), P(a, y(a), -0.1), P(a, roofY(a) - 0.05, -0.1), P(b, roofY(b) - 0.05, -0.1), LINING); }
  // tabule ve sloupcích po 1,16 m a řadách po 1,05 m
  const n = 24, vs = steps(-W, W, n);
  for (let i = 0; i < n; i++) for (let j = 0; j < 12; j++) {
    const a = vs[i], b = vs[i + 1], y0 = BOTTOM + j * 1.05, y1 = y0 + 1.05, ta = Math.min(y1, top(a)), tb = Math.min(y1, top(b)); if (ta <= y0 && tb <= y0) continue;
    flat(P(b, Math.min(y0, tb)), P(a, Math.min(y0, ta)), P(a, ta), P(b, tb), pane(i + 31 * (c > 0 ? 1 : 0), j + (s > 0 ? 17 : 0)));
  }
  for (let i = 1; i < n; i++) { const major = i % 6 === 0; bar(m, P(vs[i], BOTTOM, 0.05), P(vs[i], top(vs[i]), 0.05), major ? 0.2 : 0.06, major ? 0.24 : 0.07, AX, IRON); }
  for (let j = 1; j < 11; j++) { const y = BOTTOM + j * 1.05, h = ribHalf(y); if (h > 1) bar(m, P(-h, y, 0.05), P(h, y, 0.05), j % 4 ? 0.05 : 0.2, j % 4 ? 0.06 : 0.2, AX, IRON); }
  // spodní nosník s výpletí
  for (const y of [BOTTOM - 0.05, BOTTOM - 0.9]) bar(m, P(-EDGE, y), P(EDGE, y), 0.16, 0.36, AX, DARK);
  for (let i = 0; i < 24; i++) { const a = -EDGE + i * EDGE / 12, b = a + EDGE / 12; bar(m, P(a, i % 2 ? BOTTOM - 0.05 : BOTTOM - 0.9), P(b, i % 2 ? BOTTOM - 0.9 : BOTTOM - 0.05), 0.09, 0.1, AX, DARK); }
  // přesah: krokve a pásek čelní hrany
  for (const z of steps(-15, 15, 12)) bar(m, P(z, roofY(z) - 0.35), P(z, roofY(z) - 0.22, OVERHANG), 0.24, 0.08, AZ, DARK);
  const es = steps(-EDGE, EDGE, 24); for (let i = 0; i < 24; i++) bar(m, P(es[i], roofY(es[i]) - 0.12, OVERHANG), P(es[i + 1], roofY(es[i + 1]) - 0.12, OVERHANG), 0.26, 0.05, AX, DARK);
  // litinový okřídlený znak na vrcholu, bez nápisu
  m.box(x + s * OVERHANG, c, 0.3, 0.5, CREST - 0.1, CREST + 0.4, DARK);
  m.mesh(new THREE.TorusGeometry(0.34, 0.07, 6, 16), at(x + s * OVERHANG, CREST + 0.85, c, Math.PI / 2), DARK, true);
  for (const e of [-1, 1]) for (const f of [0, Math.PI]) volute(m, at(x + s * OVERHANG, CREST + 0.75, c + e * 0.62, Math.PI / 2 + f), 0.4, 0.06, DARK, 1.5, f ? -e : e);
}

export function stationHall(m: Mason): void {
  const X = frames(), end = HALF - OVERHANG;
  for (const c of NAVES) { cover(m, c, X); for (const x of X.slice(1, -1)) rib(m, x, c, IRON, true); for (const s of [-1, 1]) front(m, c, s); }
  for (const [x, z] of feet()) column(m, x, z);
  for (let i = 0; i + 1 < X.length; i++) for (const z of [-COLUMN, 0, COLUMN]) girder(m, X[i], X[i + 1], z, true);
  // boční prosklené stěny
  for (const [s, b] of [[-1, WEST_BOTTOM], [1, BOTTOM]] as P2[]) {
    const z = s * (COLUMN + 0.22), rows = Math.round((EAVE - 0.2 - b) / 1.05), h = (EAVE - 0.2 - b) / rows, n = 8;
    for (const y of [b, b - 0.6]) bar(m, V(-end, y, z), V(end, y, z), 0.14, 0.2, AZ, DARK);
    for (let i = 0; i + 1 < X.length; i++) for (let k = 0; k < n; k++) {
      const x0 = X[i] + (X[i + 1] - X[i]) * k / n, x1 = X[i] + (X[i + 1] - X[i]) * (k + 1) / n;
      for (let j = 0; j < rows; j++) { const y = b + j * h, q = [V(x0, y, z), V(x1, y, z), V(x1, y + h, z), V(x0, y + h, z)], g = pane(i * n + k, j + (s > 0 ? 40 : 60)); if (s > 0) m.quad(q[0], q[1], q[2], q[3], g); else m.quad(q[1], q[0], q[3], q[2], g); }
      bar(m, V(x0, b, z), V(x0, EAVE - 0.2, z), k % 4 ? 0.06 : 0.18, 0.08, AZ, IRON);
    }
    for (let j = 1; j < rows; j++) bar(m, V(-end, b + j * h, z), V(end, b + j * h, z), 0.06, 0.08, AZ, IRON);
  }
  // lávka se zábradlím na okapu u Fantovy budovy
  m.fine(() => {
    const z = -2 * EDGE + 0.5, y = roofY(EDGE - 0.5);
    for (let i = 0; i + 1 < X.length; i++) for (const h of [0.5, 1]) bar(m, V(X[i], y + h, z), V(X[i + 1], y + h, z), 0.035, 0.035, AZ, DARK);
    for (let x = -end; x <= end; x += 1.91) bar(m, V(x, y, z), V(x, y + 1, z), 0.04, 0.04, AZ, DARK);
  });
}

