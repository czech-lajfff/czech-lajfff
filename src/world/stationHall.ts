// Kolejová hala hlavního nádraží pro běžné kvality (rozměry a prameny v stationHallPlan.ts, podrobný model v ultra/landmarks/stationHall.ts).
// Sklo je jednostranné: zvenku je vidět tabule, zevnitř jen konstrukce a obloha, a sluneční světlo pod střechu projde.
import * as THREE from 'three';
import { BOTTOM, COLUMN, CREST, EAVE, EDGE, FOOT, GLASS, GLASS_END, HALF, NAVES, OVERHANG, RIB_R, RIB_Y, RIDGE, WEST_BOTTOM, feet, frames, hallRoof, ribAt, ribHalf, ribTop, roofY } from './stationHallPlan';
import { SKYLIGHT_GLASS } from './landmarkSurface';
import type { TowerKit } from './towerModels';

const ROOF = '#9fa6a9', UNDER = '#b4b7b6', STEEL = '#9a9994', FRAME = '#7d8385', PANE = '#66727a', SKYLIGHT = SKYLIGHT_GLASS;
type P3 = [number, number, number];

/** plochy jedné barvy; `n` = kterým směrem má plocha hledět */
class Skin {
  private readonly p: number[] = [];
  tri(a: P3, b: P3, c: P3, n: P3): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const d = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
    this.p.push(...a, ...(d < 0 ? [...c, ...b] : [...b, ...c]));
  }
  quad(a: P3, b: P3, c: P3, d: P3, n: P3): void { this.tri(a, b, c, n); this.tri(a, c, d, n); }
  /** tenký prut viditelný z obou stran */
  both(a: P3, b: P3, c: P3, d: P3, n: P3): void { this.quad(a, b, c, d, n); this.quad(a, b, c, d, [-n[0], -n[1], -n[2]]); }
  add(k: TowerKit, colour: string): void {
    if (!this.p.length) return;
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.computeVertexNormals(); k.add(g, colour);
  }
}
const UP: P3 = [0, 1, 0], DOWN: P3 = [0, -1, 0];
const steps = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

