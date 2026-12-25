// Kostel Panny Marie na Slovanech (Emauzy) v Ultra: gotické trojlodí s opěráky a kružbovými okny, portál se štítkem a sanktusník.
// Hmoty a střechy sdílí s běžným modelem (emauzy.ts), členění je z fotografií. Betonové zakončení průčelí z 60. let je chráněné
// dílo, proto i tady zůstává jen obecná valba s dvěma hladkými jehlany. Sochy jsou obecné postavy.
import * as THREE from 'three';
import { EMAUZY, EMAUZY_BODY, EMAUZY_CHOIR, EMAUZY_HEIGHTS, emauzyRoofs } from '../../emauzy';
import { CLEAR, GOLD, IRON, slab, window } from './gothic';
import { extrude } from './josefov';
import { KIND, LAYER, at, gothicArch, gothicTop, jambs, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { V, block, tr } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#d3b488', layer: LAYER.stucco, rough: 0.95, soot: 0.18 }, STONE: Stone = { color: '#a48e70', kind: KIND.ashlar, rough: 0.93, soot: 0.34 }, TRIM: Stone = { color: '#a8906e', rough: 0.92, soot: 0.3 }, EDGE: Stone = { color: '#b79f7e', rough: 0.92, soot: 0.22 }, PLINTH: Stone = { color: '#8d7a63', kind: KIND.ashlar, rough: 0.94, soot: 0.42 };
const TILE: Stone = { color: '#6d4a40', layer: LAYER.tile, rough: 0.88, soot: 0.22 }, CONCRETE: Stone = { color: '#b5a48e', layer: LAYER.stucco, rough: 0.92, soot: 0.12 }, CAP: Stone = { color: '#4f4a44', layer: LAYER.slate, rough: 0.7, soot: 0.3 }, LEAD: Stone = { color: '#5f6e7c', kind: KIND.paint, metal: 0.35, rough: 0.5 }, PIPE: Stone = { ...IRON, color: '#4a3a30' }, DARK: Stone = { color: '#1c1a18', kind: KIND.paint, rough: 0.9 }, GLASS: Stone = { ...CLEAR, color: '#4d636b' }, FIGURE: Stone = { color: '#76614a', rough: 0.9, soot: 0.4 };
const { W, AXIS, N, S } = EMAUZY, H = EMAUZY_HEIGHTS, FOOT = -3;
type M4 = THREE.Matrix4;
type Steps = readonly (readonly [number, number])[];
const JAMB: Profile = [[-0.02, 0], [0, 0.04], [0.16, 0.04], [0.18, 0]];

/** rámec hrany obrysu a převod bodu na místní x */
function edge(a: P2, b: P2): { f: M4; len: number; u: (x: number, z: number) => number } {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), c: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return { f: at(c[0], 0, c[1], Math.atan2(dz, -dx)), len, u: (x, z) => -((x - c[0]) * dx + (z - c[1]) * dz) / len };
}
/** okno s kružbou a kamenným ostěním; výšky jako v běžném modelu */
const lancet = (m: Mason, f: M4, x: number, w: number, sill: number, top: number, lights: number): P2[] => {
  const o = window(m, f, x, sill, w, top - sill - gothicTop(w, 0.99), TRIM, { depth: 0.6, splay: 0.24, lights, k: 0.99, glass: GLASS, trim: JAMB, bars: Math.round((top - sill) / 0.95) });
  m.fine(() => { for (let y = sill + 0.2, i = 0; y < top - w; y += 0.55, i++) for (const e of [-1, 1]) { const l = 0.18 + 0.24 * Math.abs(Math.sin(i * 5.1 + x + e)); block(m, tr(f, x, 0), e > 0 ? w / 2 + 0.38 : -w / 2 - 0.38 - l, e > 0 ? w / 2 + 0.38 + l : -w / 2 - 0.38, y, y + 0.46, 0, 0.025, STONE); } });
  return o;
};
/** odstupňovaný opěrák s břidlicovými deskami na ústupcích */
function buttress(m: Mason, [x, z]: P2, [nx, nz]: P2, w: number, steps: Steps): void {
  const f = at(x, 0, z, Math.atan2(-nz, nx)), a = w / 2, p: P2[] = [[-0.3, FOOT]]; steps.forEach(([y, r], i) => p.push([r, i ? steps[i - 1][0] : FOOT], [r, y - 0.85])); const [top] = steps[steps.length - 1]; p.push([0, top], [-0.3, top]); extrude(m, f, p, [], -a, a, STONE);
  steps.forEach(([y, r], i) => { const q = steps[i + 1]?.[1] ?? 0; extrude(m, f, [[q - 0.02, y - 0.02], [r + 0.12, y - 0.95], [r + 0.12, y - 0.8], [q - 0.02, y + 0.13]], [], -a - 0.1, a + 0.1, CAP); });
  const r = steps[0][1]; m.course([[-0.3, -a], [r, -a], [r, a], [-0.3, a]].map(([u, v]): P2 => [x + u * nx - v * nz, z + u * nz + v * nx]), [[0, FOOT], [0.14, FOOT], [0.14, 0.95], [0, 1.12]], 0, PLINTH, false);
}
const WEST: Steps = [[7.4, 2.05], [12.2, 1.55], [15.6, 1.15]];
const CORNICE: Profile = [[0, 0], [0.06, 0.03], [0.1, 0.2], [0.24, 0.32], [0.28, 0.5], [0, 0.56]];

