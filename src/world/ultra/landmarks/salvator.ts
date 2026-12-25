// Kostel Nejsvětějšího Salvátora podrobně. Rozměry sdílí s běžným modelem přes world/klementinumPlan.ts. Trojosý portik se
// štukovým vlysem, dvanáct světců na balustrádě, volutách a štítu, edikula s nikou, měděná kupole a dvě východní věže.
// Sochy Jana Jiřího Bendla nahrazují obecné postavy ze sady `brana`.
import * as THREE from 'three';
import { CHURCH, FRONT, gableLine, octagon, rect4 } from '../../klementinumPlan';
import { outset, type XZ } from '../../nationalTheatrePlan';
import { GLASS, GOLD, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, star, volute } from './ornament';
import { V, block, bud, palace, scaled, tr, wallFrame } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#c9bfa8', layer: LAYER.stucco, soot: 0.22 }, TRIM: Stone = { color: '#d1c7b1', layer: LAYER.stucco, soot: 0.28 }, STUCCO: Stone = { color: '#c0b59b', soot: 0.42 }, DARK: Stone = { color: '#8a8272', soot: 0.6 }, BASE: Stone = { color: '#b9ae98', soot: 0.35 };
const FIGURE: Stone = { color: '#6a655b', soot: 0.6 }, PINK: Stone = { color: '#b78672', kind: KIND.granite, rough: 0.5 }, DOOR: Stone = { color: '#3f3730', layer: LAYER.wood, rough: 0.6 }, LEAD: Stone = { color: '#7a8184', layer: LAYER.slate, rough: 0.5 };
const TILE: Stone = { color: '#a5563a', layer: LAYER.tile, rough: 0.7 }, COPPER: Stone = { color: '#74ad98', layer: LAYER.copper, rough: 0.55 }, GREEN: Stone = { color: '#578b7a', layer: LAYER.copper, rough: 0.55 }, BARS: Stone = { color: '#4a453d', kind: KIND.paint, rough: 0.6 };
const { pilaster, rail } = palace({ rustic: WALL, trim: TRIM });
const turn = (a: number) => new THREE.Matrix4().makeRotationZ(a);
const figure = (m: Mason, st: Statues, id: string, f: THREE.Matrix4): void => { m.fine(() => place(m, st, id, f, FIGURE)); m.far(() => place(m, st, `${id}~`, f, FIGURE)); };

