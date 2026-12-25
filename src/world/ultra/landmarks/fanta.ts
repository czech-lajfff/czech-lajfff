// Fantova budova hlavního nádraží podrobně (Josef Fanta 1901–1909, sochy Stanislav Sucharda, Čeněk Vosmík a Ladislav Šaloun).
// Hmoty a výšky sdílí s běžným modelem (world/fantaStation.ts), členění průčelí je odměřené z fotografií (docs/visuals/fantovka.md).
// Sochy jsou obecné postavy ze sady `divadlo`, znaky obecné štíty, název stanice ani nápisy se nekreslí.
import * as THREE from 'three';
import { CLEAR, GOLD, IRON, faces, hipRoof, shield, slab } from './gothic';
import { KIND, LAYER, at, ellipse, offset, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf as acanthus, lettering, volute } from './ornament';
import { V, block, bud, tr } from './palace';
import { place, type Statues } from './statues';
import { DOME as DRUM, SADDLE, domeAngles, domeFront } from '../../fantaStation';

const WHITE: Stone = { color: '#cfc7b6', layer: LAYER.stucco, soot: 0.06 }, TRIM: Stone = { color: '#d6cebd', layer: LAYER.stucco, soot: 0.08 }, RUSTIC: Stone = { color: '#c9c0ae', layer: LAYER.stucco, soot: 0.12 }, STUCCO: Stone = { color: '#d3cab8', soot: 0.12 }, JOINT: Stone = { color: '#8f8878', layer: LAYER.stucco, soot: 0.2 };
const SAND: Stone = { color: '#c3a77c', kind: KIND.ashlar, soot: 0.14 }, CUT: Stone = { color: '#c9ae84', soot: 0.16 }, FIGURE: Stone = { color: '#c2a883', soot: 0.22 }, BRICK: Stone = { color: '#93594a', kind: KIND.brick }, TILE: Stone = { color: '#8f5a45', layer: LAYER.tile };
const GREEN: Stone = { color: '#47705a', kind: KIND.paint, rough: 0.5 }, WOOD: Stone = { color: '#6b2f20', layer: LAYER.wood, rough: 0.5 }, LEAD: Stone = { color: '#6d7376', layer: LAYER.slate, rough: 0.5 }, STEEL: Stone = { color: '#3b4247', kind: KIND.paint, metal: 0.4, rough: 0.5 };
/** hala a přízemí svítí podle provozu nádraží, kanceláře nahoře jen zčásti, prosklené báně věží vůbec */
const HALL: Stone = { color: '#46443c', kind: KIND.glass, rough: 0.05, soot: 0.34 }, SHOP: Stone = { ...CLEAR, soot: 0.6 }, OFFICE: Stone = { ...CLEAR, soot: 0.45 }, DARK: Stone = { ...CLEAR, soot: 0.03 }, DOME: Stone = { color: '#76838a', kind: KIND.glass, rough: 0.05, soot: 0.03 }, LAMP: Stone = { color: '#e9e4d2', kind: KIND.glass, rough: 0.15, soot: 1 };
const DIAL: Stone = { color: '#b9c9c6', kind: KIND.paint, rough: 0.45 }, DIAL_LIT: Stone = { color: '#d8d4c2', kind: KIND.glass, rough: 0.15, soot: 1 }, INK: Stone = { color: '#20262a', kind: KIND.paint, rough: 0.6 };
const turn = (a: number) => new THREE.Matrix4().makeRotationZ(a);
const squash = (f: THREE.Matrix4, x: number, y: number, z: number, k: number, deep = 1, yaw = 0) => tr(f, x, y, z).multiply(at(0, 0, 0, yaw)).multiply(new THREE.Matrix4().makeScale(k, k, k * deep));
const span = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** segmentový záklenek: světlost w, celková výška h, vzepětí r */
const segment = (w: number, h: number, r: number, n = 8): P2[] => { const R = (w * w / 4 + r * r) / (2 * r), a = Math.asin(w / 2 / R), p: P2[] = [[-w / 2, 0], [w / 2, 0]]; for (let i = 0; i <= n; i++) { const t = a - 2 * a * i / n; p.push([Math.sin(t) * R, h - R + Math.cos(t) * R]); } return p; };
/** list se sítí podle skutečné délky: drobný štuk vysoko na průčelí nepotřebuje plný akant */
const leaf = (m: Mason, u: THREE.Matrix4, w: number, h: number, curl: number, s: Stone): void => acanthus(m, u, w, h, curl, s, h < 0.75 ? 2 : 4, h < 0.4 ? 3 : h < 0.75 ? 4 : 5);
/** číslo stejného rozhodnutí pro každé okno: která kancelář svítí */
const lit = (i: number): boolean => ((i * 7919 + 13) % 17) % 5 === 0;
const LEDGE: Profile = [[0, 0], [0.1, 0.04], [0.14, 0.16], [0.36, 0.22], [0.4, 0.34], [0.38, 0.38], [0, 0.42]];

