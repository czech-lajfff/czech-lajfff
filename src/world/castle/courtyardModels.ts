// II. nádvoří Pražského hradu: barokní Kohlova (Leopoldova) kašna (F. de la Torre, sochy H. Kohl, 1686) a studna s kovanou
// klecí (kolem 1700). Obrysy podle OSM (hladina 317359892, otvory v dlažbě plochy 3367923), výšky podle fotografií
// (docs/ultra-hrad.md). Erb a císařská iniciála na nádrži se vynechávají.
import { sentryBox } from './sentryBoxes';
import * as THREE from 'three';
import { SENIOR, WARRIOR_BROAD, figure, figureGeometry, rod, statuePose, type Fig } from '../monumentModels';
import type { TowerKit } from '../towerModels';
import { CHAPEL, chapelSteps } from './castlePlan';

const STONE = '#8f8268', DARK = '#6c6350', FIGURE = '#82765f', WATER = '#51645c', IRON = '#34362f';
/** stupně, nádrž, hladina, mísy a vrchol (m nad dlažbou) */
export const KOHL = { steps: 5.35, basin: 3.7, rim: 1.55, water: 1.3, bowl: 4.55, upper: 6.75, top: 8.1 } as const;
export const WELL = { r: 1.35, curb: 0.95, cage: 3.1, top: 5.6 } as const;

/** obrys nádrže: osm vypouklých stran s vybranými kouty, `n` bodů */
export function basinRing(r: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, q = r * (1 + 0.07 * Math.abs(Math.cos(2 * a)) - 0.035); return [q * Math.cos(a), q * Math.sin(a)]; }).flat();
}
/** žebrovaná mísa ve tvaru mušle: okraj radiálně zvlněný, zespodu zúžená k dříku */
function bowl(k: TowerKit, r: number, y: number, h: number, flutes: number): void {
  const seg = k.lod === 0 ? flutes * 2 : k.lod === 1 ? 12 : 8;
  const g = new THREE.LatheGeometry([[0.24, 0], [0.55, 0.16], [0.86, 0.52], [0.98, 0.82], [1.03, 0.94], [0.96, 1], [0.85, 0.86], [0.1, 0.8]].map(([x, t]) => new THREE.Vector2(x * r, y + t * h)), seg);
  if (k.lod === 0) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), q = 1 + 0.05 * Math.cos(Math.atan2(z, x) * flutes) * Math.min(1, Math.hypot(x, z) / r);
      p.setX(i, x * q); p.setZ(i, z * q);
    }
    g.computeVertexNormals();
  }
  k.add(g, STONE);
}

