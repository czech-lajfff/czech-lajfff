// Strahovský klášter v nízké až vysoké úrovni: hmota konventu, knihovny a baziliky z modelu IPR Praha, západní průčelí, zvonice s cibulovými
// báněmi a okna podle fotografií. Rozměry sdílí s Ultra v strahovPlan.ts, obrysy hmoty jsou v strahovMass.ts.
import * as THREE from 'three';
import type { Collision } from './Collision';
import type { TowerSite } from './landmarkRules';
import type { TowerKit } from './towerModels';
import { quads, skirt } from './nationalTheatre';
import { frame, outset, type XZ } from './nationalTheatrePlan';
import { rect4 } from './klementinumPlan';
import { STRAHOV_MASS as MASS } from './strahovMass';
import { ANNEX, APSE, BARE_WALLS, CHAPEL, CHURCH_WINDOWS, EAVES, FLECHE, FORECOURT, HIP, LIBRARY, PASSAGE, POND, ROTUNDA, RUNS, TOWER, TOWERS_AT, WEST, footprints, passage, type Run } from './strahovPlan';

const white = '#ece7db', trim = '#dbd3c2', ochre = '#e4dccb', tile = '#a9523a', copper = '#33493f', green = '#74a592', dark = '#3f4746', stone = '#a8987c', gold = '#c9a349', sandstone = '#5f594f', wood = '#4a3e35', still = '#495a63', joint = '#d2c9b6';

/** osmiboká plášťová stěna; `r` je vzdálenost ploch od osy */
const octa = (k: TowerKit, x: number, z: number, r0: number, y0: number, r1: number, y1: number, colour: string, n = 8): void => { const q = 1 / Math.cos(Math.PI / n); k.add(new THREE.CylinderGeometry(Math.max(0.001, r1 * q), r0 * q, y1 - y0, n, 1, true).rotateY(Math.PI / n).translate(x, (y0 + y1) / 2, z), colour); };
const profile = (k: TowerKit, x: number, z: number, list: XZ[], colour: string, n = 8): void => { for (let i = 1; i < list.length; i++) octa(k, x, z, list[i - 1][0], list[i - 1][1], list[i][0], list[i][1], colour, n); };
const tip = (k: TowerKit, x: number, z: number, ball: number, top: number, r: number): void => { if (!k.lod) k.add(new THREE.IcosahedronGeometry(r, 0).translate(x, ball, z), gold); k.add(new THREE.ConeGeometry(0.09, top - ball + r, 3, 1, true).translate(x, (top + ball - r) / 2, z), gold); if (!k.lod) k.box(x, z, 0.12, 1.3, top - 1.5, top - 1.32, gold); };

/** trojúhelníky hmoty; pata zdí klesá pod terén */
function mass(k: TowerKit, index: number[], colour: string, keep?: (x: number) => boolean): void {
  const out: number[] = [], low = -k.under - 0.5, { v } = MASS;
  for (let i = 0; i < index.length; i += 3) { const p = [0, 1, 2].map((j) => index[i + j] * 3); if (keep && !keep((v[p[0]] + v[p[1]] + v[p[2]]) / 30)) continue; const hip = p.some((o) => v[o] < -535 && v[o + 1] === 235); if (hip && keep) continue; for (const o of p) out.push(hip && v[o + 1] === 235 && v[o] < -535 ? HIP.x : v[o] / 10, v[o + 1] === -999 ? low : v[o + 1] / 10, v[o + 2] / 10); }
  if (!keep) out.push(-54.1, WEST.eaves, WEST.axis - WEST.half, -54.1, WEST.eaves, WEST.axis + WEST.half, HIP.x, HIP.y, HIP.z);
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); g.computeVertexNormals(); k.add(g, colour);
}

/** kvádr přisazený ke zdi: jen viditelné strany (0 +x, 1 −x, 2 nahoře, 3 dole, 4 +z, 5 −z) */
const attached = (g: THREE.BoxGeometry, sides: number[]): THREE.BoxGeometry => { const all = Array.from(g.index!.array); g.setIndex(sides.flatMap((s) => all.slice(s * 6, s * 6 + 6))); g.clearGroups(); return g; };

