// Klasická a barokní výzdoba podrobných památek: kuželky, akantové listy, korintská hlavice, tesané písmo, hvězdy.
import * as THREE from 'three';
import { at, type Mason, type P2, type Stone } from './mason';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** rotační těleso s hladkými normálami; profil [poloměr, výška] od `y` nahoru, měřítko `k` */
export const turned = (m: Mason, x: number, z: number, y: number, profile: P2[], s: Stone, sides = 20, k = 1): void =>
  m.loft(x, z, profile.map(([r, h]) => [r * k, y + h * k] as P2), sides, s, 0, true);

/** barokní kuželka výšky 1 */
export const BALUSTER: P2[] = [[0.17, 0], [0.17, 0.05], [0.12, 0.06], [0.1, 0.09], [0.115, 0.13], [0.165, 0.22], [0.18, 0.3], [0.165, 0.38], [0.1, 0.47], [0.085, 0.5], [0.12, 0.52], [0.12, 0.55], [0.085, 0.57],
  [0.09, 0.62], [0.13, 0.7], [0.15, 0.77], [0.14, 0.84], [0.1, 0.9], [0.13, 0.93], [0.17, 0.95], [0.17, 1]];
/** atická patka sloupu pro dřík poloměru 1 (výška 0,9) */
export const ATTIC_BASE: P2[] = [[1.42, 0], [1.44, 0.06], [1.44, 0.2], [1.38, 0.28], [1.22, 0.3], [1.2, 0.34], [1.15, 0.44], [1.17, 0.54], [1.25, 0.57], [1.28, 0.63], [1.25, 0.71], [1.1, 0.74], [1.08, 0.8], [1.02, 0.86], [1, 0.92]];

/** akantový list: šířka w, výška h, vyklonění a přetočení špičky ven; `m4` má +y vzhůru po plášti a +z ven */
export function leaf(m: Mason, m4: THREE.Matrix4, w: number, h: number, curl: number, s: Stone, nu = 6, nv = 8): void {
  const p: THREE.Vector3[][] = [];
  for (let j = 0; j <= nv; j++) {
    const t = j / nv, row: THREE.Vector3[] = [];
    // laloky po stranách a přetočená špička
    const width = w * (0.62 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.05))) * (1 - 0.72 * Math.max(0, t - 0.72) / 0.28) * (1 + 0.13 * Math.cos(t * Math.PI * 7));
    const a = Math.max(0, t - 0.55) / 0.45, y = h * (t - 0.24 * a * a), z = curl * (0.18 * t + 0.95 * a * a);
    for (let i = 0; i <= nu; i++) {
      const u = i / nu * 2 - 1;
      row.push(V(u * width / 2, y - 0.05 * h * u * u * (t > 0.1 ? 1 : 0), z + curl * 0.22 * (1 - Math.abs(u)) * Math.sin(Math.PI * Math.min(1, t * 1.2)) + curl * 0.1 * Math.abs(Math.sin(u * 7))).applyMatrix4(m4));
    }
    p.push(row);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) m.quad(p[j][i], p[j][i + 1], p[j + 1][i + 1], p[j + 1][i], s, null, [0.62, 0.62, 1, 1].map((v) => v - 0.15 * (1 - j / nv)) as [number, number, number, number]);
}

/** voluta: spirála v rovině xy se středem v počátku, tloušťka po z */
export function volute(m: Mason, m4: THREE.Matrix4, r: number, depth: number, s: Stone, turns = 2, dir = 1): void {
  const n = Math.round(turns * 14), pt = (i: number, k: number) => { const a = i / n * turns * Math.PI * 2, q = r * (1 - 0.86 * i / n) * k; return [Math.cos(a) * q * dir, Math.sin(a) * q] as P2; };
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pt(i, 1), [bx, by] = pt(i + 1, 1), [cx, cy] = pt(i, 0.72), [dx, dy] = pt(i + 1, 0.72), z = depth * (1 + 0.35 * i / n);
    const P = (x: number, y: number, zz: number) => V(x, y, zz).applyMatrix4(m4), q = [P(ax, ay, z), P(bx, by, z), P(dx, dy, z), P(cx, cy, z)];
    if (dir > 0) m.quad(q[0], q[1], q[2], q[3], s); else m.quad(q[3], q[2], q[1], q[0], s);
    if (dir > 0) m.quad(P(ax, ay, 0), P(bx, by, 0), q[1], q[0], s); else m.quad(q[0], q[1], P(bx, by, 0), P(ax, ay, 0), s);
    if (dir > 0) m.quad(q[3], q[2], P(dx, dy, 0), P(cx, cy, 0), s, null, [0.7, 0.7, 0.4, 0.4]); else m.quad(P(cx, cy, 0), P(dx, dy, 0), q[2], q[3], s, null, [0.4, 0.4, 0.7, 0.7]);
  }
}

