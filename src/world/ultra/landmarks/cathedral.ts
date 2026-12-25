// Katedrála sv. Víta v Ultra bez věží (#1411, docs/ultra-hrad.md, krok 5): opěrný systém s oblouky a fiálami, okna
// s kružbou, balustrády, věnec kaplí, Zlatá brána a vzor střechy. Zdi a střechy stojí těsně před hmotou
// z cathedralPlan.ts (drží kolize, sníh i noční zóny), opěráky nahrazují běžný model (cathedralButtress.ts).
//
// Rámec úseku jako castle.ts: x = u − 22, z = v + 11, y = výška nad hladinou. Podle fotografií; okna jsou jen obecné
// tmavé sklo s kružbou. Zlatou bránu a točité schodiště staví goldenGate.ts.
import * as THREE from 'three';
import { CASTLE_ULTRA } from '../../castle/castlePlan';
import { PIERS, type Pier } from '../../castle/cathedralPiers';
import { V, band, box2, face, proud, raise, runs, tr, type Run } from './castle';
import { COPPER, GLASS as LEADED, GOLD, gargoyle, tracery, window as gothicWindow } from './gothic';
import { GATE_ARCHES, mosaic, openStair } from './goldenGate';
import { KIND, STAINED_ROUGH, LAYER, at, ellipse, foil, gothicArch, gothicTop, jambs, shift, type Mason, type P2, type Profile, type Stone } from './mason';

const [CU, CV] = CASTLE_ULTRA.hradKatedrala.c;
const L = (...p: P2[]): P2[] => p.map(([u, v]) => [u - CU, v - CV]);
/** okap a hřeben hlavní lodi, horní hrana kaplí, spodek zdí */
const EAVE = 110.6, RIDGE = 123.3, TERRACE = 88.7, LOW = 56, D = 0.32;
/** barvy podle fotografií: parléřovský pískovec na východě je zlatohnědý, dostavba na západě světlejší a šedší; výš kámen černá */
const CHAPEL: Stone = { color: '#ad9676', kind: KIND.ashlar, soot: 0.3 }, WALL: Stone = { color: '#9c886d', kind: KIND.ashlar, soot: 0.46 };
const NEW_CHAPEL: Stone = { color: '#ada28a', kind: KIND.ashlar, soot: 0.25 }, NEW_WALL: Stone = { color: '#9a917d', kind: KIND.ashlar, soot: 0.36 };
/** rozhraní staré a nové části (osa Velké jižní věže a transeptu) v rámci úseku */
const SEAM = 0;
const PIER: Stone = { color: '#8e7a63', kind: KIND.ashlar, soot: 0.5 }, DARK: Stone = { color: '#574f45', soot: 0.62 }, LACE: Stone = { color: '#948266', soot: 0.42 };
const ROOF: Stone = { color: '#5b6264', layer: LAYER.slate, kind: KIND.lozenge, rough: 0.6 }, DOOR: Stone = { color: '#4a3a2c', layer: LAYER.wood, rough: 0.8 };
const GLASS: Stone = { ...LEADED, color: '#26272a', rough: STAINED_ROUGH };
const TRACERY: Profile = [[0, 0], [0, 0.1], [0.07, 0.1], [0.1, 0]], STRING: Profile = [[0, -0.2], [0.14, -0.1], [0.2, 0.04], [0, 0.3]], HOOD: Profile = [[0, 0], [0, 0.07], [0.09, 0.13], [0.18, 0.07], [0.24, 0]];
/** římsa s okapem a krycí deskou dovnitř */
const cornice = (inward: number): Profile => [[0, -0.75], [0.12, -0.6], [0.16, -0.42], [0.42, -0.2], [0.5, -0.05], [0.46, 0.06], [-inward, 0.12]];
/** odsazený hřbet zdi: šikmá plocha od z0 u y0 k z1 u y1 */
const slopeCap = (m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, z0: number, y1: number, z1: number, s: Stone) => {
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f);
  m.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z1), P(x0, y1, z1), s);
};