function nave(m: Mason): void {
  const top = H.aisle - 0.1, bays = [-20.1, -12.8, -5.5, 1.8, 9.1, 16.4], F = at(W, 0, 0, -Math.PI / 2);
  EMAUZY_BODY.forEach((a, i) => {
    const b = EMAUZY_BODY[(i + 1) % EMAUZY_BODY.length], { f, len, u } = edge(a, b), holes: P2[][] = [];
    if (i === 0) for (const [k, x] of bays.entries()) holes.push(lancet(m, f, u(k ? x - 3.65 : -23.4, N), 2, 4.4, 14.6, 3));
    if (i === 1) holes.push(lancet(m, f, u(21.2, -11.25), 1.5, 4.4, 14.6, 2)); if (i === 2) holes.push(lancet(m, f, 0, 1.5, 4.4, 14.6, 2)); if (i === 4) holes.push(lancet(m, f, 0, 1.5, 4.4, 14.6, 2));
    if (i === EMAUZY_BODY.length - 1) { holes.push(lancet(m, F, 0.1, 3.3, 6.9, 13.6, 4), lancet(m, F, -9, 2.1, 6.9, 13, 3), lancet(m, F, 9.1, 2.1, 6.9, 13, 3)); const o = gothicArch(2.7, 3.2 - FOOT, 0.8, 8); m.wall(F, [[N, FOOT], [S, FOOT], [S, top], [N, top]], [...holes, shift(o, 0.1, FOOT)], WALL); return; }
    m.wall(f, slab(len, FOOT, top), holes, WALL);
  });
  const ring = EMAUZY_BODY; m.course(ring, CORNICE, top - 0.66, EDGE); m.course(ring.slice(0, 7), [[0, FOOT], [0.16, FOOT], [0.16, 0.95], [0, 1.12]], 0, PLINTH, false); m.course(ring.slice(0, 7), [[0, 0], [0.1, 0.02], [0.12, 0.08], [0, 0.26]], 4.02, TRIM, false);
  for (const [a, b] of [[N + 1.3, -6.5], [-4.9, 4.7], [6.3, S - 1.3]]) { m.trim(F, [[b, 6.36], [a, 6.36]], [[0, 0], [0.04, 0.12], [0.14, 0.15], [0.32, 0]], TRIM); }
  for (const [a, b] of [[N, -6.5], [-4.9, -1.9], [2.1, 4.7], [6.3, S]]) { block(m, F, a, b, FOOT, 0.95, 0, 0.16, PLINTH); }
  for (const z of [-5.7, 5.5]) buttress(m, [W, z], [-1, 0], 1.6, WEST); buttress(m, [W, N + 0.5], [-1, 0], 1.7, WEST); buttress(m, [W, S - 0.6], [-1, 0], 1.4, WEST);
  buttress(m, [W + 1.2, N], [0, -1], 1.9, [[7.4, 2.2], [12.2, 1.55], [15.6, 1.15]]); bays.forEach((x, i) => buttress(m, [x, N + 0.05], [0, -1], i ? 1.3 : 1.95, [[8.6, i ? 1.7 : 2.1], [15.6, 1.1]])); buttress(m, [22.4, -10.2], [0.86, -0.51], 1.1, [[8.6, 1.5], [15.6, 1]]);
  for (const x of [-18.8, -4.3, 10.3]) m.rod(V(x, 0.2, N - 0.14), V(x, top - 0.5, N - 0.14), 0.075, PIPE, 8); m.rod(V(22.62, 0.2, -6.5), V(22.62, top - 0.4, -6.5), 0.075, PIPE, 8);
}