/** korintská hlavice nad dříkem poloměru r od výšky y do y + h: koš, dva věnce listů, nárožní voluty, prohnutý abakus */
export function corinthian(m: Mason, x: number, z: number, y: number, r: number, h: number, s: Stone): void {
  m.loft(x, z, [[r * 1.02, y], [r * 1.13, y + h * 0.02], [r * 1.13, y + h * 0.07], [r, y + h * 0.09], [r * 1.0, y + h * 0.5], [r * 1.25, y + h * 0.82], [r * 1.35, y + h * 0.86]], 24, s, 0, true);
  m.fine(() => {
    for (const [n, off, y0, hh, w, c] of [[8, 0, 0.09, 0.36, 0.72, 0.42], [8, 0.5, 0.12, 0.6, 0.72, 0.5]]) for (let i = 0; i < n; i++) {
      const a = (i + off) / n * Math.PI * 2;
      leaf(m, at(x + Math.sin(a) * r * 1.01, y + h * y0, z + Math.cos(a) * r * 1.01, a), r * w, h * hh, r * c, s);
    }
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2, d = r * 1.62;
      // dvojice volut k nárožím a list pod nimi
      for (const side of [-1, 1]) volute(m, at(x + Math.sin(a) * d, y + h * 0.72, z + Math.cos(a) * d, a + side * 0.72).multiply(at(-side * r * 0.12, 0, 0)), r * 0.3, r * 0.1, s, 1.8, side);
      leaf(m, at(x + Math.sin(a) * r * 1.12, y + h * 0.42, z + Math.cos(a) * r * 1.12, a), r * 0.4, h * 0.36, r * 0.62, s);
      const b = i * Math.PI / 2;
      m.ball(x + Math.sin(b) * r * 1.42, y + h * 0.93, z + Math.cos(b) * r * 1.42, r * 0.17, s, 10);
      for (const side of [-1, 1]) volute(m, at(x + Math.sin(b) * r * 1.2, y + h * 0.74, z + Math.cos(b) * r * 1.2, b).multiply(at(side * r * 0.24, 0, 0)), r * 0.17, r * 0.09, s, 1.5, -side);
    }
  });
  // abakus s prohnutými stranami
  const p: P2[] = [];
  for (let i = 0; i < 4; i++) for (let k = 0; k <= 8; k++) {
    const t = k / 8 * 2 - 1, a = Math.PI / 4 * 0.86 * t + i * Math.PI / 2, q = r * (1.36 + 0.66 * t * t);
    p.push([x + Math.sin(a) * q, z + Math.cos(a) * q]);
  }
  m.prism(p, y + h * 0.87, y + h, s, true, true);
}

/** osmicípá hvězda v rovině xy rámce */
export function star(m: Mason, m4: THREE.Matrix4, r: number, s: Stone, points = 8, k = 0.42): void {
  const P = (a: number, q: number, z: number) => V(Math.sin(a) * q, Math.cos(a) * q, z).applyMatrix4(m4), n = points * 2, d = r * 0.16;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, ra = i % 2 ? r * k : r, rb = i % 2 ? r : r * k;
    m.tri(P(a, ra, 0), P(0, 0, d), P(b, rb, 0), s); m.tri(P(b, rb, 0), P(0, 0, -d), P(a, ra, 0), s);
  }
}

