// Kostel sv. Ignáce na Karlově náměstí v Ultra (Carlo Lurago, 1665–1678; portikus Pavel Ignác Bayer): sdružené pilastry s kompozitními
// hlavicemi, lososový vlys s rozvilinami, štuková kartuše nad oválným oknem, obelisky, svatozář ve štítu, pískovcový portikus se sochami
// a zvonice s cibulí. Rozměry sdílí s běžným modelem (svIgnac.ts), členění je z fotografií. Sochy a štuk jsou obecné, ne kopie děl.
import * as THREE from 'three';
import { IGNAC, IGNAC_HEIGHTS, porchRing } from '../../svIgnac';
import { COPPER, GLASS, GOLD, IRON, hipRoof } from './gothic';
import { extrude } from './josefov';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { BALUSTER, leaf, lettering, turned, volute } from './ornament';
import { FRAME, V, block, tr } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#e9e2d1', layer: LAYER.stucco, rough: 0.94, soot: 0.12 }, OCHRE: Stone = { color: '#cbb48d', layer: LAYER.stucco, rough: 0.92, soot: 0.24 }, SALMON: Stone = { color: '#cf8f6c', layer: LAYER.stucco, rough: 0.93, soot: 0.14 }, STUCCO: Stone = { color: '#a89470', rough: 0.9, soot: 0.36 };
const SAND: Stone = { color: '#94805c', rough: 0.92, soot: 0.36 }, RUSTIC: Stone = { color: '#a08a63', rough: 0.92, soot: 0.32 }, LEDGE: Stone = { color: '#6f6250', rough: 0.9, soot: 0.5 }, FIGURE: Stone = { color: '#574d41', rough: 0.88, soot: 0.5 }, BASE: Stone = { color: '#a3916f', kind: KIND.ashlar, rough: 0.92, soot: 0.4 };
const ROOF: Stone = { color: '#8c4a38', layer: LAYER.tile, rough: 0.88, soot: 0.16 }, GREEN: Stone = { ...COPPER, color: '#5f8b74' }, DOOR: Stone = { color: '#4a3827', layer: LAYER.wood, rough: 0.7, soot: 0.2 }, GILT: Stone = { ...GOLD, color: '#d9ad4e', rough: 0.35 }, LOUVRE: Stone = { color: '#3c3631', kind: KIND.louvre, rough: 0.85 };
const { face, axis, tx, tz } = IGNAC, H = IGNAC_HEIGHTS, F = at(face, 0, axis, -Math.PI / 2), FOOT = -3;
type M4 = THREE.Matrix4;
const turnZ = (f: M4, a: number): M4 => f.clone().multiply(new THREE.Matrix4().makeRotationZ(a));
const figure = (m: Mason, st: Statues, id: string, x: number, y: number, z: number, h: number, yaw: number, s: Stone): void => { const t = st.get(id)!, k = h / (t.max.y - t.min.y), f = at(x, y, z, yaw).multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(at(0, -t.min.y, 0)); m.fine(() => place(m, st, id, f, s)); m.far(() => place(m, st, `${id}~`, f, s)); };

/** kompozitní hlavice pilastru: akanty, voluty, festonek a abakus */
function capital(m: Mason, f: M4, w: number, y: number, h: number, d: number): void {
  const a = w / 2, g = tr(f, 0, y); block(m, g, -a, a, 0, h * 0.86, 0, d, SALMON); block(m, g, -a - 0.05, a + 0.05, -0.1, 0, 0, d + 0.05, WALL); block(m, g, -a - 0.14, a + 0.14, h * 0.86, h, 0, d + 0.16, STUCCO);
  m.fine(() => {
    for (const x of [-0.36, 0, 0.36]) leaf(m, tr(g, x * w, 0.02, d), w * 0.36, h * 0.42, 0.16, STUCCO); for (const e of [-1, 1]) { leaf(m, tr(g, e * w * 0.44, h * 0.26, d), w * 0.28, h * 0.5, 0.2, STUCCO); volute(m, tr(g, e * (a - 0.05), h * 0.7, d + 0.02), h * 0.17, 0.15, STUCCO, 1.8, e); }
    for (let i = 0; i < 5; i++) { const t = (i - 2) / 2; m.ball(...V(t * w * 0.27, h * (0.42 + 0.14 * t * t), d + 0.09).applyMatrix4(g).toArray(), h * (0.085 - 0.02 * Math.abs(t)), STUCCO, 7); }
    m.ball(...V(0, h * 0.74, d + 0.06).applyMatrix4(g).toArray(), h * 0.12, STUCCO, 8, 1.2);
  });
}
/** pilastr s patkou a hlavicí; `z` líc stěny, `d` vyložení */
function pilaster(m: Mason, x: number, w: number, y0: number, y1: number, cap: number, z: number, d: number): void {
  const f = tr(F, x, 0, z), a = w / 2; block(m, f, -a - 0.12, a + 0.12, y0, y0 + 0.4, 0, d + 0.12, WALL); block(m, f, -a - 0.06, a + 0.06, y0 + 0.4, y0 + 0.58, 0, d + 0.06, WALL); block(m, f, -a, a, y0 + 0.58, y1 - cap, 0, d, WALL); capital(m, f, w, y1 - cap, cap, d);
}
/** rozviliny vlysu: střídavé spirály s listy */
function scrolls(m: Mason, f: M4, x0: number, x1: number, y: number, h: number, s: Stone): void {
  const n = Math.max(2, Math.round((x1 - x0) / (h * 0.95))), c = (x1 - x0) / n;
  m.fine(() => { for (let i = 0; i < n; i++) { const e = i % 2 ? 1 : -1, g = tr(f, x0 + (i + 0.5) * c, y + h * (0.5 + 0.08 * e)); volute(m, g, h * 0.33, 0.07, s, 1.9, e); leaf(m, turnZ(tr(g, c * 0.36, e * h * 0.12), -e * 1.1), h * 0.34, h * 0.5, 0.06, s); leaf(m, turnZ(tr(g, -c * 0.3, -e * h * 0.26), e * 0.8), h * 0.26, h * 0.4, 0.05, s); } });
}
/** závěsný feston mezi dvěma body */
function festoon(m: Mason, f: M4, x0: number, x1: number, y: number, sag: number, r: number, s: Stone): void {
  const n = Math.max(6, Math.round((x1 - x0) / (r * 1.5))); m.fine(() => { for (let i = 0; i <= n; i++) { const t = i / n * 2 - 1, x = (x0 + x1) / 2 + t * (x1 - x0) / 2; m.ball(...V(x, y - sag * (1 - t * t), 0.05).applyMatrix4(f).toArray(), r * (1.25 - 0.55 * Math.abs(t)), s, 7); } for (const x of [x0, x1]) { leaf(m, turnZ(tr(f, x, y + r, 0), Math.PI), r * 2.2, r * 4.5, 0.05, s); } });
}
/** kasulové okno: šambrána, ostění, tabulky; `rise` výška oblouku */
function glazed(m: Mason, f: M4, x: number, y: number, w: number, h: number, rise: number, s: Stone, sill = true): P2[] {
  const o = rise ? roundArch(w, h - rise, 12, rise / (w / 2)) : [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]] as P2[], g = tr(f, x, y), a = w / 2; m.reveal(g, o, 0, -0.4, WALL, 0.08); m.panel(g, o, -0.38, GLASS); m.trim(g, jambs(o), FRAME, s); if (sill) { block(m, g, -a - 0.36, a + 0.36, -0.22, 0, 0, 0.22, s); }
  m.fine(() => { const nx = Math.max(2, Math.round(w / 0.4)), ny = Math.round(h / 0.45); for (let i = 1; i < nx; i++) { const u = -a + i * w / nx, top = h - rise + rise * Math.sqrt(Math.max(0, 1 - (u / a) ** 2)); block(m, g, u - 0.015, u + 0.015, 0, top, -0.38, -0.33, IRON); } for (let i = 1; i < ny; i++) { const v = i * h / ny, q = v < h - rise ? a : a * Math.sqrt(Math.max(0, 1 - ((v - h + rise) / rise) ** 2)); if (q > 0.1) block(m, g, -q, q, v - 0.015, v + 0.015, -0.38, -0.33, IRON); } });
  return shift(o, x, y);
}
/** kosočtverečné olovo oválného okna */
function lattice(m: Mason, g: M4, rx: number, ry: number, step: number): void {
  m.fine(() => { for (const e of [-1, 1]) for (let c = -rx - ry; c < rx + ry; c += step) { // přímka y = e·(x − c) oříznutá elipsou
    const A = 1 / rx ** 2 + 1 / ry ** 2, B = -2 * c / ry ** 2, D = B * B - 4 * A * (c * c / ry ** 2 - 1); if (D <= 0) continue; const p = (-B - Math.sqrt(D)) / 2 / A, q = (-B + Math.sqrt(D)) / 2 / A; if (q - p > 0.1) m.rod(V(p, e * (p - c), -0.34).applyMatrix4(g), V(q, e * (q - c), -0.34).applyMatrix4(g), 0.016, IRON, 4);
  } });
}
const CORNICE: Profile = [[0, 0], [0.08, 0.05], [0.1, 0.16], [0.24, 0.24], [0.28, 0.42], [0.62, 0.52], [0.66, 0.72], [0.8, 0.82], [0.86, 0.98], [0, 1.08]];
const ARCHITRAVE: Profile = [[0, 0], [0.08, 0], [0.08, 0.12], [0.16, 0.14], [0.18, 0.26], [0.26, 0.3], [0, 0.32]];
/** zlacená hvězda na kouli */
function orb(m: Mason, x: number, y: number, z: number, r: number): void { m.ball(x, y, z, r, SAND, 14); m.fine(() => { for (const [dz, dy] of [[1, 0], [-1, 0], [0, 1]]) { const p = V(x, y + dy * r * 1.05, z + dz * r * 1.05); m.rod(p, p.clone().add(V(0, dy * 0.12, dz * 0.12)), 0.03, GILT, 5); for (let i = 0; i < 4; i++) leaf(m, turnZ(at(x - 0.02, p.y + dy * 0.26, p.z + dz * 0.26, -Math.PI / 2), i * Math.PI / 2), 0.13, 0.27, 0.02, GILT); } }); }