/** odstup skla a příčlí od zdi; rám je 4–6 cm před ní a menší mezery z výšky blikaly (krok hloubky je v 430 m asi 4 cm, v 1 km asi 20 cm) */
const glass = (k: TowerKit): number => k.lod ? 0.28 : 0.17, BARS = 0.27;

function windows(k: TowerKit, r: Run, wall = trim): void {
  const f = frame(r.a, r.b), from = r.from ?? 0, len = (r.to ?? f.len) - from;
  r.rows.forEach((row, level) => {
    if (k.lod && (level > 0 && !row.arch)) return;
    for (let i = 0; i < r.n; i++) {
      if (row.skip?.includes(i)) continue;
      const t = from + (i + 0.5) / r.n * len, x = r.a[0] + f.u * t, z = r.a[1] + f.v * t;
      const pane = (w: number, y0: number, y1: number, o: number, colour: string): void => { const m = k.add(new THREE.PlaneGeometry(w, y1 - y0), colour); m.rotation.y = f.yaw; m.position.set(x + f.v * o, (y0 + y1) / 2, z - f.u * o); };
      if (!k.lod && r.trim) pane(row.w + 0.5, row.y - 0.25, row.y + row.h + 0.25, 0.05, wall);
      pane(row.w, row.y, row.y + row.h, glass(k), dark);
    }
  });
  if (k.lod || !r.bars) return;
  // Členění oken: svislý pruh přes celý sloupec a vodorovný přes řadu mají barvu zdi, mezi okny proto splynou s omítkou.
  const strip = (t0: number, t1: number, y0: number, y1: number): void => { const t = (t0 + t1) / 2, m = k.add(new THREE.PlaneGeometry(t1 - t0, y1 - y0), white); m.rotation.y = f.yaw; m.position.set(r.a[0] + f.u * t + f.v * BARS, (y0 + y1) / 2, r.a[1] + f.v * t - f.u * BARS); };
  for (let i = 0; i < r.n; i++) { const t = from + (i + 0.5) / r.n * len, rows = r.rows.filter((row) => !row.skip?.includes(i)); strip(t - 0.06, t + 0.06, Math.min(...rows.map((q) => q.y)), Math.max(...rows.map((q) => q.y + q.h))); }
  for (const row of r.rows) if (!row.skip) strip(from + 0.1, from + len - 0.1, row.y + row.h * 0.62, row.y + row.h * 0.62 + 0.1);
}

