// Společná stavebnice novorenesančních paláců v Ultra (Národní divadlo, Národní muzeum): rámec stěny, bosáž, korintský řád,
// kuželkové atiky, konzolová římsa a reliéfní pásy. Barvy kamene určí každá památka přes `palace({ … })`.
import * as THREE from 'three';
import { frame, type Win, type XZ } from '../../nationalTheatrePlan';
import { slab } from './gothic';
import { KIND, at, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, leaf, turned, volute } from './ornament';

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const tr = (m4: THREE.Matrix4, x: number, y: number, z = 0) => m4.clone().multiply(at(x, y, z));
export const scaled = (m4: THREE.Matrix4, k: number) => m4.clone().multiply(new THREE.Matrix4().makeScale(k, k, k));
/** rámec stěny: počátek v bodě a, místní x = −s, z ven */
export const wallFrame = (a: XZ, b: XZ) => { const f = frame(a, b); return { f, m: at(a[0], 0, a[1], f.yaw) }; };

/** hranol před lícem: líc a čtyři boky */
export function block(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, s: Stone): void {
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f);
  m.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), s);
  m.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0), s);
  m.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), s, null, [0.6, 0.6, 0.8, 0.8]);
  m.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), s);
  m.quad(P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), s);
}

export const FRAME: Profile = [[0, 0], [0, 0.06], [0.05, 0.09], [0.16, 0.09], [0.2, 0.14], [0.26, 0.12], [0.28, 0]];


/** drobný list z dálky čitelný jako plastický klín (čtyři plochy) */
export function bud(m: Mason, f: THREE.Matrix4, w: number, h: number, z: number, s: Stone): void {
  const p = (x: number, y: number, q: number) => V(x, y, q).applyMatrix4(f), o = p(0, h * 0.42, z), ring4 = [p(0, 0, 0), p(w / 2, h * 0.45, 0), p(0, h, z * 0.3), p(-w / 2, h * 0.45, 0)];
  for (let i = 0; i < 4; i++) m.tri(ring4[i], ring4[(i + 1) % 4], o, s);
}
/** korintská hlavice pro sloupy vysoko nad zemí: dva věnce klínových listů, nárožní voluty a abakus */
export function capital(m: Mason, x: number, z: number, y: number, r: number, h: number, s: Stone): void {
  m.loft(x, z, [[r, y], [r * 0.98, y + h * 0.5], [r * 1.25, y + h * 0.86]], 12, s, 0, true);
  for (const [k, y0, w, q] of [[0, 0, 0.72, 0.52], [0.5, h * 0.28, 0.78, 0.56]] as const) for (let i = 0; i < 8; i++) bud(m, at(x, 0, z, (i + k) * Math.PI / 4).multiply(at(0, y + y0, r * 0.98)), r * w, h * q, r * 0.34, s);
  for (let i = 0; i < 4; i++) { const f = at(x, 0, z, (i + 0.5) * Math.PI / 2).multiply(at(0, y + h * 0.7, r * 1.28)); for (const e of [-1, 1]) volute(m, f.clone().multiply(new THREE.Matrix4().makeRotationY(e * 0.62)).multiply(at(e * r * 0.24, 0, 0)), r * 0.27, r * 0.12, s, 1.05, e); }
  m.box(x, z, r * 2.7, r * 2.7, y + h * 0.87, y + h, s);
}

/** kámen stěn, bosáže a článků */
export interface Stones { rustic: Stone; trim: Stone }