function front(m: Mason, st: Statues): void {
  const outer = 13.65, mid = 9.32, z0 = 0.12, z1 = 0.5, z2 = 0.4;
  // dolní patro
  const side = [-10.05, 10.25].map((x) => { const g = tr(F, x, 0, z0), o = glazed(m, g, 0, 5.9, 0.95, 2.75, 0, OCHRE); m.trim(tr(g, 0, 8.95), [[0.78, 0], [0, 0.42], [-0.78, 0]], [[-0.04, 0], [-0.02, 0.12], [0.06, 0.2], [0.12, 0.2], [0.13, 0]], OCHRE); block(m, g, -0.8, 0.8, 8.84, 8.96, 0, 0.2, OCHRE); return shift(o, x, 0); });
  m.wall(F, [[-outer, FOOT], [outer, FOOT], [outer, 19.2], [-outer, 19.2]], side, WALL, z0); extrude(m, F, [[-mid, 1.2], [mid, 1.2], [mid, 19], [-mid, 19]], [], z0, z1, WALL);
  for (const [a, b, z] of [[-outer - 0.08, -mid, z0 + 0.3], [-mid - 0.1, mid + 0.1, z1 + 0.32], [mid, outer + 0.08, z0 + 0.3]]) { block(m, F, a, b, FOOT, 1.05, 0, z, BASE); block(m, F, a, b, 1.05, 1.2, 0, z - 0.08, SAND); }
  for (const x of [-12.8, -11.4, 11.6, 13]) pilaster(m, x, 1.14, 1.2, 16.45, 1.4, z0, 0.24); for (const x of [-8.4, -6.5, 6.5, 8.4]) pilaster(m, x, 1.4, 1.2, 16.45, 1.4, z1, 0.26);
  // kladí obíhá průčelí i bok do Ječné, nad dvojicemi pilastrů vystupuje
  const W = (x: number, z: number): P2 => [face - z, axis + x], b1 = 5.6, path: P2[] = [[face + 1.2, 9.05], W(outer + 0.1, z0 + 0.26), W(mid + 0.12, z0 + 0.26), W(mid + 0.12, z1 + 0.3), W(b1, z1 + 0.3), W(b1, z1 + 0.06), W(-b1, z1 + 0.06), W(-b1, z1 + 0.3), W(-mid - 0.12, z1 + 0.3), W(-mid - 0.12, z0 + 0.26), W(-outer - 0.15, z0 + 0.26), [23.1, -18.4]];
  m.course(path, ARCHITRAVE, 16.45, OCHRE, false); m.course(path, [[0, 0], [0.02, 0], [0.02, 1.1]], 16.75, SALMON, false); m.course(path, CORNICE, 17.82, OCHRE, false); m.course(path, [[0.86, 0], [0.9, 0.05], [0, 0.32]], 18.8, LEDGE, false);
  for (const [a, b, z] of [[-outer, -mid - 0.3, z0 + 0.28], [-mid, -b1 - 0.1, z1 + 0.32], [-b1 + 0.1, b1 - 0.1, z1 + 0.08], [b1 + 0.1, mid, z1 + 0.32], [mid + 0.3, outer, z0 + 0.28]]) scrolls(m, tr(F, 0, 0, z), a, b, 16.85, 0.92, STUCCO);
  // atikový pás a horní patro
  extrude(m, F, [[-outer + 0.1, 19], [outer - 0.1, 19], [outer - 0.1, 21.6], [-outer + 0.1, 21.6]], [], -0.9, 0.1, WALL);
  const oval = ellipse(0, 24.35, 2.2, 1.48, 36); extrude(m, F, [[-mid, 19], [mid, 19], [mid, 31.9], [-mid, 31.9]], [oval], -0.9, z2, WALL);
  for (const e of [-1, 1]) {
    for (const [x, w] of [[12.9, 1.05], [11.05, 1.6]]) block(m, F, e * x - w / 2, e * x + w / 2, 19.1, 21.6, 0, 0.3, WALL); block(m, F, e > 0 ? mid : -outer - 0.05, e > 0 ? outer + 0.05 : -mid, 21.6, 21.95, -1, 0.5, LEDGE);
    // obelisk s hvězdou a váza
    const [ox, oz] = [face + 0.35, axis + e * 10.75]; m.box(ox, oz, 1.15, 1.15, 21.95, 22.8, SAND); m.box(ox, oz, 1.3, 1.3, 22.8, 22.92, LEDGE); for (const a of [-1, 1]) for (const b of [-1, 1]) m.ball(ox + a * 0.3, 23, oz + b * 0.3, 0.1, SAND, 7); m.loft(ox, oz, [[0.62, 23.08], [0.13, 27.5]], 4, SAND); m.loft(ox, oz, [[0.13, 27.5], [0.01, 27.65]], 4, SAND); m.fine(() => { for (let i = 0; i < 4; i++) leaf(m, turnZ(at(ox - 0.02, 27.95, oz, -Math.PI / 2), i * Math.PI / 2), 0.16, 0.36, 0.02, GILT); });
    const vz = axis + e * 12.95; m.box(ox, vz, 0.95, 0.95, 21.95, 22.55, SAND); turned(m, ox, vz, 22.55, [[0.3, 0], [0.32, 0.08], [0.14, 0.2], [0.16, 0.3], [0.44, 0.52], [0.52, 0.85], [0.46, 1.05], [0.36, 1.15], [0.5, 1.28], [0.42, 1.36], [0, 1.42]], SAND, 14); m.fine(() => { for (const s of [-1, 1]) volute(m, at(ox, 23.5, vz + s * 0.52, -Math.PI / 2), 0.17, 0.14, SAND, 1.6, s); for (let i = 0; i < 8; i++) leaf(m, at(ox, 22.86, vz, i * Math.PI / 4).multiply(at(0, 0, 0.3)), 0.2, 0.42, 0.1, SAND); });
    // vyduté křídlo
    const arc = Array.from({ length: 9 }, (_, i): P2 => { const a = i / 8 * Math.PI / 2; return [e * (mid + 1.35 * (1 - Math.sin(a))), 21.95 + 2.6 * (1 - Math.cos(a))]; }).reverse(); extrude(m, F, [[e * (mid - 0.1), 21.9], ...arc.reverse(), [e * (mid - 0.1), 24.55]], [], -0.7, 0.05, WALL); m.trim(F, e > 0 ? arc : [...arc].reverse(), e > 0 ? [[-0.02, -0.7], [-0.02, 0.12], [0.12, 0.12], [0.12, -0.7]] : [[-0.02, -0.7], [-0.02, 0.12], [0.12, 0.12], [0.12, -0.7]], OCHRE);
    for (const x of [6.5, 8.4]) { block(m, F, e * x - 0.82, e * x + 0.82, 19.1, 21.75, 0, z2 + 0.32, WALL); block(m, F, e * x - 0.95, e * x + 0.95, 21.75, 22.05, 0, z2 + 0.5, LEDGE); pilaster(m, e * x, 1.3, 22.05, 29.75, 1.3, z2, 0.24); }
    block(m, F, e > 0 ? 7.32 : -7.58, e > 0 ? 7.58 : -7.32, 19.9, 21.5, 0, z2 + 0.05, SALMON); m.fine(() => leaf(m, tr(F, e * 7.45, 20.2, z2 + 0.05), 0.24, 0.9, 0.06, STUCCO));
    // závěsy vedle okna
    m.fine(() => { const g = tr(F, e * 4.35, 0, z2); m.rod(V(0, 26.7, 0.05).applyMatrix4(g), V(0, 22.5, 0.05).applyMatrix4(g), 0.045, STUCCO, 6); for (const [y, r] of [[25.1, 0.3], [23.5, 0.34]]) { for (let i = 0; i < 8; i++) { const a = i * 0.8; m.ball(...V(Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, 0.08).applyMatrix4(g).toArray(), r * 0.42, STUCCO, 7); } m.ball(...V(0, y, 0.16).applyMatrix4(g).toArray(), r * 0.5, STUCCO, 8); leaf(m, turnZ(tr(g, 0, y - r * 0.7, 0.03), Math.PI), 0.42, 0.75, 0.12, STUCCO); } for (const s of [-1, 1]) volute(m, tr(g, s * 0.24, 26.75, 0), 0.2, 0.1, STUCCO, 1.6, s); });
  }
  // římsa pod štítem
  const up: P2[] = [[face + 2, axis + mid + 0.05], W(mid + 0.05, z2 + 0.05), W(mid + 0.05, z2 + 0.28), W(b1, z2 + 0.28), W(b1, z2 + 0.04), W(-b1, z2 + 0.04), W(-b1, z2 + 0.28), W(-mid - 0.05, z2 + 0.28), W(-mid - 0.05, z2 + 0.05), [face + 2, axis - mid - 0.05]];
  m.course(up, ARCHITRAVE, 29.75, OCHRE, false); m.course(up, [[0, 0], [0.02, 0], [0.02, 0.62]], 30.05, WALL, false); m.course(up, CORNICE, 30.65, OCHRE, false); m.course(up, [[0.86, 0], [0.9, 0.05], [0, 0.2]], 31.62, LEDGE, false);
  // štít
  extrude(m, F, [[-9.9, 31.7], [9.9, 31.7], [0, 36.2]], [], -0.9, z2, WALL); m.trim(F, [[10.4, 31.72], [0, 36.42], [-10.4, 31.72]], [[-0.62, z2], [-0.56, z2 + 0.1], [-0.42, z2 + 0.14], [-0.34, z2 + 0.4], [-0.12, z2 + 0.6], [0.02, z2 + 0.95], [0.1, z2 + 0.95], [0.1, -0.95]], OCHRE); m.trim(F, [[10.45, 31.82], [0, 36.54], [-10.45, 31.82]], [[0, z2 + 1], [0.06, z2 + 1], [0.08, -1]], LEDGE);
  m.trim(F, [[-5.4, 32.45], [5.4, 32.45], [0, 34.9]], [[-0.14, z2], [-0.12, z2 + 0.08], [0, z2 + 0.08], [0.02, z2]], OCHRE, true); m.fine(() => { lettering(m, tr(F, 0, 33.55, z2 + 0.01), 'MAIORI', 0.34, GILT, 0.13); lettering(m, tr(F, 0, 33.05, z2 + 0.01), 'DEI GLORIA', 0.34, GILT, 0.13); });
  for (const x of [-8.8, -7, 7, 8.8]) { const y = 36.45 - Math.abs(x) * 0.452; m.box(face - 0.1, axis + x, 0.8, 0.8, y - 0.5, y + 0.55, SAND); m.box(face - 0.1, axis + x, 0.95, 0.95, y + 0.55, y + 0.68, LEDGE); orb(m, face - 0.1, y + 1.12, axis + x, 0.47); }
  // světec se svatozáří
  m.box(face - 0.1, axis, 1, 1, 36, 37, SAND); figure(m, st, 'kniha', face - 0.15, 37, axis, 2.5, -Math.PI / 2, FIGURE); { const g = at(face + 0.12, 38.2, axis, -Math.PI / 2), o = ellipse(0, 0, 1.2, 1.38, 32); m.plate(g, o, [ellipse(0, 0, 0.98, 1.14, 32)], -0.04, 0.04, GILT, true); m.reveal(g, o, -0.04, 0.04, GILT); for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; const q = turnZ(tr(g, 1.18 * Math.cos(a), 1.36 * Math.sin(a)), a - Math.PI / 2); m.panel(q, [[-0.13, -0.05], [0.13, -0.05], [0.1, 0.16], [0, 0.44], [-0.1, 0.16]], 0.02, GILT); m.panel(q.clone().multiply(at(0, 0, 0, Math.PI)), [[-0.13, -0.05], [0.13, -0.05], [0.1, 0.16], [0, 0.44], [-0.1, 0.16]], 0.02, GILT); } m.fine(() => { for (const a of [0.35, 2.8, 3.5, 5.9]) m.rod(V(0.98 * Math.cos(a), 1.14 * Math.sin(a), 0).applyMatrix4(g), V(0.3 * Math.cos(a), 0.3 * Math.sin(a), 0).applyMatrix4(g), 0.025, IRON, 5); }); }
  window0(m, st, tr(F, 0, 0, z2));
}