function towers(k: TowerKit): void {
  const T = TOWER, h = T.half;
  for (const [x, z] of TOWERS_AT) {
    const p = rect4(x - h, x + h, z - h, z + h); skirt(k, p, -k.under, p, T.cornice, white);
    if (!k.lod) for (const y of [T.foot, T.base]) { const q = outset(p, 0.22); skirt(k, p, y - 0.25, q, y, trim); skirt(k, q, y, p, y + 0.2, trim); }
    const q = outset(p, 0.6); skirt(k, p, T.cornice - 0.9, q, T.cornice, trim); skirt(k, q, T.cornice, rect4(x - 3.2, x + 3.2, z - 3.2, z + 3.2), T.cornice + 1.2, copper);
    for (let i = 0; i < 4; i++) {
      const a = p[i], f = frame(a, p[(i + 1) % 4]), at = (t: number, y: number, o: number, g: THREE.BufferGeometry, c: string): void => { const m = k.add(g, c); m.rotation.y = f.yaw; m.position.set(a[0] + f.u * t + f.v * o, y, a[1] + f.v * t - f.u * o); };
      at(h, 24.175, glass(k), new THREE.PlaneGeometry(1.7, 3.45), dark); // spodek nad kordonem, jinak pod oknem prosvítal tmavý proužek
      if (k.lod) continue;
      const s = new THREE.Shape(); s.moveTo(-1.7, 0); s.absarc(0, -0.35, 1.75, Math.PI - 0.2, 0.2, true); at(h, T.cornice, 0.5, new THREE.ShapeGeometry(s, 5), white);
      at(h, 26.2, 0.06, new THREE.PlaneGeometry(2.4, 0.9), trim); for (const e of [0.75, 2 * h - 0.75]) at(e, (T.base + T.cornice) / 2, 0.12, attached(new THREE.BoxGeometry(1, T.cornice - T.base, 0.24), [0, 1, 4]), trim); at(h, 20.6, glass(k), new THREE.CircleGeometry(0.65, 8), dark);
    }
    const thin = <P,>(list: P[], keep: number[]): P[] => k.lod ? list.filter((_, i) => keep.includes(i)) : list;
    profile(k, x, z, thin(T.bulb, [0, 1, 4, 6, 10]), copper, k.lod ? 6 : 8);
    const [r, y0, y1] = T.lantern; octa(k, x, z, r, y0, r, y1, k.lod ? copper : dark, k.lod ? 6 : 8);
    if (!k.lod) for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; k.add(new THREE.CylinderGeometry(0.24, 0.24, y1 - y0, 4, 1, true).rotateY(a + Math.PI / 4).translate(x + 1.68 * Math.sin(a), (y0 + y1) / 2, z + 1.68 * Math.cos(a)), copper); }
    profile(k, x, z, thin(T.cap, [0, 1, 4, 6, 8, 13]), copper, k.lod ? 6 : 8); tip(k, x, z, T.ball, T.tip, 0.5);
  }
}