/** tenká lišta: líc a dva dlouhé boky, konce jsou vždy schované v rámu */
const bar = (m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, s: Stone): void => {
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f); m.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), s);
  if (y1 - y0 > x1 - x0) { m.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), s); m.quad(P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), s); }
  else { m.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0), s); m.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), s); }
};
/** okno s hloubkou: ostění, sklo, dřevěný rám a příčle; vrátí otvor pro stěnu */
function pane(m: Mason, f: THREE.Matrix4, x: number, y: number, o: P2[], glass: Stone, s: Stone, opt: { bars?: number[]; cross?: number; deep?: number; frame?: Stone; sill?: boolean } = {}): P2[] {
  const g = tr(f, x, y), d = -(opt.deep ?? 0.32), wood = opt.frame ?? WOOD, w = Math.max(...o.map((p) => p[0])), h = Math.max(...o.map((p) => p[1]));
  m.reveal(g, o, 0, d, s); m.panel(g, o, d, glass);
  m.plate(g, o, [offset(o, -0.07)], d, d + 0.07, wood);
  m.fine(() => {
    for (const b of opt.bars ?? [0]) bar(m, g, b - 0.035, b + 0.035, 0.05, h - 0.06 - Math.max(0, (Math.abs(b) / w) ** 2 * (h - Math.max(...o.filter((p) => p[0] > w - 1e-3).map((p) => p[1])))), d, d + 0.08, wood);
    if (opt.cross) bar(m, g, -w + 0.05, w - 0.05, opt.cross - 0.045, opt.cross + 0.045, d, d + 0.1, wood);
  });
  if (opt.sill !== false) block(m, g, -w - 0.12, w + 0.12, -0.13, 0, 0, 0.12, TRIM);
  return shift(o, x, y);
}
/** bosované pásy mezi otvory; `cut(y)` vrací obsazené úseky */
function rustic(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, holes: P2[][], s = RUSTIC, z = 0.09, pitch = 0.56): void {
  const n = Math.round((y1 - y0) / pitch), h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const a = y0 + i * h + 0.03, b = y0 + (i + 1) * h - 0.03, cuts: P2[] = [];
    for (const o of holes) {
      const ys = o.map((p) => p[1]); if (Math.min(...ys) > b || Math.max(...ys) < a) continue;
      // nejširší místo otvoru v pásu
      let l = Infinity, r = -Infinity;
      for (let j = 0; j < o.length; j++) { const p = o[j], q = o[(j + 1) % o.length]; for (const y of [a, b, p[1], q[1]]) { if (y < a || y > b || y < Math.min(p[1], q[1]) || y > Math.max(p[1], q[1])) continue; const t = Math.abs(q[1] - p[1]) < 1e-6 ? 0 : (y - p[1]) / (q[1] - p[1]); for (const x of Math.abs(q[1] - p[1]) < 1e-6 ? [p[0], q[0]] : [p[0] + (q[0] - p[0]) * t]) { l = Math.min(l, x); r = Math.max(r, x); } } }
      if (r > l) cuts.push([l - 0.03, r + 0.03]);
    }
    let x = x0; for (const [c, d] of [...cuts.sort((p, q) => p[0] - q[0]), [x1, x1] as P2]) { if (c - x > 0.12) block(m, f, x, c, a, b, 0, z, s); x = Math.max(x, d); }
  }
}
/** vodorovné spáry hladkého kvádrování mimo otvory (z dálky splynou) */
function joints(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, holes: P2[][], pitch = 0.78): void {
  m.fine(() => { for (let y = y0 + pitch; y < y1 - 0.1; y += pitch) {
    const cuts = holes.filter((o) => Math.min(...o.map((p) => p[1])) < y + 0.15 && Math.max(...o.map((p) => p[1])) > y - 0.15).map((o): P2 => [Math.min(...o.map((p) => p[0])) - 0.05, Math.max(...o.map((p) => p[0])) + 0.05]).sort((p, q) => p[0] - q[0]);
    let x = x0; for (const [c, d] of [...cuts, [x1, x1] as P2]) { if (c - x > 0.1) m.panel(f, span(x, c, y, y + 0.035), 0.012, JOINT); x = Math.max(x, d); }
  } });
}
/** klenáky nad obloukem: vějíř kvádrů od r0 po r1 */
function voussoirs(m: Mason, f: THREE.Matrix4, x: number, y: number, r0: number, r1: number, half: number, n: number, z: number, s: Stone): void {
  const P = (a: number, r: number, q: number) => V(x + Math.sin(a) * r, y + Math.cos(a) * r, q).applyMatrix4(f);
  for (let i = 0; i < n; i++) {
    const a = half - 2 * half * i / n - 0.012, b = half - 2 * half * (i + 1) / n + 0.012, R = r1 * (i === (n - 1) / 2 ? 1.12 : 1);
    m.quad(P(b, r0, z), P(a, r0, z), P(a, R, z), P(b, R, z), s); m.quad(P(a, r0, 0), P(a, R, 0), P(a, R, z), P(a, r0, z), s); m.quad(P(b, R, 0), P(b, r0, 0), P(b, r0, z), P(b, R, z), s); m.quad(P(b, R, z), P(a, R, z), P(a, R, 0), P(b, R, 0), s); m.quad(P(b, r0, 0), P(a, r0, 0), P(a, r0, z), P(b, r0, z), s);
  }
}
/** maskaron s vlasy a listy */
function mask(m: Mason, f: THREE.Matrix4, k: number, s = STUCCO, wide = 1): void {
  const ball = (x: number, y: number, z: number, r: number, sx = 1, sy = 1, sz = 1) => m.mesh(new THREE.SphereGeometry(r, k > 0.5 && r > 0.2 ? 9 : 6, k > 0.5 && r > 0.2 ? 6 : 4), tr(f, x * k, y * k, z * k).multiply(new THREE.Matrix4().makeScale(k * sx, k * sy, k * sz)), s, true);
  m.fine(() => {
    ball(0, 0, 0.1, 0.3, 0.8, 1.15, 0.8); ball(0, -0.03, 0.34, 0.05, 0.8, 1.7, 1); ball(0, 0.25, 0.14, 0.28, 1.1, 0.65, 0.8); for (const e of [-1, 1]) { if (k > 0.45) { ball(e * 0.13, -0.12, 0.26, 0.08); ball(e * 0.12, 0.08, 0.29, 0.05, 1.4, 0.6, 1); } }
    for (const e of [-1, 1]) for (const [x, y, a, h] of [[0.32, 0.12, 1.1, 0.7], [0.4, -0.1, 1.7, 0.8 * wide], [0.18, 0.3, 0.5, 0.42]] as const) leaf(m, tr(f, e * x * k, y * k, 0.02).multiply(turn(-e * a)), 0.28 * k, h * k, 0.2 * k, s);
  });
  m.far(() => { bud(m, tr(f, 0, -0.4 * k), 0.75 * k, 0.9 * k, 0.32 * k, s); for (const e of [-1, 1]) bud(m, tr(f, e * 0.3 * k, 0.05 * k).multiply(turn(-e * 1.5)), 0.4 * k, 0.9 * k * wide, 0.14 * k, s); });
}
/** socha, z dálky jen zavalitý obrys */
function figure(m: Mason, st: Statues, id: string, f: THREE.Matrix4, h: number, s: Stone): void { m.fine(() => place(m, st, `${id}~`, f, s)); m.far(() => { const p = f.elements, x = p[12], y = p[13], z = p[14]; m.loft(x, z, [[h * 0.13, y], [h * 0.15, y + h * 0.35], [h * 0.17, y + h * 0.72], [h * 0.07, y + h * 0.84], [h * 0.08, y + h * 0.93], [0, y + h]], 6, s, 0, true); }); }
/** sedící sova na hlavici pilastru */
function owl(m: Mason, f: THREE.Matrix4, k: number, s = CUT): void {
  m.mesh(new THREE.SphereGeometry(1, 8, 6), tr(f, 0, 0.42 * k, 0).multiply(new THREE.Matrix4().makeScale(0.24 * k, 0.42 * k, 0.24 * k)), s, true);
  m.fine(() => { m.mesh(new THREE.SphereGeometry(1, 8, 6), tr(f, 0, 0.82 * k, 0.05 * k).multiply(new THREE.Matrix4().makeScale(0.2 * k, 0.17 * k, 0.2 * k)), s, true); for (const e of [-1, 1]) { bud(m, tr(f, e * 0.14 * k, 0.1 * k, 0.2 * k), 0.2 * k, 0.6 * k, 0.08 * k, s); m.mesh(new THREE.SphereGeometry(0.05 * k, 6, 4), tr(f, e * 0.08 * k, 0.84 * k, 0.23 * k), s, true); } });
}
/** pero křídla vidět z líce i z rubu */
function feather(m: Mason, u: THREE.Matrix4, w: number, h: number, curl: number, s: Stone): void { acanthus(m, u, w, h, curl, s, 2, 4); acanthus(m, u.clone().multiply(at(0, 0, -0.01, Math.PI)), w, h, -curl * 0.6, s, 2, 3); }
/** orel s napůl rozevřenými křídly */
function eagle(m: Mason, f: THREE.Matrix4, k: number, s: Stone, wings = 1): void {
  const b = (x: number, y: number, z: number, a: number, c: number, d: number) => m.mesh(new THREE.SphereGeometry(1, 8, 6), tr(f, x * k, y * k, z * k).multiply(new THREE.Matrix4().makeScale(a * k, c * k, d * k)), s, true);
  b(0, 0.55, 0, 0.28, 0.5, 0.3); b(0, 1.12, 0.12, 0.15, 0.2, 0.2);
  for (const e of [-1, 1]) for (let i = 0; i < 5; i++) { const u = tr(f, e * (0.16 + i * 0.05) * k, (0.62 + i * 0.07) * k, (0.06 - i * 0.04) * k).multiply(turn(-e * (2.5 - i * 0.42 * wings - (1 - wings) * 0.2))); m.fine(() => feather(m, u, 0.34 * k, (0.85 + i * 0.1) * k, 0.12 * k, s)); m.far(() => bud(m, u, 0.34 * k, 1.0 * k, 0.12 * k, s)); }
  m.fine(() => { m.mesh(new THREE.ConeGeometry(0.06 * k, 0.2 * k, 6), tr(f, 0, 1.1 * k, 0.36 * k).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2 + 0.5)), s, true); });
}
/** atlant se zdviženými pažemi: jednoduchá obecná postava výšky h, `f` pod chodidly, čelem k +z */
function atlas(m: Mason, f: THREE.Matrix4, h: number, s: Stone): void {
  const k = h / 1.8, up = new THREE.Vector3(0, 1, 0);
  const limb = (a: number[], b: number[], r: number, q: number, seg = 6) => { const A = V(a[0], a[1], a[2]).multiplyScalar(k), B = V(b[0], b[1], b[2]).multiplyScalar(k), d = B.clone().sub(A), M = f.clone().multiply(new THREE.Matrix4().compose(A, new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize()), new THREE.Vector3(1, 1, 1))), l = d.length(); m.mesh(new THREE.LatheGeometry([[0, -r * k * 0.7], [r * k * 0.8, -r * k * 0.4], [r * k, l * 0.25], [(r + q) / 2 * k, l * 0.65], [q * k, l], [q * k * 0.6, l + q * k * 0.6], [0, l + q * k * 0.8]].map(([x, y]) => new THREE.Vector2(x, y)), seg), M, s, true); };
  const lump = (x: number, y: number, z: number, a: number, b: number, c: number) => m.mesh(new THREE.SphereGeometry(1, 7, 5), tr(f, x * k, y * k, z * k).multiply(new THREE.Matrix4().makeScale(a * k, b * k, c * k)), s, true);
  m.fine(() => {
    for (const e of [-1, 1]) {
      limb([e * 0.09, 0.95, 0], [e * 0.1, 0.5, e > 0 ? 0.08 : 0.02], 0.1, 0.06); limb([e * 0.1, 0.5, e > 0 ? 0.08 : 0.02], [e * 0.09, 0.08, 0], 0.065, 0.04); lump(e * 0.09, 0.04, 0.07, 0.05, 0.045, 0.12);
      limb([e * 0.2, 1.44, 0], [e * 0.44, 1.6, 0.05], 0.062, 0.045); limb([e * 0.44, 1.6, 0.05], [e * 0.52, 1.92, 0.02], 0.048, 0.034); lump(e * 0.1, 1.36, 0.07, 0.11, 0.09, 0.07); lump(e * 0.19, 1.45, 0, 0.085, 0.085, 0.08);
    }
    lump(0, 1.28, 0, 0.19, 0.24, 0.12); lump(0, 1.08, 0.02, 0.145, 0.17, 0.11); lump(0, 0.95, 0, 0.17, 0.12, 0.12); limb([0, 1.46, 0], [0, 1.58, 0.01], 0.065, 0.055); lump(0, 1.68, 0.03, 0.085, 0.115, 0.1); lump(0, 1.74, 0, 0.105, 0.085, 0.115);
    // rouška přes boky
    for (let i = 0; i < 7; i++) leaf(m, tr(f, (i - 3) * 0.055 * k, 0.98 * k, 0.1 * k).multiply(turn(Math.PI + (i - 3) * 0.12)), 0.09 * k, 0.2 * k, 0.012 * k, s);
  });
  m.far(() => { m.mesh(new THREE.CylinderGeometry(0.2 * k, 0.12 * k, 1.5 * k, 6), tr(f, 0, 0.75 * k), s, true); lump(0, 1.66, 0, 0.12, 0.15, 0.12); for (const e of [-1, 1]) limb([e * 0.2, 1.44, 0], [e * 0.5, 1.88, 0], 0.07, 0.05, 5); });
}
/** hodiny s arabskými číslicemi, ručičky jsou pohyblivé díly */
function clock(m: Mason, f: THREE.Matrix4, r: number, id: string, on: boolean, rim: Stone): void {
  m.panel(f, ellipse(0, 0, r, r, 40), 0, on ? DIAL_LIT : DIAL); m.trim(f, ellipse(0, 0, r, r, 40), [[-0.03, 0], [-0.03, 0.06], [0.03, 0.1], [r * 0.12, 0.06], [r * 0.14, -0.05]], rim, true);
  m.fine(() => {
    for (let i = 1; i <= 12; i++) { const a = i * Math.PI / 6, h = r * 0.24; lettering(m, tr(f, Math.sin(a) * r * 0.74, Math.cos(a) * r * 0.74 - h / 2), String(i), h, INK, 0.15, 0.012); }
    for (let i = 0; i < 60; i++) { const w = r * (i % 5 ? 0.006 : 0.016); m.panel(f.clone().multiply(turn(-i * Math.PI / 30)), span(-w, w, r * 0.9, r * 0.97), 0.012, INK); }
  });
  const o = new THREE.Matrix4();
  m.part(`hour${id}`, tr(f, 0, 0, 0.05), () => m.panel(o, [[-r * 0.04, -r * 0.16], [r * 0.04, -r * 0.16], [r * 0.055, r * 0.36], [0, r * 0.52], [-r * 0.055, r * 0.36]], 0, INK));
  m.part(`minute${id}`, tr(f, 0, 0, 0.08), () => { m.panel(o, [[-r * 0.03, -r * 0.22], [r * 0.03, -r * 0.22], [r * 0.012, r * 0.86], [-r * 0.012, r * 0.86]], 0, INK); m.panel(o, ellipse(0, 0, r * 0.07, r * 0.07, 10), 0.004, INK); });
}
/** znak v kartuši s visícími lištami */
function arms(m: Mason, f: THREE.Matrix4, k: number, field: string, charge: string, kind: number): void {
  shield(m, tr(f, 0, 0, 0.06), k, field, charge, kind);
  m.fine(() => {
    for (const e of [-1, 1]) for (const [x, y, a, h] of [[0.5, 0.55, 1.3, 0.55], [0.6, 0.2, 2.4, 0.6], [0.5, -0.2, 2.8, 0.5]] as const) leaf(m, tr(f, e * x * k, y * k, 0.02).multiply(turn(-e * a)), 0.3 * k, h * k, 0.12, STUCCO);
    for (let i = -2; i <= 2; i++) block(m, f, (i * 0.13 - 0.045) * k, (i * 0.13 + 0.045) * k, -(1.25 - Math.abs(i) * 0.08) * k, -0.62 * k, 0, 0.09, STUCCO);
    for (let i = -2; i <= 2; i++) volute(m, tr(f, i * 0.2 * k, 0.72 * k, 0), 0.1 * k, 0.09, STUCCO, 1, i < 0 ? -1 : 1);
  });
}

// ---- dvorana -------------------------------------------------------------------------------------------------------
const FACE = -15.7, F = at(0, 0, FACE, Math.PI), TOWER = 15.3, ARCH = { w: 15.8, sill: 7.4, spring: 9.4, top: 17.3 }, INNER = 12.05;
/** obrys štítu nad 6,6 m od osy ven */
const GABLE: P2[] = [[0, 28.45], [0.7, 28.5], [1.32, 28.75], [1.32, 26.3], [1.95, 26.05], [4.55, 24.85], [4.95, 24.4], [7.7, 23.4], [8.25, 23.1], [8.9, 22.75], [9.8, 22.65], [INNER + 0.1, 22.65]];

