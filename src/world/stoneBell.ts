// Dům U Kamenného zvonu (Staroměstské náměstí 605/13): gotický věžový dům ze začátku 14. století, průčelí obnovené
// 1975–1987. V OSM části 462411200 (0–20 m, plochá střecha) a 462411201 (20–32 m, `roof:shape=hipped`). Druhá část je
// ve skutečnosti jen strmá břidlicová střecha, hra z ní stavěla další patra s bytovými okny (růžový „panelák“
// o osmi řadách oken vlevo od Týna). Skutečný dům má přízemí a dvě vysoká patra (cs.wikipedia.org, Dům U Kamenného
// zvonu: ve věži obnovena „původní dvě patra“, tři okenní osy, zvon v nároží, břidlicová střecha a podsebití z 80. let).
//
// Výšky 20 a 32 m a půdorys jsou z OSM, členění je odměřené z fotografií: římsy 7,05 a 12,7 m, podsebití 18,2–20 m,
// osy oken po 3,3 m, mezi nimi a na krajích výklenky pro sochy, portál uprostřed.
//
// Rámec `stoneBell` (landmarkRules.TOWERS): +z k náměstí (západ-jihozápad), +x k Týnské ulici (jih), y = 0 dlažba.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

/** rozměry (m) sdílené s podrobným modelem Ultra */
export const STONE_BELL = {
  plan: [[-6.70, -6.0], [6.48, -5.97], [5.85, 5.92], [-6.12, 5.92]] as [number, number][],
  /** líc průčelí, kordonové římsy, spodek a vršek podsebití, hřeben */
  face: 5.92, course1: 7.05, course2: 12.7, battlement: 18.2, top: 20, ridge: 32,
  /** osy oken a výklenků od středu průčelí */
  windows: [-3.5, -0.15, 3.2], niches: [-5.35, -1.85, 1.5, 5.0],
  /** okno: šířka světlosti, výška k patce oblouku, parapet nad římsou */
  winW: 1.35, winH: 2.0, sill: 0.25,
  portal: { x: -0.15, w: 2.0, spring: 3.7 },
  /** zvon v jižním nároží */
  bell: { y: 6.0, r: 0.36 },
} as const;

const STONE = '#c2ab7c', TRIM = '#cdbb93', PLASTER = '#cbb091', DARK = '#6f6450', SLATE = '#4a4f55', BELL = '#4a4238', NICHE = '#94815c', DOOR = '#2b231c';

/** stěna s vnější normálou n v místní rovině: x podél, y nahoru, z ven */
const facing = (g: THREE.BufferGeometry, x: number, z: number, a: number) => g.rotateY(a).translate(x, 0, z);

/** lomený výřez šířky w s patkou oblouku hs (plocha, `seg` dílků na polovinu) */
function lancet(w: number, hs: number, seg: number): THREE.Shape {
  const s = new THREE.Shape(), a = w / 2;
  s.moveTo(-a, 0); s.lineTo(a, 0);
  for (let i = 0; i <= seg; i++) { const f = Math.PI / 3 * i / seg; s.lineTo(-a + w * Math.cos(f), hs + w * Math.sin(f)); }
  for (let i = seg - 1; i >= 0; i--) { const f = Math.PI / 3 * i / seg; s.lineTo(a - w * Math.cos(f), hs + w * Math.sin(f)); }
  return s;
}