function west(k: TowerKit): void {
  const W = WEST, near = !k.lod, low = -k.under, ground = Math.max(0, k.ground(W.face, W.axis));
  /** svislý útvar v líci: s podél průčelí, o před lícem */
  const box = (s: number, w: number, y0: number, y1: number, x: number, d: number, c: string, sides?: number[]): void => { const g = new THREE.BoxGeometry(d, y1 - y0, w).translate(x + d / 2, (y0 + y1) / 2, W.axis + s); k.add(sides ? attached(g, sides) : g, c); };
  const pane = (s: number, y0: number, y1: number, w: number, x: number, c: string): void => { k.add(new THREE.PlaneGeometry(w, y1 - y0).rotateY(-Math.PI / 2).translate(x, (y0 + y1) / 2, W.axis + s), c); };
  const saint = (s: number, y: number, x: number, h: number): void => { k.add(new THREE.CylinderGeometry(0.14, 0.42, h, near ? 6 : 4, 1, true).translate(x, y + h / 2, W.axis + s), sandstone); if (near) k.add(new THREE.OctahedronGeometry(0.24).translate(x, y + h, W.axis + s), sandstone); };
  // boky za průčelím, rizalit, atiky a nástavec
  box(0, 2 * W.half, low, W.eaves, W.face, 0.6, white, [0, 1, 2, 4, 5]);
  box(0, 2 * W.inner, low, W.eaves, W.mid, 1.2, white, [0, 1, 2, 4, 5]); for (const e of [-1, 1]) box(e * (W.inner + W.half) / 2, W.half - W.inner, W.eaves, W.attic, W.face + 0.1, 0.7, white, [0, 1, 2, 4, 5]);
  if (near) { for (const [a, b, x] of [[-W.half, -W.inner, W.face], [-W.inner, W.inner, W.mid], [W.inner, W.half, W.face]]) { box((a + b) / 2, b - a, W.cornice, W.eaves, x - 0.45, 0.6, trim, [1, 2, 3, 4, 5]); box((a + b) / 2, b - a, low, W.plinth, x - 0.12, 0.3, trim, [1, 2, 4, 5]); } }
  else box(0, 2 * W.half, W.cornice, W.eaves, W.face - 0.4, 0.6, trim);
  const G = W.gable, face = (list: XZ[], x: number, d: number, c: string): void => { const s = new THREE.Shape(list.map(([a, y]) => new THREE.Vector2(a, y))); k.add(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x + d, 0, W.axis), c); };
  const arc: XZ[] = Array.from({ length: near ? 9 : 5 }, (_, i) => { const t = i / (near ? 8 : 4) * 2 - 1; return [t * G.half, G.cornice + (G.top - G.cornice) * Math.sqrt(1 - t * t * 0.96)]; });
  face([[-G.wing, W.eaves], [-G.wing, W.wing], [-G.half - 0.9, W.wing + 0.2], [-G.half, W.wing + 1.6], ...arc, [G.half, W.wing + 1.6], [G.half + 0.9, W.wing + 0.2], [G.wing, W.wing], [G.wing, W.eaves]], W.face + 0.1, 0.8, white);
  face([[-W.inner - 0.3, W.eaves], [W.inner + 0.3, W.eaves], [0, W.apex]], W.mid - 0.25, 0.9, trim);
  if (near) face([[-W.inner + 1.4, W.eaves + 0.35], [W.inner - 1.4, W.eaves + 0.35], [0, W.apex - 0.85]], W.mid - 0.3, 0.1, white);
  // okna, výklenek a portál
  for (const e of [-1, 1]) { const D = W.side; if (near) pane(e * D.at, D.y - 0.3, D.y + D.h + 0.4, D.w + 0.9, W.face - 0.04, trim); pane(e * D.at, D.y, D.y + D.h, D.w, W.face - glass(k), dark); }
  { const D = W.window; if (near) pane(0, D.y - 0.3, D.y + D.h + 0.4, D.w + 1, W.mid - 0.04, trim); pane(0, D.y, D.y + D.h, D.w, W.mid - glass(k), dark); }
  pane(0, W.sun - 1.1, W.sun + 1.1, 2.2, W.face - 0.02, gold); 
  box(0, 2 * W.portal.half, ground - 1, W.portal.top, W.mid - 0.55, 0.6, '#6f6454', [1, 2, 4, 5]); pane(0, ground, ground + W.door.h, W.door.w, W.mid - 0.7, wood); saint(0, W.niche.y, W.mid - 0.35, 2.3); saint(0, G.top, W.face + 0.4, 1.9);
  for (const e of [-1, 1]) { saint(e * 2.1, W.portal.top + 0.5, W.mid - 0.5, 1.8); saint(e * (G.wing - 0.5), W.wing, W.face + 0.5, 2.3); saint(e * (W.half - 0.7), W.attic, W.face + 0.5, 2.6); if (!near) continue;
    for (const s of [W.half - 0.75, W.inner + 0.75]) box(e * s, 1.2, W.plinth, W.cornice, W.face - 0.22, 0.4, trim, [1, 3, 4, 5]); for (const s of [W.inner - 0.7, W.inner - 2.1]) box(e * s, 1.1, W.plinth, W.cornice, W.mid - 0.22, 0.4, trim, [1, 3, 4, 5]); for (const s of [1.75, 2.45]) box(e * s, 0.48, ground, 4.9, W.mid - 1, 0.5, stone, [1, 4, 5]); box(e * 2.1, 1.6, 4.9, 5.7, W.mid - 1.1, 0.7, stone, [1, 2, 3, 4, 5]); box(e * 9.6, 0.8, W.attic, W.attic + 1.7, W.face + 0.1, 0.7, sandstone); }
}

