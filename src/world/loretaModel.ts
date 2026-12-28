// Loreta (Kryštof a Kilián Ignác Dientzenhoferové, západní průčelí 1721–1724, zvonkohra 1694) v nízké až vysoké úrovni: celý areál
// s ambitem, Svatou chýší a kostelem Narození Páně. Rozměry sdílí s Ultra v loretaPlan.ts.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { quads, skirt } from './nationalTheatre';
import { frame, outset, type XZ } from './nationalTheatrePlan';
import { AEDICULE, ANNEX, AXES, CASA, CHURCH, COURT, COURT_EAVES, FENCE, GABLE, OUTER, PAVILION, SAINTS, TOWER, TURRETS, TWINS, WEST, roofs } from './loretaPlan';
import { rect4 } from './klementinumPlan';

const field = '#efebdd', cream = '#f4f1e6', ochre = '#dcbe80', roof = '#8c4a38', copper = '#74a896', dark = '#3b4c46', glass = '#3a3a38', figure = '#5f594f', gold = '#d4ab46', stone = '#b3a084', rail = '#857b6c', plaster = '#e6dcc6';
const at3 = (p: XZ, y: number): number[] => [p[0], y, p[1]];

/** osmiboká plášťová stěna; `r` je vzdálenost ploch od osy */
const octa = (k: TowerKit, x: number, z: number, r0: number, y0: number, r1: number, y1: number, colour: string, n = 8): void => { const q = 1 / Math.cos(Math.PI / n); k.add(new THREE.CylinderGeometry(Math.max(0.001, r1 * q), r0 * q, y1 - y0, n, 1, true).rotateY(Math.PI / n).translate(x, (y0 + y1) / 2, z), colour); };
/** měděná báň s lucernou a zlacenou koulí */
function crown(k: TowerKit, x: number, z: number, dome: XZ[], lantern: [number, number, number] | null, cap: XZ[], ball: number, tip: number, r: number): void {
  const far = k.lod > 1, near = !k.lod, run = (list: XZ[], n: number): void => { for (let i = 1; i < list.length; i++) octa(k, x, z, list[i - 1][0], list[i - 1][1], list[i][0], list[i][1], copper, n); }, n = far ? 5 : 8;
  run(near ? dome : dome.filter((_, i) => far ? i === 0 || i === 3 || i === dome.length - 1 : i % 2 === 0 || i === dome.length - 1), n);
  if (lantern) octa(k, x, z, lantern[0], lantern[1], lantern[0], cap[0][1], dark, far ? 4 : 8);
  if (cap.length) run(near ? cap : cap.filter((_, i) => i === 0 || i === cap.length - 1 || (!far && i === 3)), far ? 4 : near ? 8 : 6);
  if (!far) k.add(new THREE.IcosahedronGeometry(r, 0).translate(x, ball, z), gold); k.add(new THREE.ConeGeometry(0.06, tip - ball + 0.2, 3, 1, true).translate(x, (tip + ball) / 2, z), gold);
}