function choir(m: Mason): void {
  const top = H.choir - 0.25, c = EMAUZY_CHOIR;
  c.slice(0, 5).forEach((a, i) => { const { f, len } = edge(a, c[i + 1]), holes: P2[][] = []; if (i > 0 && i < 4) { holes.push(lancet(m, f, 0, 2.3, 3.8, 15.4, 3)); for (const e of [-0.7, 0.7]) { const o = gothicArch(0.72, 2.0, 0.95, 6), g = tr(f, e, 18.1); m.reveal(g, o, 0, -0.35, EDGE, 0.05); m.panel(g, o, -0.32, { ...DARK, kind: KIND.louvre, color: '#3a312a' }); m.trim(g, jambs(o), [[0, 0], [0, 0.03], [0.1, 0.03], [0.11, 0]], TRIM); block(m, g, -0.5, 0.5, -0.14, 0, 0, 0.12, EDGE); holes.push(shift(o, e, 18.1)); } } m.wall(f, slab(len, FOOT, top), holes, WALL); });
  m.course(c, CORNICE, top - 0.66, EDGE, false); m.course(c, [[0, 0], [0.06, 0.02], [0.1, 0.1], [0, 0.25]], 16.6, TRIM, false); m.course(c, [[0, 0], [0.1, 0.02], [0.12, 0.08], [0, 0.26]], 3.42, TRIM, false); m.course(c, [[0, FOOT], [0.16, FOOT], [0.16, 0.95], [0, 1.12]], 0, PLINTH, false);
  for (let i = 1; i < 5; i++) { const n = (a: P2, b: P2): P2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; }, a = n(c[i - 1], c[i]), b = n(c[i], c[i + 1]), l = Math.hypot(a[0] + b[0], a[1] + b[1]); buttress(m, c[i], [(a[0] + b[0]) / l, (a[1] + b[1]) / l], 1.15, [[10.6, 1.7], [15.6, 1.35], [21.6, 0.85]]); }
}