export function stoneBell(k: TowerKit): void {
  const B = STONE_BELL, near = k.lod === 0, detail = k.lod < 2, seg = near ? 4 : 2;
  const plan = B.plan.flat();
  k.poly(plan, -k.under, B.battlement, PLASTER);
  k.wall(plan, B.top);
  const mz = B.face, mx = -0.135, w = 11.97;
  // kamenný líc průčelí s nárožím přetaženým do Týnské ulice
  k.box(mx, mz - 0.4, w + 0.06, 0.92, -k.under, B.battlement, STONE);
  // podsebití: vyložený parapet s lištami, pod ním šikmá římsa
  const c = [[-6.8, -6.1], [6.6, -6.1], [6.0, 6.05], [-6.25, 6.05]].flat();
  if (detail) k.poly([[-6.9, -6.2], [6.7, -6.2], [6.12, 6.17], [-6.37, 6.17]].flat(), B.battlement, B.battlement + 0.25, DARK);
  k.poly(c, B.battlement + (detail ? 0.25 : 0), B.top - 0.12, TRIM);
  if (detail) k.poly([[-6.9, -6.2], [6.7, -6.2], [6.12, 6.17], [-6.37, 6.17]].flat(), B.top - 0.12, B.top, DARK);
  k.hipRoof(0, 0, 10.6, 10.2, 3.8, B.top - 0.3, B.ridge, SLATE);
  if (!detail) return;
  for (const y of [B.course1, B.course2]) k.poly([[-6.8, -6.1], [6.62, -6.07], [6.0, 6.12], [-6.25, 6.12]].flat(), y - 0.1, y + 0.1, DARK);
  const put = (g: THREE.BufferGeometry, x: number, color: string, z = 0) => k.add(facing(g, x, mz + 0.06 + z, 0), color);
  // okna s kružbou: světlé ostění, sklo, prut a kruh, nad nimi trojúhelný vimperk
  for (const y0 of [B.course1 + B.sill, B.course2 + B.sill]) {
    for (const x of B.windows) {
      put(new THREE.ShapeGeometry(lancet(B.winW + 0.5, B.winH, seg)).translate(0, y0 - 0.05, 0), x, TRIM, 0.02);
      put(new THREE.ShapeGeometry(lancet(B.winW, B.winH, seg)).translate(0, y0 + 0.02, 0), x, DOOR, 0.04);
      if (!near) continue;
      put(new THREE.PlaneGeometry(0.1, B.winH).translate(0, y0 + B.winH / 2, 0), x, TRIM, 0.07);
      put(new THREE.PlaneGeometry(B.winW, 0.09).translate(0, y0 + B.winH - 0.05, 0), x, TRIM, 0.07);
      put(new THREE.RingGeometry(0.2, 0.31, 8).translate(0, y0 + B.winH + 0.42, 0), x, TRIM, 0.07);
      // odsekaný vimperk zůstal jako drsný trojúhelník nad oknem
      const s = new THREE.Shape([[-1.05, 0], [-0.93, 0], [0, 1.65], [0.93, 0], [1.05, 0], [0, 1.9]].map(([a, b]) => new THREE.Vector2(a, b)));
      put(new THREE.ShapeGeometry(s).translate(0, y0 + B.winH + 0.35, 0), x, NICHE, 0.03);
    }
    for (const x of B.niches) {
      put(new THREE.ShapeGeometry(lancet(0.72, B.winH + 0.1, seg)).translate(0, y0 + 0.1, 0), x, NICHE, 0.02);
      if (near) k.box(x, mz + 0.16, 0.34, 0.24, y0 + 0.55, y0 + 0.85, TRIM);
    }
  }
  // portál: lomené ostění, tympanon a dveře
  const P = B.portal;
  put(new THREE.ShapeGeometry(lancet(P.w + 1, P.spring - 0.15, seg)), P.x, TRIM, 0.02);
  put(new THREE.ShapeGeometry(lancet(P.w, P.spring, seg)), P.x, PLASTER, 0.04);
  put(new THREE.PlaneGeometry(P.w - 0.2, P.spring - 0.2).translate(0, (P.spring - 0.2) / 2, 0), P.x, DOOR, 0.06);
  // jižní strana do Týnské: úzká lomená okna v omítce
  const south = Math.atan2(11.9, 0.63), sx = (z: number) => 5.85 + (5.92 - z) * 0.053;
  for (const [z, y, ww] of [[3.6, B.course1 + 0.5, 1], [-2.2, B.course1 + 0.5, 1], [3.4, B.course2 + 0.4, 0.95], [-3, B.course2 + 0.4, 0.6], [-4.6, B.course2 + 0.4, 0.6]]) {
    k.add(facing(new THREE.ShapeGeometry(lancet(ww + 0.3, 2.1, seg)).translate(0, y - 0.05, 0), sx(z) + 0.03, z, south), TRIM);
    k.add(facing(new THREE.ShapeGeometry(lancet(ww * 0.7, 2.1, seg)).translate(0, y + 0.05, 0), sx(z) + 0.05, z, south), DOOR);
  }
  // kamenný zvon v nároží
  if (near) k.lathe([[B.bell.r, B.bell.y], [B.bell.r * 0.68, B.bell.y + 0.25], [B.bell.r * 0.55, B.bell.y + 0.6], [0, B.bell.y + 0.75]], 8, BELL, 0, 5.98, 6.05);
}