/** oválné okno a štuková výzdoba horního patra */
function window0(m: Mason, st: Statues, f: M4): void {
  const g = tr(f, 0, 24.35), oval = ellipse(0, 0, 2.2, 1.48, 36); m.reveal(g, oval, 0, -0.38, WALL, 0.12); m.panel(g, oval, -0.36, GLASS); lattice(m, g, 2.08, 1.36, 0.36);
  m.trim(g, oval, [[-0.02, 0], [0, 0.12], [0.1, 0.18], [0.26, 0.12], [0.3, 0.2], [0.42, 0.18], [0.46, 0]], OCHRE, true);
  // uchatý rám s volutami
  for (const e of [-1, 1]) { block(m, g, e > 0 ? 2.75 : -3.0, e > 0 ? 3.0 : -2.75, -1.35, 1.9, 0, 0.12, OCHRE); m.fine(() => { for (let i = 0; i < 7; i++) leaf(m, tr(g, e * 2.87, -1.2 + i * 0.42, 0.12), 0.24, 0.42, 0.06, STUCCO); volute(m, tr(g, e * 2.9, -1.55), 0.36, 0.22, STUCCO, 2, e); leaf(m, turnZ(tr(g, e * 2.3, -1.55), e * 0.9), 0.4, 0.75, 0.1, STUCCO); leaf(m, turnZ(tr(g, e * 1.7, -1.72), e * 1.4), 0.34, 0.65, 0.08, STUCCO); leaf(m, turnZ(tr(g, e * 2.35, 1.25), -e * 0.6), 0.45, 0.7, 0.1, STUCCO); }); }
  block(m, g, -3.05, 3.05, -1.92, -1.78, 0, 0.14, OCHRE);
  // festony na lososovém poli
  { const b = tr(f, 0, 20.75); m.panel(b, [[-5, -0.62], [5, -0.62], [5, 0.62], [-5, 0.62]], 0.02, SALMON); m.trim(b, [[-5, -0.62], [5, -0.62], [5, 0.62], [-5, 0.62]], [[-0.02, 0], [0, 0.07], [0.12, 0.07], [0.14, 0]], OCHRE, true); for (const [a, c] of [[-4.8, -3.3], [-3.1, -1.0], [1.0, 3.1], [3.3, 4.8]]) festoon(m, tr(b, 0, 0, 0.04), a, c, 0.4, 0.55, 0.13, STUCCO); m.fine(() => { m.ball(...V(0, 0.22, 0.12).applyMatrix4(b).toArray(), 0.24, STUCCO, 12, 1.2); for (const e of [-1, 1]) { volute(m, tr(b, e * 0.55, 0.12, 0.02), 0.3, 0.16, STUCCO, 2, e); leaf(m, turnZ(tr(b, e * 0.2, 0.3, 0.03), -e * 1.2), 0.32, 0.75, 0.1, STUCCO); leaf(m, turnZ(tr(b, e * 0.25, -0.1, 0.03), Math.PI + e * 0.6), 0.3, 0.6, 0.1, STUCCO); } }); }
  // kartuše s monogramem, nad ní hlavička, po stranách andělé
  const c = tr(f, 0, 27.75); m.plate(c, [[-1.9, -1.15], [1.9, -1.15], [2.6, -0.4], [2.35, 0.5], [2.5, 1.0], [1.5, 1.1], [0.9, 1.75], [-0.9, 1.75], [-1.5, 1.1], [-2.5, 1.0], [-2.35, 0.5], [-2.6, -0.4]], [], 0, 0.16, STUCCO);
  m.mesh(new THREE.SphereGeometry(1, 20, 10), tr(c, 0, 0.12, 0.16).multiply(new THREE.Matrix4().makeScale(1.18, 0.86, 0.14)), WALL, true); m.trim(c, ellipse(0, 0.12, 1.2, 0.88, 28), [[-0.03, 0.16], [0, 0.32], [0.12, 0.36], [0.2, 0.16]], STUCCO, true);
  m.fine(() => {
    lettering(m, tr(c, 0, 0.12, 0.31), 'IHS', 0.72, GILT, 0.15); m.rod(V(0, 0.42, 0.32).applyMatrix4(c), V(0, 0.82, 0.3).applyMatrix4(c), 0.035, GILT, 5); m.rod(V(-0.15, 0.66, 0.31).applyMatrix4(c), V(0.15, 0.66, 0.31).applyMatrix4(c), 0.035, GILT, 5);
    for (const e of [-1, 1]) { for (const [x, y, r, d] of [[1.55, 0.85, 0.42, 1], [2.15, 0.2, 0.36, -1], [1.7, -0.75, 0.5, 1], [0.75, 1.42, 0.36, -1], [2.75, -0.75, 0.34, -1], [2.7, 0.95, 0.3, 1]]) volute(m, tr(c, e * x, y, 0.14), r, 0.2, STUCCO, 2, e * d); for (const [x, y, a, w, h] of [[0.5, -1.0, 2.6, 0.5, 0.8], [1.1, -1.0, 2.2, 0.45, 0.8], [2.3, -0.9, 2, 0.45, 0.9], [2.4, 0.7, -0.9, 0.45, 0.8], [1.2, 1.2, -0.6, 0.4, 0.7]]) leaf(m, turnZ(tr(c, e * x, y, 0.14), e * a), w, h, 0.16, STUCCO); }
    m.ball(...V(0, 1.62, 0.25).applyMatrix4(c).toArray(), 0.27, STUCCO, 14, 1.15); for (const e of [-1, 1]) for (let i = 0; i < 3; i++) leaf(m, turnZ(tr(c, e * 0.2, 1.5, 0.2), -e * (1 + i * 0.35)), 0.24, 0.85 - i * 0.1, 0.08, STUCCO); leaf(m, tr(c, 0, 1.75, 0.1), 0.5, 0.5, 0.1, STUCCO);
    volute(m, tr(c, 0, -1.55, 0.1), 0.26, 0.2, STUCCO, 1.5, 1);
  });
  for (const e of [-1, 1]) { const t = st.get('andel')!, big = 2.1 / (t.max.y - t.min.y), small = 1.15 / (t.max.y - t.min.y); place(m, st, 'andel~', turnZ(tr(c, e * 4.55, -1.0, 0.22), e * 0.5).multiply(new THREE.Matrix4().makeRotationY(-e * 0.7)).multiply(new THREE.Matrix4().makeScale(big, big, big * 0.7)), STUCCO); place(m, st, 'andel~', turnZ(tr(c, e * 2.95, -1.35, 0.2), -e * 0.25).multiply(new THREE.Matrix4().makeScale(small, small, small)), STUCCO); }
}