// ---- opěráky -------------------------------------------------------------------------------------------------------
/** pilíř: odstupňované hranoly, šikmé hřbety, zapuštěná pole a štítky na čelech */
function pier(m: Mason, f: THREE.Matrix4, r: number, width: number, steps: readonly (readonly [y0: number, y1: number, depth: number])[], s: Stone): void {
  steps.forEach(([y0, y1, d], i) => {
    const g = tr(f, 0, 0, r), next = steps[i + 1]?.[2], w = width + (y1 < TERRACE ? 0.4 : 0);
    raise(m, g, -w / 2, w / 2, y0, y1, -d / 2, d / 2, s);
    raise(m, g.clone().multiply(at(0, 0, 0, Math.PI)), -w / 2, w / 2, y0, y1, -d / 2, d / 2, s);
    for (const e of [0, Math.PI]) {
      const b = g.clone().multiply(at(0, 0, 0, e));
      if (next !== undefined && d - next > 0.05) slopeCap(m, b, -w / 2 - 0.05, w / 2 + 0.05, y1 - 0.02, d / 2 + 0.08, y1 + (d - next) * 0.75, next / 2 - 0.02, DARK);
      // slepá kružba na čelech a bocích nad kaplemi
      if (y0 >= TERRACE - 1 && y1 - y0 > 3) m.fine(() => {
        const panel = (h: THREE.Matrix4, pw: number) => {
          const a = gothicArch(pw, y1 - y0 - 1.6 - gothicTop(pw, 0.95), 0.95, 4);
          m.trim(tr(h, 0, y0 + 0.6), a, [[0, 0], [0, 0.09], [0.08, 0.09], [0.12, 0]], LACE, true);
          m.trim(tr(h, 0, y0 + 0.6), foil(0, y1 - y0 - 1.75 - pw * 0.6, pw * 0.3, 3, 3), [[0, 0], [0, 0.07], [0.05, 0.07], [0.07, 0]], LACE, true);
        };
        panel(tr(b, 0, 0, d / 2), w * 0.56);
        const side = g.clone().multiply(at(0, 0, 0, e + Math.PI / 2)), n = Math.max(1, Math.round(d / 1.2));
        for (let j = 0; j < n; j++) panel(tr(side, (j - (n - 1) / 2) * d / n, 0, w / 2), d / n * 0.62);
      });
    }
  });
}
/** oblouk v rovině opěráku: rovná krycí deska, pod ní čtvrtelipsa, ve cviklu trojlist */
function flyer(m: Mason, g: THREE.Matrix4, x0: number, y0: number, x1: number, y1: number, crown: number, foot: number, w: number): void {
  const top = (x: number) => y0 + (y1 - y0) * (x - x0) / (x1 - x0), yc = y0 - crown, rise = yc - (y1 - foot), n = 9;
  const low: P2[] = Array.from({ length: n + 1 }, (_, i) => { const s = Math.sin(i / n * Math.PI / 2); return [x0 + (x1 - x0) * s, yc - rise * (1 - Math.sqrt(1 - s * s))] as P2; });
  const o: P2[] = [...low, [x1, y1], [x0, y0]], r = (x1 - x0) * 0.085, holes = [foil(x1 - r * 1.9, top(x1) - foot * 0.36, r, 3, 4)];
  m.plate(g, o, holes, -w, w, PIER, true);
  m.reveal(g, o, -w, w, PIER);
  m.trim(g, [[x1, y1], [x0, y0]], [[-0.04, -w - 0.08], [0.1, -w - 0.1], [0.26, 0], [0.1, w + 0.1], [-0.04, w + 0.08]].reverse() as Profile, DARK);
  m.fine(() => {
    // nosy pod obloukem a kraby na hřbetu
    for (let i = 1; i < n - 1; i++) { const [x, y] = low[i]; m.crocket(g.clone().multiply(at(x, y + 0.04, 0)).multiply(new THREE.Matrix4().makeRotationX(Math.PI)), 0.24, DARK); }
    const slope = Math.atan2(y1 - y0, x1 - x0), k = Math.round((x1 - x0) / 1.05);
    for (let i = 0; i < k; i++) { const x = x0 + (x1 - x0) * (i + 0.6) / k; m.crocket(tr(g, x, top(x) + 0.2).multiply(new THREE.Matrix4().makeRotationZ(slope)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)), 0.36, DARK); }
  });
}
function buttress(m: Mason, { wall, inner, outer, choir }: Pier): void {
  const dx = outer[0] - wall[0], dz = outer[1] - wall[1], ro = Math.hypot(dx, dz), ri = Math.hypot(inner[0] - wall[0], inner[1] - wall[1]), yaw = Math.atan2(dx, dz);
  const f = at(wall[0] - CU, 0, wall[1] - CV, yaw), g = f.clone().multiply(at(0, 0, 0, -Math.PI / 2)), t = choir ? 2 : 0;
  const spike = (r: number, s: number, y: number, w: number, h: number, shaft: number, n: number) => { const p = V(s, 0, r).applyMatrix4(f); m.pinnacle(p.x, p.z, y, w, h, DARK, shaft, yaw, n); };
  // vnitřní pilíř nad boční lodí
  pier(m, f, ri, 1.35, [[TERRACE - 1, 97 + t, 1.9], [97 + t, 101.4 + t, 1.55]], PIER);
  spike(ri, 0, 101 + t, 0.95, 8.2, 0.36, 7);
  for (const e of [-1, 1]) spike(ri + e * 0.78, 0, 97.4 + t, 0.42, 4.4, 0.45, 3);
  // vnější pilíř: nad kaplí skupina fiál, dole odstupňovaný do země
  const lean = 0.25;
  pier(m, f, ro + lean, 1.62, [[LOW, 78.4, 3.5], [78.4, 86.4, 2.9], [86.4, 93 + t, 2.5], [93 + t, 96.4 + t, 1.7]], PIER);
  spike(ro + lean, 0, 96 + t, 0.98, 7.6, 0.36, 7);
  spike(ro + lean + 1.0, 0, 92.6 + t, 0.58, 5.4, 0.44, 4); spike(ro + lean - 0.98, 0, 92.6 + t, 0.5, 5, 0.44, 4);
  m.fine(() => { gargoyle(m, tr(f, 0, 92.4 + t, ro + lean + 1.2), 1.5, DARK); });
  // baldachýn s konzolou na čele spodního pilíře
  m.fine(() => {
    const h = tr(f, 0, 0, ro + lean + 1.45), a = gothicArch(0.85, 2.3, 0.95, 4);
    m.trim(tr(h, 0, 79.6), a, HOOD, LACE, true); m.panel(tr(h, 0, 79.4), a, 0.02, { ...DARK, color: '#3c352d' });
    m.trim(tr(h, 0, 79.4), [[0.62, 2.3], [0, 4.5], [-0.62, 2.3]], [[0, 0], [0, 0.18], [0.1, 0.2], [0.14, 0]], LACE);
    const p = V(0, 0, 0.12).applyMatrix4(h); m.finial(p.x, 83.7, p.z, 0.34, LACE);
  });
  // dvojice oblouků ke zdi a oblouk mezi pilíři
  flyer(m, g, -0.1, 106.6, ri - 0.7, 101.9 + t * 0.6, 1.9, 3.4, 0.3);
  flyer(m, g, -0.1, 99.4, ri - 0.8, 95 + t * 0.6, 1.7, 3.1, 0.3);
  flyer(m, g, ri + 0.6, 97.6 + t, ro - 0.7, 94.4 + t, 1.2, 2.5, 0.28);
}