export function palace({ rustic: RUSTIC, trim: TRIM }: Stones) {
  /** trojúhelný štít nad oknem */
  function gable(m: Mason, f: THREE.Matrix4, w: number, rise: number, d: number): void {
    m.panel(f, [[-w / 2, 0], [w / 2, 0], [0, rise]], 0.08, TRIM);
    m.trim(f, [[w / 2 + 0.12, 0], [0, rise + 0.03], [-w / 2 - 0.12, 0]], [[-0.03, 0.04], [0, d * 0.6], [0.06, d], [0.13, d], [0.15, 0]], TRIM);
    m.trim(f, [[-w / 2 - 0.12, 0], [w / 2 + 0.12, 0]], [[0, 0], [0, d], [0.07, d * 0.8], [0.12, 0]], TRIM);
  }

  /** pilastr hlavního řádu: patka, dřík, korintská hlavice */
  function pilaster(m: Mason, wall: THREE.Matrix4, s: number, y0: number, y1: number, w = 0.78, z = 0.2, capital = true): void {
    const f = tr(wall, -s, 0), h = capital ? 0.95 : 0.3;
    block(m, f, -w / 2 - 0.1, w / 2 + 0.1, y0, y0 + 0.32, 0, z + 0.1, TRIM); block(m, f, -w / 2 - 0.05, w / 2 + 0.05, y0 + 0.32, y0 + 0.46, 0, z + 0.05, TRIM);
    block(m, f, -w / 2, w / 2, y0 + 0.46, y1 - 0.14, 0, z, TRIM); block(m, f, -w * 0.66, w * 0.66, y1 - 0.14, y1, 0, z + 0.14, TRIM);
    if (!capital) return;
    m.fine(() => {
      const c = tr(f, 0, y1 - h, z);
      for (const e of [-1, 1]) volute(m, tr(c, e * w * 0.45, h * 0.66, -0.04), w * 0.2, 0.15, TRIM, 1.2, e);
      for (const e of [-0.27, 0.27]) leaf(m, tr(c, e * w, 0, 0), w * 0.5, h * 0.62, 0.16, TRIM);
    });
  }

  /** bosáž přízemí: vodorovné pásy kvádrů mezi otvory */
  function rustication(m: Mason, wall: THREE.Matrix4, len: number, wins: [number, Win][], y0: number, y1: number): void {
    const n = Math.round((y1 - y0) / 0.56), h = (y1 - y0) / n;
    for (let i = 0; i < n; i++) {
      const a = y0 + i * h + 0.035, b = y0 + (i + 1) * h - 0.035;
      const cuts = wins.filter(([, w]) => w.y - 0.1 < b && w.y + w.h > a).map(([s, w]) => { // nad patkou oblouku se výřez zužuje
        const r = w.w / 2, t = a - (w.y + w.h - r), half = w.top === 'round' && t > 0 ? Math.sqrt(Math.max(0, r * r - t * t)) : r; return [s - half - 0.02, s + half + 0.02] as P2; }).sort((p, q) => p[0] - q[0]);
      let s = 0.0;
      for (const [c, d] of [...cuts, [len, len] as P2]) { if (c - s > 0.15) block(m, wall, -c, -s, a, b, 0, 0.1, RUSTIC); s = Math.max(s, d); }
    }
  }

  /** kuželková atika mezi sloupky podél lomené čáry; z dálky plná deska */
  function rail(m: Mason, path: XZ[], y: number, h: number, closed: boolean, s = TRIM, pitch = 0.44): void {
    const n = path.length;
    m.course(path, [[0.22, 0], [0.22, h * 0.2], [-0.2, h * 0.2], [-0.2, 0]], y, s, closed);
    m.course(path, [[-0.2, h * 0.83], [0.2, h * 0.83], [0.25, h * 0.9], [0.22, h], [-0.2, h], [-0.2, h * 0.83]], y, s, closed);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = path[i], b = path[(i + 1) % n], { f, m: w } = wallFrame(a, b), bays = Math.max(1, Math.round(f.len / 3.9)), bay = f.len / bays;
      if (f.len < 0.8) continue;
      m.far(() => { m.panel(w, slab(f.len, y + h * 0.2, y + h * 0.83).map(([x, q]) => [x - f.len / 2, q]), 0, { ...s, ao: 0.55 }); m.panel(tr(w, -f.len, 0).multiply(at(0, 0, 0, Math.PI)), slab(f.len, y + h * 0.2, y + h * 0.83).map(([x, q]) => [x - f.len / 2, q]), 0, { ...s, ao: 0.55 }); });
      for (let j = 0; j < bays + (closed ? 0 : 1); j++) { const t = Math.min(f.len - 0.25, Math.max(0.25, j * bay)); m.box(a[0] + t * f.u, a[1] + t * f.v, 0.56, 0.5, y, y + h + 0.05, s, f.yaw); }
      m.fine(() => { for (let j = 0; j < bays; j++) { const k = Math.max(1, Math.floor((bay - 0.8) / pitch)); for (let e = 0; e < k; e++) {
        const t = j * bay + 0.4 + (bay - 0.8) * (e + 0.5) / k, r = h * 0.63;
        m.loft(a[0] + t * f.u, a[1] + t * f.v, [[0.075, y + h * 0.2], [0.13, y + h * 0.2 + r * 0.3], [0.055, y + h * 0.2 + r * 0.62], [0.1, y + h * 0.83]], 5, s, 0, true);
      } } });
    }
  }

  /** konzolová hlavní římsa se zubořezem */
  function cornice(m: Mason, plan: XZ[], y0: number, y1: number, d: number, pitch = 0.78): void {
    const h = y1 - y0;
    m.course(plan, [[0, 0], [0.08, 0.02], [0.1, h * 0.12], [0.2, h * 0.14], [0.2, h * 0.3], [0.3, h * 0.34], [0.32, h * 0.62], [d * 0.9, h * 0.66], [d * 0.9, h * 0.8], [d * 0.96, h * 0.83], [d, h * 0.97], [d * 0.97, h], [-0.1, h]], y0, TRIM);
    for (let i = 0; i < plan.length; i++) {
      const { f, m: w } = wallFrame(plan[i], plan[(i + 1) % plan.length]), n = Math.round(f.len / pitch);
      if (f.len < 1.5) continue;
      m.fine(() => { for (let j = 0; j < n; j++) { const x = -(j + 0.5) / n * f.len; block(m, w, x - 0.13, x + 0.13, y0 + h * 0.4, y0 + h * 0.64, 0.3, d * 0.82, TRIM); } });
    }
  }
  /** reliéfní pás: akantové rozviliny mezi body na stěně */
  function scroll(m: Mason, w: THREE.Matrix4, s0: number, s1: number, y: number, h: number, z = 0.05): void {
    const n = Math.max(1, Math.round((s1 - s0) / (h * 1.25)));
    m.fine(() => { for (let i = 0; i < n; i++) { const s = s0 + (i + 0.5) / n * (s1 - s0), e = i % 2 ? 1 : -1; volute(m, tr(w, -s, y + h * 0.5, z), h * 0.42, 0.1, TRIM, 1.3, e); leaf(m, tr(w, -s - e * h * 0.5, y + h * 0.18, z).multiply(new THREE.Matrix4().makeRotationZ(e * 0.6)), h * 0.42, h * 0.85, 0.2, TRIM); } });
  }

  function obelisk(m: Mason, x: number, z: number, y: number): void { m.box(x, z, 0.95, 0.95, y, y + 1.6, TRIM); m.loft(x, z, [[0.44, y + 1.6], [0.2, y + 3.9], [0, y + 4.25]], 4, TRIM, Math.PI / 4); m.ball(x, y + 4.3, z, 0.14, TRIM, 8); }

  /** korintský sloup na podstavci: `y0` podlaha, `y1` spodek kladí, `r` poloměr u paty; dřík s kanelurami */
  function column(m: Mason, x: number, z: number, y0: number, base: number, y1: number, r: number, yaw: number, shaft: Stone = TRIM, flutes = 20): void {
    const h = r * 2.3, neck = y1 - h, foot = base + r * 0.92, n = flutes * 2;
    m.box(x, z, r * 2.75, r * 2.75, y0, base - 0.1, TRIM, yaw); m.box(x, z, r * 3.05, r * 3.05, base - 0.12, base, TRIM, yaw); turned(m, x, z, base, ATTIC_BASE, TRIM, 18, r);
    const p = (k: number, y: number, i: number) => { const t = i / n * Math.PI * 2, q = r * k * (i % 2 ? 0.92 : 1); return V(x + Math.sin(t) * q, y, z + Math.cos(t) * q); };
    for (let i = 0; i < n; i++) m.quad(p(1, foot, i), p(1, foot, i + 1), p(0.87, neck, i + 1), p(0.87, neck, i), shaft);
    m.fine(() => capital(m, x, z, neck, r * 0.87, h, TRIM));
    m.far(() => m.loft(x, z, [[r * 0.9, neck], [r * 1.45, y1]], 4, TRIM, Math.PI / 4));
  }
  return { gable, pilaster, rustication, rail, cornice, scroll, obelisk, column };
}