export function kohlFountain(k: TowerKit): void {
  const { lod } = k, n = lod === 0 ? 32 : lod === 1 ? 16 : 8, F = KOHL;
  // tři stupně kopírují obrys nádrže
  [[F.steps, 0.17], [F.steps - 0.42, 0.34], [F.steps - 0.84, 0.51]].forEach(([r, y], i) => { if (lod && i) return; k.poly(basinRing(r, n), i ? y - 0.17 : -k.under, y, i === 1 ? DARK : STONE); k.floor(basinRing(r, 16), y); });
  // nádrž: sokl, vyklenuté stěny a obruba; hladina je uvnitř o čtvrt metru níž
  k.poly(basinRing(F.basin + 0.12, n), -k.under, 0.72, DARK);
  k.poly(basinRing(F.basin - 0.05, n), 0.72, F.water, STONE);
  const outer = basinRing(F.basin + 0.1, n), inner = basinRing(F.basin - 0.32, n), at = (p: number[], i: number, y: number) => [p[(i % n) * 2], y, p[(i % n) * 2 + 1]], rim: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = at(outer, i, F.rim), b = at(outer, i + 1, F.rim), c = at(inner, i + 1, F.rim), d = at(inner, i, F.rim);
    const la = at(outer, i, F.water - 0.05), lb = at(outer, i + 1, F.water - 0.05), wc = at(inner, i + 1, F.water), wd = at(inner, i, F.water);
    rim.push(...a, ...d, ...b, ...b, ...d, ...c, ...la, ...a, ...lb, ...lb, ...a, ...b, ...d, ...wd, ...c, ...c, ...wd, ...wc);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(rim, 3)); g.computeVertexNormals();
  k.add(g, STONE);
  k.poly(basinRing(F.basin - 0.32, n), F.water - 0.05, F.water + 0.01, WATER);
  // koule na soklících v koutech nádrže
  if (lod < 2) for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, x = (F.basin - 0.12) * 0.965 * Math.cos(a), z = (F.basin - 0.12) * 0.965 * Math.sin(a);
    k.box(x, z, 0.42, 0.42, F.rim, F.rim + 0.22, DARK);
    k.add(new THREE.SphereGeometry(0.3, lod ? 6 : 12, lod ? 4 : 8).translate(x, F.rim + 0.5, z), STONE);
  }
  // střední pilíř s Herkulem a tritony, kteří nesou velkou mísu
  k.prism(0, 0, 1.15, lod ? 6 : 8, F.water - 0.2, 1.95, DARK, 1.0);
  k.prism(0, 0, 0.55, lod ? 6 : 8, 1.95, F.bowl + 0.1, FIGURE, 0.45);
  if (lod < 2) for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, f: Fig = { arch: WARRIOR_BROAD, s: 1.32, x: 0.72 * Math.sin(a), y: 1.95, z: 0.72 * Math.cos(a), ry: a, pose: statuePose({ la: [-2.7, -0.5], ra: i % 2 ? [-2.7, -0.5] : [-0.2, -0.6], ll: [-0.25, 0.3], rl: [0.08, 0.05], yaw: [0.12, 0.05] }) };
    figure(k, f, FIGURE, 0);
  }
  bowl(k, 1.75, F.bowl, 0.75, 16);
  // tritoni pod horní mísou, nahoře lvi s koulí
  k.prism(0, 0, 0.5, 6, F.bowl + 0.6, F.upper + 0.05, FIGURE, 0.24);
  const lump = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => k.add(new THREE.SphereGeometry(1, lod ? 6 : 10, lod ? 4 : 7).scale(rx, ry, rz).translate(x, y, z), FIGURE);
  if (lod < 2) for (let i = 0; i < 3; i++) {
    const ry = (i * Math.PI * 2) / 3 + 0.4;
    figure(k, { arch: WARRIOR_BROAD, s: 0.86, x: 0.42 * Math.sin(ry), y: F.bowl + 0.42, z: 0.42 * Math.cos(ry), ry, pose: statuePose({ la: [-2.6, -0.6], ra: [-2.6, -0.6], ll: [-1.3, 1.5], rl: [-1.1, 1.4], yaw: [0.2, 0.2], sit: 0.55 }) }, FIGURE, 0);
  }
  bowl(k, 0.98, F.upper, 0.42, 12);
  if (lod < 2) for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a); lump(0.2 * c, F.upper + 0.55, 0.2 * s, 0.15, 0.28, 0.15); lump(0.26 * c, F.upper + 0.82, 0.26 * s, 0.13, 0.14, 0.13); }
  lump(0, F.top - 0.24, 0, 0.23, 0.23, 0.23);
  k.wall(basinRing(F.basin + 0.12, 16), F.rim);
}

/** studna na II. nádvoří: osmiboké kamenné roubení, kovaná klec s cibulovou stříškou a květinou na vrcholu */
export function castleWell(k: TowerKit): void {
  const { lod } = k, W = WELL, n = lod === 2 ? 4 : 8, V = (r: number, a: number, y: number) => new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a));
  k.prism(0, 0, W.r + 0.2, 8, -k.under, 0.16, DARK); k.prism(0, 0, W.r - 0.08, 8, 0.16, W.curb - 0.16, STONE); k.prism(0, 0, W.r, 8, W.curb - 0.16, W.curb, DARK);
  const dome: [number, number][] = [[1.12, W.cage], [1.02, 3.5], [0.7, 3.85], [0.3, 4.05], [0.16, 4.35]];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    rod(k, V(1.12, a, W.curb), V(1.12, a, W.cage), 0.03, IRON, 4);
    for (const y of lod ? [W.cage] : [W.curb + 0.08, 2.0, W.cage - 0.25, W.cage]) rod(k, V(1.12, a, y), V(1.12, b, y), 0.025, IRON, 4);
    for (let j = 0; j + 1 < dome.length; j += lod ? 2 : 1) rod(k, V(dome[j][0], a, dome[j][1]), V(dome[Math.min(dome.length - 1, j + (lod ? 2 : 1))][0], a, dome[Math.min(dome.length - 1, j + (lod ? 2 : 1))][1]), 0.03, IRON, 4);
    // mříž z křížených prutů
    if (!lod) for (let j = 0; j < 4; j++) {
      const p = V(1.12, a, 0), q = V(1.12, b, 0), l = (t: number, y: number) => new THREE.Vector3().lerpVectors(p, q, t).setY(y);
      rod(k, l(j / 4, W.curb + 0.1), l((j + 1) / 4, 2), 0.01, IRON, 3); rod(k, l((j + 1) / 4, W.curb + 0.1), l(j / 4, 2), 0.01, IRON, 3);
    }
  }
  rod(k, new THREE.Vector3(0, 4.3, 0), new THREE.Vector3(0, W.top, 0), 0.04, IRON, 4);
  if (!lod) for (let i = 0; i < 10; i++) {
    const a = i * 2.4, y = 4.45 + i * 0.1, r = 0.34 - 0.02 * i;
    rod(k, new THREE.Vector3(0, y, 0), V(r, a, y + 0.16), 0.022, IRON, 4); k.add(new THREE.SphereGeometry(0.06, 5, 4).translate(r * Math.cos(a), y + 0.18, r * Math.sin(a)), IRON, 0.3);
  }
  k.wall(basinRing(W.r, 8), W.top - 1.3);
}

