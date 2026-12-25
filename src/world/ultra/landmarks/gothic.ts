// Gotické články podrobných památek: okna s kružbou, prolamované deskové zdi, nároží, chrliče, věžičky, střechy, znaky.
import * as THREE from 'three';
import { KIND, LAYER, at, foil, gothicArch, gothicTop, jambs, ngon, offset, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';

export const GLASS: Stone = { color: '#2b3038', kind: KIND.glass, rough: 0.1, soot: 0.6 };
/** čiré tabulky bez olova (barokní a mladší okna): shader je pozná podle drsnosti pod 0,07 */
export const CLEAR: Stone = { ...GLASS, rough: 0.05 };
export const SLATE: Stone = { color: '#4d5358', layer: LAYER.slate, rough: 0.6 };
export const COPPER: Stone = { color: '#6f9c86', layer: LAYER.copper, rough: 0.6 };
export const GOLD: Stone = { color: '#d8b04a', kind: KIND.gold, metal: 1, rough: 0.3 };
export const IRON: Stone = { color: '#2a2a2c', kind: KIND.paint, metal: 0.5, rough: 0.55 };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const tr = (m4: THREE.Matrix4, x: number, y: number, z = 0) => m4.clone().multiply(at(x, y, z));

/** čtyři stěny obdélníku: rámec ve středu paty stěny, osa z ven, a šířka; pořadí +z, +x, −z, −x */
export function faces(x0: number, x1: number, z0: number, z1: number): { m: THREE.Matrix4; w: number }[] {
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  return [{ m: at(mx, 0, z1, 0), w }, { m: at(x1, 0, mz, Math.PI / 2), w: d }, { m: at(mx, 0, z0, Math.PI), w }, { m: at(x0, 0, mz, -Math.PI / 2), w: d }];
}
export const slab = (w: number, y0: number, y1: number): P2[] => [[-w / 2, y0], [w / 2, y0], [w / 2, y1], [-w / 2, y1]];

export interface WindowOptions {
  /** hloubka špalety a její rozevření ven */
  depth?: number; splay?: number;
  /** počet svislých pásů kružby (0 = bez kružby) */
  lights?: number;
  /** poloměr oblouku v násobku šířky, `round` = půlkruh */
  k?: number; round?: boolean;
  glass?: Stone; trim?: Profile; sill?: boolean; bars?: number;
}
/**
 * Okno ve stěně: vrátí obrys otvoru do `Mason.wall` a přidá špaletu, kružbu, výplň, šambránu a parapet. `w` je světlost,
 * `hs` výška patky oblouku nad parapetem, (x, y) střed parapetu v rámci stěny.
 */
export function window(m: Mason, m4: THREE.Matrix4, x: number, y: number, w: number, hs: number, s: Stone, o: WindowOptions = {}): P2[] {
  const depth = o.depth ?? 0.5, splay = o.splay ?? Math.min(0.28, depth * 0.55), k = o.k ?? 0.95;
  const inner = o.round ? roundArch(w, hs, 12) : gothicArch(w, hs, k, 8), f = tr(m4, x, y);
  // rozevřený líc: otvor se směrem ven rozšiřuje
  const outer = splay ? offset(inner, splay).map(([a, b]) => [a, Math.max(b, -splay * 0.35)] as P2) : inner;
  m.reveal(f, outer, 0, -depth, s, 0);
  m.wall(f, outer, [inner], s, -depth * 0.72);
  m.reveal(f, inner, -depth * 0.72, -depth, s);
  m.panel(f, inner, -depth + 0.02, o.glass ?? GLASS);
  if (o.trim !== undefined) m.trim(f, jambs(outer).slice(0, -1), o.trim, s);
  if (o.sill !== false) m.trim(f, [[-w / 2 - splay - 0.08, -splay * 0.35], [w / 2 + splay + 0.08, -splay * 0.35]], [[0, -depth * 0.6], [0.03, 0.09], [0.09, 0.1], [0.14, 0.02], [0.14, 0]], s);
  if (o.lights) tracery(m, tr(f, 0, 0, -depth * 0.72), w, hs, o.lights, k, s);
  if (o.bars) for (let i = 1; i <= o.bars; i++) m.fine(() => { const h = hs * i / (o.bars! + 0.5); m.rod(V(-w / 2, h, -depth * 0.8).applyMatrix4(f), V(w / 2, h, -depth * 0.8).applyMatrix4(f), 0.014, IRON, 5); });
  return shift(outer, x, y);
}

/** kružba: pruty, lomené obloučky s nosy a kruhy se čtyřlisty v hlavě okna */
export function tracery(m: Mason, m4: THREE.Matrix4, w: number, hs: number, lights: number, k: number, s: Stone): void {
  const t = Math.min(0.11, w * 0.07), cw = (w - t * (lights + 1)) / lights, holes: P2[][] = [], top = gothicTop(w, k);
  const arch = gothicArch(w, hs, k, 8);
  for (let i = 0; i < lights; i++) holes.push(shift(gothicArch(cw, hs - cw * 0.35, 0.95, 5), -w / 2 + t + cw / 2 + i * (cw + t), 0));
  const y0 = hs - cw * 0.35 + gothicTop(cw, 0.95) + t * 0.5, room = hs + top - y0;
  if (lights === 1) { m.fine(() => m.plate(m4, arch, holes, -0.05, 0.05, s)); return; }
  const r = Math.min(room * 0.36, w * 0.25);
  if (lights === 2) holes.push(foil(0, y0 + r * 0.95, r, 4, 5));
  else {
    const q = Math.min(r * 0.78, w / 4 - t);
    holes.push(foil(-w / 4 + t * 0.4, y0 + q * 0.75, q * 0.88, 3, 5), foil(w / 4 - t * 0.4, y0 + q * 0.75, q * 0.88, 3, 5), foil(0, y0 + q * 2.15, q * 0.95, 4, 5));
  }
  m.fine(() => m.plate(m4, arch, holes, -0.06, 0.06, s));
}

/** nárožní armování: střídavě dlouhé a krátké kvádry o něco před lícem; `sx`, `sz` strana nároží */
export function quoins(m: Mason, x: number, z: number, sx: number, sz: number, y0: number, y1: number, s: Stone, size = 0.44, proud = 0.03): void {
  const n = Math.round((y1 - y0) / size), h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const v = Math.abs(Math.sin(i * 12.9 + x * 7 + z * 3)), a = (i % 2 ? 1.05 : 0.55) + 0.18 * v, b = (i % 2 ? 0.55 : 1.0) + 0.18 * v;
    const tone = [1, 0.86, 1.1, 0.94][(i * 7 + Math.round(v * 9)) % 4], c = '#' + new THREE.Color(s.color).multiplyScalar(tone).getHexString();
    m.box(x - sx * (a / 2 - proud), z - sz * (b / 2 - proud), a, b, y0 + i * h + 0.006, y0 + (i + 1) * h - 0.006, { ...s, color: c });
  }
}