function hall(m: Mason): void {
  const arch = shift(roundArch(ARCH.w, ARCH.spring - ARCH.sill, 40), 0, ARCH.sill), door = span(-8.15, 8.15, 0, 5.5), holes: P2[][] = [arch, door];
  // cihlová pole zapuštěná mezi bílé pilíře
  const brick: P2[][] = [], add = (o: P2[]) => { brick.push(o, o.map(([x, y]): P2 => [-x, y]).reverse()); };
  add([[11.4, 17], [INNER, 17], [INNER, 21.6], [11.4, 21.6]]);
  add([[8.28, 17], [10.82, 17], [10.82, 21.5], [10.2, 21.5], [10.2, 21.9], [9.6, 21.9], [9.6, 22.25], [8.28, 22.25]]);
  add([[5.08, 19.25], [7.68, 19.25], [7.68, 22.6], [6.9, 22.6], [6.9, 22.95], [5.9, 22.95], [5.9, 23.4], [5.08, 23.4]]);
  add([[1.9, 20.25], [4.46, 20.25], [4.46, 20.85], [1.9, 20.85]]); add([[1.9, 23.75], [4.46, 23.75], [4.46, 24.3], [3.5, 24.3], [3.5, 24.75], [2.7, 24.75], [2.7, 25.1], [1.9, 25.1]]);
  brick.push([[-1.3, 23.75], [1.3, 23.75], [1.3, 25.2], [-1.3, 25.2]]);
  for (const o of brick) { m.reveal(F, o, 0, -0.07, WHITE); }
  // okna v poli B leží v cihle, dvojice nahoře v bílé stěně
  const inBrick: P2[][] = [], upper: P2[][] = [];
  for (const e of [-1, 1]) for (const x of [-0.42, 0.42]) inBrick.push(pane(m, tr(F, 0, 0, 0.04), e * 9.55 + x, 18.15, slab(0.46, 0, 1.15), DARK, WHITE, { bars: [], deep: 0.25, cross: 0.75 }));
  for (const c of [-3.17, 0, 3.17]) for (const x of [-0.62, 0.62]) upper.push(pane(m, F, c + x, 21.4, slab(0.92, 0, 1.72), c > 3 && x < 0 ? OFFICE : DARK, WHITE, { cross: 1.15 }));
  for (const o of brick) { const w = inBrick.filter((q) => o.some((p) => Math.abs(p[0]) > 9.5 && Math.abs(p[0]) < 11) && q[0][0] * o[0][0] > 0 && Math.min(...o.map((p) => p[1])) < 17.5); m.wall(F, o, w, BRICK, -0.07); }
  for (const e of [-1, 1]) { const f = tr(F, e * 9.55, 0), h: P2[][] = inBrick.filter((q) => q[0][0] * e > 0).map((q) => q.map(([x, y]): P2 => [x - e * 9.55, y])); m.plate(f, [[-0.82, 17.95], [0.82, 17.95], [0.82, 19.6], [0.45, 19.8], [-0.45, 19.8], [-0.82, 19.6]], h, -0.07, 0.04, WHITE); m.trim(f, [[-0.82, 17.95], [0.82, 17.95], [0.82, 19.6], [0.45, 19.8], [-0.45, 19.8], [-0.82, 19.6]], [[0, -0.07], [0, 0.04]], WHITE, true); block(m, f, -1, 1, 20.55, 21.35, -0.07, 0.08, WHITE); block(m, f, -1.05, 1.05, 21.3, 21.4, -0.07, 0.14, TRIM); mask(m, tr(f, 0, 21.55, 0), 0.42, STUCCO, 1.3); mask(m, tr(f, 0, 20.35, -0.05), 0.3, STUCCO, 1.4); }
  const right = GABLE, outline: P2[] = [[-INNER - 0.1, 0], [INNER + 0.1, 0], ...[...right].reverse(), ...right.slice(1).map(([x, y]): P2 => [-x, y])];
  m.wall(F, outline, [...holes, ...brick, ...upper], WHITE);
  // spodní stavba pod dlažbou a zadní líc štítu
  m.box(0, FACE + 0.8, 24.2, 1.6, -m.under, 0.02, RUSTIC); m.wall(at(0, 0, FACE + 0.7), outline.map(([x, y]): P2 => [-x, Math.max(y, 11)]).reverse(), [], WHITE);
  const cope = outline.slice(2);
  m.trim(F, cope, [[-0.1, 0], [-0.1, 0.1], [0, 0.22], [0.13, 0.2], [0.17, 0], [0.14, -0.72], [0, -0.72]], CUT);
  for (const c of [-3.17, 0, 3.17]) { m.trim(F, [[c + 1.32, 21.2], [c + 1.32, 23.35], [c + 0.6, 23.6], [c - 0.6, 23.6], [c - 1.32, 23.35], [c - 1.32, 21.2]], [[-0.08, 0], [-0.08, 0.06], [0.1, 0.09], [0.12, 0]], TRIM); block(m, F, c - 1.36, c + 1.36, 21.0, 21.2, 0, 0.16, TRIM); }
  for (const [x, top, w] of [[11.12, 22.55, 0.5], [8, 23.15, 0.5], [4.76, 24.75, 0.52]] as const) for (const e of [-1, 1]) {
    const f = tr(F, e * x, 0); block(m, f, -w / 2, w / 2, x < 5 ? 18.95 : 17, top, 0, 0.14, TRIM); block(m, f, -w / 2 - 0.08, w / 2 + 0.08, top - 0.05, top + 0.25, -0.3, 0.26, CUT);
    m.fine(() => { for (const q of [-0.13, 0, 0.13]) block(m, f, q - 0.04, q + 0.04, top - 1.7 + Math.abs(q) * 2, top - 0.35, 0.14, 0.21, STUCCO); volute(m, tr(f, -0.12, top - 0.25, 0.14), 0.12, 0.08, STUCCO, 1, -1); volute(m, tr(f, 0.12, top - 0.25, 0.14), 0.12, 0.08, STUCCO, 1, 1); });
    owl(m, tr(f, 0, top + 0.22, 0), 0.95);
  }
  for (const e of [-1, 1]) block(m, F, e * 1.62 - 0.28, e * 1.62 + 0.28, 17.6 + 2.65, 25.2, 0, 0.12, TRIM);
  // střední nástavec: dva sloupky s volutami a štukový štít mezi nimi
  for (const e of [-1, 1]) { const f = tr(F, e * 1.62, 0); block(m, f, -0.27, 0.27, 25.2, 28.9, -0.5, 0.2, CUT); for (const [y, z] of [[28.92, 0.2]] as const) { m.mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.72, 14), tr(f, 0, y, z - 0.35).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), CUT); } m.fine(() => { volute(m, tr(f, 0, 28.92, 0.21), 0.26, 0.06, CUT, 1.6, e); for (const q of [-0.13, 0, 0.13]) block(m, f, q - 0.04, q + 0.04, 26 + Math.abs(q) * 3, 28.5, 0.2, 0.26, CUT); }); }
  shield(m, tr(F, 0, 27.15, 0.03), 1.5, '#c9c1b0', '#b8af9d', 2);
  m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 7; i++) leaf(m, tr(F, e * (0.86 + 0.18 * (i % 2)), 25.9 + i * 0.36, 0.02).multiply(turn(-e * (0.4 + (i % 3) * 0.4))), 0.34, 0.5, 0.14, STUCCO); for (let i = -3; i <= 3; i++) block(m, F, i * 0.17 - 0.055, i * 0.17 + 0.055, 24.75 + Math.abs(i) * 0.12, 26.2, 0, 0.1, STUCCO); });
  arms(m, tr(F, -6.38, 21.75, -0.05), 1.15, '#8f3a30', '#c9c1b0', 0); arms(m, tr(F, 6.38, 21.75, -0.05), 1.15, '#8f3a30', '#c79a3c', 1);

  // archivolta: šikmá plocha s paprskovitými spárami a rozvilinou na obvodu
  const path: P2[] = [[ARCH.w / 2, 6.95], ...arch.slice(2), [-ARCH.w / 2, 6.95]], prof: Profile = [[0, -0.95], [0.04, -0.62], [0.55, -0.12], [1.3, 0.12], [2.3, 0.24], [2.36, 0.34], [2.62, 0.36], [2.72, 0.24], [2.76, 0]];
  m.trim(F, path, prof, WHITE); m.reveal(F, arch, 0, -0.95, WHITE);
  const R = ARCH.w / 2, ray = (a: number, r: number, z: number, t: number) => V(Math.cos(a) * (R + r) - Math.sin(a) * t, ARCH.spring + Math.sin(a) * (R + r) + Math.cos(a) * t, z).applyMatrix4(F);
  m.fine(() => {
    const N = 26; for (let i = 0; i <= N; i++) { const a = Math.PI * i / N; for (let j = 2; j < 4; j++) { const [r0, z0] = prof[j], [r1, z1] = prof[j + 1], k = j === 3 ? 0.82 : 1, r2 = r0 + (r1 - r0) * k, z2 = z0 + (z1 - z0) * k; m.quad(ray(a, r0, z0 + 0.012, -0.03), ray(a, r2, z2 + 0.012, -0.03), ray(a, r2, z2 + 0.012, 0.03), ray(a, r0, z0 + 0.012, 0.03), JOINT); }
      const g = tr(F, Math.cos(a) * (R + 2.2), ARCH.spring + Math.sin(a) * (R + 2.2), 0.23).multiply(turn(a + Math.PI / 2)); leaf(m, g, 0.3, 0.75, 0.12, STUCCO); }
    const K = 78; for (let i = 0; i < K; i++) { const a = Math.PI * (i + 0.5) / K, e = i % 2 ? 1 : -1; volute(m, tr(F, Math.cos(a) * (R + 2.14 + e * 0.08), ARCH.spring + Math.sin(a) * (R + 2.14 + e * 0.08), 0.22).multiply(turn(a)), 0.13, 0.1, STUCCO, 0.6, e); m.mesh(new THREE.SphereGeometry(0.075, 5, 3), tr(F, Math.cos(a) * (R + 2.5), ARCH.spring + Math.sin(a) * (R + 2.5), 0.37), STUCCO, true); }
    for (const e of [-1, 1]) for (let i = 0; i < 4; i++) m.panel(F, span(e * (R + 1.3) - 0.7, e * (R + 1.3) + 0.7, 7.2 + i * 0.62, 7.235 + i * 0.62), 0.24, JOINT);
  });
  // velké okno: rám, čtyři silné sloupky, hustá mřížka a barevná skla
  const D = -0.95, limit = (x: number) => ARCH.spring + Math.sqrt(Math.max(0, R * R - x * x)), g = F;
  m.panel(g, arch, D, HALL); m.trim(g, [...arch.slice(1), arch[0]], [[-0.3, D], [-0.3, D + 0.22], [-0.16, D + 0.3], [0, D + 0.3]], GREEN); block(m, g, -R, R, ARCH.sill, ARCH.sill + 0.2, D, D + 0.3, GREEN);
  for (const x of [-5.02, -1.68, 1.68, 5.02]) { block(m, g, x - 0.2, x + 0.2, ARCH.sill, limit(Math.abs(x) + 0.2), D, D + 0.36, GREEN); }
  const GRID: Stone = { color: '#5d6f66', kind: KIND.paint, rough: 0.5 }; m.fine(() => {
    for (let x = -7.35; x < 7.4; x += 0.42) if ([-5.02, -1.68, 1.68, 5.02].every((q) => Math.abs(q - x) > 0.26)) block(m, g, x - 0.016, x + 0.016, ARCH.sill, limit(Math.abs(x)) - 0.1, D, D + 0.05, GRID);
    for (let y = 8.1; y < 17; y += 0.82) { const h = Math.sqrt(R * R - Math.max(0, y - ARCH.spring) ** 2) - 0.2; block(m, g, -h, h, y - 0.02, y + 0.02, D, D + 0.06, GRID); }
    // vitráž: pás kosočtverců dole a květy v hlavách tří středních polí
    const tone = (color: string): Stone => ({ color, kind: KIND.glass, rough: 0.05, soot: 0.22 });
    for (let x = -7.3; x < 7.3; x += 0.42) m.panel(g, [[x, 7.75], [x + 0.13, 7.95], [x, 8.15], [x - 0.13, 7.95]], D + 0.02, tone('#7a6a34'));
    for (const c of [-3.35, 0, 3.35]) for (const [y, r, s] of [[14.7, 0.42, '#6d3a2c'], [13.7, 0.3, '#3f5a4a'], [15.5, 0.25, '#7a6a34']] as const) for (const q of [-0.62, 0, 0.62]) m.panel(g, shift(ellipse(0, 0, r * 0.55, r, 10), c + q, y - Math.abs(q) * 0.7), D + 0.02, tone(s));
  });

  // vstup: pět dřevěných obloukových polí s dvoukřídlými dveřmi
  const E = -0.7, bays = [-6.6, -3.3, 0, 3.3, 6.6], bay = bays.map((x) => shift(segment(2.7, 4.85, 0.55), x, 0.02));
  m.reveal(F, door, 0, E, WHITE); m.wall(F, door, bay, WOOD, E + 0.12);
  for (const x of bays) {
    const f = tr(F, x, 0.02), o = segment(2.7, 4.85, 0.55); m.reveal(f, o, E + 0.12, E - 0.15, WOOD); m.panel(f, o, E - 0.15, SHOP);
    block(m, f, -1.35, 1.35, 3.0, 3.22, E - 0.15, E + 0.08, WOOD); for (const u of [-1.3, -0.72, 0.72, 1.3]) block(m, f, u - 0.07, u + 0.07, 0, 3, E - 0.15, E + 0.02, WOOD);
    block(m, f, -1.3, 1.3, 0, 0.95, E - 0.15, E - 0.03, WOOD); block(m, f, -0.06, 0.06, 0, 3, E - 0.15, E + 0.0, WOOD);
    m.fine(() => { for (const u of [-0.72, 0.72]) block(m, f, u - 0.035, u + 0.035, 3.2, 4.6, E - 0.15, E - 0.05, WOOD); block(m, f, -1.3, 1.3, 3.85, 3.91, E - 0.15, E - 0.06, WOOD); for (const e of [-1, 1]) { m.trim(f, shift(segment(0.6, 1.85, 0.2, 5), e * 0.38, 1.05), [[0, E - 0.1], [0, E - 0.01], [0.07, E - 0.01]], WOOD, true); m.panel(f, span(e * 0.38 - 0.2, e * 0.38 + 0.2, 0.2, 0.75), E - 0.015, { ...WOOD, color: '#7d3b29' }); m.rod(V(e * 0.12, 1.0, E + 0.05).applyMatrix4(f), V(e * 0.12, 1.45, E + 0.05).applyMatrix4(f), 0.018, GOLD, 5); } });
    const q = V(0, 4.0, 1.2).applyMatrix4(f); m.ball(q.x, q.y, q.z, 0.24, LAMP, 10); m.fine(() => m.rod(q.clone().setY(4.2), q.clone().setY(5.7), 0.015, IRON, 4));
  }
  block(m, F, -8.15, 8.15, -0.02, 0.02, E - 0.2, 0.2, RUSTIC);
  // bosáž po stranách dveří, římsa nad přízemím, kartuše u paty archivolty
  for (const e of [-1, 1]) {
    const [a, b] = e < 0 ? [-INNER, -8.2] : [8.2, INNER]; rustic(m, F, a, b, 0.6, 6.4, []); block(m, F, a, b, 0, 0.6, 0, 0.16, RUSTIC);
    m.trim(F, e > 0 ? [[INNER, 6.45], [9.05, 6.45]] : [[-9.05, 6.45], [-INNER, 6.45]], [[0, 0], [0, 0.12], [-0.06, 0.32], [-0.2, 0.34], [-0.24, 0]].map(([p, q]) => [p, q] as P2), TRIM);
    block(m, F, e * 10.4 - 1.25, e * 10.4 + 1.25, 6.75, 8.15, 0, 0.3, WHITE); block(m, F, e * 10.4 - 1.35, e * 10.4 + 1.35, 8.1, 8.35, 0, 0.42, TRIM); volute(m, tr(F, e * 10.4, 7.45, 0.3), 0.45, 0.12, STUCCO, 2, e); m.fine(() => { for (const q of [-1, 1]) leaf(m, tr(F, e * 10.4 + q * 0.5, 7.35, 0.3).multiply(turn(-q * 1.2)), 0.4, 0.7, 0.15, STUCCO); });
    mask(m, tr(F, e * 10.4, 8.75, 0.05), 0.55, STUCCO, 1.5);
  }
  canopy(m);
  // těleso dvorany za průčelím a sedlová střecha s valbou
  for (const [i, { m: f, w }] of faces(-18.45, 18.45, -14, 11.7).entries()) { const h: P2[][] = []; if (!i) for (const k of [0, 1, 6, 7]) h.push(archWindow(m, f, (k - 3.5) * 4.3, 2.1, 0.7, 3.8, false), pane(m, f, (k - 3.5) * 4.3, 7.6, slab(1.7, 0, 2.3), HALL, WHITE, { cross: 1.5 })); m.wall(f, slab(w, -m.under, 12), h, WHITE); }
  m.course([[18.45, -9], [18.45, 11.7], [-18.45, 11.7], [-18.45, -9]], LEDGE, 11.6, TRIM, false); m.panel(at(0, 12, 0).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)), span(-18.8, 18.8, -12, 14), 0, LEAD);
  drum(m);
  const { half: w, eave: y0, ridge: y1 } = SADDLE, zf = FACE + 0.6, z1 = DRUM.z;
  // plochá střecha mezi štítem a tamburem, na ni sedá přední okraj kužele
  m.panel(at(0, 22.5, 0).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)), span(-13.6, 13.6, -DRUM.cut, -FACE - 0.6), 0, LEAD);
  m.wall(at(0, 0, DRUM.cut), slab(27.2, 12, 22.5), [], WHITE); for (const e of [-1, 1]) m.wall(at(e * 13.6, 0, (FACE + DRUM.cut) / 2, e * Math.PI / 2), slab(DRUM.cut - FACE, 12, 22.5), [], WHITE);
  for (const e of [-1, 1]) { const q = [V(e * w, y0, zf), V(e * w, y0, z1), V(0, y1, z1), V(0, y1, zf)]; if (e > 0) m.quad(q[3], q[2], q[1], q[0], TILE); else m.quad(q[0], q[1], q[2], q[3], TILE); }
  m.rod(V(0, y1, zf), V(0, y1, z1), 0.14, TILE, 6);
}