// ---- zdi hlavní lodi -----------------------------------------------------------------------------------------------
/** zeď s okny přes celé pole mezi pilíři; `cuts` = meze polí po délce úseku */
function clerestory(m: Mason, r: Run, cuts: number[], lights: (w: number) => number): void {
  const f = tr(r.f, 0, 0, D), y0 = TERRACE - 2, wall = V(r.len / 2, 0, 0).applyMatrix4(r.f).x < SEAM - 5.9 ? NEW_WALL : WALL;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = i ? cuts[i] : r.x0, b = i + 2 < cuts.length ? cuts[i + 1] : r.x1, cx = (cuts[i] + cuts[i + 1]) / 2, bay = cuts[i + 1] - cuts[i], w = Math.min(4.9, bay - (bay > 5 ? 1.9 : 1.1));
    if (w < 1) { face(m, f, a, b, y0, EAVE, 0, wall); continue; }
    // triforium pod oknem a okno do výšky 108 m
    const hole = gothicWindow(m, f, cx, 94.6, w, 108.2 - 94.6 - gothicTop(w, 0.95), LACE, { depth: 0.26, splay: 0.14, lights: lights(w), glass: GLASS, trim: HOOD });
    m.wall(f, box2(a, b, y0, EAVE), [hole], wall);
    m.fine(() => {
      const n = Math.round(w / 0.9);
      for (let k = 0; k < n; k++) m.trim(tr(f, cx - w / 2 + (k + 0.5) * w / n, 90.6), gothicArch(w / n * 0.7, 2.1, 0.95, 4), [[0, 0], [0, 0.1], [0.06, 0.1], [0.09, 0]], LACE, true);
      m.trim(tr(f, 0, 94), [[cx - w / 2 - 0.3, 0], [cx + w / 2 + 0.3, 0]], [[-0.2, 0], [0, 0.18], [0.1, 0]], DARK);
      // vlys pod korunní římsou
      for (let k = 0, q = Math.round(bay / 0.8); k < q; k++) m.trim(tr(f, cuts[i] + (k + 0.5) * bay / q, 109.35), foil(0, 0, 0.27, 4, 3), [[0, 0], [0, 0.08], [0.05, 0.08], [0.07, 0]], LACE, true);
    });
  }
}
function crown(m: Mason, path: P2[]): void {
  band(m, path, proud(cornice(0.6), D), EAVE, DARK);
  m.balustrade(outline(path, D + 0.3), EAVE + 0.1, 1.35, LACE, { closed: false, t: 0.16, cell: 1.0 });
}
/** čára posunutá ven o d; pořadí pro `Mason` (vnějšek vpravo ve směru chůze v mapě) */
function outline(path: P2[], d: number): P2[] {
  const r = runs(path, d), p = r.map((q) => V(q.x0, 0, d).applyMatrix4(q.f)), last = r[r.length - 1], e = V(last.x1, 0, d).applyMatrix4(last.f);
  return [...p, e].map((v): P2 => [v.x, v.z]).reverse();
}
const cutsAlong = (r: Run, at0: Pier['wall'][]): number[] => {
  const inv = r.f.clone().invert(), x = at0.map(([u, v]) => V(u - CU, 0, v - CV).applyMatrix4(inv)).filter((p) => Math.abs(p.z) < 1.2 && p.x > 1.2 && p.x < r.len - 1.2).map((p) => p.x).sort((a, b) => a - b);
  return [0, ...x, r.len];
};