export function stationHall(k: TowerKit): void {
  const roof = new Skin(), under = new Skin(), sky = new Skin(), pane = new Skin(), steel = new Skin(), frame = new Skin();
  const near = k.lod === 0, far = k.lod === 2, X = frames(), end = HALF - OVERHANG;
  for (const c of NAVES) {
    // plechová krytina: pruh mezi x0 a x1 po oblouku, shora i zdola
    const sheet = (x0: number, x1: number, us: number[]) => {
      for (let i = 0; i + 1 < us.length; i++) {
        const [u, v] = [us[i], us[i + 1]], a: P3 = [x0, roofY(u), c + u], b: P3 = [x1, roofY(u), c + u], d: P3 = [x1, roofY(v), c + v], e: P3 = [x0, roofY(v), c + v];
        roof.quad(a, b, d, e, UP);
        if (!far) under.quad(...([a, b, d, e].map(([x, y, z]) => [x, y - 0.12, z]) as [P3, P3, P3, P3]), DOWN);
      }
    };
    for (const s of [-1, 1]) {
      sheet(-HALF, HALF, steps(s * GLASS, s * EDGE, far ? 1 : near ? 3 : 2));
      sheet(s * GLASS_END, s * HALF, steps(-GLASS, GLASS, far ? 2 : 4));
    }
    // světlíky: v dálce zvednutá tabule, zblízka hřebeny napříč lodí (skutečných 72 má v této úrovni hrubší rozteč)
    const us = steps(-GLASS, GLASS, near ? 3 : 2);
    if (near) {
      const n = 30, w = 2 * GLASS_END / n;
      for (let i = 0; i < n; i++) {
        const x = -GLASS_END + i * w, m = x + w / 2;
        for (const [q, nx] of [[x, -1], [x + w, 1]]) for (let j = 0; j < 3; j++)
          sky.quad([q, roofY(us[j]), c + us[j]], [m, roofY(us[j]) + RIDGE, c + us[j]], [m, roofY(us[j + 1]) + RIDGE, c + us[j + 1]], [q, roofY(us[j + 1]), c + us[j + 1]], [nx, 1, 0]);
        for (const s of [-1, 1]) sky.tri([x, roofY(GLASS), c + s * GLASS], [x + w, roofY(GLASS), c + s * GLASS], [m, roofY(GLASS) + RIDGE, c + s * GLASS], [0, 0, s]);
      }
    } else for (let j = 0; j < 2; j++) {
      const y = (u: number) => roofY(u) + (u ? 0 : RIDGE);
      sky.quad([-GLASS_END, y(us[j]), c + us[j]], [GLASS_END, y(us[j]), c + us[j]], [GLASS_END, y(us[j + 1]), c + us[j + 1]], [-GLASS_END, y(us[j + 1]), c + us[j + 1]], UP);
    }
    // vaznice pod zasklením a pod plechem
    if (near) for (const u of [-13, -GLASS, 0, GLASS, 13]) steel.both([-end, roofY(u) - 0.45, c + u], [end, roofY(u) - 0.45, c + u], [end, roofY(u) - 0.14, c + u], [-end, roofY(u) - 0.14, c + u], [0, 0, 1]);
    // příhradové oblouky: vnitřní pás se zdola čte jako stojina s hranou, mezi ním a střechou vzpěry
    if (near) for (const x of X.slice(1, -1)) {
      const T = steps(0, Math.PI, 7);
      for (let i = 0; i < 7; i++) {
        const [u0, y0] = ribAt(T[i]), [u1, y1] = ribAt(T[i + 1]), [v0, z0] = ribAt(T[i], RIB_R + 0.4), [v1, z1] = ribAt(T[i + 1], RIB_R + 0.4);
        for (const s of [-1, 1]) steel.quad([x, y0, c + u0], [x, y1, c + u1], [x + s * 0.24, z1, c + v1], [x + s * 0.24, z0, c + v0], [s, -0.01, 0]);
      }
      // výplet: z uzlů vnitřního pásu ke střeše a ke hlavě sloupu
      for (const s of [-1, 1]) for (const [t, u] of [[1, 16.4], [1, 12.8], [2, 12.8], [2, 9.4]]) {
        const [a, y] = ribAt(t * Math.PI / 7, RIB_R + 0.2);
        for (const n of [-1, 1]) steel.tri([x, y, c + s * a], [x, roofY(u - 0.14) - 0.12, c + s * (u - 0.14)], [x, roofY(u + 0.14) - 0.12, c + s * (u + 0.14)], [n, 0, 0]);
      }
    }
    // čela: ocelový věnec mezi vnitřním obloukem a střechou, pod ním prosklená stěna s mříží, dole nosník
    for (const s of [-1, 1]) {
      const x = s * end, a0 = Math.asin((BOTTOM - RIB_Y) / RIB_R), W = ribHalf(BOTTOM), T = steps(a0, Math.PI - a0, far ? 4 : 8), out: P3 = [s, 0, 0];
      for (let i = 0; i + 1 < T.length; i++) {
        const [u0, y0] = ribAt(T[i]), [u1, y1] = ribAt(T[i + 1]), w0 = u0 * EDGE / W, w1 = u1 * EDGE / W;
        const q: [P3, P3, P3, P3] = [[x, y0, c + u0], [x, y1, c + u1], [x, roofY(Math.max(-EDGE, Math.min(EDGE, w1))) - 0.1, c + w1], [x, roofY(Math.max(-EDGE, Math.min(EDGE, w0))) - 0.1, c + w0]];
        if (far) frame.quad(...q, out); else frame.both(...q, out);
        pane.quad([x, y0, c + u0], [x, y1, c + u1], [x, BOTTOM, c + u1], [x, BOTTOM, c + u0], out);
      }
      // rohy pod věncem ke sloupům
      const [u, y] = ribAt(a0);
      for (const e of [-1, 1]) frame.both([x, y, c + e * u], [x, BOTTOM, c + e * EDGE], [x, EAVE, c + e * EDGE], [x, EAVE, c + e * EDGE], out);
      frame.both([x, BOTTOM - 0.7, c - EDGE], [x, BOTTOM - 0.7, c + EDGE], [x, BOTTOM, c + EDGE], [x, BOTTOM, c - EDGE], out);
      if (far) continue;
      const p = x + s * 0.06, bars = near ? [-12.4, -9.3, -6.2, -3.1, 0, 3.1, 6.2, 9.3, 12.4] : [-9, -4.5, 0, 4.5, 9], w = near ? 0.09 : 0.14;
      for (const b of bars) { const t = ribTop(b); steel.both([p, BOTTOM, c + b - w], [p, BOTTOM, c + b + w], [p, t, c + b + w], [p, t, c + b - w], out); }
      for (const h of near ? [9.6, 12.4, 15.2] : [12.4]) { const r = ribHalf(h); steel.both([p, h - w, c - r], [p, h - w, c + r], [p, h + w, c + r], [p, h + w, c - r], out); }
      // okřídlené kolo na vrcholu čela: jen obrys
      if (near) steel.both([x + s * OVERHANG, CREST, c - 0.35], [x + s * OVERHANG, CREST, c + 0.35], [x + s * OVERHANG, CREST + 1.1, c + 0.85], [x + s * OVERHANG, CREST + 1.1, c - 0.85], out);
    }
  }
  // boční stěny: sklo mezi okapem a spodním nosníkem, sloupky po polích; pod úžlabím jen podélník
  for (const [s, b] of [[-1, WEST_BOTTOM], [1, BOTTOM]]) {
    const z = s * COLUMN, out: P3 = [0, 0, s];
    pane.quad([-end, b, z], [end, b, z], [end, EAVE, z], [-end, EAVE, z], out);
    frame.both([-end, b - 0.6, z], [end, b - 0.6, z], [end, b, z], [-end, b, z], out);
    if (far) continue;
    const q = z + s * 0.05, m = (b + EAVE) / 2;
    steel.both([-end, m - 0.08, q], [end, m - 0.08, q], [end, m + 0.08, q], [-end, m + 0.08, q], out);
    if (near) for (let i = 0; i + 1 < X.length; i++) { const x = (X[i] + X[i + 1]) / 2; steel.both([x - 0.09, b, q], [x + 0.09, b, q], [x + 0.09, EAVE, q], [x - 0.09, EAVE, q], out); }
  }
  if (!far) steel.both([-end, EAVE - 1.5, 0], [end, EAVE - 1.5, 0], [end, EAVE - 0.4, 0], [-end, EAVE - 0.4, 0], [0, 0, 1]);
  // sloupy: v patě plechový sokl, nahoře užší dřík pod okapem
  const { w, d } = FOOT;
  for (const [x, z] of feet()) {
    // kolize má ve všech úrovních všech 63 patek
    k.wall([x - w / 2, z - d / 2, x + w / 2, z - d / 2, x + w / 2, z + d / 2, x - w / 2, z + d / 2], EAVE - 0.4);
    if (far && (z === 0 || !(X.indexOf(x) % 2))) continue;
    const base = -k.under, a = w / 2, b = d / 2, e = 0.26, f = 0.36;
    for (const [n, p, q, r, t] of [[[1, 0, 0], [a, -b], [a, b], [e, f], [e, -f]], [[-1, 0, 0], [-a, -b], [-a, b], [-e, f], [-e, -f]], [[0, 0, 1], [-a, b], [a, b], [e, f], [-e, f]], [[0, 0, -1], [-a, -b], [a, -b], [e, -f], [-e, -f]]] as [P3, ...[number, number][]][]) {
      if (k.lod && n[0]) continue;
      steel.quad([x + p[0], base, z + p[1]], [x + q[0], base, z + q[1]], [x + r[0], EAVE - 0.2, z + r[1]], [x + t[0], EAVE - 0.2, z + t[1]], n);
    }
  }
  // střecha je pochozí jen pro toho, kdo na ni přiletí shora; na nástupišti pod ní se nic nemění
  k.reach = Math.hypot(HALF, 2 * EDGE);
  k.crownAt = (x, z, y) => { const h = hallRoof(x, z); return h === undefined || y < h - 1.2 || !Number.isFinite(y) ? undefined : h; };
  roof.add(k, ROOF); under.add(k, UNDER); sky.add(k, SKYLIGHT); pane.add(k, PANE); steel.add(k, STEEL); frame.add(k, FRAME);
}
