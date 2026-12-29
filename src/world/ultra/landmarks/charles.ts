// Karlův most v Ultra: třicet soch a sousoší s podstavci a Bruncvík. Skladba podle fotografií současného stavu (včetně
// kopií osazených místo originálů). Postavy tesá offline tools/ultra-landmarks/charles.ts, atributy se staví tady.
// Rámec jako v charlesStatues.ts: y = 0 deska mostu, +z k ose mostu, x podél mostu.
import * as THREE from 'three';
import { CHARLES_STATUES, type CharlesStatue } from '../../../data/charlesBridge';
import { PEDESTAL_DEPTH, pedestalWidth } from '../../charlesLayout';
import { GOLD, IRON } from './gothic';
import { KIND, at, ellipse, gothicArch, offset, rect, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, star, volute } from './ornament';
import { place, type Statues } from './statues';

/** zčernalý pískovec soch 19. století, omšelý pískovec barokních originálů a kopií, světlý mramor Filipa Benicia */
const BLACK: Stone = { color: '#5f574c', soot: 0.5 }, SAND: Stone = { color: '#7d705c', soot: 0.44 }, PALE: Stone = { color: '#a2957e', soot: 0.32 }, MARBLE: Stone = { color: '#cbc6ba', soot: 0.16, rough: 0.72 };
const BRONZE: Stone = { color: '#4f7263', kind: KIND.bronze, metal: 1, rough: 0.5 }, POLISHED: Stone = { color: '#b78b45', kind: KIND.gold, metal: 1, rough: 0.28 }, GRANITE: Stone = { color: '#766d61', kind: KIND.ashlar, soot: 0.4 };
const INK: Stone = { color: '#3a342c', kind: KIND.paint, rough: 0.95 }, RED: Stone = { color: '#a4553f', rough: 0.6, soot: 0.1 };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), D = PEDESTAL_DEPTH;
/** horní plocha předstupně ve výšce parapetu */
const STEP = 1.16;

const FOOT: Profile = [[0.1, 0], [0.1, 0.14], [0.085, 0.17], [0.045, 0.2], [0.03, 0.25], [0, 0.28]];
const CAP: Profile = [[0, 0], [0.02, 0.03], [0.03, 0.07], [0.08, 0.11], [0.11, 0.13], [0.11, 0.2], [0.09, 0.22], [0, 0.23]];

