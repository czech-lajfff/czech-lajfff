// Anežský klášter ve třech úrovních: sv. Salvátor se sanktusníkem, sv. František, cihlové křídlo klarisek a křídla kolem
// rajského dvora. Rozměry v agnesPlan.ts sdílí s Ultra.
import * as THREE from 'three';
import { along, BAY, BRICK_BUTTRESS, BRICK_BUTTRESSES, BUTTRESSES, dormerSpots, FLECHE, FLYER, HALLS, OPENINGS, roofOf, type Hall, type HallKey, type P3 } from './agnesPlan';
import { quads } from './nationalTheatre';
import type { TowerKit } from './towerModels';

const WALL = { opuka: '#a99878', brick: '#8c4c36', plaster: '#cdbfa3', modern: '#d2b9a0', house: '#d8c49a' } as const;
const NEW = '#c4603a', OLD = '#a04f38', STONE = '#bba884', DARK = '#33343a', PALE = '#c9b592', COPPER = '#6f9c86', EDGE = '#4b4a45', OPUKA_B = '#968567', BRICK_B = '#763f2c', CAP = '#6e6456', QUOIN = '#85765e', GOLD = '#c9a24a';
const flatten = (p: P3[]): number[] => (p.length === 3 ? [...p, p[2]] : p).flat();