function library(k: TowerKit): void {
  const L = LIBRARY, near = !k.lod, f = frame(L.a, L.b), low = -k.under;
  const put = (g: THREE.BufferGeometry, t: number, y: number, o: number, c: string): void => { const m = k.add(g, c); m.rotation.y = f.yaw; m.position.set(L.a[0] + f.u * t + f.v * o, y, L.a[1] + f.v * t - f.u * o); };
  const pane = (t: number, y: number, w: number, h: number, c: string, o = glass(k)): void => put(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), t, y, o, c);
  const n = near ? 12 : 6, half = f.len / 2 + 0.5, arch = (d: number, y: number): XZ[] => Array.from({ length: n + 1 }, (_, i) => { const t = 1 - 2 * i / n; return [t * (half - d), y + (L.top - L.eaves - d) * (1 - t * t)]; });
  const s = new THREE.Shape(arch(0, L.eaves).map(([a, y]) => new THREE.Vector2(a, y))); put(new THREE.ExtrudeGeometry(s, { depth: 1.4, bevelEnabled: false }), f.len / 2, 0, -0.9, trim);
  if (near) put(new THREE.ShapeGeometry(new THREE.Shape(arch(0.7, L.eaves + 0.15).map(([a, y]) => new THREE.Vector2(a, y)))), f.len / 2, 0, 0.52, ochre);
  put(new THREE.BoxGeometry(f.len + 1, 0.5, 1), f.len / 2, L.eaves - 0.2, 0.1, trim);
  const [w0, c, w1] = L.axes, g = L.ground;
  pane(c, g, 2.1, 2.9, wood); pane(c, 9.4, 1.5, 2.9, dark); for (const t of [w0, w1]) { pane(t, g + 1.1, 1.2, 1.7, dark); pane(t, 9.6, 1.2, 2, dark); }
  if (!near) return;
  put(new THREE.BoxGeometry(f.len + 0.4, 0.4, 0.5), f.len / 2, L.cornice, 0.1, trim); put(attached(new THREE.BoxGeometry(f.len + 0.2, 1.2, 0.3), [0, 1, 2, 4]), f.len / 2, g - 0.2, 0.05, stone);
  for (const t of L.order) put(attached(new THREE.BoxGeometry(1.35, L.cornice - low, 0.3), [0, 1, 4]), t, (L.cornice + low) / 2, 0.02, trim);
  pane(c, g, 3, 3.6, stone, 0.06); pane(c, 6.3, 0.95, 1.3, dark); pane(c, 9.1, 2.3, 3.9, trim, 0.06); for (const t of [w0, w1]) for (const y of [g + 0.8, 9.2]) pane(t, y, 1.7, 2.9, trim, 0.06);
  put(new THREE.CircleGeometry(0.75, 10), c, L.eaves + 1.4, 0.6, gold); const crown = new THREE.CylinderGeometry(0.3, 1.9, 1.7, 5); crown.setIndex(Array.from(crown.index!.array).slice(0, -15)); crown.clearGroups(); /* spodek je ve zdivu */ put(crown, c, L.top + 0.6, -0.2, stone); for (const e of [0.6, f.len - 0.6]) put(new THREE.CylinderGeometry(0.4, 0.2, 1.7, 6), e, L.eaves + 1.7, -1.4, stone);
}