/** střed soch v závěru kaple sv. Kříže v rámci Hradu a jejich patka nad dlažbou `CHAPEL.ground` (památka má tutéž výšku v `datum`, ať sochy sedí na římsách) */
export const SAINTS = { c: [-90.2, 28] as const, foot: 6.6 };
/** tmavě patinovaní sv. Petr a Pavel ve výklencích závěru kaple sv. Kříže (E. Max, 1854); římsy a výklenky nese castlePlan.ts */
export function holyCrossSaints(k: TowerKit): void {
  const spot = (u: number, v: number, out: number, e: number): [number, number, number] => { const l = Math.hypot(u + 89.7, v - 34.5); return [u - SAINTS.c[0] + ((u + 89.7) / l) * out, v - SAINTS.c[1] + ((v - 34.5) / l) * out, e]; };
  for (const [x, z, e] of [spot(-87.19, 28.68, 0.14, 1), spot(-91.28, 28.04, 0.14, -1)]) {
    const ry = Math.atan2(x + SAINTS.c[0] + 89.7, z + SAINTS.c[1] - 34.5);
    figure(k, { arch: SENIOR, s: 1.35, x, y: SAINTS.foot, z, ry, robe: true, pose: statuePose(e > 0 ? { la: [-0.5, -1.5], ra: [-0.1, -0.3], yaw: [0.3, 0] } : { la: [-0.1, -0.4], ra: [-0.7, -1.3], yaw: [0, 0.3] }) }, '#6b5b49', 0);
  }
  for (const { pts, y1 } of chapelSteps()) k.floor(pts.flatMap(([u, v]) => [u - SAINTS.c[0], v - SAINTS.c[1]]), y1 - CHAPEL.ground);
}

/**
 * Vstup do I. nádvoří z Hradčanského náměstí, společné rozměry běžného modelu, kolizí a Ultra (ultra/landmarks/courtyardGate.ts):
 * pilíře od severu k jihu (u, v v rámci Hradu, šířka, výška, pata nad hladinou, sousoší) a pole mezi nimi.
 */
