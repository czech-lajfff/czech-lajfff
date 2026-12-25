// Kostel Panny Marie Sněžné v Ultra: vysoký chór z let 1379–1397 s opěráky a trojdílnými okny, západní stěna s růžicí a předsíň s raně
// barokním portálem. Rozměry sdílí s běžným modelem (pannaMarieSnezna.ts), členění je z fotografií. Mozaika nad portálem je jen
// zlaté pole v rámu, předlohu nekopíruje.
import * as THREE from 'three';
import { PORCH, CHOIR, ROOF_END, ROOF_START, SANTUS, SNOW_BAYS, SNOW_CHURCH_HEIGHT, WEST } from '../../pannaMarieSnezna';
import { COPPER, GLASS, GOLD, IRON, tracery } from './gothic';
import { extrude } from './josefov';
import { KIND, LAYER, at, ellipse, foil, gothicArch, gothicTop, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, turned, volute } from './ornament';
import { V, block, tr } from './palace';

const WALL: Stone = { color: '#e4dac4', layer: LAYER.stucco, rough: 0.94, soot: 0.12 }, PLASTER: Stone = { color: '#e2d3ab', layer: LAYER.stucco, rough: 0.94, soot: 0.12 }, BAND: Stone = { ...PLASTER, color: '#d8b888' };
const STONE: Stone = { color: '#655c4f', kind: KIND.ashlar, rough: 0.93, soot: 0.4 }, TRIM: Stone = { color: '#5f574c', rough: 0.92, soot: 0.45 }, PORTAL: Stone = { color: '#625d56', rough: 0.9, soot: 0.4 };
const TILE: Stone = { color: '#ab482c', layer: LAYER.tile, rough: 0.88, soot: 0.1 }, OLD: Stone = { ...TILE, color: '#6e4234', soot: 0.24 }, GREEN: Stone = { ...COPPER, color: '#6b9583' }, DOOR: Stone = { color: '#46362a', layer: LAYER.wood, rough: 0.72, soot: 0.2 }, DARK: Stone = { color: '#17181a', kind: KIND.paint, rough: 0.9 };
const { eave, ridge, finial } = SNOW_CHURCH_HEIGHT, FOOT = -3, PIPE: Stone = { ...IRON, color: '#33302e' };
type M4 = THREE.Matrix4;
/** hloubka výklenku a výška vrcholu pole */
const NICHE = 0.42, ARCH = eave - 2, K = 0.82;