/** Stavba jedné sochy; střední kvalita z ní bere postavy a podstavce (tools/ultra-landmarks/charles-medium.ts). */
export class Scene {
  constructor(readonly m: Mason, readonly st: Statues, readonly w: number) {}
  /** postava: zblízka plná síť, dál zjednodušená; vrací převod bodů sochy do rámce */
  fig(id: string, x: number, y: number, z: number, yaw: number, k: number, s: Stone, flip = false): (p: string | [number, number, number]) => THREE.Vector3 {
    const t = at(x, y, z, yaw).multiply(new THREE.Matrix4().makeScale(flip ? -k : k, k, k));
    this.m.fine(() => place(this.m, this.st, id, t, s));
    this.m.far(() => place(this.m, this.st, `${id}~`, t, s));
    return (p) => (typeof p === 'string' ? V(...this.st.get(id)!.marks[p]) : V(...p)).applyMatrix4(t);
  }
  /** předstupeň v úrovni parapetu ze žulových kvádrů */
  step(w = this.w): void {
    const { m } = this;
    m.prism(rect(0, 0, w, D), -m.under, STEP - 0.14, GRANITE, false);
    m.course(rect(0, 0, w, D), [[0, 0], [0.05, 0.03], [0.05, 0.12], [0.035, 0.14]], STEP - 0.14, GRANITE); m.prism(rect(0, 0, w + 0.07, D + 0.07), STEP - 0.01, STEP, GRANITE);
  }
  /** hranolový podstavec se soklem, římsou a volitelným zúžením; vrací výšku vrchu */
  ped(x: number, z: number, w: number, d: number, y0: number, y1: number, s: Stone, o: { taper?: number; panel?: 'pole' | 'kartuse' | 'gotika' | 'volne'; volutes?: boolean; text?: string[] } = {}): number {
    const { m } = this, q = o.taper ?? 0, a = rect(x, z, w, d), b = rect(x, z, w - q, d - q), yf = y0 + 0.28, yc = y1 - 0.23;
    m.prism(rect(x, z, w + 0.2, d + 0.2), y0, y0 + 0.14, s, false); m.course(a, FOOT, y0, s);
    // dřík, zúžený nahoru
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; m.quad(V(a[i][0], yf, a[i][1]), V(b[i][0], yc, b[i][1]), V(b[j][0], yc, b[j][1]), V(a[j][0], yf, a[j][1]), s); }
    m.course(b, CAP, yc, s); m.prism(offset(b, 0.09), y1 - 0.012, y1, s);
    const h = yc - yf, lean = Math.atan2(q / 2, h), F = (i: number) => at(x, yf, z, i * Math.PI / 2).multiply(at(0, 0, (i % 2 ? w : d) / 2)).multiply(new THREE.Matrix4().makeRotationX(-lean));
    m.fine(() => {
      for (const i of [0, 1, 3]) {
        const f = F(i), ww = (i % 2 ? d : w) - q - 0.26;
        if (o.panel === 'pole' || o.panel === 'kartuse' && i) m.trim(f, [[ww / 2, 0.1], [ww / 2, h - 0.1], [-ww / 2, h - 0.1], [-ww / 2, 0.1]], [[0, 0], [0.01, 0.022], [0.035, 0.026], [0.05, 0.01], [0.055, 0]], s, true);
        if (o.panel === 'kartuse' && !i) cartouche(m, f.clone().multiply(at(0, h * 0.52, 0)), Math.min(ww * 0.42, h * 0.34), Math.min(h * 0.4, ww * 0.6), s);
        if (o.panel === 'gotika') { const n = Math.max(1, Math.round(ww / 0.62)), c = ww / n; for (let k = 0; k < n; k++) m.trim(f, shift(gothicArch(c * 0.8, h * 0.55, 0.95, 5), -ww / 2 + c * (k + 0.5), 0.08), [[0, 0], [0.012, 0.035], [0.04, 0.035], [0.055, 0]], s, true); }
        if (o.text && !i) o.text.forEach((t, k) => lettering(m, f.clone().multiply(at(0, h * 0.5 + (o.text!.length / 2 - 0.65 - k) * 0.2, 0.006)), t, 0.115, INK, 0.13));
      }
      // barokní volutová křídla po stranách
      if (o.volutes) for (const e of [-1, 1]) {
        const X = x + e * (w / 2 + 0.02);
        for (const zz of [z + d / 2 - 0.16]) { volute(m, at(X + e * 0.2, y0 + 0.44, zz - 0.16), 0.24, 0.16, s, 1.8, -e); volute(m, at(X + e * 0.04, y1 - 0.42, zz - 0.14), 0.15, 0.14, s, 1.6, e); }
        m.trim(at(0, 0, z + d / 2 - 0.3), e > 0 ? [[X, y1 - 0.3], [X + 0.1, y0 + h * 0.55], [X + 0.4, y0 + 0.5]] : [[X - 0.4, y0 + 0.5], [X - 0.1, y0 + h * 0.55], [X, y1 - 0.3]], [[-0.1, 0.24], [0.02, 0.24], [0.02, 0.0]], s);
      }
    });
    return y1;
  }
  rod(a: THREE.Vector3, b: THREE.Vector3, r: number, s: Stone): void { this.m.rod(a, b, r, s, 8); }
  /** kříž: pata, vrchol a poloha ramen (podíl délky) */
  cross(a: THREE.Vector3, b: THREE.Vector3, arm: number, r: number, s: Stone, at0 = 0.72, side = V(1, 0, 0)): void {
    const { m } = this, dir = V(0, 0, 0).subVectors(b, a), c = a.clone().addScaledVector(dir, at0);
    m.rod(a, b, r, s, 4); m.rod(c.clone().addScaledVector(side, -arm / 2), c.clone().addScaledVector(side, arm / 2), r, s, 4);
  }
  /** berla se zlacenou závitnicí */
  crozier(foot: THREE.Vector3, hand: THREE.Vector3, len: number, s: Stone = GOLD): void {
    const { m } = this, d = V(0, 0, 0).subVectors(hand, foot).normalize(), top = foot.clone().addScaledVector(d, len);
    m.rod(foot, top, 0.024, s, 8); m.ball(top.x, top.y, top.z, 0.05, s, 10);
    let p = top.clone();
    for (let i = 1; i <= 16; i++) { const t = i / 16, a = Math.PI - t * Math.PI * 3, r = 0.17 * (1 - 0.72 * t), q = V(top.x + 0.17 + Math.cos(a) * r, top.y + 0.13 + Math.sin(a) * r, top.z); m.rod(p, q, 0.02, s, 6); p = q; }
  }
  /** paprsčitá svatozář nebo kruh hvězd */
  halo(c: THREE.Vector3, r: number, rays: number, s: Stone = GOLD): void {
    const { m } = this;
    for (let i = 0; i < rays; i++) { const a = i / rays * Math.PI * 2, q = r * (i % 2 ? 0.78 : 1); m.rod(V(c.x + Math.sin(a) * r * 0.55, c.y + Math.cos(a) * r * 0.55, c.z), V(c.x + Math.sin(a) * q, c.y + Math.cos(a) * q, c.z), 0.012, s, 5, 0.003); }
  }
  /** palmová ratolest */
  palm(a: THREE.Vector3, b: THREE.Vector3, s: Stone): void {
    const { m } = this, d = V(0, 0, 0).subVectors(b, a), l = d.length(), side = V(d.y, -d.x, 0).normalize();
    m.rod(a, b, 0.016, s, 6, 0.006);
    for (let i = 0; i < 13; i++) for (const e of [-1, 1]) { const t = 0.3 + 0.7 * i / 13, p = a.clone().addScaledVector(d, t), q = p.clone().addScaledVector(d, 0.2 / l * 1.2).addScaledVector(side, e * 0.19 * Math.sin(Math.PI * (0.25 + 0.7 * (1 - i / 13)))), w = d.clone().multiplyScalar(0.05 / l); for (const f of [0, 1]) f ? m.tri(p, q, p.clone().add(w), s) : m.tri(p, p.clone().add(w), q, s); }
  }
}
/** oválná kartuše v akantovém rámu */
function cartouche(m: Mason, f: THREE.Matrix4, rx: number, ry: number, s: Stone, field: Stone = s): void {
  const g = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(rx * 0.86, ry * 0.86, 0.07);
  m.mesh(g, f, field, true);
  m.trim(f, ellipse(0, 0, rx * 0.86, ry * 0.86, 24), [[0, 0], [0, 0.05], [0.03, 0.075], [0.065, 0.05], [0.07, 0]], s, true);
  for (let i = 0; i < 10; i++) { const a = (i + 0.5) / 10 * Math.PI * 2, c = Math.cos(a), q = Math.sin(a); leaf(m, f.clone().multiply(new THREE.Matrix4().makeTranslation(q * rx, c * ry, 0.0)).multiply(new THREE.Matrix4().makeRotationZ(-a)), rx * 0.62, ry * 0.42, 0.1, s); }
  for (const [x, y, e] of [[-rx * 0.9, ry * 0.95, 1], [rx * 0.9, ry * 0.95, -1], [-rx * 0.9, -ry * 0.95, 1], [rx * 0.9, -ry * 0.95, -1]]) volute(m, f.clone().multiply(at(x, y, 0)), rx * 0.27, 0.07, s, 1.7, e);
}
/** Kristus na kříži: pata kříže v (x, z), `k` měřítko postavy */
function crucifix(q: Scene, x: number, y0: number, y1: number, z: number, k: number, wood: Stone, body: Stone, id = 'krizovany'): (p: string | [number, number, number]) => THREE.Vector3 {
  const { m } = q, arm = y1 - 0.62 * k / 1.3;
  m.box(x, z, 0.17, 0.13, y0, y1, wood); m.box(x, z, 1.86 * k, 0.13, arm - 0.09, arm + 0.09, wood);
  const f = q.fig(id, x, arm - 1.62 * k, z + 0.16, 0, k, body);
  m.fine(() => { const t = at(x, y1 - 0.27, z + 0.07); m.plate(t, rect(0, 0, 0.5, 0.2), [], 0, 0.03, GOLD); lettering(m, t.clone().multiply(at(0, -0.05, 0.034)), 'INRI', 0.1, INK, 0.14); });
  return f;
}

export type Build = (q: Scene) => void;
/** jedna socha na podstavci */
const single = (id: string, s: Stone, base: Stone, o: { k?: number; yaw?: number; ped?: Parameters<Scene['ped']>[7]; w?: number; more?: (q: Scene, f: ReturnType<Scene['fig']>, y: number) => void } = {}): Build => (q) => {
  const w = o.w ?? 1.55; q.step();
  const y = q.ped(0, 0, w, Math.min(1.6, w), STEP, 3.0, base, o.ped ?? { panel: 'kartuse', taper: 0.18 });
  q.m.box(0, 0, 1.12, 1.05, y - 0.01, y + 0.13, s);
  const f = q.fig(id, 0, y + 0.1, 0, o.yaw ?? 0, o.k ?? 1.5, s);
  o.more?.(q, f, y + 0.1);
};
/** trojdílný podstavec se zvýšeným středem */
const triple = (q: Scene, base: Stone, mid: number, side: number, panel: 'kartuse' | 'gotika' | 'pole' = 'kartuse', text?: [string, string, string]): { x: number; mid: number; side: number } => {
  q.step(); const { m } = q, a = q.w / 2 - 0.55, d = 1.45;
  m.box(0, -0.15, q.w - 1.0, d - 0.5, STEP, side - 0.35, base);
  for (const [e, i] of [[-1, 0], [1, 2]]) q.ped(e * a, 0, 0.92, d - 0.2, STEP, side, base, { panel, taper: 0.1, text: text && [text[i]] });
  q.ped(0, 0.08, 1.2, d, STEP, mid, base, { panel, taper: 0.12, text: text && [text[1]] });
  return { x: a, mid, side };
};