export function agnesConvent(k: TowerKit): void {
  const close = k.lod === 0, near = k.lod < 2, halls = Object.entries(HALLS) as [HallKey, Hall][];
  const paint = new Map<string, number[][]>(), put = (c: string, ...q: number[][]) => { const l = paint.get(c); if (l) l.push(...q); else paint.set(c, q); };
  const frame = (h: Hall, i: number) => { const a = h.plan[i], b = h.plan[(i + 1) % h.plan.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = (b[0] - a[0]) / l, v = (b[1] - a[1]) / l; return (s: number, y: number, o = 0): P3 => [a[0] + u * s - v * o, y, a[1] + v * s + u * o]; };
  for (const [, h] of halls) {
    const n = h.plan.length;
    k.wall(h.plan.flat(), h.eave);
    for (let i = 0; i < n; i++) { const [a, b] = [h.plan[i], h.plan[(i + 1) % n]]; put(WALL[h.wall], [a[0], -k.under, a[1], b[0], -k.under, b[1], b[0], h.eave, b[1], a[0], h.eave, a[1]]); }
    const { slopes, gables } = roofOf(h);
    for (const f of slopes) put(h.tile === 'new' ? NEW : OLD, flatten([f.a, f.b, ...f.top]));
    for (const f of gables) put(WALL[h.wall], flatten([f.a, f.b, ...f.top]));
  }
  // novodobá střecha lodi má tmavý okraj štítu
  if (near) for (const g of roofOf(HALLS.nave).gables) { const s = g.edge === 1 ? 0.14 : -0.14, t = g.top[0], q = (p: P3, d: number): P3 => [p[0] + s, p[1] - d, p[2]]; for (const [a, b] of [[g.a, t], [t, g.b]] as [P3, P3][]) put(EDGE, flatten([q(a, 0.9), q(b, 0.9), q(b, 0), q(a, 0)].reverse() as P3[])); }

  // okna: tmavá výplň, zblízka i kamenné ostění
  if (near) for (const [key, edge, p, y, w, top, kind] of OPENINGS) {
    const h: Hall = HALLS[key], at = frame(h, edge), s = along(h, edge, p), tall = top - y > 4;
    if (!close && !tall && kind !== 'arcade') continue;
    const pointed = kind !== 'rect' && kind !== 'niche' && kind !== 'door', shape = (g: number, o: number, c: string, arc: boolean) => {
      const a = w / 2 - g, t = top - g * 1.2, r = arc ? (kind === 'round' ? 0.5 : 0.86) * w : 0;
      put(c, [at(s - a, y + (g > 0 ? 0.1 : 0), o), at(s + a, y + (g > 0 ? 0.1 : 0), o), at(s + a, t - r, o), at(s - a, t - r, o)].flat());
      if (arc) { const l = at(s - a, t - r, o), q = at(s + a, t - r, o), m = 0.62, tl = at(s - a * m, t - r * 0.36, o), tr = at(s + a * m, t - r * 0.36, o), tip = at(s, t, o); put(c, [l, q, tr, tl].flat(), flatten([tl, tr, tip])); }
    };
    const stone = tall || kind === 'twin' || kind === 'framed' || kind === 'blind';
    if (stone && close) shape(0, 0.02, STONE, pointed);
    shape(stone && close ? w * 0.17 : 0, 0.04, kind === 'blind' || kind === 'niche' ? PALE : DARK, pointed);
  }

  // opěráky
  for (const b of BUTTRESSES) {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), P = (x: number, y: number, z: number): P3 => [b.x + x * c + z * s, y, b.z - x * s + z * c], a = b.w / 2, d = b.d, f = -k.under, h = b.cap === 'gable' ? b.top - 0.9 : b.top - 1.4;
    const back = b.cap === 'gable' ? h : b.top;
    put(OPUKA_B, [P(-a, f, d), P(a, f, d), P(a, h, d), P(-a, h, d)].flat(), [P(a, f, d), P(a, f, -0.4), P(a, back, -0.4), P(a, h, d)].flat(), [P(-a, f, -0.4), P(-a, f, d), P(-a, h, d), P(-a, back, -0.4)].flat());
    if (b.cap === 'gable') { put(OPUKA_B, flatten([P(-a, h, d), P(a, h, d), P(0, b.top, d)])); put(CAP, [P(a + 0.08, h - 0.1, d), P(a + 0.08, h - 0.1, -0.4), P(0, b.top + 0.1, -0.4), P(0, b.top + 0.1, d)].flat(), [P(-a - 0.08, h - 0.1, -0.4), P(-a - 0.08, h - 0.1, d), P(0, b.top + 0.1, d), P(0, b.top + 0.1, -0.4)].flat()); } else put(CAP, [P(-a - 0.05, h, d + 0.06), P(a + 0.05, h, d + 0.06), P(a + 0.05, b.top, 0), P(-a - 0.05, b.top, 0)].flat());
    k.wall([P(-a, 0, d), P(a, 0, d), P(a, 0, 0), P(-a, 0, 0)].flatMap((p) => [p[0], p[2]]), h);
  }
  { const { x, w, z0, z1, high, low } = FLYER, a = x - w / 2, b = x + w / 2, f = -k.under;
    put(STONE, [a, f, z1, b, f, z1, b, low, z1, a, low, z1], [b, f, z1, b, f, z0, b, high, z0, b, low, z1], [a, f, z0, a, f, z1, a, low, z1, a, high, z0]); put(EDGE, [a - 0.06, low, z1 + 0.06, b + 0.06, low, z1 + 0.06, b + 0.06, high, z0, a - 0.06, high, z0]);
    k.wall([a, z1, b, z1, b, z0, a, z0], low); }
  const e = HALLS.clares.plan[1][0], { w: bw, d0, d1, y0, y1 } = BRICK_BUTTRESS;
  for (const z of BRICK_BUTTRESSES) {
    const a = z + bw / 2, b = z - bw / 2, f = -k.under, low = y0 - 1.1;
    if (near) put(BRICK_B, [e + d0, f, a, e + d0, f, b, e + d0, low, b, e + d0, low, a], [e + d0, f, b, e, f, b, e, y0, b, e + d0, low, b], [e, f, a, e + d0, f, a, e + d0, low, a, e, y0, a]);
    put(BRICK_B, [e + d1, near ? y0 - 0.5 : f, a, e + d1, near ? y0 - 0.5 : f, b, e + d1, y1 - 1, b, e + d1, y1 - 1, a], [e + d1, near ? y0 - 0.5 : f, b, e, near ? y0 - 0.5 : f, b, e, y1, b, e + d1, y1 - 1, b], [e, near ? y0 - 0.5 : f, a, e + d1, near ? y0 - 0.5 : f, a, e + d1, y1 - 1, a, e, y1, a]);
    if (near) put(OLD, [e + d0 + 0.08, low, a + 0.06, e + d0 + 0.08, low, b - 0.06, e + d1, y0 - 0.35, b - 0.06, e + d1, y0 - 0.35, a + 0.06]);
    put(near ? CAP : BRICK_B, [e + d1 + 0.05, y1 - 1, a, e + d1 + 0.05, y1 - 1, b, e, y1, b, e, y1, a]);
    k.wall([e + d0, a, e + d0, b, e, b, e, a], y0 - 1);
  }
  // bílá opuková podezdívka cihlového křídla a tmavší pata Salvátora
  if (near) { put(STONE, [e + 0.02, -k.under, -28, e + 0.02, -k.under, -47.8, e + 0.02, 1.9, -47.8, e + 0.02, 1.9, -28], [-1.02, -k.under, -47.8, -1.02, -k.under, -19.6, -1.02, 3.9, -19.6, -1.02, 3.9, -47.8]); }
  if (close) for (const [i, h] of ([[1, HALLS.salvator], [2, HALLS.salvator], [3, HALLS.salvator]] as [number, Hall][])) { const at = frame(h, i), l = 5.05; put(QUOIN, [at(0, 2.4 - k.under, 0.02), at(l, 2.4 - k.under, 0.02), at(l, 4.1, 0.02), at(0, 4.1, 0.02)].flat()); }

  // vikýře
  if (close) for (const { p, yaw, rise, tile } of dormerSpots()) {
    const c = Math.cos(yaw), n = Math.sin(yaw), at = (x: number, y: number, z: number): P3 => [p[0] + x * c + z * n, p[1] + y, p[2] - x * n + z * c], w = 0.5, H = 0.5, far = (H + 0.75) / rise;
    put(DARK, [at(-w, 0, 0.02), at(w, 0, 0.02), at(w, H, 0.02), at(-w, H, 0.02)].flat());
    put(tile === 'new' ? NEW : OLD, [at(-w - 0.15, H, 0.2), at(w + 0.15, H, 0.2), at(w + 0.15, H + 0.75, -far), at(-w - 0.15, H + 0.75, -far)].flat());
  }
  for (const [c, q] of paint) quads(k, q, c);

  // prosklené schodiště
  k.prism(BAY.x, BAY.z, BAY.r, 8, -k.under, BAY.top, '#4a5258'); k.wall(Array.from({ length: 8 }, (_, i) => [BAY.x + BAY.r * Math.cos(i * Math.PI / 4), BAY.z + BAY.r * Math.sin(i * Math.PI / 4)]).flat(), BAY.top);
  // sanktusník: hranol, otevřená lucernička, jehlan s makovicí a korouhví
  const F = FLECHE, n = near ? 8 : 4;
  k.prism(F.x, F.z, F.r, n, F.foot, F.sill, COPPER, F.r * 0.94);
  if (near) { k.prism(F.x, F.z, F.r * 0.8, n, F.sill, F.head, '#3d4a45', F.r * 0.8); k.prism(F.x, F.z, F.r * 1.12, n, F.head - 0.1, F.eave, COPPER, F.r * 1.2); } else k.prism(F.x, F.z, F.r, n, F.sill, F.eave, COPPER, F.r * 1.1);
  if (close) for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; k.box(F.x + Math.sin(a) * F.r * 0.88, F.z + Math.cos(a) * F.r * 0.88, 0.2, 0.2, F.sill, F.head, COPPER); }
  k.prism(F.x, F.z, F.r * 1.15, n, F.eave, F.eave + 1.1, COPPER, F.r * 0.52); k.prism(F.x, F.z, F.r * 0.52, n, F.eave + 1.1, F.ball, COPPER, 0.08);
  k.prism(F.x, F.z, near ? 0.3 : 0.2, 6, F.ball - 0.1, F.ball + 0.45, COPPER, 0.12); k.box(F.x, F.z, 0.07, 0.07, F.ball + 0.4, F.top, EDGE);
  if (near) { k.box(F.x, F.z, 0.75, 0.06, F.top - 1.3, F.top - 1.2, EDGE); k.box(F.x + 0.1, F.z, 0.6, 0.06, F.top - 0.45, F.top, GOLD); }
  if (close) for (const r of HALLS.salvator.ridge) if (Math.abs(r[0] - F.x) > 1) k.prism(r[0], r[2], 0.16, 6, r[1], r[1] + 1.3, COPPER, 0.05);
}