/** pole chóru: hluboký lomený výklenek, v něm okno s kružbou; vrátí otvor do stěny */
function bay(m: Mason, f: M4, x: number, w: number, sill: number): P2[] {
  const nw = w + 0.3, y0 = sill - 0.4, o = gothicArch(nw, ARCH - y0 - gothicTop(nw, K), K, 9), g = tr(f, x, y0); m.reveal(g, o, 0, -NICHE, STONE);
  const top = eave - 3.8, hs = top - sill - gothicTop(w - 0.3, K), i = gothicArch(w - 0.3, hs, K, 9), h = tr(f, x, sill, -NICHE); m.wall(tr(g, 0, 0, -NICHE), o, [shift(i, 0, 0.4)], WALL); m.reveal(h, i, 0, -0.4, STONE, 0.1); m.panel(h, i, -0.38, GLASS); tracery(m, tr(h, 0, 0, -0.22), w - 0.3, hs, 3, K, TRIM);
  // kamenný oblouk pole a armované ostění
  m.trim(g, jambs(o), [[-0.02, 0], [0, 0.05], [0.12, 0.06], [0.2, 0.03], [0.24, 0]], TRIM); m.trim(h, jambs(i), [[0, 0], [0.02, 0.05], [0.14, 0.05], [0.18, 0]], TRIM); block(m, tr(f, x, 0), -nw / 2 - 0.1, nw / 2 + 0.1, y0 - 0.2, y0, -0.3, 0.12, TRIM);
  m.fine(() => { for (let k = 1; k < 16; k++) { const y = hs * k / 16; m.rod(V(-w / 2 + 0.15, y, -0.3).applyMatrix4(h), V(w / 2 - 0.15, y, -0.3).applyMatrix4(h), k % 4 ? 0.013 : 0.03, IRON, 4); } });
  return shift(o, x, y0);
}
/** opěrák: dva ústupky, okapnička, sedlová hlavice a nepravidelně zavázané kvádry */
function buttress(m: Mason, [x, z]: P2, [nx, nz]: P2, reach: number, cross = false, y0 = FOOT): void {
  const f = at(x, 0, z, Math.atan2(-nz, nx)), a = 0.525, mid = 26.4, top = eave - 1.6, r = reach * 0.7;
  extrude(m, f, [[-0.18, y0], [reach, y0], [reach, mid - 0.75], [r, mid], [r, top - 1.5], [-0.18, top - 1.5]], [], -a, a, STONE);
  // hlavice: štítek dopředu a šikmý hřbet ke stěně
  { const p = (u: number, y: number, v: number) => V(u, y, v).applyMatrix4(f), q = top - 1.5; m.tri(p(r, q, a), p(r, q, -a), p(r, q + 1.15, 0), STONE); for (const e of [-1, 1]) { const s = [p(r + 0.08, q - 0.04, e * (a + 0.08)), p(-0.18, q + 0.5, e * (a + 0.08)), p(-0.18, q + 1.75, 0), p(r + 0.08, q + 1.2, 0)]; if (e < 0) m.quad(s[0], s[1], s[2], s[3], TRIM); else m.quad(s[3], s[2], s[1], s[0], TRIM); const t = [p(r, q, e * a), p(-0.18, q, e * a), p(-0.18, q + 0.6, e * a), p(r, q + 0.02, e * a)]; if (e < 0) m.quad(t[0], t[1], t[2], t[3], STONE); else m.quad(t[3], t[2], t[1], t[0], STONE); } if (cross) m.finial(...p(r - 0.1, q + 1.1, 0).toArray(), 0.75, TRIM); }
  const cap = (u: number, y: number): void => { extrude(m, f, [[u - 0.35, y], [u + 0.1, y], [u + 0.1, y + 0.1], [u - 0.35, y + 0.42]], [], -a - 0.06, a + 0.06, TRIM); }; if (y0 < mid - 2) cap(reach, mid - 0.95);
  // kvádry zavázané do omítky vedle opěráku
  m.fine(() => { for (let y = Math.max(y0, 0.4), i = 0; y < top - 2; y += 0.62, i++) for (const e of [-1, 1]) { const w = 0.1 + 0.14 * Math.abs(Math.sin(i * 7.3 + x * 3 + e)); if ((i + (e > 0 ? 1 : 0)) % 2) block(m, f.clone().multiply(at(0, 0, 0, Math.PI / 2)), e > 0 ? -a - w : a, e > 0 ? -a : a + w, y, y + 0.5, -0.1, 0.03, STONE); } });
}
const EAVE: Profile = [[0, 0], [0.06, 0.02], [0.1, 0.2], [0.24, 0.3], [0.3, 0.46], [0, 0.5]];

