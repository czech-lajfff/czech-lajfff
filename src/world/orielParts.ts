// Arkýře a drobné díly domů, které má OSM jako samostatné obrysy (building:part). Bez vlastní barvy dostanou omítku domu,
// na kterém drží, místo náhodné, a arkýř má okna v řadách domu, krakorec a u vícebokých nárožních arkýřů měděnou cibuli
// (dům U Zlatého rohu na Staroměstském náměstí, fotografie Wikimedia Commons).
import type { Color } from 'three';
import type { BuildingRec } from '../data/types';
import { pointInRing } from '../core/util';
import { FLOOR_H, floorCount, MIN_WINDOW_WALL, packFacade, PARTER_H, snapFacade } from './facade';

interface Placed { rec: BuildingRec; base: number; top: number; host?: Placed; oriel?: boolean }
/** část Builderu, kterou arkýř potřebuje */
interface Mesh {
  setColor(c: Color): void;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, e0: number, e1: number, e2: number, e3?: number): number;
  tri(a: number, b: number, c: number): void;
}

/** největší plocha dílu, který patří k sousednímu domu, a mez dotyku obrysů (m) */
const PART_AREA = 25, TOUCH = 0.15;
/** pilířek u průchodu nebo pod arkýřem */
const PIER_AREA = 4, PIER_H = 6, PIER_TOP = 3.4;
/** garáže, přístřešky a jiné samostatné stavby si barvu nechají */
const OWN_LOOK = /garage|roof|shed|kiosk|service|hut|balcony|bridge|wall|buttress|transformer/;
const ORIEL_FOOT = [2.5, 7], ORIEL_AREA = [1.5, 16], ORIEL_MIN = 4, ORIEL_MAX_H = 22;

const areaOf = (p: ArrayLike<number>): number => {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return a / 2;
};
const middle = (p: ArrayLike<number>): [number, number] => {
  let x = 0, z = 0;
  for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
  return [x * 2 / p.length, z * 2 / p.length];
};
/** nejbližší bod obrysu */
function nearest(p: ArrayLike<number>, x: number, z: number): { x: number; z: number; d: number } {
  let best = { x: p[0], z: p[1], d: Infinity };
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - p[j]) * dx + (z - p[j + 1]) * dz) / l2)) : 0;
    const qx = p[j] + dx * t, qz = p[j + 1] + dz * t, d = Math.hypot(qx - x, qz - z);
    if (d < best.d) best = { x: qx, z: qz, d };
  }
  return best;
}

/** Najde drobným dílům dům, ke kterému patří (`host`), a označí arkýře (`oriel`). Kostely mají vlastní zdivo, ty se vynechají. */
export function markHouseParts(placed: Placed[], skip: (b: BuildingRec) => boolean): void {
  const parts: Placed[] = [], houses: { b: Placed; x0: number; z0: number; x1: number; z1: number }[] = [];
  for (const b of placed) {
    const { rec } = b;
    if (skip(rec)) continue;
    const area = Math.abs(areaOf(rec.p)), low = !rec.minH;
    if (low && area > 60 && rec.h > 6) {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < rec.p.length; i += 2) {
        x0 = Math.min(x0, rec.p[i]); x1 = Math.max(x1, rec.p[i]);
        z0 = Math.min(z0, rec.p[i + 1]); z1 = Math.max(z1, rec.p[i + 1]);
      }
      houses.push({ b, x0, z0, x1, z1 });
    } else if (area <= PART_AREA && !rec.holes?.length && !OWN_LOOK.test(rec.t ?? '') && (!low || area < PIER_AREA && rec.h < PIER_H)) parts.push(b);
  }
  for (const b of parts) {
    const { p } = b.rec;
    let most = 0;
    for (const { b: house, x0, z0, x1, z1 } of houses) {
      if (p[0] < x0 - 8 || p[0] > x1 + 8 || p[1] < z0 - 8 || p[1] > z1 + 8) continue;
      let touch = 0;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        // dům, na který díl doléhá celou stěnou, má přednost před tím, kterého se dotýká jen rohem
        if (nearest(house.rec.p, p[i], p[i + 1]).d < TOUCH) touch++;
        if (nearest(house.rec.p, (p[i] + p[j]) / 2, (p[i + 1] + p[j + 1]) / 2).d < TOUCH) touch += 2;
      }
      if (touch > most) { most = touch; b.host = house; }
    }
    const { host, rec } = b, foot = rec.minH ?? 0, area = Math.abs(areaOf(p));
    if (host && foot >= ORIEL_FOOT[0] && foot <= ORIEL_FOOT[1] && area >= ORIEL_AREA[0] && area <= ORIEL_AREA[1] &&
      rec.h - foot >= ORIEL_MIN && rec.h <= ORIEL_MAX_H && host.rec.h >= rec.h - 3) b.oriel = true;
    // Výška jednoho patra je u pilířku jen odhad; má skončit pod okny prvního patra, ne přes ně.
    if (host && !foot) b.top = Math.min(b.top, b.base + PIER_TOP);
  }
  // sloupek pod arkýřem se domu nedotýká, patří k němu přes arkýř
  for (const b of parts) {
    if (b.host || b.rec.minH) continue;
    const [x, z] = middle(b.rec.p);
    b.host = parts.find((q) => q.oriel && pointInRing(x, z, q.rec.p))?.host;
  }
}