/** kruhová dvorana za štítem: tambur s pásem oken pod okapem, taškový kužel a rizalit se štítem ke kolejím */
function drum(m: Mason): void {
  const { z, r, eave, over, top, wing, wingEave, wingRidge, back } = DRUM, n = 32, T = domeAngles(n), P = (t: number, q: number, y: number) => V(q * Math.cos(t), y, z + q * Math.sin(t));
  for (let i = 0; i < n; i++) {
    const a = T[i], b = T[i + 1], t = (a + b) / 2, half = r * Math.sin((b - a) / 2), f = at(r * Math.cos((b - a) / 2) * Math.cos(t), 0, z + r * Math.cos((b - a) / 2) * Math.sin(t), Math.PI / 2 - t);
    const h = pane(m, f, 0, 19.7, slab(1.4, 0, 1.75), lit(i * 3 + 1) ? HALL : DARK, WHITE, { cross: 1.25, deep: 0.25 }); m.wall(f, slab(2 * half, 12, eave), [h], WHITE);
    block(m, f, -half, half, 19.1, 19.35, 0, 0.16, TRIM); block(m, f, -half, half, 21.75, 21.95, 0, 0.18, TRIM); block(m, f, -half, half, 21.95, eave, 0, 0.42, BRICK); block(m, f, -half, -half + 0.22, 19.35, 21.75, 0, 0.12, TRIM);
    // kužel ve třech pásech, aby se tašky ke špičce zužovaly postupně
    const qs = [over, 9.6, 4.8, 0], Y = (q: number) => eave + (top - eave) * (1 - q / over);
    for (let j = 0; j < 3; j++) { const c = [P(a, qs[j], Y(qs[j])), P(a, qs[j + 1], Y(qs[j + 1])), P(b, qs[j + 1], Y(qs[j + 1])), P(b, qs[j], Y(qs[j]))]; if (j < 2) m.quad(c[0], c[1], c[2], c[3], TILE); else m.tri(c[0], c[1], c[3], TILE); }
    m.quad(P(a, r, eave - 0.02), P(a, over, eave - 0.02), P(b, over, eave - 0.02), P(b, r, eave - 0.02), WHITE);
  }
  // přední výseč kužele až k zadnímu líci štítu
  const rim = domeFront(FACE + 0.66, 3, 8);
  for (let i = 0; i + 1 < rim.length; i++) for (let j = 0; j < 3; j++) {
    const [a, qa] = rim[i], [b, qb] = rim[i + 1], G = (t: number, q: number, e: number) => P(t, q * e, top - (top - eave) * q * e / over), e0 = 1 - j / 3, e1 = 1 - (j + 1) / 3, c = [G(a, qa, e0), G(a, qa, e1), G(b, qb, e1), G(b, qb, e0)];
    if (j < 2) m.quad(c[0], c[1], c[2], c[3], TILE); else m.tri(c[0], c[1], c[3], TILE);
  }
  m.loft(0, z, [[0.9, top - 0.45], [0.85, top + 0.1], [0.3, top + 0.35], [0, top + 0.5]], 12, LEAD, 0, true);
  const z0 = z + r - 1.2, f = at(0, 0, back), h = [-3.9, 0, 3.9].flatMap((x) => [pane(m, f, x, 13, segment(1.6, 2.6, 0.4), HALL, WHITE, { cross: 1.7 }), archWindow(m, f, x, 2.1, 0.7, 3.8, false), pane(m, f, x, 7.6, slab(1.7, 0, 2.3), HALL, WHITE, { cross: 1.5 })]);
  m.wall(f, [[-wing, -m.under], [wing, -m.under], [wing, wingEave], [0, wingRidge], [-wing, wingEave]], h, WHITE); m.trim(f, [[wing + 0.2, wingEave], [0, wingRidge + 0.1], [-wing - 0.2, wingEave]], [[0, 0], [0, 0.3], [0.2, 0.36], [0.26, 0]], TRIM);
  for (const e of [-1, 1]) {
    m.wall(at(e * wing, 0, (z0 + back) / 2, e * Math.PI / 2), slab(back - z0, 12, wingEave), [], WHITE); m.wall(at(e * wing, 0, (11.7 + back) / 2, e * Math.PI / 2), slab(back - 11.7, -m.under, 12), [], WHITE);
    const q = [V(e * (wing + 0.3), wingEave - 0.1, back + 0.2), V(e * (wing + 0.3), wingEave - 0.1, z0 - 2), V(0, wingRidge, z0 - 2), V(0, wingRidge, back + 0.2)]; if (e > 0) m.quad(q[0], q[1], q[2], q[3], TILE); else m.quad(q[3], q[2], q[1], q[0], TILE);
  }
}