// ---- portikus --------------------------------------------------------------------------------------------------------
/** ionský sloup s podstavcem; `drums` = prstencová bosáž */
function column(m: Mason, x: number, z: number, y1: number, drums: boolean): void {
  const r = 0.4, y = 1.35; m.box(x, z, 1.02, 1.02, FOOT, 0.22, SAND); m.box(x, z, 0.92, 0.92, 0.22, 1.15, SAND); m.box(x, z, 1.04, 1.04, 1.15, y, SAND); turned(m, x, z, y, [[r * 1.35, 0], [r * 1.35, 0.1], [r * 1.18, 0.14], [r * 1.24, 0.24], [r * 1.05, 0.3]], SAND, 18); m.loft(x, z, [[r * 1.03, y + 0.3], [r, y + 2], [r * 0.87, y1 - 0.62]], 18, RUSTIC, 0, true);
  if (drums) for (let v = y + 0.45; v < y1 - 1; v += 0.78) turned(m, x, z, v, [[r * 1.02, 0], [r * 1.15, 0.03], [r * 1.15, 0.42], [r * 1.02, 0.45]], SAND, 18);
  turned(m, x, z, y1 - 0.62, [[r * 0.95, 0], [r * 0.95, 0.07], [r * 0.87, 0.08], [r * 0.87, 0.28], [r * 1.12, 0.38]], SAND, 18); m.box(x, z, 1.02, 1.02, y1 - 0.18, y1, SAND);
  m.fine(() => { for (let i = 0; i < 4; i++) { const f = at(x, y1 - 0.34, z, i * Math.PI / 2 + Math.PI / 4).multiply(at(0, 0, 0.5)); for (const e of [-1, 1]) volute(m, f.clone().multiply(new THREE.Matrix4().makeRotationY(e * 0.7)).multiply(at(e * 0.1, 0, 0)), 0.2, 0.14, SAND, 1.9, e); m.ball(...V(0, 0.02, 0.02).applyMatrix4(at(x, y1 - 0.3, z, i * Math.PI / 2).multiply(at(0, 0, 0.42))).toArray(), 0.1, SAND, 7); } });
}
function porch(m: Mason, st: Statues): void {
  const X = -30.85, P = at(X, 0, axis + 0.1, -Math.PI / 2), t = 0.9, u = (z: number) => z - axis - 0.1, bays = [[-9.8, -7.75, 4.7, 5.75], [-6.9, -2.3, 4.8, 7.05], [-1.4, 0.5, 4.75, 5.7]] as const, top = 7.5;
  const holes = bays.map(([a, b, s, c]) => shift(roundArch(b - a, s + 2.9, 14, (c - s) / ((b - a) / 2)), u((a + b) / 2), -2.9)); extrude(m, P, [[u(-10.6), FOOT], [u(1.3), FOOT], [u(1.3), top], [u(-10.6), top]], holes, -t, 0, WALL);
  bays.forEach(([a, b, s, c], i) => { const w = b - a, k = u((a + b) / 2), arc = roundArch(w, s, 14, (c - s) / (w / 2)).slice(2).map(([p, q]): P2 => [p + k, q]); m.trim(P, arc, [[0, 0], [0, 0.07], [0.1, 0.1], [0.24, 0.06], [0.28, 0]], WALL);
    for (const e of [-1, 1]) { block(m, P, e > 0 ? k + w / 2 - 0.05 : k - w / 2 - 0.3, e > 0 ? k + w / 2 + 0.3 : k - w / 2 + 0.05, s - 0.22, s, -0.3, 0.14, SAND); block(m, P, e > 0 ? k + w / 2 : k - w / 2 - 0.26, e > 0 ? k + w / 2 + 0.26 : k - w / 2, FOOT, s - 0.22, 0, 0.07, RUSTIC); }
    if (i === 1) { block(m, P, k - 0.28, k + 0.28, c - 0.05, c + 0.62, 0, 0.26, SAND); m.fine(() => { m.ball(...V(k, c + 0.25, 0.3).applyMatrix4(P).toArray(), 0.2, SAND, 10, 1.2); volute(m, tr(P, k, c + 0.62, 0.26), 0.17, 0.12, SAND, 1.5, 1); }); return; }
    // kartuše nad bočním obloukem
    m.mesh(new THREE.SphereGeometry(1, 14, 8), tr(P, k, 6.55, 0.02).multiply(new THREE.Matrix4().makeScale(0.26, 0.36, 0.09)), SALMON, true); m.trim(P, ellipse(k, 6.55, 0.28, 0.38, 18), [[0, 0], [0, 0.1], [0.08, 0.12], [0.1, 0]], STUCCO, true); m.fine(() => { for (const e of [-1, 1]) for (const v of [-0.4, 0.4]) volute(m, tr(P, k + e * 0.25, 6.55 + v, 0.04), 0.13, 0.08, STUCCO, 1.6, e); leaf(m, tr(P, k, 6.92, 0.04), 0.3, 0.32, 0.08, STUCCO); }); });
  // nároží, boky a pilíře
  const bands = (plan: P2[], y0: number, y1: number): void => { const n = Math.round((y1 - y0) / 0.56), h = (y1 - y0) / n; for (let i = 0; i < n; i++) m.course(plan, [[0, 0.02], [0.05, 0.04], [0.05, h - 0.04], [0, h - 0.02]], y0 + i * h, i % 2 ? RUSTIC : SAND); };
  for (const c of [[-29.4, -12.1, -28.6, -12.1, -28.6, -10.9, -29.9, -9.8, -30.95, -9.8, -30.9, -10.9], [-29.4, 3.3, -30.9, 1.75, -30.95, 0.5, -29.9, 0.5, -28.6, 2.1, -28.6, 3.3]]) { const plan = Array.from({ length: c.length / 2 }, (_, i): P2 => [c[2 * i], c[2 * i + 1]]); m.prism(plan, FOOT, top, RUSTIC); bands(plan, 1.2, 6.6); m.course(plan, [[0, 0], [0.12, 0.05], [0.12, 1.05], [0, 1.15]], 0, SAND); m.course(plan, [[0, 0], [0.06, 0.04], [0.14, 0.22], [0, 0.26]], 6.62, SAND); }
  for (const [z0, z1, yaw] of [[-12.6, -12, Math.PI], [2.8, 3.4, 0]] as const) { const f = at(-27, 0, yaw ? z0 : z1, yaw), s = yaw ? -1 : 1, x = (v: number) => s * (v + 27), a = Math.min(x(face), x(-29.2)), b = Math.max(x(face), x(-29.2)), o = shift(roundArch(2.5, 4.6 + 2.9, 14, 0.96), x(-27.45), -2.9); extrude(m, f, [[a, FOOT], [b, FOOT], [b, top], [a, top]], [o], -(z1 - z0), 0, WALL); m.trim(f, roundArch(2.5, 4.6, 14, 0.96).slice(2).map(([p, q]): P2 => [p + x(-27.45), q]), [[0, 0], [0, 0.07], [0.1, 0.1], [0.24, 0.06], [0.28, 0]], WALL); for (const e of [-1, 1]) block(m, f, x(-27.45) + (e > 0 ? 1.2 : -1.5), x(-27.45) + (e > 0 ? 1.5 : -1.2), 4.38, 4.6, -0.3, 0.12, SAND); }
  for (const z of [-10.35, -7.3, -1.85, 1.1]) column(m, X - 0.6, z, 7.5, z < -9 || z > 0);
  // kladí s výstupky nad sloupy, římsa a deska
  const ring = porchRing(0.05), plan = Array.from({ length: ring.length / 2 }, (_, i): P2 => [ring[2 * i], ring[2 * i + 1]]).reverse(); m.prism(plan, top, 8.5, SAND, true, true); m.course(plan, [[0.02, 0], [0.1, 0.02], [0.1, 0.16], [0.02, 0.2], [0.02, 0.62], [0.16, 0.68], [0.2, 0.78], [0.5, 0.86], [0.56, 1.0], [0, 1.08]], top, SAND, false);
  for (const z of [-10.35, -7.3, -4.58, -1.85, 1.1]) { const w = z === -4.58 ? 0.4 : 0.55, x0 = X - 1.12; m.box(X - 0.55, z, 1.14, w * 2, top, 8.18, SAND); m.course([[X - 0.1, z + w], [x0, z + w], [x0, z - w], [X - 0.1, z - w]], [[0, 0], [0.04, 0.02], [0.08, 0.12], [0.34, 0.2], [0.4, 0.36], [0, 0.44]], 8.14, LEDGE, false); }
  m.fine(() => { for (let z = -11; z < 2; z += 0.17) if (![-10.35, -7.3, -4.58, -1.85, 1.1].some((c) => Math.abs(c - z) < 0.62)) block(m, P, u(z), u(z) + 0.09, 8.2, 8.34, 0.1, z > -7.7 && z < -1.5 ? 0.86 : 0.36, SAND); });
  // přerušený segmentový štít
  const g = tr(P, u(-4.58), 0), arc = (r0: number, r1: number, n: number): P2[] => Array.from({ length: n + 1 }, (_, i) => { const x = r0 + (r1 - r0) * i / n; return [x, 8.6 + 1.55 * Math.sqrt(Math.max(0, 1 - (x / 3.55) ** 2)) - 0.15]; }), PR: Profile = [[-0.32, 0], [-0.3, 0.1], [-0.18, 0.14], [-0.14, 0.36], [0, 0.44], [0.08, 0.44], [0.12, -0.7]];
  extrude(m, g, [[-3.4, 8.5], [3.4, 8.5], ...arc(3.3, -3.3, 16)], [], -0.3, 0.1, WALL); m.trim(tr(g, 0, 0, 0.12), arc(1.7, -1.7, 10), PR, LEDGE); for (const e of [-1, 1]) { const p = arc(e > 0 ? 3.5 : -1.7, e > 0 ? 1.7 : -3.5, 8); m.trim(tr(g, 0, 0, 0.62), p, PR, LEDGE); extrude(m, g, [[e * 1.75, 8.5], [e * 3.45, 8.5], ...(e > 0 ? p : [...p].reverse()).slice(0, -1).map(([x, y]): P2 => [x, y - 0.2]), [e * 1.75, 9.75]], [], 0, 0.62, SAND); }
  // balustrády
  const rail = (a: P2, b: P2): void => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]), c: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; m.box(c[0], c[1], l, 0.36, 8.52, 8.72, SAND, yaw); m.box(c[0], c[1], l, 0.4, 9.45, 9.64, LEDGE, yaw); const n = Math.round(l / 0.32); for (let i = 0; i < n; i++) { const s = (i + 0.5) / n, x = a[0] + (b[0] - a[0]) * s, z = a[1] + (b[1] - a[1]) * s; m.fine(() => turned(m, x, z, 8.72, BALUSTER, SAND, 8, 0.73)); m.far(() => m.box(x, z, 0.14, 0.14, 8.72, 9.45, SAND, yaw)); } };
  const stands: [number, number, string, number][] = [[-28.9, -12.15, 'josef', 1.1], [-30.75, -10.75, 'biskup', 0.7], [X - 0.35, -7.3, 'kniha', 0.25], [X - 0.3, -4.58, 'salvator', 0], [X - 0.35, -1.85, 'svetice', -0.25], [-30.75, 1.6, 'kral', -0.7], [-28.9, 3.2, 'biskup', -1.1]];
  rail([-30.75, -10.3], [X + 0.1, -8]); rail([X + 0.1, -1.2], [-30.75, 1.1]); for (const [z, y] of [[-12.35, -1], [3.35, 1]]) { rail([-28.4, z], [face + 0.2, z + y * 0.2]); } rail([-30.45, -11.05], [-29.3, -12]); rail([-30.45, 1.95], [-29.3, 3.05]);
  stands.forEach(([x, z, id, yaw], i) => { const y = i === 3 ? 10 : i === 2 || i === 4 ? 9.95 : 9.62; m.box(x, z, 0.72, 0.72, 8.5, y, SAND); m.box(x, z, 0.86, 0.86, y, y + 0.14, LEDGE); m.box(x, z, 0.6, 0.6, y + 0.14, y + 0.3, SAND); figure(m, st, id, x, y + 0.3, z, i === 3 ? 2.35 : 2.15, -Math.PI / 2 - yaw * 0.8, FIGURE); if (i === 2 || i === 4) m.fine(() => { for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; m.ball(x + 0.2 * Math.cos(a), y + 2.5, z + 0.2 * Math.sin(a), 0.025, GILT, 5); } }); });
  // portály pod portikem
  for (const [z, w, h] of [[-8.8, 1.5, 3.4], [-4.6, 2.2, 4.2], [-0.45, 1.5, 3.4]]) { const d = tr(F, z - axis, 0.2, 0.5), a = w / 2, main = w > 2; block(m, d, -a, a, 0, h, 0, 0.05, DOOR); m.trim(d, [[a, 0], [a, h], [-a, h], [-a, 0]], [[0, 0], [0, 0.14], [0.1, 0.2], [0.26, 0.2], [0.3, 0]], OCHRE); block(m, d, -a - 0.45, a + 0.45, h + 0.42, h + 0.62, 0, 0.4, OCHRE); block(m, d, -0.04, 0.04, 0, h, 0.05, 0.1, DOOR); m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 4; i++) block(m, d, e * a / 2 - a * 0.33, e * a / 2 + a * 0.33, 0.2 + i * h / 4.2, 0.2 + i * h / 4.2 + h / 5.5, 0.05, 0.1, DOOR); }); if (main) { block(m, d, -a, a, h - 1.1, h, 0.05, 0.08, GLASS); m.trim(tr(d, 0, h + 0.7), [[a + 0.35, 0], [a * 0.8, 0.42], [a * 0.45, 0.72]], [[-0.08, 0], [-0.04, 0.24], [0.1, 0.3], [0.14, 0]], OCHRE); m.trim(tr(d, 0, h + 0.7), [[-a * 0.45, 0.72], [-a * 0.8, 0.42], [-a - 0.35, 0]], [[-0.08, 0], [-0.04, 0.24], [0.1, 0.3], [0.14, 0]], OCHRE); m.fine(() => { for (const e of [-1, 1]) volute(m, tr(d, e * (a + 0.42), h + 0.2, 0.2), 0.22, 0.2, OCHRE, 1.7, e); }); } else { block(m, d, -a * 0.7, a * 0.7, h + 0.75, h + 1.35, 0, 0.05, GLASS); } }
  for (let i = 0; i < 3; i++) m.box((X + face) / 2 - 0.3 + 0.18 * i, axis + 0.1, 7.4 - 0.3 * i, 13.4 - 0.5 * i, i ? 0.07 * i : FOOT, 0.07 * (i + 1), SAND);
}