/** pravidelný osmiboký půdorys, čelní stěna míří od domu */
export function octagon(p: ArrayLike<number>, host: ArrayLike<number>): number[] {
  const [x, z] = middle(p), q = nearest(host, x, z), s = pointInRing(x, z, host) ? -1 : 1;
  const r = Math.sqrt(Math.abs(areaOf(p)) / (2 * Math.SQRT2)), a0 = Math.atan2((z - q.z) * s, (x - q.x) * s) + Math.PI / 8;
  return Array.from({ length: 16 }, (_, i) => i % 2 ? z + r * Math.sin(a0 + (i >> 1) * Math.PI / 4) : x + r * Math.cos(a0 + (i >> 1) * Math.PI / 4));
}

const PLAIN_V = -1;
/** cibule: poloměr a výška v násobcích poloměru arkýře, od okapu po hrot */
const ONION: readonly [number, number][] = [[1.14, 0], [0.92, 0.16], [0.68, 0.34], [0.66, 0.5], [0.86, 0.74], [0.93, 0.98], [0.84, 1.24], [0.58, 1.5], [0.26, 1.72], [0.1, 1.95], [0.05, 2.5]];

export interface OrielLook {
  facade: Color; trim: Color; roof: Color; mark: number;
  /** okap domu; do jeho řad pater se kreslí okna */
  eave: number; dome: boolean;
}