function portal(m: Mason, st: Statues): void {
  const F = at(W, 0, 0.1, -Math.PI / 2), arch = gothicArch(2.7, 2.75, 0.8, 8), P = tr(F, 0, 0.45), inner = gothicArch(1.75, 2.75, 0.8, 8);
  // předložený štítek na polosloupech
  extrude(m, P, [[-1.95, FOOT], [-1.35, FOOT], ...arch.slice(2).reverse(), [1.35, FOOT], [1.95, FOOT], [1.95, 3.6], [0, 5.45], [-1.95, 3.6]], [], -0.1, 0.42, EDGE);
  m.trim(P, [[2.5, 3.35], [0, 5.62], [-2.5, 3.35]], [[-0.1, 0], [-0.08, 0.5], [0.04, 0.62], [0.16, 0.62], [0.2, 0]], TRIM); for (const e of [-1, 1]) { block(m, P, e > 0 ? 1.85 : -2.62, e > 0 ? 2.62 : -1.85, 3.18, 3.42, 0, 0.56, TRIM); block(m, P, e > 0 ? 1.62 : -2.15, e > 0 ? 2.15 : -1.62, 1.95, 2.12, 0, 0.56, TRIM); }
  // ustupující ostění
  for (const [w, z, s] of [[2.7, 0.42, 0.0], [2.38, 0.2, -0.05], [2.06, -0.02, -0.1]] as const) { const o = gothicArch(w, 2.75, 0.8, 8); m.reveal(P, o, z, z - 0.24, EDGE); m.trim(tr(P, 0, 0, z), jambs(o), [[-0.04, s], [-0.02, 0.05], [0.06, 0.07], [0.12, 0.04], [0.15, 0]], TRIM); m.wall(P, o, [gothicArch(w - 0.32, 2.75, 0.8, 8)], EDGE, z - 0.24); for (const e of [-1, 1]) { const q = V(e * (w / 2 - 0.09), 0, z - 0.14).applyMatrix4(P); m.fine(() => { m.rod(V(q.x, 0.5, q.z), V(q.x, 3.12, q.z), 0.07, TRIM, 8); m.box(q.x, q.z, 0.24, 0.24, 3.1, 3.24, TRIM); m.box(q.x, q.z, 0.24, 0.24, 0.45, 0.62, TRIM); }); } }
  m.reveal(P, inner, -0.25, -0.9, EDGE); m.panel(P, inner, -0.88, DARK); block(m, P, -0.95, 0.95, 2.45, 2.66, -0.88, -0.45, TRIM); m.panel(tr(P, 0, 2.66), gothicArch(1.7, 0.1, 0.8, 8), -0.5, { ...GOLD, color: '#a98a4a', rough: 0.45 }); m.trim(tr(P, 0, 2.66), jambs(gothicArch(1.55, 0.1, 0.8, 8)), [[0, -0.5], [0, -0.46], [0.08, -0.46], [0.09, -0.5]], { color: '#4c5f4a', kind: KIND.paint });
  for (const e of [-1, 1]) { block(m, P, e > 0 ? 0.02 : -0.86, e > 0 ? 0.86 : -0.02, 0, 2.45, -0.88, -0.78, { color: '#4b3525', layer: LAYER.wood, rough: 0.7 }); m.fine(() => { for (let i = 1; i < 5; i++) block(m, P, e * 0.44 - 0.42, e * 0.44 + 0.42, i * 0.5 - 0.03, i * 0.5 + 0.03, -0.78, -0.755, IRON); }); }
  // kříž s trojlistými konci
  block(m, P, -0.09, 0.09, 5.55, 6.9, 0.2, 0.38, EDGE); block(m, P, -0.42, 0.42, 6.28, 6.46, 0.2, 0.38, EDGE); m.fine(() => { for (const [x, y] of [[-0.46, 6.37], [0.46, 6.37], [0, 6.95]]) for (const [a, b] of [[0, 0.09], [-0.09, -0.03], [0.09, -0.03]]) m.ball(...V(x + a, y + b, 0.29).applyMatrix4(P).toArray(), 0.1, EDGE, 8); }); block(m, P, -0.26, 0.26, 5.35, 5.6, 0.14, 0.44, EDGE);
  for (let i = 0; i < 4; i++) m.box(W - 0.75 - i * 0.2, 0.1, 1.5 + i * 0.4, 5.6 + i * 0.5, FOOT, 0.45 - i * 0.13, PLINTH);
  for (const e of [-1, 1]) m.fine(() => { const z = 0.1 + e * 2.7; m.rod(V(W - 0.5, 1.45, z), V(W - 2.2, 1.0, z), 0.035, IRON, 6); for (const [x, y] of [[-0.5, 1.45], [-2.2, 1.0]]) m.rod(V(W + x, -0.2, z), V(W + x, y, z), 0.03, IRON, 6); });
  // sochy na konzolách
  for (const [z, id] of [[-3.55, 'josef'], [3.75, 'kniha']] as const) { const t = st.get(id)!, k = 2.35 / (t.max.y - t.min.y), x = W - 0.42; m.loft(x, z, [[0.08, 9.95], [0.2, 10.15], [0.26, 10.35], [0.42, 10.55], [0.44, 10.7], [0.36, 10.75]], 8, TRIM); const f = at(x, 10.75, z, -Math.PI / 2).multiply(new THREE.Matrix4().makeScale(k, k, k * 0.85)).multiply(at(0, -t.min.y, 0)); m.fine(() => place(m, st, id, f, FIGURE)); m.far(() => place(m, st, `${id}~`, f, FIGURE)); }
}