// ---- boky a zvonice --------------------------------------------------------------------------------------------------
function body(m: Mason): void {
  const N = at(0, 0, -18.25, Math.PI), xs = [-19.6, -11.7, -3.8, 4.1, 12, 19.9], up = at(0, 0, -13.1, Math.PI), S = at(0, 0, 3.6), so = at(0, 0, 9.05);
  m.wall(N, [[-23.1, FOOT], [24.8, FOOT], [24.8, 19], [-23.1, 19]], xs.flatMap((x) => [glazed(m, N, -x, 12.0, 2.35, 4.0, 1.05, OCHRE), glazed(m, N, -x, 7.1, 2.1, 3.4, 0.95, OCHRE)]), WALL); block(m, N, -23.1, 24.9, FOOT, 1.05, 0, 0.3, BASE); block(m, N, -23.1, 24.9, 1.05, 1.2, 0, 0.22, SAND);
  for (const x of xs.slice(0, 5)) { const f = tr(N, -x - 3.95, 0); block(m, f, -1, 1, 1.2, 15, 0, 0.14, WALL); capital(m, f, 2, 15, 1.45, 0.14); } for (const x of [-23.7, 22.4]) { const f = tr(N, -x, 0); block(m, f, -0.6, 0.6, 1.2, 15, 0, 0.14, WALL); capital(m, f, 1.2, 15, 1.45, 0.14); }
  m.wall(so, [[-24.8, FOOT], [23.1, FOOT], [23.1, 19], [-24.8, 19]], xs.map((x) => glazed(m, so, x, 12.0, 2.35, 4.0, 1.05, OCHRE)), WALL); m.course([[23.1, 9.05], [face, 9.05]], CORNICE.map(([a, b]): P2 => [a * 0.7, b * 0.7]), 18.1, OCHRE, false); m.box(22.9, axis, 0.4, 27.2, FOOT, 19, WALL);
  for (const [f, s] of [[up, -1], [S, 1]] as const) { m.wall(f, s < 0 ? [[-23.3, 19], [24.8, 19], [24.8, 28.5], [-23.3, 28.5]] : [[-24.8, 19], [23.3, 19], [23.3, 28.5], [-24.8, 28.5]], xs.map((x) => { const o = ellipse(0, 0, 0.72, 0.52, 18), g = tr(f, s * x, 26.3); m.reveal(g, o, 0, -0.35, WALL); m.panel(g, o, -0.33, GLASS); m.trim(g, o, [[0, 0], [0, 0.06], [0.14, 0.08], [0.18, 0]], OCHRE, true); return shift(o, s * x, 26.3); }), WALL); for (const x of xs.slice(0, 5)) block(m, f, s * (x + 3.95) - 0.9, s * (x + 3.95) + 0.9, 23.2, 27.3, 0, 0.1, WALL); }
  const eave = CORNICE.map(([a, b]): P2 => [a * 0.75, b * 0.75]); m.course([[face + 1, -13.1], [23.3, -13.1], [23.3, 3.6], [face + 1, 3.6]], eave, 27.75, OCHRE, false); m.box(23.1, axis, 0.4, 16.6, 19, 28.5, WALL);
  hipRoof(m, -0.9, axis, 48, 27.5, 44, H.aisle - 0.05, 23.3, GREEN); hipRoof(m, -0.7, axis, 48.4, 17.6, 43.5, H.eaves, H.ridge, ROOF);
  // nižší trakty koleje a sakristie
  m.prism([[-17.05, 9.04], [-7.792, 9.04], [-7.792, 16.015], [-17.05, 16.267]], FOOT, 15.8, WALL); m.prism([[17.2, 9.04], [31.4, 9.04], [31.4, 18.507], [18.198, 18.379], [17.2, 18.445]], FOOT, 15.1, WALL); m.prism([[23.05, -10.2], [31.4, -10.2], [31.4, 9.05], [23.05, 9.05]], FOOT, 18.6, WALL);
  hipRoof(m, -12.4, 12.5, 9.4, 7.1, 3.3, 15.8, 20.7, ROOF); hipRoof(m, 24.3, 13.75, 14.3, 9.55, 6.7, 15.1, 19.7, ROOF); hipRoof(m, 27.25, -0.6, 8.5, 19.3, 10.1, 18.6, 24.7, ROOF, true);
  // nároží mezi předsazeným průčelím a boky
  m.box(-24.45, -17.9, 0.92, 0.88, FOOT, 19, WALL); m.box(-24.45, 8.6, 0.92, 0.88, FOOT, 19, WALL);
  // svody
  for (const x of [-23.0, 0.15, 21.6]) m.rod(V(x, 0.2, -18.62), V(x, 17.8, -18.62), 0.075, { ...IRON, color: '#33302e' }, 8);
}
function belfry(m: Mason): void {
  const R = 4.25, plan: P2[] = [[tx - R, tz - R], [tx + R, tz - R], [tx + R, tz + R], [tx - R, tz + R]];
  for (let i = 0; i < 4; i++) { const f = at(tx, 0, tz, i * Math.PI / 2).multiply(at(0, 0, R)), o = roundArch(2.3, 4.35, 12), g = tr(f, 0, 22.4); m.wall(f, [[-R, FOOT], [R, FOOT], [R, H.belfry], [-R, H.belfry]], [shift(o, 0, 22.4), ...(i === 2 ? [glazed(m, f, 0, 13, 1.5, 3, 0.75, OCHRE)] : [])], WALL); m.reveal(g, o, 0, -0.5, WALL); m.panel(g, o, -0.45, LOUVRE); m.trim(g, jambs(o), FRAME, OCHRE); block(m, g, -1.55, 1.55, -0.3, 0, 0, 0.28, OCHRE); block(m, g, -0.22, 0.22, 5.4, 5.95, 0, 0.24, OCHRE); m.trim(g, [[1.65, 5.95], [0, 6.35], [-1.65, 5.95]], [[-0.08, 0], [-0.02, 0.26], [0.1, 0.34], [0.14, 0]], OCHRE); for (const e of [-1, 1]) { const q = tr(f, e * (R - 0.85), 0); block(m, q, -0.55, 0.55, 21.5, 27.9, 0, 0.14, WALL); capital(m, q, 1.1, 27.9, 1.1, 0.14); block(m, q, -0.7, 0.7, 1.2, 19.8, 0, 0.1, WALL); } block(m, f, -R - 0.05, R + 0.05, FOOT, 1.1, 0, 0.26, BASE); }
  const small = CORNICE.map(([a, b]): P2 => [a * 0.8, b * 0.85]); m.course(plan, small, 20.4, OCHRE); m.course(plan, small, 29.1, OCHRE); m.course(plan, [[0.7, 0], [0.74, 0.06], [-0.9, 0.35]], 29.95, GREEN);
  const lathe = (p: P2[], n = 16): void => m.loft(tx, tz, p, n, GREEN, 0, true); const onion: P2[] = [[3.7, 30.2], [4.05, 30.6], [4.12, 31.1], [4.0, 32], [3.6, 32.9], [2.95, 33.7], [2.2, 34.35], [1.7, 34.9], [1.45, 35.4], [1.5, 35.6]]; lathe(onion);
  m.fine(() => { for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; for (let j = 1; j < onion.length - 1; j++) { const p = (k: number) => V(tx + Math.sin(a) * onion[k][0], onion[k][1], tz + Math.cos(a) * onion[k][0]); m.rod(p(j - 1), p(j), 0.035, GREEN, 4); } } });
  m.loft(tx, tz, [[1.75, 35.55], [1.85, 35.7], [1.75, 36.1], [1.5, 36.15]], 8, GREEN); m.loft(tx, tz, [[0.75, 36.1], [0.75, 39]], 8, { ...LOUVRE, color: '#2a3431' }); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; m.box(tx + 1.32 * Math.sin(a), tz + 1.32 * Math.cos(a), 0.3, 0.34, 36.1, 38.9, GREEN, a); const f = at(tx, 0, tz, i * Math.PI / 4).multiply(at(0, 0, 1.24)); m.trim(tr(f, 0, 38.05), roundArch(0.72, 0.1, 8).slice(2), [[0, -0.12], [0, 0.1], [0.2, 0.1]], GREEN); }
  m.loft(tx, tz, [[1.55, 38.75], [1.85, 39], [1.82, 39.15], [1.5, 39.4]], 8, GREEN); lathe([[1.4, 39.3], [1.3, 39.8], [1.42, 40.4], [1.5, 40.95], [1.35, 41.5], [0.95, 42.1], [0.5, 42.7], [0.25, 43.3], [0.16, 43.7]]); m.ball(tx, 43.95, tz, 0.33, GILT, 14); m.rod(V(tx, 44.2, tz), V(tx, H.tower, tz), 0.05, GILT, 6); m.rod(V(tx, H.tower - 0.75, tz - 0.45), V(tx, H.tower - 0.75, tz + 0.45), 0.05, GILT, 6);
  // sanktusník
  m.loft(15.6, axis, [[0.98, 34.8], [0.95, 35.9], [1.12, 36], [1.1, 36.15], [0.8, 36.2]], 8, GREEN); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; m.box(15.6 + 0.72 * Math.sin(a), axis + 0.72 * Math.cos(a), 0.18, 0.2, 36.15, 38, GREEN, a); } m.loft(15.6, axis, [[0.35, 36.15], [0.35, 38]], 8, { ...LOUVRE, color: '#2a3431' }); m.loft(15.6, axis, [[0.85, 37.9], [1.05, 38.05], [0.92, 38.3], [0.98, 38.7], [0.85, 39.2], [0.45, 39.8], [0.16, 40.3], [0.06, 40.7]], 12, GREEN, 0, true); m.ball(15.6, 40.85, axis, 0.18, GILT, 10); m.rod(V(15.6, 41, axis), V(15.6, 41.65, axis), 0.03, GILT, 5);
}

export function svIgnac(m: Mason, st: Statues): void { body(m); front(m, st); porch(m, st); belfry(m); }