/** Stěny s okny, římsy mezi patry, krakorec a stříška. */
export function addOrielPart(gb: Mesh, part: Placed, look: OrielLook): void {
  const { rec, host } = part;
  if (!host) return;
  const round = look.dome && rec.p.length >= 16, p = round ? octagon(rec.p, host.rec.p) : rec.p;
  const n = p.length / 2, sg = areaOf(p) > 0 ? 1 : -1, [cx, cz] = middle(p);
  const H = snapFacade(look.eave - host.base), pack = packFacade(H, 0), floors = floorCount(H), fh = (H - FLOOR_H) / floors;
  // Arkýř nižší než dům končí v úrovni podlahy, aby stříška nepřeřízla okno.
  const level = (y: number) => host.base + FLOOR_H + Math.max(1, Math.floor((y + 0.3 - host.base - FLOOR_H) / fh)) * fh;
  const y0 = part.base + rec.minH!, y1 = Math.max(y0 + 3, round ? look.eave + 0.15 : part.top < look.eave - 0.5 ? level(part.top) : look.eave);
  const wallFoot = Math.max(y0, host.base + PARTER_H + 0.02);
  type Pt = [number, number, number];
  const face = (a: Pt, b: Pt, c: Pt, d: Pt, ext: (k: number) => [number, number, number, number] = () => [0, PLAIN_V, 0, 0]) => {
    let nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]);
    let ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
    let nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const v = [a, b, c, d].map((q, k) => gb.vert(q[0], q[1], q[2], nx, ny, nz, ...ext(k)));
    gb.tri(v[0], v[1], v[2]); gb.tri(v[0], v[2], v[3]);
  };
  const edges: { a: number; b: number; len: number }[] = [];
  for (let i = 0; i < n; i++) {
    // pořadí a→b tak, aby přední strana mířila ven
    const j = (i + 1) % n, [a, b] = sg > 0 ? [j, i] : [i, j];
    const dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], len = Math.hypot(dx, dz);
    // stěna k domu není vidět
    if (len < 0.05 || pointInRing((p[a * 2] + p[b * 2]) / 2 - dz / len * 0.12, (p[a * 2 + 1] + p[b * 2 + 1]) / 2 + dx / len * 0.12, host.rec.p)) continue;
    edges.push({ a, b, len });
  }
  const at = (i: number, y: number, grow = 0): Pt => {
    const dx = p[i * 2] - cx, dz = p[i * 2 + 1] - cz, k = 1 + grow / (Math.hypot(dx, dz) || 1);
    return [cx + dx * k, y, cz + dz * k];
  };
  const band = (lo: number, hi: number, out: number) => {
    for (const { a, b } of edges) {
      face(at(a, lo, out), at(b, lo, out), at(b, hi, out), at(a, hi, out));
      face(at(a, hi, out), at(b, hi, out), at(b, hi), at(a, hi));
      face(at(a, lo), at(b, lo), at(b, lo, out), at(a, lo, out));
    }
  };

  gb.setColor(look.facade);
  for (const { a, b, len } of edges) {
    if (wallFoot > y0) face(at(a, y0), at(b, y0), at(b, wallFoot), at(a, wallFoot));
    // Úzká stěna nese jedno užší okno: shader ho rozpočítá na nejkratší průčelí s okny.
    const wide = len < 0.7 ? 0 : Math.max(MIN_WINDOW_WALL, snapFacade(len));
    const v0 = wallFoot - host.base, v1 = y1 - host.base;
    face(at(a, wallFoot), at(b, wallFoot), at(b, y1), at(a, y1), (k) => [k === 1 || k === 2 ? wide || len : 0, k > 1 ? v1 : v0, wide, wide ? pack : 0]);
  }
  // krakorec: vícebokému arkýři se sbíhá do pilíře pod středem, plochému ke zdi domu
  const foot = (i: number, t: number, y: number): Pt => {
    const q = round ? { x: cx, z: cz } : nearest(host.rec.p, p[i * 2], p[i * 2 + 1]);
    return [p[i * 2] + (q.x - p[i * 2]) * t, y, p[i * 2 + 1] + (q.z - p[i * 2 + 1]) * t];
  };
  gb.setColor(look.trim);
  const steps: readonly [number, number][] = round ? [[0, 0], [0.16, 0.22], [0.42, 0.6], [0.55, 0.95]] : [[0, 0], [0.35, 0.2], [0.98, 0.75]];
  for (let s = 0; s + 1 < steps.length; s++) for (const { a, b } of edges) {
    face(foot(a, steps[s + 1][0], y0 - steps[s + 1][1]), foot(b, steps[s + 1][0], y0 - steps[s + 1][1]), foot(b, steps[s][0], y0 - steps[s][1]), foot(a, steps[s][0], y0 - steps[s][1]));
  }
  // římsy v úrovni podlah domu a pod střechou
  band(y0 - 0.04, y0 + 0.14, 0.07);
  for (let k = 1; k < floors; k++) {
    const y = host.base + FLOOR_H + k * fh;
    if (y > wallFoot + 1 && y < y1 - 1) band(y - 0.02, y + 0.2, 0.06);
  }
  band(y1 - 0.24, y1, 0.14);

  gb.setColor(look.roof);
  if (round) {
    const r = Math.hypot(p[0] - cx, p[1] - cz);
    const ring = (k: number, i: number): Pt => [cx + (p[i * 2] - cx) * ONION[k][0], y1 + ONION[k][1] * r, cz + (p[i * 2 + 1] - cz) * ONION[k][0]];
    for (let k = 0; k + 1 < ONION.length; k++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [a, b] = sg > 0 ? [j, i] : [i, j];
      const s0 = ONION[k][1] * r, s1 = ONION[k + 1][1] * r;
      face(ring(k, a), ring(k, b), ring(k + 1, b), ring(k + 1, a), (q) => [q === 1 || q === 2 ? 1 : 0, -1 - (q > 1 ? s1 : s0), look.mark, 0]);
    }
    return;
  }
  // pultová stříška ke zdi domu
  const rise = Math.min(0.6, Math.max(0.15, part.top - y1));
  for (const { a, b, len } of edges) {
    const c = foot(b, 0.98, y1 + rise), d = foot(a, 0.98, y1 + rise);
    face(at(a, y1, 0.16), at(b, y1, 0.16), c, d, (q) => [q === 1 || q === 2 ? len : 0, q > 1 ? -2 : -1, look.mark, 0]);
  }
}