export const GATE = {
  c: [-173, 51], datum: 71.7,
  piers: [
    { p: [-176.3, 27.6], w: 1.7, h: 3.5, y: 72.05, id: 'lev' }, { p: [-178.0, 34.7], w: 1.8, h: 3.5, y: 71.95, id: 'orel' }, { p: [-176.9, 41], w: 1.8, h: 3.5, y: 71.85, id: 'lev' },
    { p: [-175.6, 47.9], w: 2.6, h: 3.5, y: 71.75, id: 'dyka' }, { p: [-174.0, 55.1], w: 2.6, h: 3.5, y: 71.7, id: 'kyj' },
    { p: [-172.7, 62], w: 1.8, h: 3.6, y: 71.5, id: 'lev' }, { p: [-171.2, 68.5], w: 1.8, h: 3.8, y: 71.3, id: 'orel' }, { p: [-167.4, 74.3], w: 1.7, h: 3.8, y: 71.2, id: 'lev' },
  ],
  /** mříž, otevřená vrata, nebo hlavní brána s obloukem */
  spans: ['vrata', 'mriz', 'mriz', 'brana', 'mriz', 'mriz', 'vrata'],
  poles: [[-166.5, 43.6], [-164.0, 55.9]],
} as const;
/** Před oběma pilíři zůstává mezi budkou a strážným prostor pro předání služby. */
export const sentryPosts = GATE.piers.slice(3, 5).map(({ p, y }) => {
  const a = GATE.piers[3].p, b = GATE.piers[4].p;
  const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
  return { x: p[0] - GATE.c[0] - 2 * Math.cos(yaw), z: p[1] - GATE.c[1] + 2 * Math.sin(yaw), y: y - GATE.datum, yaw };
});
/** natočení pilíře: čelem k náměstí, krajní podél pavilonů */
export function pierYaw(i: number): number {
  if (i === 0 || i === GATE.piers.length - 1) return -1.37;
  const q = GATE.piers[i + 1].p, o = GATE.piers[i - 1].p;
  return Math.atan2(-(q[1] - o[1]), q[0] - o[0]);
}
/** pole mezi pilíři i a i + 1: počátek u líce pilíře, délka, natočení, pata a křídla vrat (závěs, natočení, délka) otevřená do nádvoří */
export function gateSpan(i: number) {
  const a = GATE.piers[i], b = GATE.piers[i + 1], du = b.p[0] - a.p[0], dv = b.p[1] - a.p[1], l = Math.hypot(du, dv), s0 = a.w / 2, len = l - a.w / 2 - b.w / 2, yaw = Math.atan2(-dv, du);
  const kind = GATE.spans[i], leaf = kind === 'brana' ? 1.9 : len / 2 - 0.1;
  const leaves = kind === 'mriz' ? [] : [{ at: 0, yaw: Math.PI / 2 - 0.12, len: leaf }, { at: len, yaw: Math.PI / 2 + 0.12, len: leaf }];
  return { kind, u: a.p[0] + (du / l) * s0, v: a.p[1] + (dv / l) * s0, len, yaw, y: Math.min(a.y, b.y), leaves };
}