/** řada krakorců pod římsou podél stěny */
export function corbels(m: Mason, m4: THREE.Matrix4, w: number, y: number, n: number, out: number, h: number, s: Stone): void {
  const step = w / n, cw = step * 0.42;
  for (let i = 0; i < n; i++) m.fine(() => {
    const x = -w / 2 + (i + 0.5) * step, pr: P2[] = [[0, 0], [out * 0.35, h * 0.12], [out * 0.6, h * 0.42], [out, h * 0.66], [out, h], [0, h]], P = (d: number, a: number, b: number) => V(x + d * cw / 2, y + b, a).applyMatrix4(m4);
    for (let j = 0; j < pr.length - 2; j++) m.quad(P(-1, ...pr[j]), P(1, ...pr[j]), P(1, ...pr[j + 1]), P(-1, ...pr[j + 1]), s);
    for (const e of [-1, 1]) for (let j = 1; j < pr.length - 1; j++) { const a = P(e, ...pr[0]), b = P(e, ...pr[j]), c = P(e, ...pr[j + 1]); if (e > 0) m.tri(a, c, b, s); else m.tri(a, b, c, s); }
  });
}

/** chrlič: natažené tělo s hlavou */
export function gargoyle(m: Mason, m4: THREE.Matrix4, len: number, s: Stone): void {
  m.fine(() => {
    const p = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(m4), r = len * 0.13;
    m.rod(p(0, 0, 0), p(0, len * 0.1, len * 0.75), r, s, 7, r * 0.75); m.ball(...p(0, len * 0.14, len * 0.82).toArray(), r * 1.05, s, 8, 0.9);
    m.rod(p(0, len * 0.12, len * 0.82), p(0, len * 0.08, len), r * 0.6, s, 6, r * 0.4);
    for (const e of [-1, 1]) { m.rod(p(e * r * 0.6, len * 0.2, len * 0.78), p(e * r, len * 0.32, len * 0.72), r * 0.25, s, 5, 0.01); m.rod(p(e * r * 0.6, 0, len * 0.4), p(e * r * 1.6, -len * 0.12, len * 0.55), r * 0.35, s, 5, r * 0.2); }
  });
}