/** tahová abeceda verzálek: body v poli 4 × 6, čárka odděluje tahy */
const GLYPH: Record<string, string> = {
  A: '00 26 40,12 32', B: '00 06 36 45 44 33 03,33 42 41 30 00', C: '45 36 16 05 01 10 30 41', D: '00 06 26 44 42 20 00', E: '40 00 06 46,03 33', F: '00 06 46,03 33', G: '45 36 16 05 01 10 30 41 43 23', H: '00 06,40 46,03 43', I: '20 26',
  J: '46 41 30 10 01', K: '00 06,46 03 40', L: '06 00 40', M: '00 06 23 46 40', N: '00 06 40 46', O: '10 01 05 16 36 45 41 30 10', P: '00 06 36 45 44 33 03', Q: '10 01 05 16 36 45 41 30 10,22 40', R: '00 06 36 45 44 33 03,23 40', S: '45 36 16 05 04 13 33 42 41 30 10 01',
  T: '20 26,06 46', U: '06 01 10 30 41 46', V: '06 20 46', W: '06 10 23 30 46', X: '00 46,06 40', Y: '06 23 46,23 20', Z: '06 46 00 40', '·': '', '-': '13 33', '1': '15 26 20', '2': '05 16 36 45 44 00 40', '3': '05 16 36 45 44 33 13,33 42 41 30 10 01', '7': '06 46 10', '4': '30 36 02 42', '5': '46 06 04 34 43 41 30 00', '6': '46 16 04 01 10 30 41 42 33 03', '8': '13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33', '9': '43 13 04 05 16 36 45 41 30 00', '0': '10 01 05 16 36 45 41 30 10',
  // staročeské číslice orloje a–j = 0–9: špičatá nula, čtyřka jako smyčka se zkříženými nohami, sedmička jako stříška
  a: '20 02 04 26 44 42 20', b: '20 26 14,10 30', c: '04 16 36 44 00 20 41', d: '05 16 46 13 34 42 31 00', e: '00 34 36 16 14 40', f: '15 46,16 13 34 42 30 10', g: '45 26 03 01 20 40 42 23 02', h: '00 26 40', i: '26 05 33 41 20 01 13 45 26', j: '10 42 44 26 04 13 43',
};
export const oldDigits = (n: number): string => [...String(n)].map((c) => 'abcdefghij'[Number(c)]).join('');
const ACCENT: Record<string, [string, 'acute' | 'caron' | 'ring']> = { Á: ['A', 'acute'], É: ['E', 'acute'], Í: ['I', 'acute'], Ý: ['Y', 'acute'], Ó: ['O', 'acute'], Ú: ['U', 'acute'], Ů: ['U', 'ring'], Č: ['C', 'caron'], Ě: ['E', 'caron'], Ř: ['R', 'caron'], Š: ['S', 'caron'], Ž: ['Z', 'caron'], Ň: ['N', 'caron'] };

/** šířka znaku v dílech výšky verzálky (úzké I, tečka i mezera drží slova pohromadě) */
export const glyphWidth = (c: string): number => { const b = ACCENT[c]?.[0] ?? c; return b === ' ' ? 0.42 : b === '·' ? 0.34 : b === 'I' ? 0.4 : b === 'J' ? 0.74 : b === 'M' || b === 'W' ? 0.94 : 0.84; };

/** řádek písma vycentrovaný v rovině rámce, výška verzálky `h`; tahy jsou ploché pásky těsně před lícem */
export function lettering(m: Mason, m4: THREE.Matrix4, text: string, h: number, s: Stone, weight = 0.11, z = 0.004): void {
  const k = h / 6, adv = h * 0.86, w = h * weight;
  let x = -(text.length * adv - adv * 0.3) / 2;
  const line = (pts: P2[]) => { for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], l = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / l * w / 2, uy = (by - ay) / l * w / 2;
    const P = (a: number, b: number) => V(a, b, z).applyMatrix4(m4);
    m.quad(P(ax - ux + uy, ay - uy - ux), P(bx + ux + uy, by + uy - ux), P(bx + ux - uy, by + uy + ux), P(ax - ux - uy, ay - uy + ux), s);
  } };
  for (const c of text) {
    const [base, acc] = ACCENT[c] ?? [c, null], cw = 0.92;
    for (const t of (GLYPH[base] ?? '').split(',')) line(t.split(' ').filter(Boolean).map((q) => [x + Number(q[0]) * k * cw, Number(q[1]) * k] as P2));
    if (base === '·') { const q = w * 0.8, X = x + 2 * k * cw, Y = 3 * k, P = (a: number, b: number) => V(X + a * q, Y + b * q, z).applyMatrix4(m4); m.quad(P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), s); }
    if (acc === 'acute') line([[x + 1.8 * k, 6.7 * k], [x + 2.8 * k, 7.9 * k]]);
    if (acc === 'caron') line([[x + 1.1 * k, 7.8 * k], [x + 2 * k, 6.8 * k], [x + 2.9 * k, 7.8 * k]]);
    if (acc === 'ring') line([[x + 1.5 * k, 6.8 * k], [x + 1.5 * k, 7.8 * k], [x + 2.5 * k, 7.8 * k], [x + 2.5 * k, 6.8 * k], [x + 1.5 * k, 6.8 * k]]);
    x += adv;
  }
}