function nave(m: Mason): void {
  const lights = (w: number) => (w > 4 ? 4 : w > 2.6 ? 3 : 2), feet = PIERS.map((p) => p.wall);
  const paths: P2[][] = [L([16, -19.4], [-28.8, -19.35]), L([-28.8, -7.55], [-5.6, -7.6]), L([27.3, -7.9], [66.3, -8.1], [69.2, -9.05], [71.55, -11.7], [71.75, -14.9], [69.55, -17.7], [66.2, -19.05], [27.3, -19.3])];
  for (const p of paths) {
    runs(p, D).forEach((r) => clerestory(m, r, cutsAlong(r, feet), lights));
    crown(m, p);
  }
  // fiály na římse nad oblouky
  for (const { wall: [u, v], outer } of PIERS) {
    const d = Math.hypot(outer[0] - u, outer[1] - v), x = u + (outer[0] - u) / d * 0.55, z = v + (outer[1] - v) / d * 0.55, yaw = Math.atan2(outer[0] - u, outer[1] - v);
    m.pinnacle(x - CU, z - CV, 107.7, 1.42, 9.9, DARK, 0.43, yaw, 6);
    // přípora mezi okny
    const f = at(u - CU, 0, v - CV, yaw); raise(m, f, -0.5, 0.5, TERRACE - 1, 108.2, 0, 0.72, PIER);
  }
}