/** okno do stěny: ostění, sklo v olovu, příčle a šambrána */
function light(m: Mason, w: THREE.Matrix4, o: P2[], depth = 0.4, frame = 0.24): P2[] {
  m.reveal(w, o, 0, -depth, WALL); m.panel(w, o, -depth + 0.02, GLASS); if (frame) m.trim(w, o, [[0, 0], [0, 0.05], [frame * 0.4, 0.1], [frame, 0.08], [frame, 0]], TRIM, true);
  const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), n = Math.max(2, Math.round((x1 - x0) / 0.75)), k = Math.max(2, Math.round((y1 - y0) / 0.9));
  m.fine(() => { for (let i = 1; i < n; i++) { const x = x0 + (x1 - x0) * i / n; block(m, w, x - 0.025, x + 0.025, y0, y1 - (x1 - x0) * 0.12, -depth, -depth + 0.07, BARS); } for (let i = 1; i < k; i++) { const y = y0 + (y1 - y0) * i / k; if (y < y1 - (x1 - x0) * 0.4) block(m, w, x0, x1, y - 0.025, y + 0.025, -depth, -depth + 0.07, BARS); } });
  return o;
}
/** maskaron s volutami a lístky */
function mascaron(m: Mason, f: THREE.Matrix4, k: number): void {
  const b = (x: number, y: number, z: number, r: number, sy = 1): void => m.mesh(new THREE.SphereGeometry(r * k, 9, 7), tr(f, x * k, y * k, z * k).multiply(new THREE.Matrix4().makeScale(0.9, sy, 0.9)), STUCCO, true);
  m.fine(() => { b(0, 0, 0.12, 0.28, 1.25); b(0, -0.02, 0.36, 0.06, 1.6); b(0, 0.24, 0.14, 0.27, 0.75); for (const e of [-1, 1]) { b(e * 0.12, -0.1, 0.28, 0.08); volute(m, tr(f, e * 0.42 * k, 0.12 * k), 0.22 * k, 0.18 * k, STUCCO, 1.3, e); } leaf(m, tr(f, 0, -0.62 * k, 0.03), 0.42 * k, 0.5 * k, 0.16 * k, STUCCO); });
  m.far(() => bud(m, tr(f, 0, -0.4 * k), 1.1 * k, 0.9 * k, 0.35 * k, STUCCO));
}
/** visutý feston mezi dvěma body roviny */
function festoon(m: Mason, w: THREE.Matrix4, a: P2, b: P2, sag: number, r: number): void {
  m.fine(() => { const n = 11; for (let i = 0; i <= n; i++) { const t = i / n, q = V(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), 0.08).applyMatrix4(w); m.ball(q.x, q.y, q.z, r * (0.6 + 1.1 * Math.sin(Math.PI * t)), STUCCO, 6); } });
}
/** váza se zlacenými květy */
function vase(m: Mason, p: THREE.Vector3, k: number): void {
  m.loft(p.x, p.z, ([[0.3, 0], [0.3, 0.12], [0.12, 0.22], [0.14, 0.32], [0.38, 0.55], [0.42, 0.78], [0.26, 0.95], [0.32, 1.05], [0.05, 1.1]] as P2[]).map(([r, y]): P2 => [r * k, p.y + y * k]), 12, DARK, 0, true);
  m.fine(() => { for (let i = 0; i < 11; i++) { const a = i * 2.4, q = 0.42 * Math.sqrt(i / 11), y = 1.95 - q * 0.9, c = V(p.x + q * k * Math.sin(a), p.y + y * k, p.z + q * k * Math.cos(a)); m.rod(V(p.x, p.y + 1.05 * k, p.z), c, 0.012, GOLD, 3); star(m, at(c.x, c.y, c.z, -Math.PI / 2 + (i % 3 - 1) * 0.5), 0.15 * k, GOLD, 7, 0.45); } });
  m.far(() => m.ball(p.x, p.y + 1.7 * k, p.z, 0.35 * k, GOLD, 6));
}
/** svatozář z hvězdiček */
const halo = (m: Mason, f: THREE.Matrix4, y: number): void => m.fine(() => { const c = V(0, y, 0).applyMatrix4(f); m.mesh(new THREE.TorusGeometry(0.24, 0.015, 4, 16), at(c.x, c.y, c.z).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), GOLD, true); });