/** Vzdálený obraz: lodě, křídla, knihovna a obě zvonice; dvory zůstávají shora otevřené. */
function distant(k: TowerKit): void {
  /** ends: 1 čelo u bodu a, 2 čelo u bodu b; čela uvnitř sousedního křídla se nekreslí, křídlo proto musí sahat až pod jeho hřeben */
  const hall = (a: XZ, b: XZ, d: number, h: number, ridge: number, hip = 0.5, ends = 3): void => {
    const f = frame(a, b), P = (t: number, s: number, y: number): number[] => [a[0] + f.u * t + f.v * s, y, a[1] + f.v * t - f.u * s], e = d / 2, i = d * hip, L = f.len, low = -k.under, r0 = P(i, 0, ridge), r1 = P(L - i, 0, ridge);
    const walls = [[...P(0, e, low), ...P(0, e, h), ...P(L, e, h), ...P(L, e, low)], [...P(L, -e, low), ...P(L, -e, h), ...P(0, -e, h), ...P(0, -e, low)]], hips: number[] = [];
    if (ends & 1) { walls.push([...P(0, -e, low), ...P(0, -e, h), ...P(0, e, h), ...P(0, e, low)]); hips.push(...P(0, -e, h), ...r0, ...P(0, e, h)); }
    if (ends & 2) { walls.push([...P(L, e, low), ...P(L, e, h), ...P(L, -e, h), ...P(L, -e, low)]); hips.push(...P(L, e, h), ...r1, ...P(L, -e, h)); }
    quads(k, walls, white); quads(k, [[...P(0, e, h), ...r0, ...r1, ...P(L, e, h)], [...P(L, -e, h), ...r1, ...r0, ...P(0, -e, h)]], tile);
    if (hips.length) { const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(hips, 3)); g.computeVertexNormals(); k.add(g, tile); }
  };
  hall([-54.5, -29.3], [12, -29.3], 21, 14.5, 23.5, 0.2); hall([-70.2, 32.5], [-70.2, -22], 15, 20, 29); hall([30, 33.5], [76.5, 33.5], 12.4, 13.6, 19.5, 0.5, 2); hall([24.9, -52], [65.3, 29], 14, 9.5, 15.5, 0.1, 1);
  hall([-38.7, 31.2], [39, 33], 15, 13.6, 20.5, 0.1, 0); hall([-37.1, -25], [-40, 58], 12, 13.8, 19.4, 0.1, 2); hall([9.3, -9], [9.3, 27], 16, 11, 18.5, 0.1, 1);
  { const { a, b, top } = FORECOURT[1], low = -k.under; quads(k, [[a[0], low, a[1], a[0], top, a[1], b[0], top, b[1], b[0], low, b[1]]], ochre); }
  for (const [x, z] of TOWERS_AT) {
    const T = TOWER, p = rect4(x - T.half, x + T.half, z - T.half, z + T.half); skirt(k, p, 8, p, T.cornice, white); octa(k, x, z, 4.3, T.cornice, 2.1, 36.5, copper, 4); k.add(new THREE.ConeGeometry(2.4, T.tip - 36.5, 3, 1, true).translate(x, (T.tip + 36.5) / 2, z), copper);
  }
}

/** tmavší okraj hladiny ve střední kvalitě: šířka přechodu (m), násobek barvy u obruby a průměr celé plochy */
const SHADE = { width: 1.8, edge: 0.4, mean: 0.853 };
/** násobek barvy po vrcholech, `LandmarkBatches` ho zapíše do barev vrcholů */
const shadeOf = (m: THREE.Mesh, f: (vertex: number) => number): void => {
  m.geometry.setAttribute('shade', new THREE.Float32BufferAttribute(Array.from({ length: m.geometry.attributes.position.count }, (_, n) => f(n)), 1));
};

/** nádrž v rajském dvoře: kamenná obruba skloněná k hladině; z velké dálky stačí kresba země */
function pond(k: TowerKit): void {
  const { outer: o, rim, top, water } = POND, i = outset(o, -rim); if (k.lod > 1) return;
  skirt(k, o, -k.under, o, top, stone); skirt(k, o, top, i, water, stone);
  // zblízka hladina u obruby tmavne (stín zdi a hloubka u okraje); dál jedna plocha s průměrným odstínem
  const q = k.lod ? i : outset(i, -SHADE.width), middle = quads(k, [[3, 2, 1, 0].flatMap((n) => [q[n][0], water, q[n][1]])], still);
  shadeOf(middle, () => (k.lod ? SHADE.mean : 1));
  if (!k.lod) shadeOf(skirt(k, i, water, q, water, still), (n) => ([1, 2, 4].includes(n % 6) ? 1 : SHADE.edge));
}