/** zelená ocelová markýza se skleněnou střechou na šesti obloukových konzolách */
function canopy(m: Mason): void {
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(F), D = 5.1, W = 9.05, Y0 = 5.75, Y1 = 6.4, y = (z: number) => Y0 + (Y1 - Y0) * z / D;
  const GLASS: Stone = { color: '#8d9b94', kind: KIND.paint, rough: 0.12 };
  m.quad(P(-W, Y0 + 0.12, 0.1), P(-W, Y1 + 0.12, D), P(W, Y1 + 0.12, D), P(W, Y0 + 0.12, 0.1), GLASS); m.quad(P(-W, Y0 + 0.09, 0.1), P(W, Y0 + 0.09, 0.1), P(W, Y1 + 0.09, D), P(-W, Y1 + 0.09, D), GLASS);
  block(m, F, -W - 0.1, W + 0.1, Y1 - 0.16, Y1 + 0.22, D - 0.05, D + 0.08, GREEN); for (const e of [-1, 1]) { const a = P(e * W, Y0, 0), b = P(e * W, Y1, D); m.rod(a, b, 0.12, GREEN, 6); }
  m.fine(() => {
    const n = 30; for (let i = 1; i < n; i++) { const x = -W + 2 * W * i / n; m.rod(P(x, Y0 + 0.02, 0.05), P(x, Y1 + 0.02, D), 0.035, GREEN, 4); }
    for (const z of [1, 2, 3, 4]) m.rod(P(-W, y(z) + 0.02, z), P(W, y(z) + 0.02, z), 0.05, GREEN, 4);
    for (let i = 0; i < 60; i++) { const x = -W + 2 * W * (i + 0.5) / 60; bud(m, tr(F, x, Y1 + 0.2, D), 0.24, 0.24, 0.06, GREEN); }
    for (const x of [-5.1, -1.75, 0, 1.75, 5.1]) for (const e of [-1, 1]) volute(m, tr(F, x + e * 0.2, Y1 + 0.32, D), 0.17, 0.06, GREEN, 1.1, e);
  });
  for (const x of [-8.45, -5, -1.68, 1.68, 5, 8.45]) {
    // stojka u zdi se obloukem vyklání pod okraj střechy
    const pts: [number, number][] = [[0.25, 0], [0.22, 2.4], [0.35, 3.4], [0.75, 4.4], [1.5, 5.15], [2.7, 5.65], [D - 0.2, Y1 - 0.1]];
    for (let i = 0; i + 1 < pts.length; i++) m.rod(P(x, pts[i][1], pts[i][0]), P(x, pts[i + 1][1], pts[i + 1][0]), 0.11 - i * 0.006, GREEN, 6);
    m.fine(() => { m.rod(P(x, 3.2, 0.1), P(x, Y0, 0.1), 0.05, GREEN, 5); for (const [z, h] of [[0.75, 4.4], [1.5, 5.15], [2.7, 5.65]] as const) m.rod(P(x, h, z), P(x, y(z), z), 0.03, GREEN, 4); for (const e of [-1, 1]) volute(m, tr(F, x, 4.9, 0.55).multiply(at(0, 0, 0, e * Math.PI / 2)), 0.3, 0.02, GREEN, 1.4, e); });
  }
}