function facade(m: Mason, st: Statues): void {
  const F = FRONT, w = at(F.x, 0, F.z, -Math.PI / 2), low = -m.under, z1 = F.wall, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(w), xz = (x: number, z: number): P2 => { const p = P(x, 0, z); return [p.x, p.z]; };
  // trojosý portik
  const holes = F.arches.map((a) => shift(roundArch(a.w, a.spring - 0.05, a.s ? 16 : 24), a.s, 0.05));
  m.wall(w, [[-F.half, low], [F.half, low], [F.half, F.order], [-F.half, F.order]], holes, WALL);
  for (const [i, a] of F.arches.entries()) {
    const o = holes[i], top = a.spring + a.w / 2; m.reveal(w, o, 0, z1, WALL); m.trim(w, jambs(o).slice(1, -1), [[0, 0], [0, 0.07], [0.12, 0.07], [0.14, 0.11], [0.32, 0.12], [0.36, 0.2], [0.44, 0.2], [0.46, 0]], TRIM);
    for (const e of [-1, 1]) { const x = a.s + e * a.w / 2; block(m, w, Math.min(x, x + e * 0.5) - (e > 0 ? 0.08 : 0), Math.max(x, x + e * 0.5) + (e > 0 ? 0 : 0.08), a.spring - 0.32, a.spring - 0.02, z1 + 0.5, 0.18, TRIM); }
    mascaron(m, tr(w, a.s, top + 0.3, 0.2), a.s ? 0.75 : 0.95); const q = a.w / 2; for (const e of [-1, 1]) festoon(m, w, [a.s + e * 0.4, top + 0.42], [a.s + e * (q + 0.1), F.order - 0.15], a.s ? 0.2 : 0.35, 0.09);
  }
  // stěna pod portikem: portály s růžovým mramorem a okna
  const back: P2[][] = [], iw = tr(w, 0, 0, z1 + 0.02);
  for (const a of F.arches) {
    const big = !a.s, dw = big ? 2.5 : 1.55, o = shift(big ? roundArch(dw, 2.9, 14) : slab(dw, 0, 3), a.s, 0.05), q = dw / 2;
    m.reveal(iw, o, 0, -0.45, PINK); m.panel(iw, o, -0.43, DOOR); back.push(o); m.trim(iw, jambs(o), [[0, 0], [0, 0.1], [0.14, 0.14], [0.36, 0.12], [0.4, 0.05], [0.4, 0]], PINK);
    m.fine(() => { for (const e of [-1, 1]) for (const [y0, y1] of [[0.3, 1.3], [1.5, 2.8]]) block(m, iw, a.s + e * q / 2 - q * 0.36, a.s + e * q / 2 + q * 0.36, y0, y1, -0.43, -0.37, DOOR); block(m, iw, a.s - 0.03, a.s + 0.03, 0.05, 2.95, -0.43, -0.36, BARS); });
    const y = big ? 4.75 : 3.45, h = big ? 2.35 : 1.35; if (big) for (const e of [-1, 1]) { const g = tr(iw, a.s + e * 2.05, 0); block(m, g, -0.32, 0.32, 0, 0.6, 0, 0.42, PINK); block(m, g, -0.24, 0.24, 0.6, 4.4, 0, 0.3, PINK); block(m, g, -0.32, 0.32, 4.3, 4.75, 0, 0.4, TRIM); }
    block(m, iw, a.s - h, a.s + h, y - 0.05, y + 0.28, 0, 0.35, big ? PINK : TRIM); m.trim(iw, [[a.s + h + 0.12, y + 0.28], [a.s, y + 0.28 + h * 0.42], [a.s - h - 0.12, y + 0.28]], [[-0.16, 0.02], [-0.12, 0.3], [0, 0.42], [0.08, 0.44], [0.1, 0]], DARK); m.panel(iw, [[a.s - h, y + 0.28], [a.s + h, y + 0.28], [a.s, y + 0.2 + h * 0.4]], 0.1, STUCCO);
    if (big) { m.panel(iw, shift(ellipse(0, 0, 0.3, 0.2, 14), a.s, y + 0.55), 0.13, GOLD); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(iw, a.s + e * 1.2, y + 1.15, 0.1), 0.35, 0.2, STUCCO, 1.4, e); leaf(m, tr(iw, a.s + e * 0.7, y + 1.05, 0.12).multiply(turn(-e * 0.7)), 0.4, 0.7, 0.2, STUCCO); } }); }
    const lo = big ? 6.35 : 5.35, hi = big ? 7.95 : 7.35; back.push(light(m, iw, shift(slab(big ? 2.4 : 1.6, lo, hi), a.s, 0), 0.4)); block(m, iw, a.s - (big ? 1.6 : 1.15), a.s + (big ? 1.6 : 1.15), lo - 0.3, lo - 0.1, 0, 0.2, TRIM);
  }
  m.wall(iw, [[-F.half, low], [F.half, low], [F.half, F.order], [-F.half, F.order]], back, WALL);
  for (const e of [-1, 1]) { const A = P(e * F.half, low, 0), B = P(e * F.half, low, z1), C = P(e * F.half, F.cornice, z1), D = P(e * F.half, F.cornice, 0); if (e > 0) m.quad(A, B, C, D, WALL); else m.quad(B, A, D, C, WALL); }
  m.quad(P(-F.half, 0.05, 0.1), P(F.half, 0.05, 0.1), P(F.half, 0.05, z1), P(-F.half, 0.05, z1), BASE);
  // pilastry na podstavcích, kladí se štukovým vlysem
  for (const s of F.pilasters) { block(m, w, s - 0.66, s + 0.66, low, 0.3, 0, 0.55, BASE); block(m, w, s - 0.58, s + 0.58, 0.3, 1.42, 0, 0.45, BASE); block(m, w, s - 0.66, s + 0.66, 1.42, F.pedestal, 0, 0.55, BASE); m.fine(() => block(m, w, s - 0.4, s + 0.4, 0.5, 1.22, 0.45, 0.49, TRIM)); pilaster(m, w, -s, F.pedestal, F.order, 0.92, 0.24); }
  const plan: P2[] = [xz(F.half, z1), xz(F.half, 0), xz(-F.half, 0), xz(-F.half, z1)];
  const order: Profile = [[-0.05, 0], [0.26, 0], [0.26, 0.2], [0.32, 0.22], [0.32, 0.42], [0.4, 0.46], [0.4, 0.54], [0.24, 0.56], [0.24, 1.12], [0.34, 1.16], [0.36, 1.32], [0.72, 1.4], [0.76, 1.58], [0.86, 1.66], [0.9, 1.84], [0.1, 1.92], [0.1, 2.3], [-0.2, 2.3]]; m.course(plan, order, F.order, TRIM, false);
  m.course(plan, [[0.9, 1.84], [0.94, 1.86], [0.92, 1.92], [0.1, 1.98]], F.order, DARK, false);
  m.fine(() => {
    for (let i = 0; i < 62; i++) { const x = -F.half + (i + 0.5) / 62 * F.half * 2; block(m, w, x - 0.1, x + 0.1, F.order + 1.18, F.order + 1.34, 0.34, 0.5, TRIM); }
    const n = 17; for (let i = 0; i < n; i++) { const x = -F.half + 0.6 + i / (n - 1) * (F.half * 2 - 1.2), y = F.order + 0.84, e = i % 2 ? 1 : -1; if (i % 4 === 2) { mascaron(m, tr(w, x, y - 0.02, 0.26), 0.52); continue; } volute(m, tr(w, x + e * 0.16, y, 0.25), 0.23, 0.12, STUCCO, 1.4, e); volute(m, tr(w, x - e * 0.32, y - 0.06, 0.25), 0.15, 0.1, STUCCO, 1.1, -e); leaf(m, tr(w, x - e * 0.05, y - 0.24, 0.26).multiply(turn(e * 0.9)), 0.26, 0.55, 0.14, STUCCO); }
  });
  m.far(() => m.panel(w, [[-F.half, F.order + 0.6], [F.half, F.order + 0.6], [F.half, F.order + 1.1], [-F.half, F.order + 1.1]], 0.27, { ...STUCCO, soot: 0.6 }));
  m.quad(P(-F.half, F.parapet - 0.02, 0.2), P(F.half, F.parapet - 0.02, 0.2), P(F.half, F.parapet - 0.02, z1), P(-F.half, F.parapet - 0.02, z1), LEAD);
  rail(m, [xz(F.half - 0.1, z1), xz(F.half - 0.1, -0.1), xz(-F.half + 0.1, -0.1), xz(-F.half + 0.1, z1)] as XZ[], F.parapet, F.rail - F.parapet, false, TRIM, 0.4);

  // štítová stěna s volutovými křídly
  const z = z1 + 0.05, g = tr(w, 0, 0, z), line = gableLine(12), face: P2[] = [[-F.half, F.order], [F.half, F.order], [F.half, F.shoulder[1]], ...[...line].reverse(), [-F.half, F.shoulder[1]]], win = shift(slab(2.3, 13.3, 15.3), 0, 0), niche = shift(roundArch(1.5, 2.6, 12), 0, 16.3);
  m.wall(g, face, [light(m, g, win, 0.4, 0.2), niche], WALL); m.panel(tr(g, 0, 0, -1.1).multiply(at(0, 0, 0, Math.PI)), face.map(([x, y]): P2 => [-x, y]).reverse(), 0, WALL); m.reveal(g, niche, 0, -0.75, STUCCO); m.panel(g, niche, -0.74, STUCCO); m.fine(() => { for (let i = 0; i < 7; i++) leaf(m, tr(g, 0, 18.85, -0.7).multiply(turn((i - 3) * 0.42)), 0.3, 0.68, 0.25, STUCCO); });
  for (const e of [-1, 1]) { // křídlo: lemování hrany, záda a vpadlé pole
    const side = line.slice(0, 13).map(([x, y]): P2 => [-e * x, y]), path = e > 0 ? side : [...side].reverse(); m.trim(g, path, [[-0.5, 0], [-0.48, 0.12], [-0.12, 0.14], [0, 0.22], [0.14, 0.22], [0.16, -1.1]], TRIM);
    m.fine(() => { m.trim(g, shift(slab(1.7, 13.9, 16), e * 7.25, 0), [[-0.06, 0], [-0.04, 0.08], [0.06, 0.08], [0.08, 0]], TRIM, true); volute(m, tr(g, e * 7.35, 14.95, 0.03), 0.42, 0.1, STUCCO, 1.5, e); leaf(m, tr(g, e * 7.05, 14.1, 0.03).multiply(turn(e * 0.5)), 0.45, 1.0, 0.16, STUCCO); });
    // nárožní pilíř s římsou, světcem a vázou
    const x = e * 9.68; block(m, g, x - 0.92, x + 0.92, F.parapet, F.shoulder[1], -1.1, 0.16, WALL); m.course([xz(x + 0.92, z - 1.1), xz(x + 0.92, z + 0.16), xz(x - 0.92, z + 0.16), xz(x - 0.92, z - 1.1)], [[0, -0.5], [0.08, -0.42], [0.1, -0.2], [0.3, -0.1], [0.34, 0.1], [-1, 0.14]], F.shoulder[1], DARK, false);
    vase(m, P(e * 8.95, F.shoulder[1] + 0.12, z - 0.35), 0.9); vase(m, P(e * 7.4, F.rail + 0.02, -0.1), 0.8);
  }
  for (const s of [-5, -3.7, 3.7, 5]) pilaster(m, g, -s, F.parapet, 20.75, 0.95, 0.12);
  for (const s of [-4.35, 4.35]) m.fine(() => { for (const e of [-1, 1]) volute(m, tr(g, s + e * 0.55, 21.12, 0.06), 0.24, 0.1, STUCCO, 1.4, e); leaf(m, tr(g, s, 20.88, 0.06), 0.4, 0.5, 0.14, STUCCO); });
  // edikula s nikou
  for (const e of [-1, 1]) { const q = tr(g, e * 1.22, 0); block(m, q, -0.26, 0.26, 16, 18.85, 0, 0.24, TRIM); block(m, q, -0.34, 0.34, 18.85, 19.3, 0, 0.34, STUCCO); m.fine(() => { for (const k of [-1, 1]) volute(m, tr(q, k * 0.22, 19.1, 0.34), 0.13, 0.08, STUCCO, 1.2, k); volute(m, tr(g, e * 1.85, 16.4, 0.02), 0.34, 0.16, TRIM, 1.6, e); volute(m, tr(g, e * 1.72, 17.6, 0.02), 0.2, 0.12, TRIM, 1.3, -e); }); }
  block(m, g, -1.95, 1.95, 15.68, 15.95, 0, 0.5, DARK); block(m, g, -1.6, 1.6, 19.3, 19.55, 0, 0.35, TRIM);
  { const arc = Array.from({ length: 13 }, (_, i): P2 => { const t = 1 - i / 6; return [1.75 * t, 19.55 + 0.95 * Math.sqrt(1 - 0.86 * t * t) - 0.35]; }); m.panel(g, [...arc].reverse(), 0.12, STUCCO); m.trim(g, arc, [[-0.16, 0.05], [-0.12, 0.3], [0, 0.42], [0.1, 0.46], [0.12, 0]], DARK); block(m, g, -1.95, 1.95, 19.5, 19.66, 0, 0.46, DARK); }
  figure(m, st, 'josef', scaled(tr(g, 0, 16.32, -0.3), 1.05));
  // kladí a štít se štukovou kartuší
  const G = F.gableHalf, ey = F.gable; m.trim(g, [[G, ey], [-G, ey]], [[-0.75, 0], [-0.72, 0.1], [-0.3, 0.12], [-0.28, 0.24], [-0.12, 0.42], [0, 0.46], [0.02, 0]], DARK); m.panel(g, [[-G, ey], [G, ey], [0, F.apex]], 0.08, WALL);
  m.trim(g, [[G + 0.35, ey - 0.02], [0, F.apex + 0.18], [-G - 0.35, ey - 0.02]], [[-0.45, 0.08], [-0.42, 0.24], [-0.16, 0.3], [-0.1, 0.5], [0.04, 0.55], [0.1, 0.56], [0.12, -1.1]], DARK); m.panel(tr(g, 0, 0, -1.1).multiply(at(0, 0, 0, Math.PI)), [[-G, ey], [G, ey], [0, F.apex]], 0, WALL);
  m.panel(tr(g, 0, 22.85), ellipse(0, 0, 0.92, 0.72, 20), 0.18, STUCCO); m.trim(tr(g, 0, 22.85), ellipse(0, 0, 0.92, 0.72, 20), [[-0.08, 0.18], [0, 0.28], [0.12, 0.26], [0.16, 0.06]], TRIM, true);
  m.fine(() => {
    lettering(m, tr(g, 0, 22.55, 0.2), 'IHS', 0.55, DARK, 0.14, 0.02); m.trim(g, [[4.4, ey + 0.3], [0, 23.95], [-4.4, ey + 0.3]], [[-0.05, 0.08], [-0.02, 0.14], [0.05, 0.14], [0.06, 0.08]], TRIM);
    for (const e of [-1, 1]) { for (const [x, y, r, d] of [[1.35, 22.7, 0.42, 1], [2.1, 22.35, 0.36, -1], [2.85, 22.15, 0.26, 1], [0.8, 23.55, 0.22, -1]]) volute(m, tr(g, e * x, y, 0.09), r, 0.14, STUCCO, 1.5, e * d); for (const [x, y, a] of [[1.7, 22.1, 0.9], [2.5, 22.05, 1.2], [3.3, 21.95, 1.5]]) leaf(m, tr(g, e * x, y, 0.09).multiply(turn(-e * a)), 0.35, 0.75, 0.16, STUCCO); }
    mascaron(m, tr(g, 0, 23.85, 0.12), 0.6);
  });
  // světci
  const ids = ['biskup', 'kniha', 'josef', 'svetice'];
  for (const [i, [s, y, fore]] of F.saints.entries()) {
    const zz = fore ? -0.1 : z - 0.4, base = fore ? y + 0.12 : y; if (fore) block(m, w, s - 0.45, s + 0.45, F.parapet, base, -0.5, 0.32, DARK); else block(m, tr(w, s, 0, zz), -0.42, 0.42, y > 20 ? F.gable + 0.3 : F.shoulder[1], base, -0.42, 0.42, DARK);
    const f = scaled(tr(w, s, base, zz).multiply(at(0, 0, 0, (i % 3 - 1) * 0.25)), fore ? 1.2 : 1.12); figure(m, st, fore && i % 3 !== 2 ? 'biskup' : ids[(i * 3 + 1) % 4], f); if (!fore) halo(m, f, 1.88);
  }
  block(m, tr(w, 0, 0, z - 0.4), -0.55, 0.55, F.apex - 0.6, F.statue, -0.5, 0.5, DARK); { const f = scaled(tr(w, 0, F.statue, z - 0.4), 1.32); figure(m, st, 'salvator', f); halo(m, f, 1.88); }
}