/** západní průčelí */
function west(k: TowerKit): void {
  const W = WEST, near = !k.lod, far = k.lod > 1, low = -k.under, cx = W.axis, pane = near ? 0.115 : 0.25;
  const flat = (x: number, y0: number, y1: number, w: number, z: number, colour: string): void => { k.add(new THREE.PlaneGeometry(w, y1 - y0).translate(x, (y0 + y1) / 2, z), colour); };
  const saint = (x: number, y: number, z: number, h: number): void => { const c = (r0: number, r1: number, y0: number, y1: number, n: number): void => { k.add(new THREE.CylinderGeometry(r1, r0, y1 - y0, n, 1, true).translate(x, (y0 + y1) / 2, z), figure); }; if (!near) { c(0.42, 0.16, y, y + h, 3); return; } c(0.4, 0.27, y, y + h * 0.8, 5); c(0.2, 0.1, y + h * 0.78, y + h, 4); };
  // hmota: střední část a předsazené pavilony
  k.box(cx, W.mid - 1.5, 2 * PAVILION.inner, 3, low, W.eaves, field);
  for (const e of [-1, 1]) {
    const p = cx + e * (PAVILION.inner + PAVILION.outer) / 2, w = PAVILION.outer - PAVILION.inner; k.box(p, W.front - 1.5, w, 3, low, W.eaves, field);
    // edikula s oknem a křídly
    const A = AEDICULE, x = cx + e * A.x, z = W.front; k.box(x, z - 0.8, 2 * A.half, 1.6, W.eaves, A.cornice, cream); k.box(x, z - 0.7, 2 * A.half + 0.7, 2.1, A.cornice, A.top, ochre); saint(x, A.statue, z - 0.7, 1.9);
    if (!far) {
      flat(x, A.sill, A.window, 1.35, z + pane, glass); if (near) { flat(x, A.sill - 0.2, A.window + 0.3, 1.8, z + 0.075, ochre); for (const s of [-1, 1]) { flat(x + s * 1.75, W.attic, A.cornice, 0.75, z + 0.06, ochre); k.box(x + s * 1.75, z - 0.6, 0.95, 1.5, A.top, A.scroll, ochre); } }
      for (const s of [-1, 1]) { const a = [x + s * A.half, x + s * (A.half + A.wing * 0.42), x + s * (A.half + A.wing - 1.2)], y = W.attic, q = [[a[0], y, z - 0.3], [a[2], y, z - 0.3], [a[1], y + 1.1, z - 0.3], [a[0], y + 2.9, z - 0.3]].map((v) => [...v]); quads(k, [(s > 0 ? q : [...q].reverse()).flat(), (s > 0 ? [...q].reverse() : q).flatMap(([u, v, o]) => [u, v, o - 0.5])], stone); }
    }
  }
  // volutový štít před věží
  { const G = GABLE, z = W.mid + 0.2, half: XZ[] = far ? [[G.wing, W.eaves], [G.half, 12.6], [G.half, G.cornice], [0, G.top]] : [[G.wing, W.eaves], [G.wing, 11.6], [3.4, 11.9], [2.75, 12.9], [G.half + 0.1, G.cornice], [G.half * 0.62, G.arch - 0.1], [0, G.top]]; const line = [...half, ...half.slice(0, -1).reverse().map(([x, y]): XZ => [-x, y])]; k.add(new THREE.ShapeGeometry(new THREE.Shape(line.map(([x, y]) => new THREE.Vector2(x, y)))).translate(cx, 0, z), cream);
    quads(k, line.slice(1).map((q, i) => { const p = line[i]; return [cx + p[0], p[1], z, cx + p[0], p[1], z - 1.2, cx + q[0], q[1], z - 1.2, cx + q[0], q[1], z]; }), ochre);
    if (!far) { for (const e of [-1, 1]) { flat(cx + e * 1.95, W.attic, G.cap, 0.65, z + 0.08, ochre); if (near) { k.box(cx + e * 1.9, z - 0.2, 1.05, 0.9, G.cap + 0.1, G.cornice, ochre); k.add(new THREE.CircleGeometry(0.62, 9).translate(cx + e * (G.wing - 0.75), 11.6, z + 0.06), ochre); } } if (near) { const panel: XZ[] = [[-1.35, 11.1], [1.35, 11.1], [1.35, 13.4], [0.9, 14.3], [0, 14.6], [-0.9, 14.3], [-1.35, 13.4]], rim: XZ[] = [[-1.55, 10.9], [1.55, 10.9], [1.55, 13.46], [1.03, 14.46], [0, 14.82], [-1.03, 14.46], [-1.55, 13.46]]; // prstenec s otvorem: dvě vrstvy 2 cm nad sebou by z dálky problikávaly
      const points = (line: XZ[]): THREE.Vector2[] => line.map(([x, y]) => new THREE.Vector2(x, y)), frameShape = new THREE.Shape(points(rim)); frameShape.holes.push(new THREE.Path(points(panel))); k.add(new THREE.ShapeGeometry(frameShape).translate(cx, 0, z + 0.06), ochre); } } }
  // střední část je bílá se žlutými pilastry a poli oken, pavilony opačně
  if (!far) flat(cx, WEST.plinth, W.cornice, 2 * PAVILION.inner, W.mid + 0.02, cream);
  if (near) { flat(cx, low, W.plinth, 2 * PAVILION.inner, W.mid + 0.06, stone); for (const e of [-1, 1]) flat(cx + e * (PAVILION.inner + PAVILION.outer) / 2, low, W.plinth, PAVILION.outer - PAVILION.inner, W.front + 0.04, stone); }
  // hlavní římsa a atika
  for (const [x, w, z] of [[cx, 2 * PAVILION.inner, W.mid], ...[-1, 1].map((e) => [cx + e * (PAVILION.inner + PAVILION.outer) / 2, PAVILION.outer - PAVILION.inner, W.front])]) { k.box(x, z - 0.35, w + (x === cx ? 0 : 0.7), 1.8, W.cornice, W.eaves, ochre); if (x !== cx && !far) k.box(x, z - 0.35, w, 0.8, W.eaves, W.attic, cream); }
  if (far) return;
  // nárožní pole ambitu vedle pavilonů: výklenek se sousoším na soklu a nad ním půlkruhové okno
  for (const [x0, x1] of [[-27.8, cx - PAVILION.outer], [cx + PAVILION.outer, 28.1]]) {
    const x = (x0 + x1) / 2, z = W.side, half = (r: number, y: number, o: number, colour: string): void => { k.add(new THREE.CircleGeometry(r, near ? 12 : 6, 0, Math.PI).translate(x, y, z + o), colour); };
    k.box(x, z - 0.35, x1 - x0, 0.9, W.cornice, W.eaves, ochre);
    // rámy jako prstence bez překryvu: vrstvy 2 cm nad sebou z dálky problikávaly
    const niche = (r: number, y0: number): THREE.Vector2[] => [[-r, y0], [r, y0], ...Array.from({ length: (near ? 8 : 4) + 1 }, (_, i) => { const a = i * Math.PI / (near ? 8 : 4); return [r * Math.cos(a), 5.4 + r * Math.sin(a)]; })].map(([u, v]) => new THREE.Vector2(u, v));
    const arch = new THREE.Shape(niche(1.4, 2.6)); arch.holes.push(new THREE.Path(niche(1.15, 2.75))); k.add(new THREE.ShapeGeometry(arch).translate(x, 0, z + 0.05), ochre);
    k.add(new THREE.RingGeometry(1, 1.25, near ? 12 : 6, 1, 0, Math.PI).translate(x, 7.3, z + 0.05), ochre); half(1, 7.3, 0.05, glass);
    k.box(x, z + 0.4, 1.8, 0.8, low, 2.6, stone); saint(x, 2.6, z + 0.45, 2.5); if (near) { flat(x, low, W.plinth, x1 - x0, z + 0.04, stone); for (const s of [-1, 1]) saint(x + s * 0.65, 2.6, z + 0.5, 1.6); }
  }
  for (const e of [-1, 1]) {
    for (const s of SAINTS) { const p = s > PAVILION.inner, z = p ? W.front - 0.35 : W.mid - 0.1, y = p ? W.attic : W.attic + 0.1; if (!p) k.box(cx + e * s, z, 0.9, 0.7, W.eaves, y, cream); saint(cx + e * s, y, z, 1.95); }
    for (const [list, z] of [[AXES.pavilion, W.front], [AXES.mid, W.mid]] as const) for (const s of list) { const x = cx + e * s; if (near) { flat(x, 2.85, 5.35, 1.3, z + 0.075, ochre); flat(x, 7.55, 8.8, 1.3, z + 0.075, ochre); flat(x, 5.45, 5.75, 1.5, z + 0.1, ochre); if (z === W.mid) { flat(x, W.plinth, 9.3, 1.75, z + 0.035, field); flat(x, 6.3, 7.3, 1.15, z + 0.075, cream); } } flat(x, 3, 5.2, 1.0, z + pane, glass); flat(x, 7.8, 8.6, 1.0, z + pane, glass); }
    for (const [list, z] of [[AXES.pavilionPilasters, W.front], [AXES.midPilasters, W.mid]] as const) for (const s of list) { const x = cx + e * s, c = z === W.mid ? field : cream; if (near) { k.box(x, z, 0.95, 0.36, W.plinth, W.cornice, c); k.box(x, z, 1.15, 0.6, 8.8, 9.1, ochre); } else flat(x, low, W.cornice, 0.95, z + 0.06, c); }
    // boční vchody a okna nad nimi
    { const x = cx + e * AXES.door, z = W.mid; flat(x, 0.35, 3.5, 1.35, z + pane + 0.01, '#6b2f2c'); flat(x, 3.75, 5.2, 1.35, z + pane, glass); flat(x, 7.8, 8.6, 1.0, z + pane, glass); if (near) { flat(x, 0.2, 5.4, 1.75, z + 0.075, stone); saint(cx + e * 5.4, 3.3, z + 0.75, 2.1); k.box(cx + e * 5.4, z + 0.75, 0.9, 0.9, low, 3.3, stone); } }
    // sloupy portálu
    if (near) for (const s of [1.35, 1.95]) k.box(cx + e * s, W.mid + 0.55 + (1.95 - s) * 0.3, 0.55, 0.9, low, 5.6, stone); else k.box(cx + e * 1.65, W.mid + 0.55, 1.1, 0.9, low, 5.6, stone);
    if (near) saint(cx + e * 1.95, 6.6, W.mid + 0.9, 2.1);
  }
  k.box(cx, W.mid + 0.75, 5.2, 1.7, 5.6, 6.1, stone); flat(cx, 0.2, 4.4, 1.9, W.mid + 0.12, '#6b2f2c'); flat(cx, 6.6, 8.8, 1.15, W.mid + 0.08, '#4e2f3a'); if (near) { k.box(cx, W.mid + 1.45, 2.9, 0.08, 6.15, 7.05, '#2d2c2b'); flat(cx, 6.4, 9.1, 1.7, W.mid + 0.05, ochre); }
}