export function strahovMonastery(k: TowerKit): void {
  k.wall(POND.outer.flat(), POND.top); pond(k);
  for (const [p, top] of footprints()) k.wall(p.flat(), top);
  if (k.lod > 1) { distant(k); return; }
  const near = !k.lod, low = -k.under - 0.5;
  mass(k, MASS.roof, tile); mass(k, MASS.wall, white, (x) => x > -62.95 && x < 1000); mass(k, MASS.wall, ochre, (x) => x <= -62.95);
  // křídlo s průjezdem
  { const [il, ol, or, ir] = passage(), P = PASSAGE, at = (p: XZ, y: number): number[] => [p[0], y, p[1]], wall = (a: XZ, b: XZ, y0: number, y1: number, y2 = y1): number[] => [...at(a, y0), ...at(a, y1), ...at(b, y2), ...at(b, y0)];
    // vršek zdi vede po stoupajícím okapu střechy
    const eaves = ([a, b]: [XZ, XZ], [ya, yb]: number[], p: XZ): number => ya + (yb - ya) * Math.hypot(p[0] - a[0], p[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]), yi = (p: XZ): number => eaves(P.inner, P.innerEaves, p), yo = (p: XZ): number => eaves(P.outer, P.outerEaves, p);
    quads(k, [wall(il, P.inner[0], low, yi(il), yi(P.inner[0])), wall(ir, il, P.top, yi(ir), yi(il)), wall(P.inner[1], ir, low, yi(P.inner[1]), yi(ir)), wall(or, P.outer[0], low, yo(or), yo(P.outer[0])), wall(ol, or, P.top, yo(ol), yo(or)), wall(P.outer[1], ol, low, yo(P.outer[1]), yo(ol))], white);
    // vnitřek průjezdu je ve stínu; v barvě zdi by jeho strop vypadal jako plocha visící na fasádě
    quads(k, [wall(ir, or, low, P.top), wall(ol, il, low, P.top)], '#8c8679'); quads(k, [[...at(il, P.top), ...at(ol, P.top), ...at(or, P.top), ...at(ir, P.top)]], '#6a655b'); }
  quads(k, BARE_WALLS.map(([a, b, , [ya, yb]]) => [a[0], low, a[1], a[0], ya, a[1], b[0], yb, b[1], b[0], low, b[1]]), white);
  for (const r of RUNS) windows(k, r); for (const r of CHURCH_WINDOWS) windows(k, r);
  // závěr a oblá kaple
  for (let i = 0; i < APSE.length - 1; i++) { const a = APSE[i], b = APSE[i + 1], f = frame(b, a); if (f.len < 2.05 || (k.lod && i % 2)) continue; const m = k.add(new THREE.PlaneGeometry(1.35, 11), dark); m.rotation.y = f.yaw; m.position.set((a[0] + b[0]) / 2 + f.v * glass(k), 9.4, (a[1] + b[1]) / 2 - f.u * glass(k)); }
  if (near) for (let i = 1; i < ROTUNDA.length - 1; i += 2) { const a = ROTUNDA[i], b = ROTUNDA[i + 1], f = frame(b, a), m = k.add(new THREE.PlaneGeometry(1.1, 1.4), dark); m.rotation.y = f.yaw; m.position.set((a[0] + b[0]) / 2 + f.v * glass(k), EAVES.rotunda - 2.2, (a[1] + b[1]) / 2 - f.u * glass(k)); }
  quads(k, ANNEX.walls.map(([a, b]) => [a[0], low, a[1], b[0], low, b[1], b[0], ANNEX.top, b[1], a[0], ANNEX.top, a[1]]), white); quads(k, [[17.8, ANNEX.top, -6.3, 18.75, ANNEX.top, -6.3, 18.75, ANNEX.top, -13.2, 17.8, ANNEX.top, -13.2], ANNEX.seam.flatMap(([x, z]) => [x, ANNEX.top, z])], tile);
  towers(k); west(k); library(k);
  // bosované zdi nádvoří s taškovou korunou
  for (const { a, b, d, top, door } of FORECOURT) {
    const f = frame(a, b), put = (g: THREE.BufferGeometry, t: number, o: number, c: string): void => { const m = k.add(g, c); m.rotation.y = f.yaw; m.position.set(a[0] + f.u * t + f.v * o, 0, a[1] + f.v * t - f.u * o); };
    put(attached(new THREE.BoxGeometry(f.len, top - low, d), [0, 1, 2, 4, 5]).translate(0, (top + low) / 2, 0), f.len / 2, -d / 2, ochre);
    put(new THREE.CylinderGeometry(0, (d / 2 + 0.2) * Math.SQRT2, 0.45, 4, 1, true).rotateY(Math.PI / 4).scale(f.len / (d + 0.4), 1, 1).translate(0, top + 0.2, 0), f.len / 2, -d / 2, tile);
    // jemné vodorovné pásy omítky podle fotografie, u dveří přerušené; svislé spáry zeď nemá
    if (near) for (let y = 2.4; y < top - 0.3; y += 0.62) for (const [p, q] of door && y < 5.4 ? [[0, door - 0.75], [door + 0.75, f.len]] : [[0, f.len]]) put(new THREE.PlaneGeometry(q - p, 0.05).translate(0, y, 0), (p + q) / 2, 0.03, joint);
    if (near && door) put(new THREE.PlaneGeometry(1.05, 2.3).translate(0, 4.05, 0), door, 0.05, wood);
  }
  { const F = FLECHE, n = near ? 8 : 4; octa(k, F.x, F.z, 0.95, F.base, 0.95, F.bulb[0][1], green, n); if (near) { profile(k, F.x, F.z, F.bulb, green); profile(k, F.x, F.z, F.cap, green); octa(k, F.x, F.z, ...[F.lantern[0], F.lantern[1], F.lantern[0], F.lantern[2]] as [number, number, number, number], dark); } else octa(k, F.x, F.z, 1.1, F.bulb[0][1], 0.1, F.cap[8][1], green, 4); tip(k, F.x, F.z, F.ball, F.tip, 0.25); }
  { const C = CHAPEL; profile(k, C.x, C.z, near ? C.dome : [C.dome[0], C.dome[1], C.dome[3], C.dome[4]], green, near ? 8 : 6); octa(k, C.x, C.z, C.lantern[0], C.lantern[1], C.lantern[0], C.lantern[2], near ? stone : green, near ? 8 : 4); profile(k, C.x, C.z, near ? C.cap : [C.cap[0], C.cap[4]], green, near ? 8 : 4); if (near) tip(k, C.x, C.z, C.ball, C.tip, 0.2); }
}