/** vystřelený krakorec pod věžičkou: odstupňované prstence s oblounem */
export function bracket(m: Mason, x: number, z: number, y0: number, y1: number, r: number, sides: number, s: Stone, steps = 5): void {
  const p: P2[] = [[0.02, y0]];
  for (let i = 1; i <= steps; i++) { const t = i / steps, q = r * Math.sqrt(t), y = y0 + (y1 - y0) * t, h = (y1 - y0) / steps; p.push([q * 0.86, y - h * 0.75], [q, y - h * 0.45], [q * 1.02, y - h * 0.15], [q * 0.94, y]); }
  p.push([r, y1]);
  m.loft(x, z, p, sides, s);
}

/** štíhlá břidlicová helmice s měděnou špicí, zlatou koulí a hvězdou nebo praporkem */
export function helm(m: Mason, x: number, z: number, y0: number, y1: number, r: number, sides: number, s: Stone, o: { copper?: number; ball?: number; flare?: number; rot?: number } = {}): void {
  const c = o.copper ?? 0.22, yc = y0 + (y1 - y0) * (1 - c), rc = r * 0.92 * c * 0.62, b = o.ball ?? r * 0.16, rot = o.rot ?? Math.PI / sides;
  m.loft(x, z, [[r * (1 + (o.flare ?? 0.12)), y0], [r * 0.93, y0 + (y1 - y0) * 0.06], [rc * 1.2, yc]], sides, s, rot);
  m.loft(x, z, [[rc * 1.35, yc - 0.05], [rc * 1.35, yc + 0.06], [rc, yc + 0.12], [0.022, y1]], sides, COPPER, rot);
  m.rod(V(x, y1 - 0.1, z), V(x, y1 + b * 5.5, z), 0.018, GOLD, 6);
  m.ball(x, y1 + b * 0.8, z, b, GOLD, 14);
}

/** valbová střecha nad obdélníkem s hřebenem podél x nebo z; vrátí se hrany pro nároží */
export function hipRoof(m: Mason, cx: number, cz: number, w: number, d: number, ridge: number, y0: number, y1: number, s: Stone, alongZ = false): void {
  const [a, b] = alongZ ? [d / 2, w / 2] : [w / 2, d / 2], r = ridge / 2, P = (u: number, y: number, v: number) => alongZ ? V(cx + v, y, cz + u) : V(cx + u, y, cz + v);
  const A = P(-a, y0, -b), B = P(a, y0, -b), C = P(a, y0, b), D = P(-a, y0, b), R0 = P(-r, y1, 0), R1 = P(r, y1, 0);
  const poly = (...p: THREE.Vector3[]) => {
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])), out = p.reduce((q, e) => q.add(e), V(0, 0, 0)).divideScalar(p.length).sub(V(cx, y0, cz));
    const q = n.dot(out) < 0 ? [...p].reverse() : p;
    for (let i = 1; i + 1 < q.length; i++) m.tri(q[0], q[i], q[i + 1], s);
  };
  poly(A, B, R1, R0); poly(D, C, R1, R0); poly(B, C, R1); poly(A, D, R0);
  // olověná nebo měděná nároží
  for (const [p, q] of [[A, R0], [D, R0], [B, R1], [C, R1], [R0, R1]]) if (p.distanceTo(q) > 0.05) m.rod(p, q, 0.055, { ...COPPER, color: '#5c6d68' }, 6);
}

/** vikýř: měděná stříška, čelo s okénkem; `m4` na střeše, osa z ven */
export function dormer(m: Mason, m4: THREE.Matrix4, w: number, h: number, depth: number, s: Stone, roof: Stone): void {
  const f = m4, hole = roundArch(w * 0.55, h * 0.5, 6);
  m.wall(f, [[-w / 2, 0], [w / 2, 0], [w / 2, h], [0, h + w * 0.45], [-w / 2, h]], [shift(hole, 0, h * 0.14)], s);
  m.reveal(tr(f, 0, h * 0.14), hole, 0, -0.12, s); m.panel(tr(f, 0, h * 0.14), hole, -0.1, { color: '#17181a', kind: KIND.paint });
  for (const e of [-1, 1]) {
    const q = [V(e * w / 2, 0, 0), V(e * w / 2, 0, -depth), V(e * w / 2, h, -depth), V(e * w / 2, h, 0)].map((v) => v.applyMatrix4(f)); if (e > 0) m.quad(q[0], q[1], q[2], q[3], s); else m.quad(q[3], q[2], q[1], q[0], s);
    const o = w * 0.62, t = [V(e * o, h - w * 0.1, 0.12), V(e * o, h - w * 0.1, -depth), V(0, h + w * 0.5, -depth), V(0, h + w * 0.5, 0.12)].map((v) => v.applyMatrix4(f)); if (e > 0) m.quad(t[0], t[1], t[2], t[3], roof); else m.quad(t[3], t[2], t[1], t[0], roof);
  }
}