// ---- transept a Zlatá brána ----------------------------------------------------------------------------------------
function transept(m: Mason): void {
  const W = 15.95, E = 27.35, N = -35.4, S = 12.5;
  for (const [p, south] of [[L([W, S], [E, S]), true], [L([E, N], [W, N]), false]] as const) {
    const [r] = runs(p, D), f = tr(r.f, 0, 0, D), cx = r.len / 2, w = south ? 8.4 : 7.2, y0 = south ? 87.9 : 80, hs = (south ? 105.3 : 104.2) - y0 - gothicTop(w, 0.95);
    const hole = gothicWindow(m, f, cx, y0, w, hs, LACE, { depth: 0.28, splay: south ? 0.42 : 0.16, ...(south ? {} : { lights: 6 }), glass: GLASS, trim: HOOD });
    m.wall(f, box2(-D, r.len + D, south ? 80 : LOW, EAVE), [hole], WALL);
    if (south) {
      // velké okno: tři dvojice prutů a nad nimi hvězdice čtyřlistů a trojlistů
      const g = tr(f, cx, y0, -0.2);
      for (const i of [-1, 0, 1]) tracery(m, tr(g, i * 2.78, 0), 2.64, hs - 1.2, 2, 0.95, LACE);
      m.fine(() => {
        for (const [x, y, q, k] of [[0, 2.65, 1.25, 6], [2.15, 1.95, 0.95, 4], [0, 4.95, 0.8, 4], [1.3, 4.15, 0.55, 3], [3.15, 0.85, 0.5, 3]] as const) for (const e of x ? [-1, 1] : [1]) m.trim(g, foil(e * x, hs + y, q, k, 4), [[0, 0], [0, 0.13], [0.09, 0.13], [0.12, 0]], LACE, true);
      });
    }
    // místo štítu valba za prolamovanou korunou se zavěšenými oblouky (IPR: hřeben začíná 3,1 až 4,1 m za okapem)
    crown(m, p);
    m.fine(() => {
      for (let i = 0; i < 12; i++) m.trim(tr(f, (i + 0.5) * r.len / 12, 107.4), gothicArch(0.62, 1.7, 0.95, 4), TRACERY, LACE, true);
      const g = tr(f, cx, EAVE + 0.1, 0.3), half = r.len / 2;
      for (const e of [-1, 1]) {
        const curve = (a: number, b: number, ya: number, yb: number, sag: number): P2[] => Array.from({ length: 11 }, (_, i) => { const t = i / 10; return [e * (a + (b - a) * t), ya + (yb - ya) * t - sag * 4 * t * (1 - t)] as P2; });
        for (const c of [curve(0.2, half, 4.2, 3.4, 2.1), curve(0.2, half * 0.55, 2.4, 2.9, 1.1), curve(half * 0.45, half, 2.9, 2.4, 1.1)]) m.trim(g, e > 0 ? c : [...c].reverse(), [[-0.09, -0.08], [-0.09, 0.08], [0.09, 0.08], [0.09, -0.08]], LACE);
        for (const [x, y, q] of [[1.5, 1.9, 0.32], [3.0, 1.8, 0.36], [4.5, 1.9, 0.32]]) m.trim(g, foil(e * x, y, q, 4, 3), TRACERY, LACE, true);
      }
    });
    const top = V(cx, 0, 0.3).applyMatrix4(f); m.pinnacle(top.x, top.z, EAVE, 0.62, 6.6, DARK, 0.36, 0, 6);
    for (const x of [0, r.len]) { const q = V(x, 0, 0.1).applyMatrix4(r.f); m.pinnacle(q.x, q.z, 106.5, 1.65, 14, DARK, 0.42, 0, 8); raise(m, r.f, x - 0.8, x + 0.8, south ? TERRACE - 2 : LOW, 107, 0, 1.0, PIER); }
  }
  // boční zdi nad bočními loděmi; jihozápadní kryje Velká jižní věž
  for (const p of [L([E, S], [E, -7.9]), L([E, -19.3], [E, N]), L([W, N], [W, -19.4])]) {
    const [r] = runs(p, D); clerestory(m, { ...r, x0: 0, x1: r.len }, [0, r.len / 2, r.len], () => 3); crown(m, p);
  }
  gate(m);
}
/** Zlatá brána: předsíň se třemi oblouky, mozaika, balustráda a vedle ní prolamované točité schodiště */
function gate(m: Mason): void {
  const p = L([15.95, 13], [15.95, 18.15], [27.4, 18.25], [27.4, 12.9]), list = runs(p, D), r = list[1], f = tr(r.f, 0, 0, D), top = 87.6, holes: P2[][] = [];
  for (const { x, w, y } of GATE_ARCHES(r.len)) {
    const a = shift(gothicArch(w, y - 70, 0.95, 8), x, 70); holes.push(a);
    m.reveal(f, a, 0, -0.27, LACE); m.panel(f, a, -0.25, { color: '#2a241f', kind: KIND.paint }); m.trim(f, jambs(a), HOOD, LACE);
    m.trim(tr(f, 0, 0, 0.03), jambs(a), [[0.3, 0], [0.3, 0.06], [0.42, 0.06], [0.42, 0]], { color: '#94402f', kind: KIND.paint, rough: 0.5 });
    m.trim(tr(f, 0, 0, -0.2), jambs(a), [[-0.24, 0], [-0.24, 0.1], [-0.1, 0.12], [0, 0]], LACE);
    m.fine(() => { m.panel(f, box2(x - w * 0.36, x + w * 0.36, 70, 76.6), -0.2, DOOR); });
  }
  m.wall(f, box2(r.x0, r.x1, LOW, top), holes, CHAPEL);
  for (const k of [0, 2]) face(m, tr(list[k].f, 0, 0, D), list[k].x0, list[k].x1, LOW, top, 0, CHAPEL);
  mosaic(m, f, r.len, LACE, DARK);
  band(m, p, proud(cornice(0.5), D), top, DARK); m.balustrade(outline(p, D + 0.25), top + 0.1, 1.25, LACE, { closed: false, t: 0.16, cell: 0.95 });
  // nárožní pilířky vedle krajních polí: vystupují jen málo, aby ani ze strany nezakryly lem mozaiky
  for (const x of [-0.46, r.len + 0.46]) { const q = V(x, 0, D + 0.05).applyMatrix4(r.f); m.pinnacle(q.x, q.z, 84, 0.8, 8.5, DARK, 0.42, 0, 5); raise(m, r.f, x - 0.42, x + 0.42, LOW, 84.4, 0, D + 0.34, PIER); }
  const c: P2 = [28.8 - CU, 16 - CV], half: P2 = [1.95, 2.45], [x, z] = c, [w, d] = half;
  openStair(m, runs([[x - w, z + d], [x + w, z + d], [x + w, z - d], [x - w, z - d], [x - w, z + d]], 0), c, half, LOW, LACE, DARK, CHAPEL);
}