// ---- hlavní věže ---------------------------------------------------------------------------------------------------
function tower(m: Mason, st: Statues, e: number): void {
  // e = 1 je pravá věž při pohledu z parku (jižní)
  const H = 3.25, cx = -e * TOWER, cz = -12.45, f = at(cx, 0, cz - H - 0.25, Math.PI), top = 22.3;
  const niche = shift(segment(3.35, 3.35, 0.6, 10), 0, 16.85), loggia = span(-1.6, 1.6, 11.75, 16.35), holes: P2[][] = [niche, loggia];
  holes.push(pane(m, f, 0, 8.0, segment(2.0, 2.55, 0.4, 8), OFFICE, WHITE, { bars: [-0.42, 0.42], cross: 1.75, deep: 0.4 }));
  for (const x of [-0.85, 0, 0.85]) holes.push(pane(m, f, x, 4.4, slab(0.52, 0, 1.15), DARK, WHITE, { bars: [], sill: false }));
  const low = [-0.62, 0.62].map((x) => pane(m, f, x, 0.55, slab(0.92, 0, 2.05), DARK, RUSTIC, { bars: [], deep: 0.25 })); holes.push(...low);
  m.fine(() => { for (const x of [-0.62, 0.62]) for (let i = -2; i < 3; i++) for (const q of [-1, 1]) for (let j = 0; j < 5; j++) { const X = x + i * 0.2, y = 0.62 + j * 0.4; if (Math.abs(i * 0.2 + q * 0.2) <= 0.42 && Math.abs(i * 0.2) <= 0.42) m.rod(V(X, y, -0.1).applyMatrix4(f), V(X + q * 0.2, y + 0.4, -0.1).applyMatrix4(f), 0.012, WOOD, 3); } });
  m.wall(f, slab(2 * H, -m.under, top), holes, WHITE);
  // zbylé tři stěny dříku
  for (const [yaw, dx, dz, w] of [[Math.PI / 2, H, -0.12, 2 * H + 0.25], [-Math.PI / 2, -H, -0.12, 2 * H + 0.25], [0, 0, H, 2 * H]] as const) { const g = at(cx + dx, 0, cz + dz, yaw); m.wall(g, slab(w, -m.under, top), [], WHITE); joints(m, g, -w / 2, w / 2, 11.7, top, []); }
  joints(m, f, -H, H, 11.75, top, [niche, loggia]);
  rustic(m, f, -H, H, 0.55, 6.35, [...holes, span(-1.4, 1.4, 4.1, 5.9)]); block(m, f, -H - 0.05, -1.2, 0, 0.55, 0, 0.18, RUSTIC); block(m, f, 1.2, H + 0.05, 0, 0.55, 0, 0.18, RUSTIC); block(m, f, -1.2, 1.2, 0, 0.42, 0, 0.18, RUSTIC);
  // podokenní římsa se závěsnými konzolami
  m.trim(f, [[H + 0.12, 6.4], [-H - 0.12, 6.4]], [[0, 0], [0, 0.16], [-0.08, 0.42], [-0.24, 0.46], [-0.3, 0]], TRIM); block(m, f, -H - 0.12, H + 0.12, 6.4, 6.72, 0, 0.36, TRIM);
  for (const q of [-1, 1]) { block(m, f, q * 1.75 - 0.24, q * 1.75 + 0.24, 4.4, 6.4, 0, 0.3, TRIM); m.fine(() => { for (const u of [-0.13, 0, 0.13]) block(m, f, q * 1.75 + u - 0.04, q * 1.75 + u + 0.04, 3.9 + Math.abs(u), 5.4, 0.1, 0.36, STUCCO); volute(m, tr(f, q * 1.75, 6.05, 0.3), 0.22, 0.12, STUCCO, 1.3, q); }); }
  // dvě okřídlené postavy vedle okna: mezipatro nese jejich oblaka
  const wing = (q: number) => squash(f, q * 2.45, 7.25, 0.5, 2.0, 0.85, q * 0.35);
  for (const q of [-1, 1]) { figure(m, st, 'genius', wing(q), 3.9, STUCCO); block(m, f, q * 2.45 - 0.55, q * 2.45 + 0.55, 6.72, 7.25, 0, 0.85, STUCCO); m.fine(() => { for (const [x, a] of [[-0.5, 1.4], [0, 0.2], [0.5, -1.4]] as const) leaf(m, tr(f, q * 2.45 + x, 6.85, 0.8).multiply(turn(a)), 0.5, 0.9, 0.2, STUCCO); }); }
  // balkon s prohnutou deskou a kovaným zábradlím
  const slabY = 11.45, bow: P2[] = []; for (let i = 0; i <= 10; i++) { const t = -1 + i / 5; bow.push([t * 2.3, 0.35 + 0.95 * (1 - t ** 4)]); }
  const B = ([x, z]: P2, y: number) => V(x, y, z).applyMatrix4(f), O: P2 = [0, 0];
  for (let i = 0; i < 10; i++) { const a = bow[i], b = bow[i + 1], q = (p: P2, k: number): P2 => [p[0] * k, p[1] * k]; m.quad(B(a, slabY), B(b, slabY), B(b, slabY + 0.28), B(a, slabY + 0.28), TRIM); m.tri(B(O, slabY + 0.28), B(a, slabY + 0.28), B(b, slabY + 0.28), TRIM); m.quad(B(q(a, 0.75), slabY - 0.4), B(q(b, 0.75), slabY - 0.4), B(b, slabY), B(a, slabY), TRIM); m.tri(B(O, slabY - 0.4), B(q(b, 0.75), slabY - 0.4), B(q(a, 0.75), slabY - 0.4), TRIM); m.quad(B(a, 12.68), B(b, 12.68), B(b, 12.75), B(a, 12.75), GREEN); m.quad(B(b, 12.68), B(a, 12.68), B(a, 12.75), B(b, 12.75), GREEN); }
  block(m, f, -H - 0.3, H + 0.3, 11.2, 11.5, 0, 0.42, TRIM); block(m, f, -H - 0.18, H + 0.18, 10.95, 11.2, 0, 0.24, TRIM);
  for (const q of [-1, 1]) block(m, f, q * 2.3 - 0.2, q * 2.3 + 0.2, slabY + 0.2, 12.85, 0, 0.55, WHITE);
  m.fine(() => { for (let i = 0; i < 10; i++) for (const t of [0.2, 0.5, 0.8]) { const a = bow[i], b = bow[i + 1], p: P2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; m.rod(B(p, slabY + 0.28), B(p, 12.7), 0.014, GREEN, 4); } for (const x of [-1.5, -0.75, 0, 0.75, 1.5]) for (const q of [-1, 1]) volute(m, tr(f, x + q * 0.16, 12.35, 0.4 + 0.95 * (1 - (x / 2.3) ** 4)), 0.18, 0.04, GREEN, 1.3, q); });
  // lodžie: trojdílné okno v hloubce, vysoké dveře uprostřed
  const L = -0.55, WARM: Stone = { ...CUT, color: '#cdbd9f' }; m.reveal(f, loggia, 0, L, WARM);
  const g = tr(f, 0, 0, L), three = [pane(m, g, 0, 11.75, slab(1.35, 0, 3.9), e > 0 ? OFFICE : DARK, WARM, { cross: 2.6, deep: 0.15, sill: false }), ...[-1.18, 1.18].map((x) => pane(m, g, x, 11.95, slab(0.55, 0, 2.3), e > 0 ? OFFICE : DARK, WARM, { bars: [], cross: 1.6, deep: 0.15, sill: false }))];
  m.wall(g, loggia, three, WARM); for (const q of [-1, 1]) { block(m, g, q * 0.83 - 0.11, q * 0.83 + 0.11, 11.75, 15.8, 0, 0.18, WARM); m.fine(() => { for (let i = 0; i < 4; i++) block(m, g, q * 1.2 - 0.2 + i * 0.12, q * 1.2 - 0.14 + i * 0.12, 14.5, 15.5 - (i % 2) * 0.12, 0, 0.05, WARM); }); }
  block(m, f, -1.68, 1.68, 16.35, 16.62, -0.3, 0.14, WARM); block(m, f, -1.75, 1.75, 16.62, 16.85, -0.3, 0.26, CUT);
  // hodinový výklenek: pískovcový reliéf s postavami, ciferník a klenáky
  m.reveal(f, niche, 0, -0.45, WHITE); m.panel(f, niche, -0.45, FIGURE);
  clock(m, tr(f, 0, 18.7, -0.02), 0.93, e < 0 ? 'fantaS' : 'fantaJ', e < 0, CUT); m.mesh(new THREE.CylinderGeometry(1.06, 1.06, 0.45, 32, 1, true), tr(f, 0, 18.7, -0.25).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), CUT);
  m.fine(() => {
    place(m, st, e < 0 ? 'muza-zamyslena~' : 'muza-svitek~', squash(f, -e * -1.22, 17.0, -0.36, 1.5, 0.55, e * -0.5), FIGURE); place(m, st, 'sedici-zena~', squash(f, -e * 1.05, 16.9, -0.36, 0.85, 0.5, e * 0.5), FIGURE);
    for (const q of [-1, 1]) for (const [x, y, a] of [[0.95, 19.5, 0.8], [0.5, 19.85, 1.2], [1.25, 18.9, 0.3], [1.3, 17.6, 2.2], [0.6, 17.2, 1.6], [0.15, 17.35, 2.4]] as const) leaf(m, tr(f, q * x, y, -0.42).multiply(turn(-q * a)), 0.4, 0.62, 0.22, FIGURE);
  });
  voussoirs(m, f, 0, 17.0, 3.12, 3.98, 0.56, 7, 0.08, TRIM); mask(m, tr(f, 0, 21.35, 0.08), 0.85, STUCCO, 1.5);

  // pískovcový korpus: nároží s pilíři a v každé stěně prohnuté trojdílné okno
  m.course(square4(cx, cz, H + 0.02), [[0, 0], [0.1, 0.05], [0.12, 0.2], [0, 0.24]], top - 0.1, CUT); m.prism(square4(cx, cz, H), top, 23.35, SAND, true); m.course(square4(cx, cz, H), [[0, -0.05], [0.16, 0], [0.18, 0.12], [0, 0.2]], 23.25, CUT);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = cx + sx * (H - 0.55), z = cz + sz * (H - 0.55); m.box(x, z, 1.1, 1.1, 23.35, 26.9, SAND); m.box(x, z, 1.28, 1.28, 26.55, 26.8, CUT); const yaw = Math.atan2(sx, sz), g2 = at(x, 26.9, z, yaw); eagle(m, tr(g2, 0, 0, 0.15), 1.05, FIGURE, 0.7);
    m.fine(() => { for (const [dx, dz, y] of [[sx, 0, sx > 0 ? Math.PI / 2 : -Math.PI / 2], [0, sz, sz > 0 ? 0 : Math.PI]] as const) { const p = at(x + dx * 0.55, 0, z + dz * 0.55, y); for (const u of [-0.12, 0.06]) block(m, p, u, u + 0.08, 24.6, 26.4, 0, 0.05, CUT); owl(m, tr(p, 0, 23.4, 0.15), 0.7, CUT); } });
  }
  const chord = H - 1.0, sag = 0.95, rad = (chord * chord + sag * sag) / (2 * sag), half = Math.asin(chord / rad), arc = (n: number, r: number, off = 0): P2[] => Array.from({ length: n + 1 }, (_, i): P2 => { const a = half - 2 * half * i / n; return [Math.sin(a) * r, Math.cos(a) * r - rad + sag + off]; });
  for (let k = 0; k < 4; k++) {
    const g3 = at(cx, 0, cz, k * Math.PI / 2).multiply(at(0, 0, H - 1.05)), P = (p: P2, y: number) => V(p[0], y, p[1]).applyMatrix4(g3), ring = (r: number, y0: number, y1: number, s: Stone, n = 9) => { const a = arc(n, r); for (let i = 0; i < n; i++) m.quad(P(a[i], y0), P(a[i], y1), P(a[i + 1], y1), P(a[i + 1], y0), s); };
    const lid = (r: number, y: number, s: Stone, up = true, n = 9) => { const a = arc(n, r); for (let i = 0; i < n; i++) { const q = [P([0, -0.6], y), P(a[i + 1], y), P(a[i], y)]; if (up) m.tri(q[0], q[1], q[2], s); else m.tri(q[0], q[2], q[1], s); } };
    ring(rad, 23.35, 23.75, SAND); lid(rad, 23.75, CUT); ring(rad - 0.42, 23.75, 25.65, DARK); lid(rad + 0.02, 25.6, CUT, false); ring(rad + 0.02, 25.6, 26.05, SAND); lid(rad + 0.38, 26.05, CUT, false); ring(rad + 0.38, 26.05, 26.32, CUT); lid(rad + 0.38, 26.32, CUT); ring(rad + 0.12, 26.32, 27.15, SAND); ring(rad + 0.2, 27.1, 27.28, CUT); lid(rad + 0.2, 27.28, CUT);
    for (const t of [-0.97, -0.34, 0.34, 0.97]) { const a = t * half, q: P2 = [Math.sin(a) * (rad - 0.16), Math.cos(a) * (rad - 0.16) - rad + sag], p = at(q[0], 0, q[1], a); const w = g3.clone().multiply(p); block(m, w, -0.17, 0.17, 23.75, 25.6, -0.3, 0.12, CUT); m.fine(() => { block(m, w, -0.24, 0.24, 25.3, 25.6, -0.3, 0.2, CUT); for (const u of [-0.07, 0.03]) block(m, w, u, u + 0.045, 24.4, 25.25, 0.12, 0.16, SAND); }); }
    for (const t of [-0.62, 0, 0.62]) { const a = t * half, w = g3.clone().multiply(at(Math.sin(a) * (rad + 0.1), 0, Math.cos(a) * (rad + 0.1) - rad + sag, a)); block(m, w, -0.2, 0.2, 26.32, 27.75, -0.35, 0.16, CUT); m.mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.6, 12), tr(w, 0, 27.8, -0.08).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), CUT); m.fine(() => volute(m, tr(w, 0, 27.8, 0.22), 0.2, 0.05, CUT, 1.4, 1)); }
    m.fine(() => { const n = 14; for (let i = 0; i < n; i++) { const a = half * (1 - 2 * (i + 0.5) / n), w = g3.clone().multiply(at(Math.sin(a) * (rad + 0.02), 0, Math.cos(a) * (rad + 0.02) - rad + sag, a)); block(m, w, -0.07, 0.07, 25.85, 26.05, 0, 0.26, CUT); } });
    for (const t of [-0.32, 0.32]) m.fine(() => { const a = t * half * 1.05, w = g3.clone().multiply(at(Math.sin(a) * (rad - 0.4), 0, Math.cos(a) * (rad - 0.4) - rad + sag, a)); block(m, w, -0.03, 0.03, 23.75, 25.6, 0, 0.05, WOOD); });
  }
  m.prism(square4(cx, cz, H - 0.5), 25.9, 27.1, SAND);
  // kruhová lucerna: podnož, okna mezi sloupky, čtyři nahé postavy nesoucí věnec
  const turnY = (y: Profile, s: Stone, n = 28) => m.loft(cx, cz, y, n, s, 0, true);
  turnY([[3.0, 27.0], [2.95, 28.6], [3.05, 28.65], [3.05, 28.85], [2.72, 28.95]], SAND); turnY([[2.72, 28.95], [2.66, 30.3], [2.78, 30.35], [2.78, 30.5], [2.25, 30.55]], SAND); m.loft(cx, cz, [[2.05, 30.5], [2.05, 33.7]], 24, DARK, 0);
  turnY([[2.1, 33.55], [2.62, 33.55], [2.62, 34.35], [2.75, 34.4], [2.8, 34.65], [3.3, 34.72], [3.36, 34.95], [3.3, 35.05], [2.75, 35.15]], CUT); turnY([[2.75, 35.12], [2.7, 35.9], [2.55, 36.4], [2.35, 36.65], [2.1, 36.7]], SAND);
  for (let k = 0; k < 4; k++) {
    const pair = at(cx, 0, cz, k * Math.PI / 2), pier = at(cx, 0, cz, (k + 0.5) * Math.PI / 2);
    block(m, pier, -0.62, 0.62, 30.5, 33.6, 1.9, 2.42, SAND); block(m, pier, -0.42, 0.42, 28.95, 30.6, 2.4, 3.1, CUT); block(m, pier, -0.35, 0.35, 34.3, 35.35, 2.6, 3.42, CUT);
    atlas(m, tr(pier, 0, 30.6, 2.85), 3.4, FIGURE);
    for (const a of [-0.44, 0, 0.44]) { const w = at(cx, 0, cz, k * Math.PI / 2 + a); block(m, w, -0.16, 0.16, 30.5, 33.6, 2.0, 2.5, CUT); m.fine(() => { block(m, w, -0.22, 0.22, 33.2, 33.6, 2.0, 2.6, CUT); for (const u of [-0.08, 0.03]) block(m, w, u, u + 0.05, 31.9, 33.1, 2.5, 2.55, SAND); }); }
    m.fine(() => { for (const y of [31.5, 32.5]) for (const a of [-0.22, 0.22]) block(m, at(cx, 0, cz, k * Math.PI / 2 + a), -0.36, 0.36, y, y + 0.05, 2.0, 2.1, WOOD); });
    // okřídlené kolo na atice
    const c = tr(pair, 0, 35.95, 2.72); m.mesh(new THREE.TorusGeometry(0.36, 0.09, 6, 14), c, FIGURE, true); block(m, pair, -0.2, 0.2, 35.1, 36.85, 2.3, 2.8, CUT);
    for (const q of [-1, 1]) for (let i = 0; i < 4; i++) { const w = at(cx, 0, cz, k * Math.PI / 2 + q * (0.14 + 0.09 * i)).multiply(at(0, 35.5 + i * 0.17, 2.7 - i * 0.02)).multiply(turn(-q * (1.3 - i * 0.15))); m.fine(() => feather(m, w, 0.42, 0.95, 0.1, FIGURE)); m.far(() => bud(m, w, 0.42, 0.9, 0.14, FIGURE)); }
  }
  m.fine(() => {
    // girlanda ovoce kolem hlavy lucerny a zubořez
    for (let i = 0; i < 64; i++) { const a = i / 64 * Math.PI * 2, y = 33.95 - 0.28 * Math.abs(Math.sin(a * 2)), r = 2.72 + 0.06 * (i % 2); m.mesh(new THREE.SphereGeometry(0.18 + 0.03 * (i % 3), 6, 4), at(cx + Math.sin(a) * r, y + 0.1 * (i % 3 - 1), cz + Math.cos(a) * r), FIGURE, true); }
    for (let i = 0; i < 48; i++) block(m, at(cx, 0, cz, i / 48 * Math.PI * 2), -0.08, 0.08, 34.45, 34.7, 2.7, 3.02, CUT);
  });
  m.far(() => m.loft(cx, cz, [[2.7, 33.5], [2.9, 33.8], [2.75, 34.2]], 16, FIGURE, 0, true));
  // skleněná fasetová báň s ocelovými žebry a stožárkem
  const dome: P2[] = [[2.12, 36.68], [2.3, 37.3], [2.12, 38.2], [1.6, 39.0], [0.8, 39.55], [0.35, 39.65]], n = 14; m.loft(cx, cz, dome, n, DOME, 0); m.loft(cx, cz, [[0.35, 39.65], [0, 39.8]], n, STEEL, 0);
  for (let j = 0; j < n; j++) { const a = j / n * Math.PI * 2, P = ([r, y]: P2, b = a) => V(cx + Math.sin(b) * r, y, cz + Math.cos(b) * r); for (let i = 0; i + 1 < dome.length; i++) { m.rod(P(dome[i]), P(dome[i + 1]), 0.045, STEEL, 4); if (i < 5) m.rod(P(dome[i]), P(dome[i], a + Math.PI * 2 / n), 0.035, STEEL, 4); } }
  m.rod(V(cx, 39.6, cz), V(cx, 41.9, cz), 0.05, STEEL, 6, 0.025); m.ball(cx, 41.92, cz, 0.08, GOLD, 8);
}
const square4 = (x: number, z: number, h: number): P2[] => [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]];