export function salvator(m: Mason, st: Statues): void {
  const C = CHURCH, low = -m.under, N = C.nave, at3 = (p: P2 | XZ, y: number) => V(p[0], y, p[1]);
  // loď: pilastry a termální obloukové okno v každém poli, závěr s menšími okny
  for (let i = 0; i < N.length; i++) {
    const a = N[i], b = N[(i + 1) % N.length], { f, m: w } = wallFrame(a, b), holes: P2[][] = [], long = i === 0 || i === 8;
    if (long) for (let j = 0; j + 1 < C.buttress.length; j++) { const x = (C.buttress[j] + C.buttress[j + 1]) / 2, s = Math.abs(x - a[0]); if (s < 2 || s > f.len - 2) continue; holes.push(light(m, w, shift(roundArch(2.3, 3.8, 14), -s, 10.6), 0.5)); block(m, w, -s - 1.6, -s + 1.6, 10.2, 10.45, 0, 0.25, TRIM); if (i === 8) holes.push(light(m, w, shift(roundArch(1.7, 1.6, 10), -s, 4), 0.4)); }
    else if (f.len > 3 && i !== 9) holes.push(light(m, w, shift(roundArch(Math.min(1.6, f.len * 0.4), 3.6, 12), -f.len / 2, 10.6), 0.5));
    // za průčelím zbývají jen úzké pruhy po stranách, okna a portály průčelí jsou zapuštěné až za tuto stěnu
    if (i === 9) { const p = a[1] - FRONT.z - FRONT.half, q = f.len - (FRONT.z - FRONT.half - b[1]); for (const [s0, s1] of [[0, p + 0.05], [q - 0.05, f.len]]) m.panel(w, [[-s1, low], [-s0, low], [-s0, C.eaves], [-s1, C.eaves]], 0, WALL); continue; }
    m.wall(w, [[-f.len, low], [0, low], [0, C.eaves], [-f.len, C.eaves]], holes, WALL);
    if (long) for (const x of C.buttress) { const s = Math.abs(x - a[0]); block(m, w, -s - 0.62, -s + 0.62, low, 1.1, 0, 0.45, BASE); pilaster(m, w, s, 1.1, C.eaves - 1.05, 1, 0.3, false); }
  }
  const E = (o: number): XZ[] => outset(N, o).map(([x, z]): XZ => [Math.max(x, C.west), z]);
  m.course(N.slice(0) as P2[], [[0, -1.1], [0.1, -1.05], [0.12, -0.8], [0.05, -0.76], [0.05, -0.55], [0.18, -0.5], [0.22, -0.36], [0.4, -0.3], [0.45, -0.1]], C.eaves, TRIM, false);
  // střecha jako v běžném modelu
  { const e = E(0.5), y = C.eaves - 0.1, n = e.length - 1, A: XZ = [C.terrace, e[0][1]], B: XZ = [C.terrace, e[n][1]], W = V(C.hip, C.ridge, 0.1), R = V(C.east, C.ridge, -0.1), t = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => m.tri(a, b, c, TILE);
    t(at3(e[1], y), at3(A, y), W); t(at3(e[1], y), W, R); t(at3(e[n - 1], y), R, W); t(at3(e[n - 1], y), W, at3(B, y)); t(at3(B, y), W, at3(A, y)); for (let i = 1; i < n - 1; i++) t(at3(e[i], y), R, at3(e[i + 1], y)); m.quad(at3(e[0], y), at3(e[n], y), at3(B, y), at3(A, y), LEAD);
    m.rod(W, R, 0.17, TILE, 6); m.fine(() => { for (const p of [A, B]) m.rod(at3(p, y), W, 0.14, TILE, 5); for (let i = 1; i < n; i++) m.rod(at3(e[i], y), R, 0.12, TILE, 5); }); }
  // kupole nad křížením
  { const { x, z, r, foot, eaves, tip, cross } = C.drum, p = octagon(x, z, r);
    for (let i = 0; i < 8; i++) { const { f, m: w } = wallFrame(p[i], p[(i + 1) % 8]), c = -f.len / 2, o = light(m, w, shift(roundArch(1.7, 2.75, 14), c, 23.7), 0.45); m.wall(w, [[-f.len, foot - 1.5], [0, foot - 1.5], [0, eaves], [-f.len, eaves]], [o], WALL); block(m, w, c - 1.15, c + 1.15, 23.35, 23.6, 0, 0.22, TRIM); for (const s of [0.42, f.len - 0.42]) pilaster(m, w, s, 22.6, eaves - 0.75, 0.6, 0.14, false); block(m, w, c - 0.16, c + 0.16, 27.15, 27.75, 0, 0.22, TRIM); }
    m.course(p, [[0, 0], [0.15, 0.05], [0.18, 0.3], [0, 0.4]], 22.3, TRIM); m.course(p, [[0, -0.8], [0.1, -0.76], [0.14, -0.5], [0.38, -0.4], [0.42, -0.2], [0.56, -0.12], [0.6, 0.02], [0.4, 0.06]], eaves, TRIM);
    const D: P2[] = [[r + 0.62, eaves], [r * 0.9, eaves + 0.75], [r * 0.72, eaves + 2.1], [r * 0.46, eaves + 3.75], [r * 0.2, eaves + 5.1], [0.35, tip]], ring = D.map(([q]) => octagon(x, z, q));
    for (let j = 1; j < D.length; j++) for (let i = 0; i < 8; i++) { const k = (i + 1) % 8, a = at3(ring[j - 1][i], D[j - 1][1]), b = at3(ring[j - 1][k], D[j - 1][1]), c = at3(ring[j][k], D[j][1]), d = at3(ring[j][i], D[j][1]); m.quad(a, d, c, b, COPPER); m.fine(() => { m.rod(a, d, 0.07, COPPER, 5); for (let q = 1; q < 7; q++) m.rod(a.clone().lerp(b, q / 7), d.clone().lerp(c, q / 7), 0.022, COPPER, 3); }); }
    m.loft(x, z, [[0.5, tip - 0.25], [0.55, tip], [0.2, tip + 0.2], [0.16, tip + 0.45]], 10, COPPER, 0, true); m.ball(x, tip + 0.75, z, 0.36, GOLD, 12); m.rod(V(x, tip + 1, z), V(x, cross, z), 0.05, GOLD, 5); m.rod(V(x, cross - 0.6, z - 0.5), V(x, cross - 0.6, z + 0.5), 0.045, GOLD, 5); }
  // dvojice východních věží
  for (const [x, z] of C.towers) {
    const h = C.towerHalf, p = rect4(x - h, x + h, z - h, z + h);
    for (let i = 0; i < 4; i++) {
      const { f, m: w } = wallFrame(p[i], p[(i + 1) % 4]), c = -f.len / 2, o = shift(roundArch(1.65, 2.4, 14), c, 25.1), q = shift(slab(1.1, 19.4, 21.2), c, 0);
      m.reveal(w, o, 0, -0.4, WALL); m.panel(w, o, -0.38, BARS); m.trim(w, jambs(o), [[0, 0], [0, 0.06], [0.16, 0.1], [0.26, 0.08], [0.28, 0]], TRIM); block(m, w, c - 0.18, c + 0.18, 28.3, 28.85, 0, 0.2, TRIM); m.fine(() => { for (let j = 0; j < 11; j++) block(m, w, c - 0.8, c + 0.8, 25.2 + j * 0.23, 25.25 + j * 0.23, -0.38, -0.14, DOOR); });
      m.wall(w, [[-f.len, low], [0, low], [0, C.towerTop], [-f.len, C.towerTop]], [o, light(m, w, q, 0.35)], WALL); for (const s of [0.55, f.len - 0.55]) { pilaster(m, w, s, C.belfry + 0.2, C.towerTop - 0.75, 0.75, 0.14); block(m, w, -s - 0.38, -s + 0.38, C.eaves, 22.5, 0, 0.1, TRIM); }
    }
    for (const y of [22.6, C.belfry - 0.1]) m.course(p, [[0, -0.1], [0.16, -0.02], [0.24, 0.16], [0, 0.28]], y, TRIM); m.course(p, [[0, -0.75], [0.12, -0.7], [0.14, -0.45], [0.42, -0.34], [0.48, -0.12], [0.58, 0], [0.55, 0.06], [-0.2, 0.12]], C.towerTop, TRIM);
    const S = C.spire; m.loft(x, z, S.slice(0, 7), 8, GREEN); m.loft(x, z, S.slice(6, 8).map(([r, y]): P2 => [r * 0.86, y]), 8, BARS); m.loft(x, z, S.slice(7), 8, GREEN);
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, q = S[6][0] * 0.98; m.rod(V(x + q * Math.sin(a), S[6][1], z + q * Math.cos(a)), V(x + q * Math.sin(a), S[7][1], z + q * Math.cos(a)), 0.13, GREEN, 5); m.fine(() => { for (let j = 1; j < 6; j++) m.rod(V(x + S[j - 1][0] * Math.sin(a), S[j - 1][1], z + S[j - 1][0] * Math.cos(a)), V(x + S[j][0] * Math.sin(a), S[j][1], z + S[j][0] * Math.cos(a)), 0.06, GREEN, 4); }); }
    m.ball(x, 42.4, z, 0.3, GOLD, 10); m.rod(V(x, 42.5, z), V(x, C.cross, z), 0.045, GOLD, 5); m.rod(V(x, 43.45, z - 0.42), V(x, 43.45, z + 0.42), 0.04, GOLD, 5);
  }
  facade(m, st);
}