// ---- věnec kaplí ---------------------------------------------------------------------------------------------------
const RINGS: P2[][] = [
  // boční loď dostavby na jihu a na severu
  L([-26.75, 2.4], [-26.75, 6.9], [-5, 7.2]), L([15.9, -35.55], [-3.8, -34.85], [-5.7, -34], [-24.8, -34.05], [-28.95, -28.9]),
  // chór od Zlaté brány dokola k severnímu transeptu
  L([27.4, 14.2], [36.85, 13.9], [36.85, 10], [44.45, 9.9], [44.55, 8.2], [55.3, 8.25], [62, 7.95], [65.1, 7.1], [65.3, 6.45], [69.5, 7], [72.3, 6.1], [74.3, 3.65], [76.3, 2.15], [79.5, 0.7], [81.85, -1.8], [81.45, -5.4], [82.5, -8], [84.6, -10.8], [84.6, -14.7], [82.3, -17.1], [81.6, -19.4], [81.95, -23.2], [79.65, -26], [76, -27.1], [74.5, -28], [72.3, -31.5], [69.1, -33.2], [66.4, -31.6], [65.4, -31.6], [65.25, -33.4], [52.2, -35.1], [36.7, -35.4], [34.8, -36.6], [28.3, -36], [27.2, -35.55]),
];
function chapels(m: Mason): void {
  const outer = PIERS.map((p) => p.outer);
  RINGS.forEach((path, ring) => {
    const wall = ring < 2 ? NEW_CHAPEL : CHAPEL;
    for (const r of runs(path, D)) {
      const f = tr(r.f, 0, 0, D), inv = r.f.clone().invert();
      const stops = outer.map(([u, v]) => V(u - CU, 0, v - CV).applyMatrix4(inv)).filter((p) => Math.abs(p.z) < 2.6 && p.x > -0.8 && p.x < r.len + 0.8).map((p) => p.x).sort((a, b) => a - b);
      const cuts = [0, ...stops.filter((x) => x > 1.5 && x < r.len - 1.5), r.len], blocked = (x: number) => stops.some((s) => Math.abs(s - x) < 0.1);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const a = i ? cuts[i] : r.x0, b = i + 2 < cuts.length ? cuts[i + 1] : r.x1, bay = cuts[i + 1] - cuts[i];
        const room = bay - (blocked(cuts[i]) ? 0.8 : 0) - (blocked(cuts[i + 1]) ? 0.8 : 0), w = Math.min(3.3, room * 0.62);
        if (w < 1.15) { face(m, f, a, b, LOW, TERRACE, 0, wall); continue; }
        const cx = (cuts[i] + cuts[i + 1]) / 2 + (blocked(cuts[i]) ? 0.4 : 0) - (blocked(cuts[i + 1]) ? 0.4 : 0);
        const hole = gothicWindow(m, f, cx, 75.6, w, 86.6 - 75.6 - gothicTop(w, 0.95), LACE, { depth: 0.28, splay: 0.18, lights: w > 2.6 ? 4 : w > 1.9 ? 3 : 2, glass: GLASS, trim: HOOD });
        m.wall(f, box2(a, b, LOW, TERRACE), [hole], wall);
        const [x0, x1] = [cx - w / 2 - 0.45, cx + w / 2 + 0.45];
        m.trim(tr(f, 0, 74.9), [[x0 - 0.2, 0], [x1 + 0.2, 0]], [[-0.35, 0], [0, 0.3], [0.12, 0.24], [0.16, 0]], DARK);
      }
    }
    band(m, path, proud(STRING, D), 73.4, DARK); band(m, path, proud(cornice(1.8), D), TERRACE, DARK);
    m.balustrade(outline(path, D + 0.25), TERRACE + 0.1, 1.3, LACE, { closed: false, t: 0.18, cell: 1.1 });
    // nárožní přípory s fiálou a chrličem v závěru
    path.slice(1, -1).forEach((p, i) => {
      const a = path[i], b = path[i + 2], la = Math.hypot(p[0] - a[0], p[1] - a[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
      const d0: P2 = [(p[0] - a[0]) / la, (p[1] - a[1]) / la], d1: P2 = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
      if (la < 2 || lb < 2 || d0[0] * d1[1] - d0[1] * d1[0] > -0.25) return;
      const yaw = Math.atan2(-(d0[1] + d1[1]), d0[0] + d1[0]), f = at(p[0], 0, p[1], yaw);
      raise(m, f, -0.42, 0.42, LOW, 80, 0, 1.15, wall); slopeCap(m, f, -0.47, 0.47, 79.98, 1.22, 81, 0.75, DARK); raise(m, f, -0.36, 0.36, 80, 87.6, 0, 0.8, wall);
      const q = V(0, 0, 0.72).applyMatrix4(f); m.pinnacle(q.x, q.z, 82.6, 0.5, 4.6, DARK, 0.4, yaw, 3);
      gargoyle(m, tr(f, 0, 88.1, 0.7), 1.2, DARK);
    });
  });
}

// ---- střechy -------------------------------------------------------------------------------------------------------
/** krytina s kosočtvercovým vzorem 0,3 m nad střechou hmoty, hřebenová mříž */
function roofs(m: Mason): void {
  const lift = 0.62, P = ([u, v, y]: [number, number, number]) => V(u - CU, y, v - CV);
  const plane = (...p: [number, number, number][]) => {
    const q = p.map(P), n = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).normalize();
    if (n.y < 0) q.reverse();
    // svisle, aby roviny na nárožích a hřebeni zůstaly spojené
    for (const v of q) v.y += lift;
    for (let i = 1; i + 1 < q.length; i++) m.tri(q[0], q[i], q[i + 1], ROOF);
  };
  const e = EAVE, R = RIDGE, mid = -13.4;
  plane([-38.4, -19.35, e], [21.4, -19.4, e], [21.4, mid, R], [-38.4, mid, R]); plane([-38.4, -7.5, e], [21.4, -7.9, e], [21.4, mid, R], [-38.4, mid, R]);
  plane([21.4, -7.9, e], [66.3, -8.1, e], [65.6, mid, R], [21.4, mid, R]); plane([21.4, -19.4, e], [66.2, -19, e], [65.6, mid, R], [21.4, mid, R]);
  const apse: P2[] = [[66.3, -8.1], [69.6, -9.3], [71.7, -13.4], [69.8, -17.4], [66.2, -19]];
  for (let i = 0; i < 4; i++) plane([...apse[i], e], [...apse[i + 1], e], [65.6, mid, R]);
  for (const u of [16, 27.3]) plane([u, -35.3, e], [u, 12.5, e], [21.6, 9.4, R], [21.6, -31.2, R]);
  for (const [v, w] of [[12.5, 9.4], [-35.3, -31.2]]) plane([16, v, e], [27.3, v, e], [21.6, w, R]);
  const lead: Stone = { ...COPPER, color: '#5f7a70' };
  const top = R + lift;
  // plechová nároží valeb a závěru
  for (const [a, b] of [...[[16, 12.5], [27.3, 12.5]].map((q) => [q, [21.6, 9.4]]), ...[[16, -35.3], [27.3, -35.3]].map((q) => [q, [21.6, -31.2]]), ...apse.map((q) => [q, [65.6, mid]])] as [P2, P2][]) m.rod(P([...a, e + lift]), P([...b, top]), 0.12, lead, 5);
  for (const [a, b] of [[[-38.4, mid], [65.6, mid]], [[21.6, -31.2], [21.6, 9.4]]] as [P2, P2][]) {
    const [p, q] = L(a, b); m.rod(V(p[0], top + 0.08, p[1]), V(q[0], top + 0.08, q[1]), 0.17, lead, 6);
    m.balustrade([p, q], top + 0.16, 0.95, lead, { closed: false, t: 0.07, cell: 0.7 });
  }
  for (const at0 of [[65.6, mid], [21.6, 9.4], [21.6, -31.2]] as P2[]) {
    const p = L(at0)[0]; m.rod(V(p[0], top, p[1]), V(p[0], top + 2.6, p[1]), 0.05, GOLD, 6); m.ball(p[0], top + 1.3, p[1], 0.24, GOLD, 12);
    m.box(p[0], p[1], 0.05, 0.7, top + 2.05, top + 2.12, GOLD);
  }
}

export function cathedral(m: Mason): void {
  m.coarse = true;
  for (const p of PIERS) buttress(m, p); nave(m); transept(m); chapels(m); roofs(m);
}