// ---- křídla a koncové pavilony -------------------------------------------------------------------------------------
/** arkáda přízemí: okno do haly s klenáky a maskaronem */
function archWindow(m: Mason, f: THREE.Matrix4, x: number, w: number, y: number, h: number, decor: boolean, glass = SHOP): P2[] {
  const o = roundArch(w, h - w / 2, 12), r = pane(m, f, x, y, o, glass, RUSTIC, { bars: [-w * 0.22, w * 0.22], cross: h - w / 2 - 0.1, deep: 0.45 });
  voussoirs(m, f, x, y + h - w / 2, w / 2 + 0.03, w / 2 + 0.75, Math.PI / 2, 9, 0.17, RUSTIC); if (decor) mask(m, tr(f, x, y + h + 0.5, 0.16), 0.45); return r;
}
function wing(m: Mason, e: number): void {
  const cx = e * 45.6, W = 54.6, n = 12, xs = Array.from({ length: n }, (_, i) => -W / 2 + 2.55 + i * 4.5), f = at(cx, 0, -11, Math.PI), low: P2[][] = [], up: P2[][] = [], top = 9.0;
  // nízká přední loď k parku
  xs.forEach((x, i) => { low.push(archWindow(m, f, x, 2.15, 0.7, 3.95, true)); up.push(pane(m, f, x, 6.55, segment(1.9, 1.75, 0.45), lit(i + (e > 0 ? 3 : 0)) ? OFFICE : DARK, WHITE, { bars: [-0.4, 0.4], cross: 1.2 })); m.trim(tr(f, x, 6.55), [[0.95, 0.9], ...segment(1.9, 1.75, 0.45).slice(2), [-0.95, 0.9]], [[0.02, 0], [0.02, 0.07], [0.2, 0.1], [0.24, 0]], TRIM); });
  m.wall(f, slab(W, -m.under, top), [...low, ...up], WHITE); rustic(m, f, -W / 2, W / 2, 0.55, 5.45, xs.flatMap((x, i) => [low[i], shift(span(-1.75, 1.75, 3.5, 5.5), x, 0)]).concat([])); block(m, f, -W / 2, W / 2, 0, 0.55, 0, 0.16, RUSTIC);
  block(m, f, -W / 2, W / 2, 5.5, 5.75, 0, 0.22, TRIM); block(m, f, -W / 2, W / 2, 5.75, 5.98, 0, 0.38, TRIM);
  m.fine(() => { for (const x of xs) { for (const q of [-1, 1]) { block(m, f, x + q * 2.25 - 0.18, x + q * 2.25 + 0.18, 6, 6.6, 0, 0.32, TRIM); for (const u of [-0.12, 0, 0.12]) block(m, f, x + q * 2.0 + u - 0.035, x + q * 2.0 + u + 0.035, 7.4 + Math.abs(u) * 2, 8.5, 0, 0.06, STUCCO); } } });
  m.box(cx, -7.4, W, 7.15, top - 0.05, top, WHITE); m.trim(f, [[W / 2, top], [-W / 2, top]], [[0.4, -0.2], [0.4, 0.4], [0.3, 0.45], [0.12, 0.42], [0.02, 0.18], [-0.1, 0.1], [-0.1, 0]], TRIM);
  m.fine(() => { for (let i = 0; i < 90; i++) { const x = -W / 2 + (i + 0.5) * W / 90; bar(m, f, x - 0.09, x + 0.09, top - 0.02, top + 0.16, 0, 0.26, TRIM); } });
  { const a = cx - W / 2, b = cx + W / 2, y0 = top + 0.4, y1 = 11.3, z0 = -11.2, z1 = -3.85; m.quad(V(a, y0, z0), V(a, y1, z1), V(b, y1, z1), V(b, y0, z0), TILE); }
  // vyšší tělo k nástupištím
  const z0 = -3.9, z1 = 13.7, g = at(cx, 0, z0, Math.PI), back = at(cx, 0, z1), hi: P2[][] = xs.map((x, i) => pane(m, g, x, 11.65, slab(1.7, 0, 1.55), lit(i + 5) ? OFFICE : DARK, WHITE, { bars: [-0.3, 0.3] })), rear: P2[][] = [];
  m.wall(g, slab(W, 9, 13.9), hi, WHITE); xs.forEach((x, i) => { rear.push(archWindow(m, back, x, 2.1, 0.7, 3.8, false), pane(m, back, x, 7.6, slab(1.7, 0, 2.3), lit(i + 9) ? OFFICE : DARK, WHITE, { cross: 1.5 })); }); m.wall(back, slab(W, -m.under, 13.9), rear, WHITE);
  for (const q of [-1, 1]) m.wall(at(cx + q * W / 2, 0, (z0 + z1) / 2, q * Math.PI / 2), slab(z1 - z0, -m.under, 13.9), [], WHITE);
  m.course([[cx - W / 2, z0], [cx + W / 2, z0], [cx + W / 2, z1], [cx - W / 2, z1]], LEDGE, 13.5, TRIM); hipRoof(m, cx, (z0 + z1) / 2, W + 0.8, z1 - z0 + 0.8, W - 14, 13.9, 18, TILE);
  for (const x of [-18, -6, 7, 19]) { chimney(m, cx + x, 2.6, 15.6, 19.2, 1.7, 0.8); }
}
function chimney(m: Mason, x: number, z: number, y0: number, y1: number, w: number, d: number): void { m.box(x, z, w, d, y0, y1, BRICK); m.box(x, z, w + 0.2, d + 0.2, y1 - 0.28, y1, BRICK); m.fine(() => { for (const u of [-0.3, 0.3]) m.loft(x + u * w, z, [[0.16, y1], [0.14, y1 + 0.35]], 8, { color: '#7a4a38' }, 0, true); }); }