export const BUILD: Record<number, Build> = {
  // sv. Ivo (M. B. Braun 1711): právník v baretu, pod ním Spravedlnost se šátkem na očích a prosící
  1326652925: (q) => { q.step(); const y = q.ped(-0.25, -0.1, 1.35, 1.45, STEP, 3.1, SAND, { panel: 'kartuse', taper: 0.2 }); q.fig('ivo', -0.3, y, -0.1, 0.15, 1.5, SAND); const f = q.fig('spravedlnost', 0.72, STEP + 0.62, 0.2, 0.35, 1.12, SAND); q.m.box(0.72, 0.2, 0.7, 0.75, STEP, STEP + 0.64, SAND); q.fig('zebrak', -0.62, STEP, 0.55, 0.9, 0.95, SAND); q.fig('jezisek', 0.18, STEP, 0.78, 0.2, 0.95, SAND);
    q.m.fine(() => { const h = f('l'); q.rod(h.clone().add(V(0, -0.1, 0)), h.clone().add(V(0.1, 0.75, 0.05)), 0.018, IRON); }); },
  // sv. Barbora, Markéta a Alžběta (F. M. Brokoff 1707)
  1326653642: (q) => { const t = triple(q, SAND, 3.1, 2.25, 'kartuse'); const b = q.fig('barbora', 0, t.mid, 0, 0, 1.5, SAND); q.fig('marketa', -t.x, t.side, 0, 0.25, 1.4, SAND); q.fig('alzbeta', t.x, t.side, 0, -0.2, 1.4, SAND); q.fig('zebrak', t.x + 0.42, t.side, 0.42, -0.9, 0.7, SAND);
    q.m.fine(() => { lettering(q.m, at(-t.x, t.side - 0.17, 0.72), 'S·MARGARITA', 0.085, INK); lettering(q.m, at(t.x, t.side - 0.17, 0.72), 'S·ELISABETHA', 0.08, INK); const h = b('l'); chalice(q.m, h.x, h.y - 0.02, h.z, 0.3, SAND); }); tower(q.m, 0.42, t.mid, -0.3, SAND); },
  // Pieta (E. Max 1859): Panna Marie s mrtvým Kristem, Jan a Marie Magdaléna, za nimi kříž
  1326653738: (q) => { q.step(); const y = q.ped(0, 0, 3.0, 1.55, STEP, 2.25, BLACK, { panel: 'gotika', taper: 0.1 }); q.fig('magdalena', 0.05, y + 0.1, -0.2, 0, 1.5, BLACK); q.fig('skala', 0, y - 0.05, -0.2, 0, 0.9, BLACK); q.fig('mrtvy', -0.1, y + 0.72, 0.32, -1.25, 1.2, BLACK); q.fig('jan', -1.05, y, -0.15, 0.5, 1.32, BLACK); q.fig('bolestna', 1.05, y, -0.15, -0.5, 1.3, BLACK); q.cross(V(0, y, -0.62), V(0, y + 3.5, -0.62), 1.5, 0.12, { ...BRONZE, rough: 0.6 }, 0.78); },
  // sv. Josef s Ježíškem (J. Max 1854), novogotický sokl
  1326691541: single('josef', BLACK, BLACK, { ped: { panel: 'gotika', taper: 0.1 }, k: 1.52, more: (q, f, y) => { q.fig('jezisek', -0.5, y - 0.1, 0.42, 0.25, 1.05, BLACK); q.m.fine(() => { const h = f('l'); lily(q.m, h, h.clone().add(V(0.22, 0.85, 0)), GOLD); }); } }),
  // sv. František Xaverský (F. M. Brokoff 1711): světec nad deskou, kterou nesou čtyři pokřtění
  1326692838: (q) => { q.step(); const { m } = q; m.prism(rect(0, 0, 2.5, 1.7), STEP, STEP + 0.24, BLACK); for (const [x, z, a, id] of [[-0.85, 0.45, -0.35, 'nosic'], [0.85, 0.45, 0.35, 'nosic'], [-0.72, -0.42, -2.4, 'nosic'], [0.72, -0.42, 2.4, 'nosic'], [0.05, 0.62, 0.1, 'zebrak']] as const) q.fig(id, x, STEP + 0.22, z, a, id === 'nosic' ? 1.02 : 1.0, BLACK, x < 0); q.fig('skala', 0, STEP + 0.2, -0.05, 0.4, 0.8, BLACK);
    m.prism([[-1.0, -0.6], [1.0, -0.6], [1.15, 0], [1.0, 0.62], [-1.0, 0.62], [-1.15, 0]], 2.98, 3.24, BLACK, true, true); m.fine(() => cartouche(m, at(0, 2.98, 0.66), 0.34, 0.42, BLACK)); m.box(0, -0.05, 0.9, 0.85, 3.22, 3.5, BLACK);
    const f = q.fig('xaver', 0, 3.48, -0.05, 0, 1.45, BLACK); q.fig('magdalena', -0.72, 3.22, 0.05, 0.75, 0.85, BLACK); q.fig('jezisek', 0.7, 3.22, 0.1, -0.6, 0.95, BLACK); m.fine(() => { const h = f('l'); q.cross(h.clone().add(V(-0.02, -0.12, 0)), h.clone().add(V(0.05, 0.62, 0)), 0.32, 0.024, GOLD); }); },
  // sv. Kryštof (E. Max 1857)
  1326694419: single('krystof', BLACK, BLACK, { ped: { panel: 'pole', taper: 0.05 }, w: 1.5, more: (q, f, y) => { const h = f('l'); q.rod(V(h.x + 0.14, y, h.z + 0.1), V(h.x - 0.08, y + 3.05, h.z - 0.06), 0.045, { ...BLACK, color: '#6d5a44' }); for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) twisted(q.m, x * 0.74, z * 0.74, STEP + 0.28, 2.77, 0.085, BLACK); } }),
  // sv. František Borgia (F. M. Brokoff 1710) se dvěma anděly
  1326696034: (q) => { const t = triple(q, BLACK, 3.05, 2.35, 'kartuse'); q.fig('borgia', 0, t.mid, 0, 0, 1.52, BLACK); const a = q.fig('andel-stit', t.x, t.side, 0.05, -0.3, 1.18, BLACK), b = q.fig('andel-stit', -t.x, t.side - 0.02, 0.05, 0.4, 1.05, BLACK, true); q.m.fine(() => { for (const [f, x] of [[a, 1], [b, -1]] as const) { const h = f('l'); q.m.mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.07, 28).rotateX(Math.PI / 2), at(h.x + x * 0.05, h.y + 0.22, h.z + 0.02, x * 0.3), BLACK); } }); },
  // sv. Ludmila s malým Václavem (dílna M. B. Brauna)
  1326697443: single('ludmila', PALE, SAND, { more: (q, f, y) => { q.fig('jezisek', -0.42, y - 0.05, 0.4, 0.35, 1.12, PALE); q.fig('putto-sedi', 0.62, y - 0.1, 0.3, -0.5, 0.8, PALE); q.m.fine(() => { cartouche(q.m, at(-0.85, y + 0.2, 0.35, -0.35), 0.2, 0.32, PALE); const h = f('l'); q.m.plate(at(h.x, h.y, h.z + 0.04, 0.2), rect(0.02, -0.1, 0.26, 0.42), [], -0.02, 0.02, PALE, true); const c = f('head'); q.cross(V(c.x, c.y + 0.14, c.z), V(c.x, c.y + 0.38, c.z), 0.14, 0.014, GOLD); }); } }),
  // sv. František Serafinský se dvěma anděly (E. Max 1855)
  1326698533: (q) => { const t = triple(q, BLACK, 2.75, 2.35, 'gotika'); q.fig('mnich-kapuce', 0, t.mid, 0.02, 0, 1.58, BLACK); q.fig('andel', -t.x + 0.05, t.side, -0.02, 0.3, 1.2, BLACK, true); q.fig('andel', t.x - 0.05, t.side, -0.02, -0.3, 1.2, BLACK); q.m.fine(() => q.m.plate(at(t.x - 0.05, t.side + 1.45, 0.42, -0.3), rect(0, 0, 0.3, 0.4), [], -0.03, 0.03, BLACK, true)); },
  // sv. Mikuláš Tolentinský (J. B. Kohl 1708) rozdává chléb
  1714896921: single('mnich-podava', SAND, SAND, { ped: { panel: 'kartuse', taper: 0.2, volutes: true }, w: 1.35, more: (q, _, y) => { q.fig('putto', 0.5, y - 0.1, 0.38, -0.3, 0.95, SAND); q.m.fine(() => { for (const [x, a] of [[0.42, 0], [0.56, 0.6], [0.48, 1.3]]) q.m.ball(x + 0.02, y + 1.02 + a * 0.03, 0.62 - a * 0.06, 0.085, SAND, 10, 0.65); }); } }),
  // Sen sv. Luitgardy (M. B. Braun 1710): Kristus se z kříže sklání ke klečící světici
  1714896919: (q) => { q.step(); const y = q.ped(0, 0, 2.3, 1.55, STEP, 2.7, PALE, { panel: 'kartuse', taper: 0.25 }), { m } = q; q.fig('oblaka-nizka', 0.45, y - 0.02, -0.12, 0.3, 0.95, PALE); crucifix(q, 0.42, y + 0.3, y + 3.0, -0.35, 1.18, { ...PALE, soot: 0.4 }, PALE, 'krizovany-sklon'); q.fig('luitgarda', -0.42, y - 0.02, 0.3, 2.35, 1.32, PALE); q.fig('putto-sedi', 0.98, y + 0.42, 0.25, -0.5, 0.82, PALE); q.fig('putto', 1.02, y + 0.95, -0.3, -0.7, 0.72, PALE); q.fig('putto-sedi', 0.2, y + 0.05, 0.68, 0.2, 0.7, PALE); m.fine(() => lettering(m, at(0, STEP + 0.36, 0.79), 'S·LUITGARDIS', 0.1, INK)); },
  // sv. Vojtěch (F. M. Brokoff 1709), podstavec s putty
  1714896924: single('vojtech', SAND, SAND, { w: 1.3, ped: { panel: 'kartuse', taper: 0.25 }, more: (q) => { q.fig('putto', -0.72, STEP, 0.62, 0.3, 0.92, SAND, true); q.fig('putto', 0.72, STEP, 0.62, -0.3, 0.92, SAND); } }),
  // sv. Jan z Mathy, Felix z Valois a Ivan (F. M. Brokoff 1714): jeskyně s vězni, turecký strážný se psem, jelen
  1326712565: (q) => { q.step(3.9); const { m } = q; q.fig('skala-jeskyne', 0.1, STEP - 0.05, -0.15, 0, 1.0, SAND); const top = STEP + 2.45; q.fig('mnich-kapuce', -0.35, top, -0.1, 0.35, 1.42, SAND); q.fig('mnich-prsa', 0.72, top + 0.08, -0.15, -0.25, 1.45, SAND); q.fig('mnich-podava', 1.35, STEP + 1.55, 0.05, -0.4, 1.2, SAND);
    q.fig('turek', -1.5, STEP, 0.52, 0.35, 1.22, SAND); q.fig('pes', -0.55, STEP, 0.92, 0.1, 0.9, SAND); q.fig('jelen', 0.35, STEP + 2.1, 0.3, 0.5, 0.72, SAND); q.fig('vezen', 0.02, STEP + 0.02, 0.18, 0.1, 0.88, PALE); q.fig('vezen', 0.45, STEP + 0.02, 0.15, -0.35, 0.86, PALE, true);
    m.fine(() => { for (let i = 0; i < 6; i++) m.rod(V(-0.42 + i * 0.2, STEP, 0.86), V(-0.42 + i * 0.2, STEP + 1.5, 0.82), 0.018, IRON, 6); for (const y of [0.35, 1.0]) m.rod(V(-0.5, STEP + y, 0.85), V(0.66, STEP + y, 0.85), 0.016, IRON, 6); q.cross(V(0.52, STEP + 3.05, 0.45), V(0.52, STEP + 3.42, 0.45), 0.2, 0.018, GOLD); }); },
  // sv. Václav (J. K. Böhm 1858) s korouhví a štítem
  1326713041: single('vaclav', BLACK, BLACK, { ped: { panel: 'pole', taper: 0.12 }, w: 1.45, more: (q, f, y) => { banner(q.m, f('r'), y, 3.25, BLACK); q.m.fine(() => { const h = f('l'); eagle(q.m, at(h.x + 0.04, h.y + 0.02, h.z + 0.16, 0.25), 0.3, 0.42, BLACK); }); } }),
  // Madona se sv. Bernardem (M. V. Jäckel 1709), andělé s nástroji umučení
  1326714464: (q) => { const t = triple(q, SAND, 2.35, 2.2); q.fig('oblaka-sloup', 0, t.mid - 0.1, -0.05, 0, 1.0, SAND); q.fig('madona', 0, t.mid + 2.05, -0.05, 0, 1.2, SAND); q.fig('mnich-kleci', t.x, t.side, 0.0, -0.9, 1.3, SAND); q.fig('putto', -t.x - 0.1, t.side, 0.15, 0.4, 1.05, SAND); q.fig('putto-sedi', -t.x + 0.5, t.side - 0.1, 0.42, 0.2, 0.9, SAND); q.cross(V(-0.55, t.side - 0.45, 0.85), V(-1.45, t.side + 1.35, 0.42), 0.8, 0.08, SAND, 0.75, V(0.8, 0.42, 0.42)); q.m.fine(() => q.rod(V(0.32, t.mid + 3.3, 0.25), V(0.42, t.mid + 4.2, 0.2), 0.016, GOLD)); },
  // Madona se sv. Dominikem a Tomášem Akvinským (M. V. Jäckel 1708)
  1326744552: (q) => { const t = triple(q, BLACK, 2.35, 2.3); q.fig('oblaka-sloup', 0, t.mid - 0.1, -0.08, 0.8, 0.78, BLACK); q.m.ball(0, t.mid + 0.95, 0.12, 0.42, BLACK, 24); q.fig('madona', 0, t.mid + 1.65, -0.05, 0, 1.2, BLACK); q.fig('mnich-vzhuru', -t.x, t.side, 0, 0.75, 1.35, BLACK, true); const f = q.fig('mnich-vzhuru', t.x, t.side, 0, -0.65, 1.35, BLACK); q.fig('pes', -0.45, t.side - 0.1, 0.55, 0.4, 0.55, BLACK); q.fig('putto-sedi', 0.5, t.side - 0.08, 0.5, -0.4, 0.75, BLACK); q.m.fine(() => { const h = f('r'); q.m.plate(at(h.x, h.y + 0.16, h.z, -0.4), rect(0, 0, 0.42, 0.34), [], -0.04, 0.04, BLACK, true); }); },
  // Kalvárie: bronzový Kristus se zlaceným hebrejským nápisem, pískovcová Panna Marie a Jan (E. Max 1861)
  1326746379: (q) => { q.step(3.9); const { m } = q; m.fine(() => m.panel(at(0, 0.18, D / 2 + 0.012), rect(0, 0.36, 1.9, 0.72), 0, { ...RED, soot: 0.25 })); q.fig('skala', 0, STEP - 0.03, -0.05, 0, 1.0, BLACK); m.box(0, -0.35, 0.5, 0.45, STEP, 2.1, BLACK);
    m.fine(() => { for (const x of [-0.62, 0, 0.62]) cartouche(m, at(x, STEP + 0.42 - Math.abs(x) * 0.1, 0.72 - Math.abs(x) * 0.12, x * 0.5), 0.2, 0.28, BRONZE); }); q.m.ball(0, 2.02, 0.12, 0.13, GOLD, 14); crucifix(q, 0, 1.7, 5.75, -0.3, 1.2, BRONZE, BRONZE); hebrew(m, 0, 4.72, -0.05);
    for (const [id, x] of [['bolestna', -1.42], ['jan', 1.42]] as const) { q.ped(x, 0, 0.88, 1.0, STEP, 1.95, BLACK, { taper: 0.08 }); q.fig(id, x, 1.95, 0, -x * 0.25, 1.42, BLACK); } },
  // sv. Anna Samotřetí (M. V. Jäckel 1707)
  1326748501: single('anna', PALE, PALE, { ped: { panel: 'volne', taper: 0.42 }, w: 1.75, more: (q, _, y) => { q.fig('jezisek', -0.48, y - 0.05, 0.36, 0.4, 1.12, PALE); q.m.ball(0.72, y + 2.05, 0.35, 0.14, PALE, 14); q.m.fine(() => { for (const x of [-0.62, 0.62]) cartouche(q.m, at(x, STEP + 0.42, 0.88), 0.17, 0.2, PALE); }); } }),
  // sv. Cyril a Metoděj (K. Dvořák 1938): bosovaný skalní sokl
  1326750530: (q) => { q.step(); const { m } = q; q.fig('skala', 0, STEP - 0.03, -0.05, 0.6, 1.25, PALE); m.loft(0, -0.05, [[1.25, STEP], [1.12, STEP + 0.72], [0.0, STEP + 0.74]], 18, PALE, 0, false); const y = STEP + 0.7; q.fig('mnich-kapuce', 0.42, y + 0.1, -0.2, 0.1, 1.6, PALE); q.fig('vojtech', -0.45, y, -0.05, -0.1, 1.5, PALE); q.fig('magdalena', -0.95, y - 0.3, 0.42, 1.1, 1.1, PALE); q.fig('jezisek', 0.95, y - 0.15, 0.42, -0.6, 1.15, PALE); },
  // sv. Jan Křtitel (J. Max 1857) se zlaceným křížem
  1326751694: single('krtitel', BLACK, BLACK, { w: 1.4, ped: { panel: 'pole', taper: 0.25 }, more: (q, f, y) => { const h = f('l'), a = V(h.x + 0.05, y, h.z + 0.02), b = V(h.x + 0.02, y + 3.05, h.z); q.cross(a, b, 0.62, 0.026, GOLD, 0.87); q.m.fine(() => cartouche(q.m, at(0, 2.45, 0.74), 0.24, 0.24, BLACK)); } }),
  // sv. Norbert, Václav a Zikmund (J. Max 1853)
  1326752829: (q) => { const t = triple(q, BLACK, 2.95, 2.55, 'gotika', ['S·VENCESLAUS', 'S·NORBERTUS', 'S·SIGISMUNDUS']); const n = q.fig('norbert', 0, t.mid, 0, 0, 1.42, BLACK), v = q.fig('vaclav', -t.x, t.side, 0, 0.15, 1.42, BLACK), z = q.fig('zikmund', t.x, t.side, 0, -0.15, 1.42, BLACK); banner(q.m, v('r'), t.side, 3.1, BLACK); q.m.fine(() => { const h = n('l'); monstrance(q.m, h.x, h.y - 0.05, h.z + 0.02, BLACK); const s = z('l'); sword(q.m, V(s.x + 0.12, s.y + 0.32, s.z), V(s.x + 0.02, t.side + 0.1, s.z + 0.12), BLACK); }); },
  // sv. Jan Nepomucký (J. Brokoff podle M. Rauchmüllera, 1683): bronz se zlacenou palmou a hvězdami, bronzové reliéfy
  1326769332: (q) => { q.step(3.4); const { m } = q, y = 3.0; for (const e of [-1, 1]) q.ped(e * 1.08, 0.05, 1.1, 1.35, STEP, 2.35, SAND, { taper: 0.05 }); q.ped(0, 0, 1.15, 1.4, STEP, y, SAND, { panel: 'kartuse', taper: 0.1 });
    for (const e of [-1, 1]) relief(q, e * 1.08, 1.74, 0.75, e); m.box(0, 0, 1.05, 1.0, y, y + 0.12, BRONZE);
    const f = q.fig('nepomuk', 0, y + 0.1, 0, 0, 1.52, BRONZE), h = f('head'), l = f('l'), r = f('r'); q.cross(V(l.x - 0.28, l.y - 0.22, l.z + 0.02), V(l.x + 0.42, l.y + 0.42, l.z - 0.06), 0.42, 0.04, BRONZE, 0.7, V(-0.62, 0.72, 0.3)); q.palm(V(r.x + 0.02, r.y - 0.32, r.z), V(r.x - 0.38, r.y + 0.95, r.z + 0.02), GOLD);
    m.trim(at(h.x, h.y + 0.05, h.z - 0.05), ellipse(0, 0, 0.46, 0.46, 40), [[-0.012, -0.012], [-0.012, 0.012], [0.012, 0.012], [0.012, -0.012], [-0.012, -0.012]], GOLD, true); for (let i = 0; i < 5; i++) { const a = (i - 2) * 1.15; star(m, at(h.x + Math.sin(a) * 0.46, h.y + 0.05 + Math.cos(a) * 0.46, h.z - 0.04), 0.1, GOLD, 5); } },
  // sv. Antonín Paduánský (J. O. Mayer 1707) mezi vázami
  1326770692: single('mnich-dite', SAND, SAND, { ped: { panel: 'pole', taper: 0.12 }, w: 1.4, more: (q, f, y) => { const h = f('l'); q.ped(h.x + 0.12, h.z - 0.02, 0.34, 0.34, y, y + 1.15, SAND, {}); const c = q.fig('putto', h.x + 0.1, y + 1.13, h.z - 0.02, -0.7, 0.72, SAND); q.halo(f('head').add(V(0, 0.22, -0.02)), 0.24, 10, IRON); void c; for (const x of [-1.02, 1.02]) urn(q.m, x, STEP, 0.1, 1.0, PALE); } }),
  // sv. Juda Tadeáš (J. O. Mayer 1708) s kyjem
  1326772759: single('juda', SAND, SAND, { ped: { taper: 0.35, volutes: true, text: ['DEVOTO', 'CHRISTI', 'AMICO'] }, w: 1.5 }),
  // sv. Vincenc Ferrerský a Prokop (F. M. Brokoff 1712), pod nimi kleslé postavy
  4799904788: (q) => { q.step(); const y = q.ped(0, 0, 2.05, 1.55, STEP, 2.8, SAND, { panel: 'pole', taper: 0.0 }); for (const x of [-0.95, 0, 0.95]) q.fig('nosic', x, STEP + 0.05, 0.72, x * 0.2, 0.86, SAND, x < 0); const a = q.fig('mnich-vzhuru', -0.48, y + 0.2, -0.1, 0.1, 1.4, SAND), b = q.fig('prokop', 0.52, y + 0.2, -0.1, -0.05, 1.42, SAND); q.fig('zebrak', -0.55, y - 0.05, 0.4, 1.4, 0.72, SAND); q.fig('zebrak', 0.62, y - 0.05, 0.42, -1.3, 0.72, SAND, true); q.m.box(0, -0.15, 1.8, 0.9, y - 0.02, y + 0.22, SAND); q.halo(a('head').add(V(0, 0.04, -0.12)), 0.36, 22); const h = b('l'); q.crozier(V(h.x + 0.1, y + 0.3, h.z + 0.1), h, 2.75, SAND); },
  // sv. Augustin (J. B. Kohl 1708) se zdviženým srdcem
  1370412303: single('augustin', SAND, PALE, { ped: { panel: 'kartuse', taper: 0.2, volutes: true }, w: 1.35, more: (q, f, y) => { q.fig('putto-sedi', 0.42, y - 0.05, 0.42, -0.3, 0.82, SAND); const r = f('r'), h = f('l'); q.m.fine(() => { q.m.ball(r.x, r.y + 0.08, r.z, 0.085, SAND, 12, 1.15); for (let i = 0; i < 5; i++) q.m.rod(V(r.x + (i - 2) * 0.03, r.y + 0.14, r.z), V(r.x + (i - 2) * 0.05, r.y + 0.3 - Math.abs(i - 2) * 0.05, r.z), 0.022, GOLD, 5, 0.003); }); q.crozier(V(h.x + 0.02, y + 0.05, h.z + 0.12), h, 3.0); } }),
  // sv. Kajetán (F. M. Brokoff 1709) před sloupem oblaků s andílky
  1714896917: (q) => { q.step(); const { m } = q, y = STEP + 1.5; m.loft(0, 0.1, [[0.82, STEP], [0.8, STEP + 0.15], [0.62, STEP + 0.35], [0.66, STEP + 0.6], [0.95, STEP + 1.1], [1.0, STEP + 1.32], [0.9, STEP + 1.45], [0.0, y]], 28, PALE, 0, true); m.fine(() => { const f = at(0, STEP + 0.98, 0.98); m.mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(0.33, 0.25, 0.08), f, RED, true); for (const e of [-1, 1]) { volute(m, at(e * 0.98, STEP + 1.1, 0.3), 0.32, 0.22, PALE, 2, -e); volute(m, at(e * 0.8, STEP + 0.35, 0.35), 0.2, 0.2, PALE, 1.8, e); } });
    q.fig('oblaka-nizka', 0, y - 0.15, 0.05, 0, 0.62, PALE); q.fig('kajetan', 0, y + 0.32, 0.12, 0, 1.42, PALE); q.fig('oblaka-sloup', 0, y + 0.1, -0.55, 0.4, 1.5, PALE); for (const e of [-1, 1]) q.fig('putto-sedi', e * 0.95, y - 0.02, 0.3, -e * 0.4, 0.78, PALE, e < 0); },
  // sv. Filip Benicius (M. B. Mandl 1714), jediná mramorová socha mostu; u nohou tiára
  1714896915: single('mnich-prsa', MARBLE, PALE, { w: 1.35, ped: { panel: 'kartuse', taper: 0.18 }, more: (q, _, y) => { q.m.loft(-0.46, 0.3, [[0.17, y], [0.18, y + 0.1], [0.165, y + 0.12], [0.17, y + 0.22], [0.14, y + 0.24], [0.13, y + 0.34], [0.07, y + 0.42], [0, y + 0.45]], 18, MARBLE, 0, true); } }),
  // sv. Vít (F. M. Brokoff 1714) na skále se lvy
  1714896926: (q) => { q.step(); q.fig('skala-vysoka', 0, STEP - 0.05, -0.1, 0, 0.92, SAND); const y = STEP + 2.12; const f = q.fig('vit', -0.05, y, -0.12, 0, 1.42, SAND); q.fig('lev', 0.55, y - 0.35, 0.12, 0.35, 0.72, SAND); q.fig('lev', 0.55, STEP + 0.35, 0.62, 0.5, 0.75, SAND); q.fig('lev', -0.6, STEP + 0.55, 0.6, Math.PI - 0.5, 0.72, SAND); q.m.fine(() => { const c = f('head'); q.cross(V(c.x, c.y + 0.14, c.z), V(c.x, c.y + 0.34, c.z), 0.12, 0.013, GOLD); lettering(q.m, at(0, STEP - 0.42, D / 2 + 0.006), 'S·VITUS', 0.14, INK); }); },
  // Salvátor se sv. Kosmou a Damiánem (J. O. Mayer 1709)
  1326780320: (q) => { const t = triple(q, PALE, 2.95, 2.5); q.fig('oblaka-nizka', 0, t.mid - 0.12, 0, 0, 0.62, SAND); const f = q.fig('salvator', 0, t.mid + 0.28, 0.05, 0, 1.38, SAND); q.fig('lekar', -t.x, t.side, 0, 0.2, 1.36, SAND); q.fig('lekar', t.x, t.side, 0, -0.2, 1.36, SAND, true); const h = f('l'); q.cross(V(h.x + 0.12, t.mid + 1.1, h.z - 0.3), V(h.x + 0.1, t.mid + 3.35, h.z - 0.28), 1.0, 0.085, PALE, 0.8); },
  // Bruncvík (L. Šimek 1884): rytíř se zlaceným mečem na pozdně gotickém sloupu u pilíře pod mostem
  1346673301: (q) => { const { m } = q, y = 0.55, b = -m.under; m.prism(rect(0, 0, 1.7, 1.7), b, b + 1.6, GRANITE); m.course(rect(0, 0, 1.3, 1.3), [[0.2, 0], [0.18, 0.12], [0.05, 0.3], [0, 0.4]], b + 1.6, SAND); m.prism(rect(0, 0, 1.3, 1.3), b + 1.6, y - 0.6, SAND, false); m.course(rect(0, 0, 1.3, 1.3), [[0, 0], [0.04, 0.05], [0.05, 0.2], [0.2, 0.42], [0.2, 0.54], [0.1, 0.6]], y - 0.6, SAND); m.prism(rect(0, 0, 1.5, 1.5), y - 0.02, y, SAND);
    m.fine(() => { for (let i = 0; i < 4; i++) { const f = at(0, 0, 0, i * Math.PI / 2).multiply(at(0, 0, 0.65)); for (let r = 0; r * 1.9 < -b - 3; r++) { const y0 = b + 2.2 + r * 1.9; m.trim(f, shift(gothicArch(0.86, 1.0, 0.95, 6), 0, y0), [[0, 0], [0.015, 0.05], [0.06, 0.05], [0.08, 0]], SAND, true); if (r % 2 === 0) cartouche(m, f.clone().multiply(at(0, y0 + 0.62, 0)), 0.2, 0.26, SAND); } for (const x of [-0.45, 0, 0.45]) leaf(m, f.clone().multiply(at(x, y - 0.5, 0.05)), 0.32, 0.34, 0.16, SAND); } });
    const f = q.fig('bruncvik', 0, y, 0, 0, 1.36, SAND), r = f('r'), l = f('l'); sword(m, V(r.x, r.y - 0.12, r.z + 0.02), V(r.x - 0.28, r.y + 1.35, r.z + 0.1), GOLD); m.fine(() => { const g = at(l.x + 0.02, y + 0.02, l.z + 0.24, 0.2); m.plate(g, [[-0.32, 0.12], [0, 0], [0.32, 0.12], [0.36, 1.05], [0.05, 0.98], [-0.32, 1.08]], [], -0.05, 0.05, SAND, true); eagle(m, g.clone().multiply(at(0, 0.6, 0.05)), 0.2, 0.28, SAND); }); q.fig('lev', -0.35, y, 0.35, 1.2, 0.42, SAND); },
};