export function loreta(k: TowerKit): void {
  const near = !k.lod, far = k.lod > 1, low = -k.under - 0.5, S = CASA, T = TOWER;
  // kolize: křídla ambitu, kostel, Svatá chýše, přístavby a balustráda s průchodem ke vchodu
  for (const [a, b, h] of [[[-27.8, -8.2], [28.1, WEST.front], WEST.eaves], [[-26.3, -42.6], [-20.7, -8], 9.7], [[22, -42.6], [27.1, -7.6], 9.7], [[-20.8, -42.6], [-6, -31.4], 9.7], [[7.5, -42.6], [22.1, -31], 9.7], ...ANNEX, [[S.x0, S.z0], [S.x1, S.z1], S.eaves]] as [XZ, XZ, number][]) k.wall(rect4(a[0], b[0], a[1], b[1]).flat(), h);
  k.wall(CHURCH.plan.flat(), CHURCH.eaves);
  for (const [a, b] of FENCE.runs) k.wall(rect4(a, b, FENCE.z - 0.25, FENCE.z + 0.25).flat(), k.ground((a + b) / 2, FENCE.z) + 1);
  // sloupky brány v balustrádě, sokly soch a sloupy portálu vystupují před hmotu průčelí
  for (const e of [-1, 1]) {
    const gate = WEST.axis + e * FENCE.gate;
    k.wall(rect4(gate - 0.35, gate + 0.35, FENCE.z - 0.35, FENCE.z + 0.35).flat(), k.ground(gate, FENCE.z) + 1);
    for (const [from, to, front, h] of [[1.08, 2.22, 3.7, 5.6], [4.95, 5.85, 3.7, 3.3]]) k.wall(rect4(WEST.axis + e * from, WEST.axis + e * to, WEST.front, front).flat(), h);
  }
  // stěny ambitu
  quads(k, OUTER.map(([a, b, h, e]) => [...at3(a, low), ...at3(a, h), ...at3(b, e ?? h), ...at3(b, low)]), cream); quads(k, COURT.map(([a, b]) => [...at3(a, low), ...at3(a, COURT_EAVES), ...at3(b, COURT_EAVES), ...at3(b, low)]), plaster);
  for (const [a, b, h] of ANNEX) k.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[0] - a[0], b[1] - a[1], low, h, plaster);
  { const list = roofs().map((r) => r.p), g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((p) => [p[0], p[1], p[2], ...(p.length > 3 ? [p[0], p[2], p[3]] : [])].flat()), 3)); g.computeVertexNormals(); k.add(g, roof); }
  // arkády v přízemí a okna patra do nádvoří
  if (!far) for (const [a, b] of COURT) { const f = frame(a, b), n = Math.max(3, Math.round(f.len / 3.5)); if (!near) { continue; } for (let i = 0; i < n; i++) for (const [y, w, h] of [[0.6, 2.3, 3.5], [5.7, 2.2, 2.4]]) { const t = (i + 0.5) / n * f.len, m = k.add(new THREE.PlaneGeometry(w, h), glass); m.rotation.y = f.yaw; m.position.set(a[0] + f.u * t + 0.06 * f.v, y + h / 2, a[1] + f.v * t - 0.06 * f.u); } }
  // kostel a jeho věže
  quads(k, CHURCH.plan.map((a, i, list) => { const j = (i + 1) % list.length, b = list[j]; return [...at3(a, low), ...at3(a, CHURCH.drop[i]), ...at3(b, CHURCH.drop[j]), ...at3(b, low)]; }), plaster); if (near) for (const e of [-1, 1]) for (const z of [-46.5, -50]) { const m = k.add(new THREE.PlaneGeometry(1.5, 4), glass); m.rotation.y = e * Math.PI / 2; m.position.set(e > 0 ? 7.55 : -6.2, 7.5, z); }
  for (const [x, z] of TWINS.at) { const h = TWINS.half, p = rect4(x - h, x + h, z - h, z + h); skirt(k, p, 7, p, TWINS.eaves, cream); if (!far) { const q = outset(p, 0.4); skirt(k, p, TWINS.eaves - 0.6, q, TWINS.eaves + 0.05, ochre); for (let i = 0; i < 4; i++) { const f = frame(p[i], p[(i + 1) % 4]), m = k.add(new THREE.PlaneGeometry(1.2, 2.3), glass); m.rotation.y = f.yaw; m.position.set(x + (h + 0.05) * f.v, 16.2, z - (h + 0.05) * f.u); } } crown(k, x, z, TWINS.dome, TWINS.lantern, TWINS.cap, TWINS.ball, TWINS.tip, 0.25); }
  // Svatá chýše: římsa a polosloupy
  { const p = rect4(S.x0, S.x1, S.z0, S.z1); skirt(k, p, low, p, S.eaves, stone); if (far) skirt(k, p, S.eaves, p, S.top, stone); else { const q = outset(p, 0.5); skirt(k, p, S.eaves - 0.7, q, S.top, '#c2b294'); } if (near) for (let i = 0; i < 4; i++) { const a = p[i], f = frame(a, p[(i + 1) % 4]); for (const t of i % 2 ? S.long : S.short) k.add(new THREE.CylinderGeometry(0.28, 0.32, S.order - S.plinth, 5, 1, true).translate(a[0] + f.u * t + 0.1 * f.v, (S.order + S.plinth) / 2, a[1] + f.v * t - 0.1 * f.u), '#c9b999'); } }
  // nárožní lucerny
  if (!far) for (const [x, z] of TURRETS.at) { octa(k, x, z, TURRETS.r, TURRETS.foot, TURRETS.r, TURRETS.eaves, cream, near ? 8 : 6); crown(k, x, z, TURRETS.dome, null, [], TURRETS.ball, TURRETS.tip, 0.2); }
  // hlavní věž
  { const p = rect4(T.x - T.half, T.x + T.half, T.z - T.half, T.z + T.half); skirt(k, p, WEST.eaves, p, T.ledge, cream); k.box(T.x, T.z, 2 * T.half + (far ? 0 : 0.4), 2 * T.half + (far ? 0 : 0.4), T.ledge - (far ? 0 : 0.3), T.ledge + 0.05, ochre); octa(k, T.x, T.z, T.r, T.ledge, T.r, T.eaves, cream);
    octa(k, T.x, T.z, T.r, T.eaves - 0.6, T.r + 0.55, T.eaves + 0.05, ochre); if (!far) octa(k, T.x, T.z, T.r + 0.18, T.ring - 0.15, T.r + 0.05, T.ring + 0.2, ochre);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, put = (g: THREE.BufferGeometry, y: number, r: number, colour: string): void => { const m = k.add(g, colour); m.rotation.y = a; m.position.set(T.x + r * Math.sin(a), y, T.z + r * Math.cos(a)); }; put(new THREE.PlaneGeometry(1.05, T.spring + 0.5 - T.sill), (T.sill + T.spring + 0.5) / 2, T.r + 0.05, glass); if (far) continue; if (i % 2 === 0) { put(new THREE.CircleGeometry(T.clockR, near ? 14 : 7), T.clock, T.r + 0.06, '#262a2e'); put(new THREE.RingGeometry(T.clockR - 0.04, T.clockR + 0.16, near ? 14 : 7), T.clock, T.r + 0.11, gold); put(new THREE.PlaneGeometry(0.1, 1.0).translate(0, 0.38, 0), T.clock, T.r + 0.14, gold); put(new THREE.PlaneGeometry(0.14, 0.7).translate(0, 0.25, 0).rotateZ(-Math.PI * 0.6), T.clock, T.r + 0.14, gold); if (near) { for (let h = 0; h < 12; h++) put(new THREE.PlaneGeometry(0.11, 0.27).translate(0, T.clockR - 0.24, 0).rotateZ(-h * Math.PI / 6), T.clock, T.r + 0.11, gold); put(new THREE.CircleGeometry(0.5, 8), 17.2, T.half + 0.05, glass); } } else if (near) k.add(new THREE.ConeGeometry(0.42, 2.7, 4, 1, true).rotateY(Math.PI / 4).translate(T.x + Math.sign(Math.sin(a)) * (T.half - 0.4), T.ledge + 1.4, T.z + Math.sign(Math.cos(a)) * (T.half - 0.4)), ochre); }
    crown(k, T.x, T.z, T.dome, T.lantern, T.cap, T.ball, T.star, 0.36); if (near) { octa(k, T.x, T.z, 1.05, 28.35, 1.45, 28.65, dark); octa(k, T.x, T.z, 1.0, 30.25, 1.5, 30.55, dark); k.add(new THREE.CircleGeometry(0.72, 8).translate(T.x, 30.7, T.z + 1.62), gold); } }
  west(k);
  // balustráda s andílky
  for (const [a, b] of FENCE.runs) { const y0 = k.ground(a, FENCE.z), y1 = k.ground(b, FENCE.z), z = FENCE.z; for (const [o, e] of far ? [[0.2, 1]] : [[0.2, 1], [-0.2, -1]]) { const q = [[a, y0 - 1], [b, y1 - 1], [b, y1 + 0.95], [a, y0 + 0.95]]; quads(k, [(e > 0 ? q : [...q].reverse()).flatMap(([x, y]) => [x, y, z + o])], rail); } if (near) quads(k, [[a, y0 + 0.95, z + 0.2, b, y1 + 0.95, z + 0.2, b, y1 + 0.95, z - 0.2, a, y0 + 0.95, z - 0.2]], rail); }
  if (near) for (const e of [-1, 1]) for (const s of [...FENCE.posts, FENCE.gate]) { const x = WEST.axis + e * s, y = k.ground(x, FENCE.z); k.box(x, FENCE.z, 0.7, 0.7, y - 1, y + 1.15, rail); k.add(new THREE.CylinderGeometry(0.16, 0.36, 1.05, 5, 1, true).translate(x, y + 1.67, FENCE.z), figure); }
}