/** patrová fasáda pavilonu: bosované přízemí, cihlová pole mezi bílými pilíři a střední rizalit */
function pavilionFace(m: Mason, f: THREE.Matrix4, w: number, seed: number, front: boolean, rear = false): void {
  const R = 3.1, holes: P2[][] = [], low: P2[][] = [], brick: P2[][] = [], wall = f, top = 22.0, flank = w / 2 - R, n = flank > 12 ? 3 : 2, xs = [-1, 1].flatMap((e) => Array.from({ length: n }, (_, i) => e * (R + (i + 0.5) * flank / n)));
  const inside: [number, P2[]][] = [];
  xs.forEach((x, i) => {
    const k = seed + i * 3; low.push(archWindow(m, wall, x, Math.min(2.3, flank / n - 1.6), 0.7, 4.0, front)); holes.push(pane(m, wall, x, 7.1, segment(2.2, 2.45, 0.5), lit(k) ? OFFICE : DARK, WHITE, { bars: [-0.45, 0.45], cross: 1.65 }));
    const fw = flank / n - 0.9, field = span(x - fw / 2, x + fw / 2, 11.0, 19.9); brick.push(field);
    for (const q of [-0.23, 0.23]) { inside.push([i, pane(m, tr(wall, 0, 0, 0.02), x + q * fw, 11.9, slab(1.15, 0, 2.5), lit(k + 1 + (q > 0 ? 4 : 0)) ? OFFICE : DARK, WHITE, { cross: 1.7, deep: 0.28 })], [i, pane(m, tr(wall, 0, 0, 0.02), x + q * fw, 16.9, slab(1.1, 0, 2.1), lit(k + 2 + (q > 0 ? 5 : 0)) ? OFFICE : DARK, WHITE, { cross: 1.4, deep: 0.28 })]); }
    block(m, wall, x - 1.5, x + 1.5, 10.1, 10.3, 0, 0.3, TRIM); if (!rear) mask(m, tr(wall, x, 9.95, 0.02), 0.34);
  });
  brick.forEach((o, i) => { m.reveal(wall, o, 0, -0.07, WHITE); const h = inside.filter(([k]) => k === i).map(([, q]) => q); m.wall(wall, o, h, BRICK, -0.07); for (const q of h) { const x0 = q[0][0], x1 = q[1][0], y0 = q[0][1], y1 = q[2][1], p = tr(wall, 0, 0); m.plate(p, span(x0 - 0.2, x1 + 0.2, y0 - 0.15, y1 + 0.28), [q], -0.07, 0.02, WHITE); m.trim(p, span(x0 - 0.2, x1 + 0.2, y0 - 0.15, y1 + 0.28), [[0, -0.07], [0, 0.02]], WHITE, true); } block(m, wall, o[0][0], o[1][0], 15.6, 15.9, -0.07, 0.12, TRIM); });
  // rizalit: kulaté okno nebo dveře, trojdílná schodišťová okna
  const stair = (y: number, h: number, r: number) => holes.push(pane(m, wall, 0, y, segment(3.0, h, r), lit(seed + Math.round(y)) || y < 12 ? OFFICE : DARK, WHITE, { bars: [-0.55, 0.55], cross: h * 0.66, deep: 0.45 }));
  if (front) low.push(archWindow(m, wall, 0, 2.7, 0.2, 4.5, true)); else holes.push(pane(m, wall, 0, 1.2, shift(ellipse(0, 0, 1.35, 1.35, 24), 0, 1.35), SHOP, RUSTIC, { bars: [-0.45, 0.45], sill: false }));
  stair(7.3, 1.7, 0.45); stair(11.0, 3.5, 0.55); stair(15.9, 2.6, 0.02); for (const x of [-0.85, 0.85]) holes.push(pane(m, wall, x, 19.9, slab(1.3, 0, 0.95), DARK, WHITE, { bars: [] }));
  m.wall(wall, slab(w, -m.under, top), [...low, ...holes, ...brick], WHITE);
  rustic(m, wall, -w / 2, w / 2, 0.55, 5.9, [...low, ...holes, ...[...xs, ...(front ? [0] : [])].map((x) => span(x - 1.85, x + 1.85, 3.3, 5.5))]); block(m, wall, -w / 2, w / 2, 0, 0.55, 0, 0.16, RUSTIC); block(m, wall, -w / 2, w / 2, 5.95, 6.15, 0, 0.2, TRIM); block(m, wall, -w / 2, w / 2, 6.15, 6.4, 0, 0.36, TRIM);
  joints(m, wall, -w / 2, w / 2, 6.4, 21.2, [...holes, ...brick], 0.72);
  for (const e of [-1, 1]) for (const [a, b] of [[R - 0.75, R], [w / 2 - 0.8, w / 2]] as const) { const [x0, x1] = e > 0 ? [a, b] : [-b, -a]; block(m, wall, x0, x1, 6.5, 21.2, 0, 0.13, TRIM); joints(m, tr(wall, 0, 0, 0.13), x0, x1, 6.5, 21.2, [], 0.72); }
  if (front) for (const e of [-1, 1]) for (const x of [R - 0.37]) m.fine(() => { for (const u of [-0.18, 0, 0.18]) block(m, wall, e * x + u - 0.05, e * x + u + 0.05, 17.6 + Math.abs(u) * 2, 20.4, 0.13, 0.22, STUCCO); });
  // segmentový štítek nad rizalitem
  const gable: P2[] = segment(2 * R + 0.8, 1.5, 1.1, 12); m.plate(tr(wall, 0, 22.3, 0.35), gable, [], -1.2, 0.02, WHITE); m.trim(tr(wall, 0, 22.3, 0.35), gable.slice(2), [[0, -1.2], [0.16, -1.2], [0.22, 0.25], [0.04, 0.3], [-0.05, 0.12], [-0.05, 0]], TRIM); mask(m, tr(wall, 0, 23.0, 0.37), 0.62, STUCCO, 2);
}
function pavilion(m: Mason, st: Statues, e: number): void {
  const cx = e * 90.8, W = 35.6, D = 24, half: P2 = [W / 2, D / 2], sides = faces(cx - half[0], cx + half[0], -half[1], half[1]);
  sides.forEach(({ m: f, w }, i) => { if (i === (e > 0 ? 3 : 1)) { const h: P2[][] = []; for (const x of [-8, -4, 4, 8]) for (const y of [15, 18.6]) h.push(pane(m, f, x, y, slab(1.2, 0, 2), DARK, WHITE)); m.wall(f, slab(w, -m.under, 22), h, WHITE); joints(m, f, -w / 2, w / 2, 14, 21.2, h); } else pavilionFace(m, f, w, i * 5 + (e > 0 ? 2 : 0), i === 2, i === 0); });
  const plan: P2[] = [[cx - half[0], -half[1]], [cx + half[0], -half[1]], [cx + half[0], half[1]], [cx - half[0], half[1]]];
  m.course(plan, [[0, 0], [0.12, 0.05], [0.16, 0.3], [0.55, 0.4], [0.85, 0.6], [0.95, 0.85], [0.9, 0.95], [-0.2, 1.0]], 21.5, TRIM); m.fine(() => { for (const { m: f, w } of sides) { const n = Math.round(w / 0.55); for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n; bar(m, f, x - 0.13, x + 0.13, 21.7, 22.0, 0.1, 0.5, TRIM); } } });
  hipRoof(m, cx, 0, W + 1.7, D + 1.7, 12, 22.42, 27.8, TILE);
  for (const [x, z] of [[-9, -5.6], [9, -5.6], [-9, 5.6], [9, 5.6]]) chimney(m, cx + x, z, 23.5, 28.6, 2.2, 0.95);
  for (const x of [-half[0] + 0.6, half[0] - 0.6]) for (const z of [-half[1] + 0.6, half[1] - 0.6]) eagle(m, at(cx + x, 22.4, z, Math.atan2(x, z)), 1.3, FIGURE, 0.5);
  // prosklená nástavba uprostřed střechy
  const sx = e * 88.2, box = faces(sx - 4.8, sx + 4.8, -3.8, 5); for (const { m: f, w } of box) { const n = Math.floor(w / 2.1), h = Array.from({ length: n }, (_, i) => pane(m, f, (i - (n - 1) / 2) * 2.05, 27.75, slab(1.35, 0, 1.5), DARK, WHITE)); m.wall(f, slab(w, 24, 29.9), h, WHITE); } m.course([[sx - 4.8, -3.8], [sx + 4.8, -3.8], [sx + 4.8, 5], [sx - 4.8, 5]], LEDGE, 29.55, TRIM); hipRoof(m, sx, 0.6, 10.3, 9.5, 5, 29.95, 32.6, TILE);
  endTower(m, st, e);
}
/** nárožní věže jsou na rozdíl od hlavních zčernalé (snímek z 8. 8. 2017, docs/visuals/kolejova-hala.md) */
const SOOTY: Stone = { color: '#75695a', kind: KIND.ashlar, soot: 0.4 }, SOOTY_CUT: Stone = { color: '#7d7160', soot: 0.4 };
/** hodinová věž v čele pavilonu: pískovec s cihlou, čtyři ciferníky, nárožní válce s koulemi a sousoší */
function endTower(m: Mason, st: Statues, e: number): void {
  const cx = e * 104.6, cz = 1, H = 3.2, y0 = 22, y1 = 33.2, id = e > 0 ? 'fantaPS' : 'fantaPJ';
  faces(cx - H, cx + H, cz - H, cz + H).forEach(({ m: f, w }, i) => {
    const h = [-0.78, 0.78].map((x) => pane(m, f, x, 24.6, roundArch(1.2, 1.7, 8), DARK, SOOTY, { cross: 1.5, deep: 0.35 })); m.wall(f, slab(w, y0, y1), h, SOOTY);
    m.fine(() => { for (const q of [-1, 1]) for (const [a, b] of [[23.4, 24.4], [25.0, 26.1], [26.7, 27.5], [29.0, 30.1], [30.7, 31.6]]) block(m, f, q * 2.2 - 0.62, q * 2.2 + 0.62, a, b, 0, 0.03, BRICK); });
    block(m, f, -1.9, 1.9, 24.15, 24.45, 0, 0.75, SOOTY_CUT); for (const q of [-1.4, 0, 1.4]) block(m, f, q - 0.14, q + 0.14, 23.5, 24.15, 0, 0.55, SOOTY_CUT); m.fine(() => { for (let k = 0; k <= 12; k++) m.rod(V(-1.8 + k * 0.3, 24.45, 0.7).applyMatrix4(f), V(-1.8 + k * 0.3, 25.25, 0.7).applyMatrix4(f), 0.015, GREEN, 4); }); block(m, f, -1.85, 1.85, 25.22, 25.29, 0.66, 0.74, GREEN);
    block(m, f, -2.1, 2.1, 27.75, 28.0, 0, 0.6, TILE); block(m, f, -2.0, 2.0, 27.5, 27.75, 0, 0.35, SOOTY_CUT);
    m.trim(tr(f, 0, 30.1), ellipse(0, 0, 1.45, 1.45, 28), [[0, 0], [0, 0.16], [0.3, 0.22], [0.42, 0.1], [0.42, 0]], SOOTY_CUT, true); clock(m, tr(f, 0, 30.1, 0.08), 1.35, `${id}${i}`, true, SOOTY_CUT);
    m.trim(f, [[2.1, 32.2], [1.2, 32.9], [0, 33.15], [-1.2, 32.9], [-2.1, 32.2]], [[0, 0], [0, 0.3], [0.18, 0.36], [0.24, 0]], SOOTY_CUT); eagle(m, tr(f, 0, 33.4, -0.15), 1.05, FIGURE, 0.6);
  });
  m.course(square4(cx, cz, H), LEDGE, y1 - 0.2, SOOTY_CUT);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x = cx + sx * (H - 0.45), z = cz + sz * (H - 0.45); m.loft(x, z, [[0.62, 31.8], [0.62, 34.1], [0.78, 34.2], [0.78, 34.4], [0.5, 34.5]], 14, SOOTY_CUT, 0, true); m.ball(x, 34.75, z, 0.5, SOOTY_CUT, 12, 0.75); }
  m.loft(cx, cz, [[2.65, y1 + 0.2], [2.55, 35.2], [2.15, 36.4], [1.5, 37.1], [0.8, 37.35], [0, 37.4]], 20, SOOTY, 0, true);
  if (e > 0) for (const q of [-1, 1]) { figure(m, st, 'viktorie', at(cx, 36.4, cz + q * 1.55, q > 0 ? Math.PI : 0).multiply(new THREE.Matrix4().makeScale(1.0, 1.0, 1.0)), 2.2, FIGURE); }
  if (e > 0) { m.ball(cx, 37.9, cz, 0.62, FIGURE, 14); return; }
  // jižní věž nese zlacená křídla kola
  m.mesh(new THREE.TorusGeometry(0.42, 0.1, 6, 16), at(cx, 37.75, cz, Math.PI / 2), FIGURE, true);
  for (const q of [-1, 1]) for (let i = 0; i < 6; i++) for (const face of [0, Math.PI]) { const u = at(cx, 37.5 + i * 0.09, cz, Math.PI / 2 + face).multiply(at((face ? -q : q) * (0.3 + i * 0.05), 0, 0.03)).multiply(turn((face ? q : -q) * (1.25 - i * 0.15))); leaf(m, u, 0.42, 1.15 + i * 0.16, 0.14, GOLD); }
}

export function fantaStation(m: Mason, st: Statues): void {
  hall(m); for (const e of [-1, 1]) { tower(m, st, e); wing(m, e); pavilion(m, st, e); }
}