/** štít znaku s okrajem a jednoduchým znamením (obecné, bez podoby skutečných erbů) */
export function shield(m: Mason, m4: THREE.Matrix4, w: number, field: string, charge: string, kind = 0): void {
  const h = w * 1.2, o: P2[] = [[-w / 2, h * 0.5], [-w / 2, -h * 0.05], [-w * 0.3, -h * 0.35], [0, -h * 0.55], [w * 0.3, -h * 0.35], [w / 2, -h * 0.05], [w / 2, h * 0.5]].reverse() as P2[];
  const paint = (color: string): Stone => ({ color, kind: KIND.paint, rough: 0.6 });
  m.plate(m4, o, [], 0, 0.07, paint(field));
  m.reveal(m4, o, 0.07, 0, paint(field));
  m.fine(() => {
    m.trim(m4, o, [[0.01, 0.0], [0.01, 0.1], [-w * 0.05, 0.1], [-w * 0.07, 0.07]], paint('#b9a98a'), true);
    const c = paint(charge), f = tr(m4, 0, 0, 0.075), bar = (a: P2[]) => m.panel(f, a, 0.012, c);
    if (kind % 4 === 0) { bar(slab(w * 0.86, -h * 0.02, h * 0.12)); bar(shift(slab(w * 0.5, 0, h * 0.09), 0, -h * 0.25)); bar(shift(slab(w * 0.86, 0, h * 0.09), 0, h * 0.27)); }
    else if (kind % 4 === 1) { for (const x of [-0.26, 0, 0.26]) bar(shift(slab(w * 0.17, 0, h * (x ? 0.36 : 0.5)), x * w, -h * 0.12)); bar(shift(slab(w * 0.7, 0, h * 0.14), 0, -h * 0.2)); }
    else if (kind % 4 === 2) bar(foil(0, 0, w * 0.34, 5, 5)); else { const a = w * 0.09; bar([[-w * 0.35 - a, h * 0.32], [-w * 0.35 + a, h * 0.32], [w * 0.26 + a, -h * 0.26], [w * 0.26 - a, -h * 0.26]].reverse() as P2[]); }
  });
}

/** prolamovaná arkáda mezi dvěma výškami: sloupky s oblouky podél stěny */
export function arcade(m: Mason, m4: THREE.Matrix4, w: number, y0: number, y1: number, n: number, t: number, s: Stone, round = true): void {
  const cw = w / n, hw = cw * 0.74, holes: P2[][] = [];
  for (let i = 0; i < n; i++) { const top = round ? hw / 2 : gothicTop(hw, 0.95); holes.push(shift(round ? roundArch(hw, y1 - y0 - top - 0.14, 8) : gothicArch(hw, y1 - y0 - top - 0.14, 0.95, 5), -w / 2 + (i + 0.5) * cw, y0)); }
  // spodní hrana otvorů splývá s parapetem
  m.plate(m4, slab(w, y0 - 0.02, y1), holes.map((h) => h.map(([a, b]) => [a, Math.max(b, y0 + 0.001)] as P2)), -t, 0, s, true);
}

/** osmiboká věžička s otvory: těleso mezi y0 a y1 */
export function lantern(m: Mason, x: number, z: number, y0: number, y1: number, r: number, s: Stone, sides = 8, open = 0.55): void {
  const ap = r * Math.cos(Math.PI / sides), w = 2 * r * Math.sin(Math.PI / sides);
  for (let i = 0; i < sides; i++) {
    const f = at(x, 0, z, i / sides * Math.PI * 2).multiply(at(0, 0, ap)), hw = w * open, hole = shift(gothicArch(hw, (y1 - y0) * 0.45, 0.95, 4), 0, y0 + (y1 - y0) * 0.22);
    m.wall(f, slab(w, y0, y1), [hole], s); m.reveal(f, hole, 0, -0.16, s); m.panel(f, hole, -0.15, { color: '#0d0d0e', kind: KIND.paint });
  }
  m.course(ngon(x, z, r, sides), [[0, 0], [0.05, 0.03], [0.05, 0.09], [0, 0.12]], y0, s); m.course(ngon(x, z, r, sides), [[0, 0], [0.04, 0.05], [0.1, 0.09], [0.1, 0.17], [-0.05, 0.19]], y1 - 0.15, s);
}