function choir(m: Mason): void {
  for (const side of [-1, 1]) {
    const z = side > 0 ? 7.95 : -7.93, f = at(0, 0, z, side > 0 ? 0 : Math.PI), end = side > 0 ? 11.58 : 10.45, stops = [...SNOW_BAYS, end], holes: P2[][] = [];
    for (let i = 0; i < stops.length - 1; i++) { buttress(m, [stops[i], z], [0, side], side > 0 ? 1.9 : 1.25); if (i) holes.push(bay(m, f, side * (stops[i] + stops[i + 1]) / 2, 3, 13)); }
    const a = side > 0 ? WEST : -end, b = side > 0 ? end : -WEST; m.wall(f, [[a, FOOT], [b, FOOT], [b, eave], [a, eave]], holes, WALL);
    // štěrbiny točitého schodiště v prvním poli
    for (let i = 0; i < 5; i++) block(m, tr(f, side * (i % 2 ? -13.6 : -15.6), 15.5 + i * 4), -0.12, 0.12, 0, 0.6, 0, 0.012, DARK);
  }
  for (let i = 1; i < 6; i++) {
    const a = CHOIR[i], b = CHOIR[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), n: P2 = [dz / len, -dx / len], [px, pz] = CHOIR[i - 1], l = Math.hypot(a[0] - px, a[1] - pz), nx = n[0] + (a[1] - pz) / l, nz = n[1] - (a[0] - px) / l, h = Math.hypot(nx, nz);
    buttress(m, [a[0], a[1]], [nx / h, nz / h], 1.35); const f = at((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, Math.atan2(n[0], n[1])); m.wall(f, [[-len / 2, FOOT], [len / 2, FOOT], [len / 2, eave], [-len / 2, eave]], [bay(m, f, 0, Math.min(3.1, len - 1.55), 12.4)], WALL);
  }
  buttress(m, [CHOIR[6][0], CHOIR[6][1]], [0.28, 0.96], 1.6);
  // střecha: valba nad západní stěnou, vějíř nad závěrem
  const plan = CHOIR.map(([x, z]): P2 => [x, z]), ring = CHOIR.map(([x, z]): P2 => [x + (x < 0 ? -0.42 : 0.42), z * 1.052]), L = V(ROOF_START, ridge, 0), R = V(ROOF_END, ridge, 0), up = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => { if (b.clone().sub(a).cross(c.clone().sub(a)).y < 0) m.tri(a, c, b, TILE); else m.tri(a, b, c, TILE); };
  m.course(plan, EAVE, eave - 0.5, WALL); m.course(ring, [[-0.45, -0.08], [0.02, -0.08], [0.06, 0], [0, 0.03]], eave, { ...PIPE });
  ring.forEach(([x, z], i) => { const a = V(x, eave, z), [u, v] = ring[(i + 1) % ring.length], b = V(u, eave, v); if (i === 0) { up(a, b, R); up(a, R, L); } else if (i === ring.length - 2) { up(a, b, L); up(a, L, R); } else up(a, b, i === ring.length - 1 ? L : R); const p = i === 0 || i >= ring.length - 1 ? L : R; if (i !== 0 && i !== ring.length - 1 || Math.abs(z) > 1) m.rod(a, p, 0.09, { ...TILE, color: '#9c4128' }, 6); }); m.rod(L, R, 0.12, { ...TILE, color: '#9c4128' }, 6);
  // větrací vikýře ve dvou řadách
  for (const side of [-1, 1]) for (const [x, d] of [[-10.8, 5.6], [-5.6, 5.6], [-0.4, 5.6], [4.6, 5.6], [9.6, 5.6], [-7.2, 2.2], [7.4, 2.2]]) { const y = ridge - (ridge - eave) * d / 8.36, f = at(x, y, side * d, side > 0 ? 0 : Math.PI); block(m, f, -0.45, 0.45, -0.1, 0.42, -0.75, 0.12, TILE); block(m, f, -0.36, 0.36, -0.02, 0.32, 0.12, 0.135, DARK); block(m, f, -0.55, 0.55, 0.42, 0.5, -0.9, 0.24, TILE); }
  // sanktusník
  const [x, z] = SANTUS, y = 42.6, sides = 8; m.loft(x, z, [[1.2, y], [1.02, 44.4], [1.36, 44.7], [1.38, 44.85], [1.0, 44.95]], sides, GREEN); m.loft(x, z, [[0.42, 44.9], [0.42, 46.8]], sides, DARK);
  for (let i = 0; i < sides; i++) { const a = (i + 0.5) * Math.PI / 4; turned(m, x + 0.88 * Math.sin(a), z + 0.88 * Math.cos(a), 44.95, [[0.13, 0], [0.13, 0.1], [0.09, 0.16], [0.085, 1.4], [0.13, 1.5], [0.13, 1.62]], { ...GREEN, color: '#3f4a45' }, 8); const f = at(x, 0, z, i * Math.PI / 4).multiply(at(0, 0, 0.86)); m.trim(tr(f, 0, 46.2), roundArch(0.52, 0.05, 6).slice(2), [[0, -0.1], [0, 0.06], [0.16, 0.06]], GREEN); }
  m.loft(x, z, [[1.0, 46.45], [1.05, 46.6], [1.42, 46.78], [1.42, 46.9], [1.1, 47.05]], sides, GREEN); m.loft(x, z, [[1.1, 47.0], [0.86, 47.35], [0.95, 47.6], [1.14, 48.0], [1.12, 48.35], [0.92, 48.75], [0.5, 49.15], [0.24, 49.5], [0.16, 49.9]], 16, GREEN, 0, true); turned(m, x, z, 49.85, [[0.16, 0], [0.3, 0.12], [0.3, 0.2], [0.12, 0.35], [0.09, 0.8], [0.2, 0.95], [0.08, 1.1], [0.05, 1.3]], GREEN, 10); m.ball(x, 51.35, z, 0.24, GOLD, 12); m.rod(V(x, 51.5, z), V(x, finial, z), 0.03, GOLD, 6);
}

function west(m: Mason): void {
  const f = at(WEST, 0, 0, -Math.PI / 2), cy = 27.1, c = ellipse(0, cy, 1.72, 1.72, 32), g = tr(f, 0, cy); m.wall(f, [[-7.9, 14], [7.95, 14], [7.95, eave], [-7.9, eave]], [c], PLASTER); m.reveal(g, ellipse(0, 0, 1.72, 1.72, 32), 0, -0.55, TRIM); m.panel(g, ellipse(0, 0, 1.72, 1.72, 32), -0.5, GLASS); m.trim(g, ellipse(0, 0, 1.72, 1.72, 32), [[-0.1, -0.2], [0, 0.06], [0.16, 0.1], [0.3, 0.06], [0.36, 0]], TRIM, true);
  // růžice: osm plamének kolem středové růže
  const holes = [foil(0, 0, 0.36, 6, 4)]; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, s = Math.sin(a), k = Math.cos(a), P = (u: number, v: number): P2 => [k * u - s * v, s * u + k * v]; holes.push([[0.5, 0], [0.72, -0.17], [1.0, -0.31], [1.26, -0.3], [1.45, -0.14], [1.5, 0], [1.45, 0.14], [1.26, 0.3], [1.0, 0.31], [0.72, 0.17]].map(([u, v]) => P(u, v)), ellipse(0, 0, 0.15, 0.15, 8).map(([u, v]) => { const b = a + Math.PI / 8; return [u + 1.42 * Math.cos(b), v + 1.42 * Math.sin(b)] as P2; })); } m.fine(() => m.plate(tr(g, 0, 0, -0.25), ellipse(0, 0, 1.73, 1.73, 32), holes, -0.07, 0.07, TRIM)); m.far(() => { for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; m.rod(V(-1.7 * Math.cos(a), -1.7 * Math.sin(a), -0.25).applyMatrix4(g), V(1.7 * Math.cos(a), 1.7 * Math.sin(a), -0.25).applyMatrix4(g), 0.1, TRIM, 4); } });
  for (const z of [-7.1, 7.1]) { buttress(m, [WEST, z], [-1, 0], 1.45, true, PORCH.eave + 2); m.rod(V(WEST - 0.14, PORCH.top - 0.3, z * 0.87), V(WEST - 0.14, eave - 0.2, z * 0.87), 0.075, PIPE, 8); }
}