/** dvory a kouty sevřené zdmi (x0, z0, x1, z1 v rámci kláštera): rajský dvůr, druhý dvůr a dvě kapsy u křídel (#1620) */
const SEALED = [[-28.5, -5.5, 0.5, 22.5], [-62.5, -1.5, -45.5, 20.5], [-62.5, -16.5, -55.5, -10.5], [51.5, 12.5, 60.5, 28.5]];

// Samotné úsečky nezabrání návratu dovnitř křídla přes freeSpot. Místo nich
// zaregistrujeme tytéž uzavřené obrysy i s vnitřkem. Průjezd a oba dvory zůstanou volné.
export function addStrahovCollision(collision: Collision, site: TowerSite, kit: TowerKit, origin: number) {
  const [x, z] = site.c, c = Math.cos(site.a), s = Math.sin(site.a);
  for (const [x0, z0, x1, z1] of SEALED) {
    collision.addSealed([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([u, v]) => [x + u * c - v * s, z + u * s + v * c]));
  }
  collision.addTile(site.key, kit.walls.map(({ p, top }) => {
    const ring = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 2) {
      ring[i] = x + p[i] * c - p[i + 1] * s;
      ring[i + 1] = z + p[i] * s + p[i + 1] * c;
    }
    // addTile zapouští patu o 3 m, stejně jako běžné budovy.
    // Obruba nádrže je nižší než 2,2 m, pod kterými addTile dům bez stěn přeskočí; skutečnou výšku drží `top`.
    return { rec: { id: -1, p: ring, h: Math.max(top, 2.2) }, base: origin - kit.under + 3, top: origin + top };
  }));
}