// ---- atributy --------------------------------------------------------------------------------------------------------
function chalice(m: Mason, x: number, y: number, z: number, h: number, s: Stone): void { m.loft(x, z, [[0.09, 0], [0.085, 0.06], [0.03, 0.16], [0.028, 0.32], [0.045, 0.38], [0.03, 0.46], [0.08, 0.6], [0.105, 0.8], [0.11, 1], [0.09, 1], [0.06, 0.72], [0, 0.66]].map(([r, t]) => [r * h / 0.3, y + t * h] as P2), 16, s, 0, true); }
/** věž, atribut sv. Barbory */
function tower(m: Mason, x: number, y: number, z: number, s: Stone): void { m.loft(x, z, [[0.24, y], [0.24, y + 0.95], [0.29, y + 1.02], [0.29, y + 1.18], [0.22, y + 1.18], [0.22, y + 1.08], [0, y + 1.08]], 16, s, 0, false); }
function lily(m: Mason, a: THREE.Vector3, b: THREE.Vector3, s: Stone): void { m.rod(a, b, 0.012, s, 6); for (let i = 0; i < 6; i++) leaf(m, at(b.x, b.y, b.z, i * Math.PI / 3), 0.07, 0.14, 0.1, s); m.ball(b.x, b.y, b.z, 0.03, s, 8); }
/** točený sloupek v nároží podstavce */
function twisted(m: Mason, x: number, z: number, y0: number, y1: number, r: number, s: Stone): void {
  m.box(x, z, r * 2.6, r * 2.6, y0, y0 + 0.08, s); m.box(x, z, r * 2.6, r * 2.6, y1 - 0.08, y1, s);
  const n = 22, h = y1 - y0 - 0.16;
  for (const k of [0, 1, 2]) for (let i = 0; i < n; i++) { const P = (t: number) => { const a = k * Math.PI * 2 / 3 + t * Math.PI * 5; return V(x + Math.sin(a) * r * 0.5, y0 + 0.08 + t * h, z + Math.cos(a) * r * 0.5); }; m.rod(P(i / n), P((i + 1) / n), r * 0.62, s, 6); }
}
/** korouhev na kopí v ruce postavy */
function banner(m: Mason, h: THREE.Vector3, y: number, len: number, s: Stone): void {
  const x = h.x - 0.02, z = h.z + 0.03, top = y + len; m.rod(V(x, y, z), V(x, top, z), 0.026, s, 8); m.loft(x, z, [[0.05, top], [0.035, top + 0.06], [0, top + 0.28]], 4, s);
  const n = 8, W = (u: number, v: number) => V(x + 0.03 + u * 0.34, top - 0.12 - v * (0.95 - 0.28 * u), z + Math.sin(u * 5 + v * 4) * 0.055 * (0.3 + u));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const q = [W(i / n, j / n), W(i / n, (j + 1) / n), W((i + 1) / n, (j + 1) / n), W((i + 1) / n, j / n)]; m.quad(q[0], q[1], q[2], q[3], s); m.quad(q[3], q[2], q[1], q[0], s); }
}
/** štít s orlicí: obrys a reliéf */
function eagle(m: Mason, f: THREE.Matrix4, w: number, h: number, s: Stone): void {
  const shield: P2[] = [[-w, h * 0.8], [-w, -h * 0.1], [-w * 0.62, -h * 0.62], [0, -h], [w * 0.62, -h * 0.62], [w, -h * 0.1], [w, h * 0.8]]; m.plate(f, shield, [], -0.02, 0.025, s, true); m.trim(f, shield, [[-0.035, 0.024], [-0.03, 0.05], [0, 0.05], [0, 0.02]], s, true);
  const p: P2[] = [[0, h * 0.62], [w * 0.12, h * 0.5], [w * 0.1, h * 0.3], [w * 0.7, h * 0.55], [w * 0.62, h * 0.05], [w * 0.48, -h * 0.12], [w * 0.4, h * 0.0], [w * 0.28, -h * 0.2], [w * 0.14, -h * 0.12], [w * 0.2, -h * 0.55], [0, -h * 0.68]]; m.plate(f, [...p, ...p.slice(1, -1).reverse().map(([x, y]) => [-x, y] as P2)].reverse(), [], 0.02, 0.05, s);
}
function sword(m: Mason, a: THREE.Vector3, b: THREE.Vector3, s: Stone): void {
  const d = V(0, 0, 0).subVectors(b, a).normalize(), side = V(d.y, -d.x, 0).normalize(), g = a.clone().addScaledVector(d, 0.22); m.rod(a, g, 0.022, s, 8); m.ball(a.x, a.y, a.z, 0.042, s, 10);
  m.rod(g.clone().addScaledVector(side, -0.15), g.clone().addScaledVector(side, 0.15), 0.018, s, 8); m.rod(g, b, 0.034, s, 4, 0.01);
}
function monstrance(m: Mason, x: number, y: number, z: number, s: Stone): void { chalice(m, x, y - 0.12, z, 0.3, s); m.mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 24).rotateX(Math.PI / 2), at(x, y + 0.32, z), s); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; m.rod(V(x + Math.sin(a) * 0.12, y + 0.32 + Math.cos(a) * 0.12, z), V(x + Math.sin(a) * 0.2, y + 0.32 + Math.cos(a) * 0.2, z), 0.014, s, 5, 0.004); } }
function urn(m: Mason, x: number, y: number, z: number, h: number, s: Stone): void {
  m.box(x, z, 0.52, 0.52, y, y + 0.18, s); m.loft(x, z, ([[0.2, 0.18], [0.13, 0.24], [0.11, 0.3], [0.16, 0.34], [0.27, 0.48], [0.3, 0.64], [0.3, 0.7], [0.24, 0.76], [0.23, 0.82], [0.29, 0.86], [0.27, 0.92], [0.15, 1.0], [0.05, 1.05], [0.07, 1.1], [0, 1.16]] as P2[]).map(([r, t]) => [r * h, y + t * h] as P2), 24, s, 0, true);
  m.fine(() => { for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; leaf(m, at(x + Math.sin(a) * 0.17 * h, y + 0.34 * h, z + Math.cos(a) * 0.17 * h, a).multiply(new THREE.Matrix4().makeRotationX(0.5)), 0.17 * h, 0.24 * h, 0.05, s); } });
}
/** bronzový reliéf na podstavci sv. Jana Nepomuckého: svržení z mostu (vpravo) a voják se psem (vlevo), místa dotyku se lesknou */
function relief(q: Scene, x: number, y: number, z: number, side: number): void {
  const { m } = q, f = at(x, y, z), w = 0.88, h = 0.66; m.fine(() => {
    m.panel(f, rect(0, 0, w, h), 0.012, BRONZE); m.trim(f, rect(0, 0, w, h), [[-0.01, 0], [-0.01, 0.04], [0.03, 0.05], [0.05, 0]], BRONZE, true);
    const flat = (dx: number, dy: number, k: number, yaw: number) => f.clone().multiply(at(dx, dy, 0.02)).multiply(new THREE.Matrix4().makeScale(k, k, k * 0.22)).multiply(at(0, 0, 0, yaw));
    const list: [string, number, number, number, number, Stone][] = side > 0 ? [['bruncvik', -0.3, -0.3, 0.27, 0.8, BRONZE], ['lekar', -0.05, -0.3, 0.27, 0.3, BRONZE], ['nepomuk', 0.14, 0.0, 0.17, 0.6, POLISHED], ['bruncvik', 0.33, -0.3, 0.28, -0.7, BRONZE]] : [['bruncvik', -0.28, -0.3, 0.29, 0.5, BRONZE], ['pes', -0.02, -0.3, 0.3, 0.2, POLISHED], ['barbora', 0.2, -0.3, 0.28, -0.4, BRONZE], ['jezisek', 0.36, -0.3, 0.27, -0.6, BRONZE]];
    for (const [id, dx, dy, k, yaw, s] of list) place(m, q.st, `${id}~`, flat(dx, dy, k, yaw), s);
    if (side > 0) m.plate(f, [[-0.42, -0.31], [0.42, -0.31], [0.42, -0.2], [0.2, -0.13], [-0.42, -0.2]], [], 0.0, 0.03, BRONZE); else for (const dx of [-0.36, 0.05, 0.4]) m.trim(f, shift(gothicArch(0.26, 0.3, 0.6, 5), dx, -0.02), [[0, 0], [0, 0.02], [0.03, 0.02], [0.03, 0]], BRONZE);
  });
}
/** zlacený hebrejský nápis „Svatý, svatý, svatý Hospodin zástupů“ (1696) v oblouku kolem ramen kříže */
function hebrew(m: Mason, x: number, y: number, z: number): void {
  // tahy písmen v poli 4 × 5, čte se zprava doleva
  const G: Record<string, string> = { ק: '40 45 05 03 12,10 13', ד: '05 45,35 30', ו: '25 20', ש: '05 01 10 30 41 45,25 21', י: '25 23', ה: '05 45 40,10 13', צ: '05 14 40 00,45 33 22', ב: '05 45 40,00 50', א: '05 40,45 33 31,03 01 00', ת: '05 45 40,15 11 00' };
  const word = (t: string, a0: number, step: number, r: number) => [...t].forEach((c, i) => { const a = a0 + i * step, f = at(x + Math.sin(a) * r, y + Math.cos(a) * r, z).multiply(new THREE.Matrix4().makeRotationZ(Math.cos(a) < 0 ? Math.PI - a : -a)).multiply(at(-0.075, -0.09, 0)), k = 0.036;
    for (const l of (G[c] ?? '').split(',')) { const p = l.split(' ').map((u) => [Number(u[0]) * k, Number(u[1]) * k] as P2); for (let j = 0; j + 1 < p.length; j++) m.rod(V(p[j][0], p[j][1], 0).applyMatrix4(f), V(p[j + 1][0], p[j + 1][1], 0).applyMatrix4(f), 0.0135, GOLD, 6); } });
  m.trim(at(x, y, z - 0.02), Array.from({ length: 25 }, (_, i) => { const a = 1.25 + (i / 24) * (Math.PI * 2 - 2.5); return [Math.sin(a) * 0.98, Math.cos(a) * 0.98] as P2; }), [[-0.012, 0], [-0.012, 0.02], [0.012, 0.02], [0.012, 0]], GOLD);
  word('קדוש', 0.27, -0.18, 1.22); word('קדושקדוש', 2.62, -0.155, 1.12); word('יהוהצבאות', -1.42, -0.155, 1.12);
}

export const charlesKey = (id: number): string => `charles:${id}`;
const byId = new Map<number, CharlesStatue>(CHARLES_STATUES.map((s) => [s.id, s]));
/** modely soch podle klíče `charles:<uzel OSM>` */
export const CHARLES_MODELS = Object.fromEntries(CHARLES_STATUES.map((s) => [charlesKey(s.id), {
  statues: 'most', near: 380, flood: 0, statueLamp: true, fine: s.kind === 'bruncvik' ? 70 : 48,
  build: (m: Mason, st: Statues) => BUILD[s.id](new Scene(m, st, pedestalWidth(byId.get(s.id)!))),
}]));