function porch(m: Mason): void {
  const { x, north, south, eave: low, top } = PORCH, f = at(x, 0, 0, -Math.PI / 2), back = WEST + 0.1, long = back - x, head = 3.8, door = roundArch(2.9, 4.15 - FOOT, 14), holes: P2[][] = [shift(door, 0, FOOT)];
  for (const u of [-5.1, 5.1]) {
    const o = gothicArch(1.6, 2.75, 0.62, 8), g = tr(f, u, 10.6); holes.push(shift(o, u, 10.6), [[u - 0.85, 5], [u + 0.85, 5], [u + 0.85, 6.8], [u - 0.85, 6.8]]); m.reveal(g, o, 0, -0.45, PORTAL, 0.08); m.panel(g, o, -0.42, GLASS); m.trim(g, jambs(o), [[-0.02, 0], [0, 0.03], [0.2, 0.03], [0.22, 0]], PORTAL);
    const q: P2[] = [[-0.85, 0], [0.85, 0], [0.85, 1.8], [-0.85, 1.8]], h = tr(f, u, 5); m.reveal(h, q, 0, -0.4, PLASTER); m.panel(h, q, -0.37, GLASS); m.trim(h, q, [[0, 0], [0, 0.03], [0.26, 0.03], [0.27, 0]], { ...PLASTER, color: '#eadfc2' }, true);
    m.fine(() => { for (let i = 1; i < 7; i++) block(m, g, -0.8, 0.8, i * 0.55 - 0.02, i * 0.55 + 0.02, -0.42, -0.37, IRON); for (const v of [-0.27, 0.27]) block(m, g, v - 0.02, v + 0.02, 0, 3.5, -0.42, -0.37, IRON); for (let i = 1; i < 8; i++) block(m, h, -0.85 + i * 0.2125 - 0.015, -0.85 + i * 0.2125 + 0.015, 0, 1.8, -0.16, -0.12, IRON); for (let i = 1; i < 8; i++) block(m, h, -0.85, 0.85, i * 0.225 - 0.015, i * 0.225 + 0.015, -0.17, -0.13, IRON); });
    // průduch vedle mozaiky
    const v = tr(f, u * 0.53, 12.8); m.trim(v, ellipse(0, 0, 0.18, 0.18, 12), [[0, 0], [0, 0.05], [0.06, 0.05], [0.07, 0]], PORTAL, true); m.panel(v, ellipse(0, 0, 0.18, 0.18, 12), 0.01, DARK);
  }
  m.wall(f, [[north, FOOT], [south, FOOT], [south, low], [north, low]], holes, PLASTER); block(m, f, north - 0.02, -2.05, FOOT, 0.75, 0, 0.05, BAND); block(m, f, 2.05, south + 0.02, FOOT, 0.75, 0, 0.05, BAND);
  for (const [z, yaw] of [[north, Math.PI], [south, 0]]) { const w = at((x + back) / 2, 0, z, yaw); m.wall(w, [[-long / 2, FOOT], [long / 2, FOOT], [long / 2, low], [-long / 2, low]], [], PLASTER); }
  m.course([[back, north], [x, north], [x, south], [back, south]].reverse() as P2[], [[0, 0], [0.05, 0.03], [0.07, 0.2], [0.2, 0.3], [0.24, 0.48], [0, 0.52]], low - 0.52, PLASTER, false);
  // pultová střecha s valbami
  { const o = 0.42, tip = 1.5, A = V(x - o, low, north - o), B = V(x - o, low, south + o), C = V(back, low, south + o), D = V(back, low, north - o), E = V(back, top, north + tip), G = V(back, top, south - tip); m.quad(A, B, G, E, OLD); m.tri(B, C, G, OLD); m.tri(D, A, E, OLD); m.rod(A, E, 0.09, OLD, 6); m.rod(B, G, 0.09, OLD, 6); m.rod(A, B, 0.08, PIPE, 6); const y = low + 1.9, u = x - o + (back - x + o) * 1.9 / (top - low), d = at(u, y, 0, -Math.PI / 2); block(m, d, -0.6, 0.6, -0.2, 0.72, -1.1, 0.1, OLD); block(m, d, -0.42, 0.42, 0, 0.6, 0.1, 0.115, DARK); block(m, d, -0.75, 0.75, 0.72, 0.82, -1.3, 0.3, OLD); }
  for (const z of [north + 0.35, south - 0.35]) m.rod(V(x - 0.12, 0.1, z), V(x - 0.12, low - 0.2, z), 0.075, PIPE, 8);
  // mozaika
  { const g = tr(f, 0, 12.15), Q = (a: number, b: number): P2[] => [[-a, -b], [a, -b], [a, b], [-a, b]]; m.panel(g, Q(1.95, 2.2), 0.04, { color: '#59636b', kind: KIND.paint, rough: 0.5 }); m.trim(g, Q(1.95, 2.2), [[-0.03, 0.04], [0, 0.1], [0.09, 0.1], [0.1, 0]], { ...PORTAL, color: '#4f5a50' }, true); m.trim(g, Q(1.42, 1.67), [[-0.02, 0.04], [0, 0.08], [0.07, 0.08], [0.09, 0.04]], GOLD, true); m.panel(g, Q(1.4, 1.65), 0.055, { ...GOLD, color: '#c39a3e', rough: 0.45 });
    m.fine(() => { for (let i = 0; i < 11; i++) for (const e of [-1, 1]) m.panel(tr(g, -1.7 + i * 0.34, e * 1.93), [[-0.1, 0], [0, -0.09], [0.1, 0], [0, 0.09]], 0.055, { ...GOLD, color: '#8fa0a8' }); for (let i = 0; i < 10; i++) for (const e of [-1, 1]) m.panel(tr(g, e * 1.68, -1.53 + i * 0.34), [[-0.09, 0], [0, -0.1], [0.09, 0], [0, 0.1]], 0.055, { ...GOLD, color: '#8fa0a8' }); }); }
  // náhrobní kartuše vlevo
  { const g = tr(f, -7.05, 7.9); m.plate(g, [[-0.6, -0.8], [0.6, -0.8], [0.85, -0.3], [0.7, 0.3], [0.85, 0.7], [0.4, 1.05], [-0.4, 1.05], [-0.85, 0.7], [-0.7, 0.3], [-0.85, -0.3]], [], 0, 0.14, PORTAL); m.mesh(new THREE.SphereGeometry(1, 14, 8), tr(g, 0, 0.1, 0.13).multiply(new THREE.Matrix4().makeScale(0.5, 0.62, 0.12)), PORTAL, true); m.fine(() => { for (const e of [-1, 1]) for (const [a, b, r] of [[0.62, 0.72, 0.24], [0.72, -0.2, 0.2], [0.5, -0.75, 0.22]]) volute(m, tr(g, e * a, b, 0.12), r, 0.14, PORTAL, 1.8, e); leaf(m, tr(g, 0, 0.9, 0.12), 0.5, 0.4, 0.12, PORTAL); }); }
  // portál: pilíře průchodu, oblouk s dřevěnou výplní, nástavec s volutami, jehlance a kříž
  for (const e of [-1, 1]) { const p = tr(f, e * 1.72, 0); block(m, p, e > 0 ? -0.42 : -0.38, e > 0 ? 0.38 : 0.42, FOOT, 0.5, -0.5, 0.3, PORTAL); block(m, p, e > 0 ? -0.42 : -0.34, e > 0 ? 0.34 : 0.42, 0.5, 4.0, -0.5, 0.22, PORTAL); block(m, p, e > 0 ? -0.46 : -0.4, e > 0 ? 0.4 : 0.46, 4.0, 4.22, -0.5, 0.32, PORTAL); m.fine(() => { for (let i = 0; i < 4; i++) block(m, p, -0.25, 0.25, 0.7 + i * 0.82, 1.38 + i * 0.82, 0.22, 0.25, PORTAL); }); block(m, p, e > 0 ? -0.28 : -0.34, e > 0 ? 0.34 : 0.28, 4.22, 6.1, 0, 0.14, PORTAL);
    // jehlanec s koulemi
    const o = V(e * 1.78, 0, 0.12).applyMatrix4(f); m.box(o.x, o.z, 0.42, 0.42, 6.55, 7.05, PORTAL); m.box(o.x, o.z, 0.5, 0.5, 7.05, 7.13, PORTAL); m.loft(o.x, o.z, [[0.2, 7.2], [0.05, 8.35]], 4, PORTAL); m.ball(o.x, 8.42, o.z, 0.09, PORTAL, 8); m.fine(() => { volute(m, tr(f, e * 1.18, 6.95, 0.1), 0.34, 0.16, PORTAL, 1.9, e); leaf(m, tr(f, e * 0.95, 6.6, 0.12), 0.3, 0.7, 0.08, PORTAL); }); }
  { const arc = roundArch(2.6, 4.2, 14).slice(2); extrude(m, f, [[1.42, 4.2], [1.42, 6.1], [-1.42, 6.1], [-1.42, 4.2], ...roundArch(2.66, 4.2, 14).slice(2).reverse()], [], 0, 0.1, PORTAL); m.trim(f, arc, [[-0.02, -0.4], [0, 0.14], [0.1, 0.2], [0.2, 0.14], [0.3, 0.2], [0.36, 0.1], [0.36, 0]], PORTAL); const cap = roundArch(2.62, 0.4, 14); m.panel(tr(f, 0, head), cap, -0.3, DOOR); block(m, f, -1.31, 1.31, head, head + 0.24, -0.42, -0.12, PORTAL); m.fine(() => { for (let i = -4; i <= 4; i++) { const h = Math.sqrt(1.3 ** 2 - (i * 0.27) ** 2); block(m, tr(f, i * 0.27, head + 0.4), -0.018, 0.018, 0, h - 0.02, -0.3, -0.24, IRON); } for (let i = 1; i < 4; i++) m.trim(tr(f, 0, 4.2), Array.from({ length: 13 }, (_, k): P2 => [Math.cos(k * Math.PI / 12) * i * 0.33, Math.sin(k * Math.PI / 12) * i * 0.33]), [[-0.015, -0.3], [-0.015, -0.23], [0.015, -0.23], [0.015, -0.3]], IRON); }); block(m, f, -0.17, 0.17, 5.35, 5.95, 0, 0.32, PORTAL); }
  m.trim(f, [[2.12, 6.1], [-2.12, 6.1]], [[0, 0], [0.06, 0.2], [0.14, 0.22], [0.2, 0.36], [0.34, 0.44], [0.4, 0.46], [0.46, 0]], PORTAL);
  { const o: P2[] = [[-0.85, 6.5], [0.85, 6.5], [0.72, 7.35], [-0.72, 7.35]], a = Array.from({ length: 11 }, (_, i): P2 => [0.68 * Math.cos(i * Math.PI / 10), 7.55 + 0.55 * Math.sin(i * Math.PI / 10)]); extrude(m, f, o, [], 0, 0.14, PORTAL); m.trim(f, [[0.8, 7.35], [-0.8, 7.35]], [[0, 0], [0.05, 0.2], [0.14, 0.28], [0.2, 0.28], [0.22, 0]], PORTAL); extrude(m, f, [[-0.68, 7.5], [0.68, 7.5], ...a], [], 0, 0.12, PORTAL); m.trim(f, a, [[-0.08, 0.1], [0, 0.24], [0.08, 0.24], [0.1, 0]], PORTAL); m.fine(() => { for (let i = 1; i < 10; i++) { const t = i * Math.PI / 10; m.rod(V(0.12 * Math.cos(t), 7.6 + 0.1 * Math.sin(t), 0.13).applyMatrix4(f), V(0.54 * Math.cos(t), 7.56 + 0.43 * Math.sin(t), 0.13).applyMatrix4(f), 0.03, PORTAL, 5, 0.05); } block(m, f, -0.4, 0.4, 6.75, 7.15, 0.14, 0.17, PORTAL); }); block(m, f, -0.06, 0.06, 8.1, 9.0, 0.02, 0.14, PORTAL); block(m, f, -0.24, 0.24, 8.62, 8.74, 0.02, 0.14, PORTAL); }
  // dveře na konci průchodu do kostela
  const dx = -18.12, g = at(dx, 0, 0, -Math.PI / 2); m.box((dx + WEST) / 2 + 0.1, -4.1, WEST - dx + 0.2, 4.8, FOOT, 6.9, PLASTER); m.box((dx + WEST) / 2 + 0.1, 4.1, WEST - dx + 0.2, 4.8, FOOT, 6.9, PLASTER); block(m, g, -1.7, 1.7, 4.4, 6.9, -0.3, 0.02, PLASTER); block(m, g, -1.7, 1.7, FOOT, 0.05, -0.3, 0.3, PORTAL); for (const e of [-1, 1]) { block(m, g, e > 0 ? 0.02 : -1.72, e > 0 ? 1.72 : -0.02, 0.05, 4.4, -0.1, 0.05, DOOR); m.fine(() => { for (let i = 0; i < 4; i++) block(m, g, e * 0.84 - 0.62, e * 0.84 + 0.62, 0.25 + i * 1.03, 1.1 + i * 1.03, 0.05, 0.1, DOOR); }); }
}

export function snowChurch(m: Mason): void { choir(m); west(m); porch(m); }
