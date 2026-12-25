// Podloubí zblízka v Ultra: hladký oblouk a zkosené hrany pilířů. Společná síť domu má oblouk z pěti rovných kusů; tahle
// obruba leží těsně před ním a otvor zúží jen o tolik, aby jeho lomy zakryla. Ostatní úrovně ani síť dlaždice nemění.
import { BufferAttribute, BufferGeometry, Color } from 'three';
import { ringArea } from '../../core/util';
import type { BuildingRec } from '../../data/types';
import { ARCADE_T, arcadeBays, type ArcadeSpan } from '../arcades';
import { TRCKA, TRCKA_PLASTER } from '../trckaHouse';
import { ARCADE_WALL, ARCH_SEG, archRise, buildingStyle } from '../buildingGeometry';

/** dílků na oblouk, šířka zkosení a přesah obruby před zdí a přes hranu otvoru (m) */
export const TRIM_SEG = 14;
const CHAMFER = 0.045, PROUD = 0.006, LAP = 0.03;
/** odkud se obruba kreslí */
export const TRIM_DIST = 30;
/** hladký oblouk musí ležet celý uvnitř lomeného: vzdálenost tětivy od středu kružnice s ARCH_SEG díly */
const INSIDE = Math.cos(Math.PI / (2 * ARCH_SEG));

export interface TrimHouse { rec: BuildingRec; base: number; arcades?: ArcadeSpan[] }

/** podloubí domů do TRIM_DIST od kamery */
export function nearArcades(houses: Iterable<TrimHouse>, x: number, z: number, dist = TRIM_DIST): { house: TrimHouse; span: ArcadeSpan }[] {
  const out: { house: TrimHouse; span: ArcadeSpan }[] = [];
  for (const house of houses) for (const span of house.arcades ?? []) {
    const p = house.rec.p, i = span.edge * 2, j = (i + 2) % p.length, ax = p[i], az = p[i + 1], len = Math.hypot(p[j] - ax, p[j + 1] - az) || 1;
    const ex = (p[j] - ax) / len, ez = (p[j + 1] - az) / len, t = Math.max(span.t0, Math.min(span.t1, (x - ax) * ex + (z - az) * ez));
    if (Math.hypot(ax + ex * t - x, az + ez * t - z) < dist) out.push({ house, span });
  }
  return out;
}

/** Obruby všech otvorů daných podloubí v jedné síti s atributy zdi (aFac jako zdivo podloubí). */
export function arcadeTrim(list: readonly { house: TrimHouse; span: ArcadeSpan }[], colour = (rec: BuildingRec): string => rec.id === TRCKA ? TRCKA_PLASTER : buildingStyle(rec).facade): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], fac: number[] = [], idx: number[] = [], c = new Color();
  for (const { house, span } of list) {
    const p = house.rec.p, i = span.edge * 2, j = (i + 2) % p.length, len = Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]);
    const ex = (p[j] - p[i]) / len, ez = (p[j + 1] - p[i + 1]) / len, side = ringArea(p) > 0 ? 1 : -1, ox = ez * side, oz = -ex * side;
    const { centers, half } = arcadeBays(span.t1 - span.t0), { rise, spring } = archRise(half), foot = house.base - 3;
    c.set(colour(house.rec));
    const face = [c.r, c.g, c.b].map((v) => Math.round(v * 255)), jamb = face.map((v) => Math.round(v * 0.9));
    // zkosení nesmí přesáhnout lomený otvor, jinak by ho zeď za obrubou zčásti zakryla
    const cut = Math.min(CHAMFER, 0.8 * Math.min(half, rise) * (1 - INSIDE));
    for (const centre of centers) {
      // čára otvoru zmenšeného o `grow` (záporné = větší): pata vlevo, patka, oblouk, patka, pata vpravo; na = směr do zdi
      const line = (grow: number): [number, number, number, number][] => {
        const a = half * INSIDE + grow, b = rise * INSIDE + grow, out: [number, number, number, number][] = [[-a, foot, -1, 0]];
        for (let k = 0; k <= TRIM_SEG; k++) {
          const t = Math.PI * (1 - k / TRIM_SEG), nx = Math.cos(t) * b, ny = Math.sin(t) * a, l = Math.hypot(nx, ny);
          out.push([a * Math.cos(t), house.base + spring + b * Math.sin(t), nx / l, ny / l]);
        }
        out.push([a, foot, 1, 0]);
        return out;
      };
      const outer = line(half * (1 - INSIDE) + LAP), edge = line(cut), inner = line(0);
      // průřez od líce přes zkosení, ostění a druhé zkosení k rubu: [čára, hloubka, normála ven z fasády, normála do otvoru, barva]
      const rows: [typeof inner, number, number, number, number[]][][] = [
        [[outer, -PROUD, 1, 0, face], [edge, -PROUD, 1, 0, face]],
        [[edge, -PROUD, 0.7071, 0.7071, face], [inner, cut, 0.7071, 0.7071, face]],
        [[inner, cut, 0, 1, jamb], [inner, ARCADE_T - cut, 0, 1, jamb]],
        [[inner, ARCADE_T - cut, -0.7071, 0.7071, face], [edge, ARCADE_T + PROUD, -0.7071, 0.7071, face]],
        [[edge, ARCADE_T + PROUD, -1, 0, face], [outer, ARCADE_T + PROUD, -1, 0, face]],
      ];
      const step = (pts: typeof inner, k: number): number => Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      const arch = inner.reduce((sum, _, k) => k > 1 && k < inner.length - 1 ? sum + step(inner, k) : sum, 0);
      for (const row of rows) {
        const first = pos.length / 3, n = inner.length, across = row[0][2] === 0;
        for (const [pts, depth, out, into, shade] of row) {
          let along = 0;
          for (let k = 0; k < n; k++) {
            const [u, y, wu, wy] = pts[k], s = span.t0 + centre + u;
            if (k > 1 && k < n - 1) along += step(pts, k);
            pos.push(p[i] + ex * s - ox * depth, y, p[i + 1] + ez * s - oz * depth);
            nor.push(ox * out - ex * wu * into, -wy * into, oz * out - ez * wu * into);
            col.push(...shade);
            // Omítka navazuje na zeď za obrubou; v ostění běží do hloubky a od obou pat vzhůru po délce oblouku.
            if (across) fac.push(span.t0 + centre + depth, k % (n - 1) ? spring + Math.min(along, arch - along) : y - house.base, ARCADE_WALL, 0);
            else fac.push(s, y - house.base, ARCADE_WALL, 0);
          }
        }
        for (let k = 0; k + 1 < n; k++) {
          const a = first + k, b = a + 1, d = a + n, e = d + 1;
          if (side < 0) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d);
        }
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('color', new BufferAttribute(new Uint8Array(col), 3, true));
  geo.setAttribute('aFac', new BufferAttribute(new Float32Array(fac), 4));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