/** vstup do I. nádvoří mimo Ultra: pilíře, řídká mříž a obrysy sousoší; kolize platí i pro podrobný model */
export function courtyardGate(k: TowerKit): void {
  const { lod } = k, STONE = '#a8946f', CAP = '#978565', FIG = '#7d725f', BLACK = '#26282a', GILT = '#b8923c', POLE = '#7a5637', [cu, cv] = GATE.c;
  const quad = (x: number, z: number, w: number, d: number, yaw: number): number[] => { const c = Math.cos(yaw), s = Math.sin(yaw); return [[-w, -d], [w, -d], [w, d], [-w, d]].flatMap(([a, b]) => [x + (a * c + b * s) / 2, z + (-a * s + b * c) / 2]); };
  /** bod v rámci pole nebo křídla vrat: t podél, y nad patou modelu */
  const along = (x: number, z: number, yaw: number) => (t: number, y: number) => new THREE.Vector3(x + t * Math.cos(yaw), y, z - t * Math.sin(yaw));
  const blob = (x: number, y: number, z: number, rx: number, ry: number, rz: number, yaw: number) => k.add(new THREE.SphereGeometry(1, lod ? 5 : 6, lod ? 3 : 4).scale(rx, ry, rz).rotateY(yaw).translate(x, y, z), FIG);
  GATE.piers.forEach(({ p, w, h, y, id }, i) => {
    const x = p[0] - cu, z = p[1] - cv, yaw = pierYaw(i), y0 = y - GATE.datum, top = y0 + h + 0.48;
    k.poly(quad(x, z, w, w, yaw), y0 + 0.4, y0 + h, STONE); k.poly(quad(x, z, w + 0.2, w + 0.2, yaw), -k.under, y0 + 0.45, CAP); k.poly(quad(x, z, w + 0.4, w + 0.4, yaw), y0 + h, top, CAP);
    k.wall(quad(x, z, w + 0.2, w + 0.2, yaw), top);
    if (lod > 1) return;
    const at = (a: number, b: number): [number, number] => [x + a * Math.cos(yaw) + b * Math.sin(yaw), z - a * Math.sin(yaw) + b * Math.cos(yaw)];
    // Nad hlavicí čtyřmetrového pilíře vystupuje vítěz o 3,66 m, jako v podrobném modelu.
    if (id === 'kyj' || id === 'dyka') {
      const e = id === 'kyj' ? 1 : -1, [ax, az] = at(0.12 * e, -0.35), [bx, bz] = at(-0.18 * e, 0.42);
      k.add(figureGeometry({ arch: WARRIOR_BROAD, s: 1.7, x: ax, y: top, z: az, ry: yaw, pose: statuePose({ la: e > 0 ? [-0.7, -0.6] : [-2.7, -0.4], ra: e > 0 ? [-2.7, -0.4] : [-0.7, -0.6], ll: [-0.5, 0.5], rl: [0.25, 0.1], yaw: [0.2 * e, 0.1] }) }, lod ? 2 : 1), FIG);
      k.add(figureGeometry({ arch: WARRIOR_BROAD, s: 1.28, x: bx, y: top - 0.25, z: bz, ry: yaw + 0.5 * e, pose: statuePose({ la: [-1.6, -0.8], ra: [-1.2, -1.0], ll: [-1.3, 1.5], rl: [-1.1, 1.4], sit: 0.55 }) }, 2), FIG);
    } else if (id === 'orel') {
      blob(x, top + 0.5, z, 0.26, 0.5, 0.3, yaw); for (const e of [-1, 1]) { const [bx, bz] = at(0.5 * e, -0.05); blob(bx, top + 0.62, bz, 0.42, 0.42, 0.12, yaw); }
    } else {
      blob(x, top + 0.55, z, 0.62, 0.24, 0.22, yaw); const [hx, hz] = at(0.58, 0); blob(hx, top + 0.82, hz, 0.26, 0.28, 0.24, yaw);
      for (const e of [-0.42, 0.42]) { const [bx, bz] = at(e, 0); k.poly(quad(bx, bz, 0.18, 0.36, yaw), top, top + 0.5, FIG); }
    }
  });
  const grille = (P: (t: number, y: number) => THREE.Vector3, len: number, y0: number, h: number): void => {
    for (const y of lod ? [h - 0.35] : [0.25, h - 0.35]) rod(k, P(0, y0 + y), P(len, y0 + y), 0.035, BLACK, 3);
    const n = Math.max(2, Math.round(len / (lod ? 1.3 : 0.32)));
    for (let i = 0; i <= n; i++) rod(k, P((i / n) * len, y0 + 0.05), P((i / n) * len, y0 + h), lod ? 0.04 : 0.022, BLACK, 3);
  };
  GATE.spans.forEach((_, i) => {
    const s = gateSpan(i), x = s.u - cu, z = s.v - cv, y0 = s.y - GATE.datum, P = along(x, z, s.yaw), mid = P(s.len / 2, 0);
    if (s.kind === 'mriz') {
      const curb = quad(mid.x, mid.z, s.len, 0.42, s.yaw);
      k.poly(curb, -k.under, y0 + 0.35, CAP); k.wall(curb, y0 + 2.85);
      if (lod < 2) grille(P, s.len, y0 + 0.35, 2.5);
    }
    for (const leaf of s.leaves) {
      const h = P(leaf.at, 0), Q = along(h.x, h.z, s.yaw + leaf.yaw), c = Q(leaf.len / 2, 0);
      k.wall(quad(c.x, c.z, leaf.len, 0.1, s.yaw + leaf.yaw), y0 + 2.95);
      if (lod < 2) grille(Q, leaf.len, y0 + 0.05, 2.9);
    }
    if (s.kind === 'brana' && lod < 2) for (const r of [0, 0.62]) for (let j = 0, n = lod ? 4 : 8; j < n; j++) {
      const A = (t: number) => P(s.len * t, y0 + 3.3 + 1.15 * Math.sin(Math.PI * t) + r); rod(k, A(j / n), A((j + 1) / n), 0.05, r ? GILT : BLACK, 3);
    }
  });
  for (const { x, y, z, yaw } of sentryPosts) {
    k.wall(quad(x, z, 1, 1.14, yaw), y + 2.68);
    if (lod < 2) sentryBox(x, y, z, yaw, (g, color) => k.add(g, color), lod === 1);
  }
  for (const [u, v] of GATE.poles) {
    const x = u - cu, z = v - cv, y = (t: number) => t - GATE.datum;
    k.box(x, z, 1.1, 1.1, -k.under, y(72.35), CAP); k.wall(quad(x, z, 1.1, 1.1, 0), y(72.35)); k.wall(quad(x, z, 0.44, 0.44, 0), y(97));
    k.prism(x, z, 0.24, 6, y(72.3), y(97), POLE, 0.09);
  }
}