function roofs(m: Mason): void {
  const { tile, hood, blades } = emauzyRoofs(), up = (f: [number, number, number][], s: Stone): void => { for (let i = 1; i + 1 < f.length; i++) { const [a, b, c] = [f[0], f[i], f[i + 1]].map((p) => V(...p)); if (b.clone().sub(a).cross(c.clone().sub(a)).y < 0) m.tri(a, c, b, s); else m.tri(a, b, c, s); } };
  for (const f of tile) up(f, TILE); for (const f of hood) up(f, CONCRETE);
  // nároží a hřeben z prejzů, okapový žlab
  const P = (x: number, y: number, z: number): THREE.Vector3 => V(x, y, z), a = H.aisle - 0.3, c = H.choir - 0.3, RIDGE: Stone = { ...TILE, color: '#604037' }, end = P(24.4, H.ridge, AXIS); for (const [p, q] of [[P(-19.9, H.ridge, AXIS), end], [P(23.5, c, -6.35), end], [P(27.9, c, -2.7), end], [P(28.3, c, 2.7), end], [P(24.4, c, 6.75), end], [P(20, a, N - 0.35), P(21.4, c, -6.35)], [P(22.75, a, -10.3), P(21.4, c, -6.35)]]) m.rod(p, q, 0.11, RIDGE, 6);
  for (const [p, q] of [[P(W - 0.3, a, N - 0.35), P(W - 0.3, a, S + 0.35)], [P(W - 0.3, a, N - 0.35), P(20, a, N - 0.35)], [P(20, a, N - 0.35), P(22.75, a, -10.3)], [P(22.75, a, -10.3), P(22.8, a, -6.35)], [P(23.5, c, -6.35), P(27.9, c, -2.7)], [P(27.9, c, -2.7), P(28.3, c, 2.7)], [P(28.3, c, 2.7), P(24.4, c, 6.75)]]) m.rod(p, q, 0.09, { ...LEAD, color: '#4c4a48' }, 7);
  for (const { c: [x, z], foot } of blades) { foot.forEach((p, i) => { const q = foot[(i + 1) % 4]; up([[p[0], 20, p[1]], [q[0], 20, q[1]], [x, H.spire, z]], CONCRETE); }); }
  // sanktusník: osm štíhlých oken, štítky s fiálami a jehlan
  const [x, z] = [17.15, 0.35], L: Stone = { ...EDGE, color: '#c9bca4' }, r = 0.95; m.loft(x, z, [[1.35, H.ridge - 1.4], [1.3, H.ridge - 0.1], [r, H.ridge + 0.75]], 8, LEAD); const ap = r * Math.cos(Math.PI / 8), w = 2 * r * Math.sin(Math.PI / 8);
  for (let i = 0; i < 8; i++) { const f = at(x, 0, z, i * Math.PI / 4).multiply(at(0, 0, ap)), o = shift(gothicArch(0.42, 3.4, 0.95, 5), 0, 29.35); m.wall(f, slab(w, H.ridge + 0.7, 33.9), [o], L); m.reveal(f, o, 0, -0.2, L); m.panel(f, o, -0.18, DARK); extrude(m, f, [[-w / 2, 33.6], [w / 2, 33.6], [0, 34.85]], [], -0.08, 0.05, L); m.trim(f, [[w / 2 + 0.05, 33.6], [0, 34.95], [-w / 2 - 0.05, 33.6]], [[-0.06, 0.05], [0, 0.12], [0.06, 0.12], [0.07, 0]], L); const a = (i + 0.5) * Math.PI / 4; m.fine(() => m.pinnacle(x + r * 1.04 * Math.sin(a), z + r * 1.04 * Math.cos(a), 33.2, 0.17, 1.35, L, 0.4, a, 2)); }
  m.loft(x, z, [[0.9, 33.75], [0.82, 34.1], [0.05, H.santus - 1.0]], 8, LEAD); m.ball(x, H.santus - 0.85, z, 0.14, GOLD, 10); m.rod(V(x, H.santus - 0.75, z), V(x, H.santus, z), 0.03, GOLD, 6); m.rod(V(x, H.santus - 0.3, z - 0.18), V(x, H.santus - 0.3, z + 0.18), 0.03, GOLD, 5);
}

export function emauzy(m: Mason, st: Statues): void { nave(m); choir(m); portal(m, st); roofs(m); }
