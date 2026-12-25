// Letohrádek královny Anny v Ultra (Paolo della Stella a Bonifác Wohlmut, 1538–1565): arkáda s křížovými klenbami,
// hlavice s volutami, reliéfy nad sloupy, vlys s rozvilinami, prolamovaná atika, patro s nikami a měděný kýl. Rozměry
// a vstup sdílí s běžným modelem (src/world/belvedere.ts), členění podle fotografií. Figurální pole jsou obecná, znaky
// v nárožích nahrazuje rostlinný motiv.
import * as THREE from 'three';
import { AXIS, BAYS, CORE, EAVES, ENTRY, KEEL, OPENINGS, TERRACE, upperNiche } from '../../belvedere';
import { slab } from './gothic';
import { KIND, LAYER, at, jambs, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, leaf, turned, volute } from './ornament';
import { V, block, bud, tr } from './palace';

type M4 = THREE.Matrix4;
const SHAFT: Stone = { color: '#cfc3ae', soot: 0.1 }, ARCH: Stone = { color: '#d8c6a4', soot: 0.12 }, CARVED: Stone = { color: '#c2a883', soot: 0.24 }, CAP: Stone = { color: '#8f8471', soot: 0.34 };
const RAIL: Stone = { color: '#77726a', soot: 0.36 }, PEDESTAL: Stone = { color: '#a8906e', soot: 0.3 }, BELLY: Stone = { color: '#cbb491', soot: 0.06 }, ATTIC: Stone = { color: '#8d7d68', soot: 0.32 };
const PLASTER: Stone = { color: '#ead9b6', layer: LAYER.stucco, rough: 0.94, soot: 0.04 }, VAULT: Stone = { color: '#dfcfae', layer: LAYER.stucco, rough: 0.95, shade: 0.85 }, PLINTH: Stone = { color: '#c4beb0', layer: LAYER.stucco, rough: 0.95, soot: 0.3 };
const PATINA: Stone = { color: '#8cc4b2', layer: LAYER.copper }, RIB: Stone = { ...PATINA, color: '#7ab3a2' }, GUTTER: Stone = { color: '#474a45', kind: KIND.paint, rough: 0.6 }, IRON: Stone = { color: '#3c3a37', kind: KIND.paint, rough: 0.7 };
const GLASS: Stone = { color: '#3f4a4d', kind: KIND.pane, rough: 0.12 }, SHUT: Stone = { color: '#a5a7a2', kind: KIND.paint, rough: 0.7 }, FRAME_WOOD: Stone = { color: '#c3c2ba', kind: KIND.paint, rough: 0.7 }, LOUVRE: Stone = { color: '#927055', layer: LAYER.wood, kind: KIND.louvre, rough: 0.7 };

/** patka oblouků, poloměr a tloušťka arkády */
const SPRING = 4.3, R = 1.72, T = 0.31, ARCH_TOP = 6.2;
const HOOD: Profile = [[0, 0], [0.05, 0.04], [0.06, 0.16], [0.14, 0.2], [0.15, 0.34], [0.22, 0.38], [0.25, 0]];
const SURROUND: Profile = [[0, 0], [0, 0.07], [0.07, 0.07], [0.09, 0.1], [0.19, 0.1], [0.22, 0.14], [0.26, 0.13], [0.28, 0]];

interface Side { f: M4; len: number; bays: number; end: boolean; garden: boolean }
/** strany arkády: počátek uprostřed osy sloupů, x doprava při pohledu zvenku, z ven */
const SIDES: Side[] = [0, 1, 2, 3].map((i) => {
  const end = i % 2 === 1;
  return { f: at(i === 1 ? AXIS.x : i === 3 ? -AXIS.x : 0, 0, i === 0 ? AXIS.z : i === 2 ? -AXIS.z : 0, i * Math.PI / 2), len: end ? 2 * AXIS.z : 2 * AXIS.x, bays: end ? BAYS.end : BAYS.long, end, garden: i === 0 };
});

/** jednoduchý generátor, aby se pole reliéfů neopakovala */
const roll = (n: number): number => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

// ---- reliéfy --------------------------------------------------------------------------------------------------------
/** zploštělá oblina vystupující z líce */
function lump(m: Mason, f: M4, x: number, y: number, rx: number, ry: number, rz: number, tilt = 0, s = CARVED, seg = 7): void {
  m.mesh(new THREE.SphereGeometry(1, seg, seg - 1), tr(f, x, y).multiply(new THREE.Matrix4().makeRotationZ(tilt)).multiply(new THREE.Matrix4().makeScale(rx, ry, rz)), s, true);
}
function limb(m: Mason, f: M4, a: P2, b: P2, r: number, z = 0.03, s = CARVED): void { m.rod(V(a[0], a[1], z).applyMatrix4(f), V(b[0], b[1], z).applyMatrix4(f), r, s, 5, r * 0.75); }
/** stojící nebo kráčející postava výšky h, paty v počátku */
function figure(m: Mason, f: M4, x: number, y: number, h: number, seed: number, s = CARVED): void {
  const g = tr(f, x, y), dir = roll(seed) > 0.5 ? 1 : -1, step = 0.08 + 0.12 * roll(seed + 1), lean = (roll(seed + 2) - 0.5) * 0.12, hip: P2 = [0, h * 0.47], neck: P2 = [lean * h, h * 0.8];
  for (const e of [-1, 1]) {
    const knee: P2 = [e * step * h * 0.6 + dir * 0.04 * h, h * 0.25], up = roll(seed + 3 + e) > 0.45 ? 0.16 : -0.14, elbow: P2 = [neck[0] + e * h * 0.17, neck[1] - h * 0.1];
    limb(m, g, hip, knee, h * 0.06, 0.03, s); limb(m, g, knee, [e * step * h, 0.01], h * 0.042, 0.025, s);
    limb(m, g, [neck[0] + e * h * 0.08, neck[1] - h * 0.02], elbow, h * 0.038, 0.035, s); limb(m, g, elbow, [elbow[0] + e * h * 0.08, elbow[1] + up * h], h * 0.03, 0.04, s);
  }
  lump(m, g, lean * h * 0.5, h * 0.64, h * 0.1, h * 0.19, 0.06, -lean, s); lump(m, g, neck[0] + dir * 0.02 * h, h * 0.91, h * 0.065, h * 0.085, 0.055, 0, s);
  // plášť splývající za postavou
  for (const k of [0.1, 0.17]) limb(m, g, [neck[0] - dir * 0.06 * h, h * 0.78], [-dir * k * h - dir * 0.08 * h, h * 0.3], h * 0.028, 0.008, s);
}
function tree(m: Mason, f: M4, x: number, y: number, h: number, seed: number): void {
  limb(m, f, [x, y], [x + 0.03, y + h * 0.7], 0.022, 0.015);
  for (let i = 0; i < 6; i++) { const a = (i / 6 + roll(seed + i) * 0.1) * Math.PI * 2; bud(m, tr(f, x + 0.02 + Math.cos(a) * 0.05, y + h * 0.72 + Math.sin(a) * 0.05).multiply(new THREE.Matrix4().makeRotationZ(a - Math.PI / 2)), 0.09, 0.15, 0.05, CARVED); }
}
/** obdélné pole nad sloupem: rám, dvě postavy a strom */
function scene(m: Mason, f: M4, w: number, h: number, seed: number): void {
  m.trim(f, slab(w, 0, h), [[0, 0], [0, 0.05], [0.035, 0.06], [0.05, 0.03], [0.06, 0]], ARCH, true);
  m.panel(f, slab(w, 0, h), 0.012, CARVED);
  const g = tr(f, 0, 0.03, 0.012), flip = roll(seed) > 0.5 ? 1 : -1;
  figure(m, g, -flip * w * 0.2, 0, h * 0.82, seed * 3 + 1); figure(m, g, flip * w * 0.14, 0, h * (0.66 + 0.18 * roll(seed + 9)), seed * 3 + 2);
  tree(m, g, flip * w * 0.38, 0, h * 0.95, seed); if (roll(seed + 4) > 0.5) tree(m, g, -flip * w * 0.41, 0, h * 0.8, seed + 5);
  block(m, g, -w / 2 + 0.03, w / 2 - 0.03, -0.03, 0.01, 0, 0.05, CARVED);
}
/** rostlinná kartuš v nároží, bez znaku */
function cartouche(m: Mason, f: M4): void {
  lump(m, f, 0, 0.42, 0.17, 0.24, 0.07);
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; leaf(m, tr(f, Math.sin(a) * 0.17, 0.42 + Math.cos(a) * 0.24).multiply(new THREE.Matrix4().makeRotationZ(-a)), 0.19, 0.24, 0.11, CARVED); }
}
/** vlys: spirály s růžicí a listy v cviklech */
function rinceau(m: Mason, f: M4, x0: number, x1: number, y: number, h: number): void {
  const n = Math.round((x1 - x0) / (h * 1.1)), p = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * p, e = i % 2 ? 1 : -1, g = tr(f, x, y + h / 2);
    volute(m, g, h * 0.47, 0.04, CARVED, 1.3, e);
    for (let k = 0; k < 5; k++) bud(m, g.clone().multiply(new THREE.Matrix4().makeRotationZ(k * Math.PI * 0.4)).multiply(at(0, 0.005, 0.01)), h * 0.12, h * 0.2, 0.05, CARVED);
    // listy vyplňují mezery mezi kruhy nahoře i dole
    for (const [q, v, a, l] of [[0.5, 0.42, 2.5, 0.34], [0.5, 0.42, 3.7, 0.34], [0.5, -0.42, 0.7, 0.34], [0.5, -0.42, -0.7, 0.34], [0.5, 0.1, e * 0.5, 0.42], [0, 0.3, -e * 1.4, 0.3]] as const) bud(m, tr(g, q * p, v * h).multiply(new THREE.Matrix4().makeRotationZ(a)), h * 0.2, h * l, 0.055, CARVED);
  }
}

// ---- ochoz ----------------------------------------------------------------------------------------------------------
/** hlavice: krček, vejcovec, čtyři nárožní voluty s listem, feston a abakus */
function capital(m: Mason, f: M4, r: number, y0: number, y1: number): void {
  const p = V(0, 0, 0).applyMatrix4(f), h = y1 - y0, half = 0.41;
  turned(m, p.x, p.z, y0, [[r, 0], [r * 1.14, 0.02], [r * 1.16, 0.05], [r * 1.02, 0.08], [r * 1.02, h * 0.45], [r * 1.3, h * 0.68], [r * 1.24, h * 0.8]], CAP, 18);
  m.fine(() => {
    for (let i = 0; i < 4; i++) {
      const d = f.clone().multiply(at(0, y0 + h * 0.56, 0, (i + 0.5) * Math.PI / 2)), q = f.clone().multiply(at(0, y0, 0, i * Math.PI / 2));
      for (const e of [-1, 1]) volute(m, d.clone().multiply(at(0, 0, half * 1.16)).multiply(new THREE.Matrix4().makeRotationY(e * 0.78)).multiply(at(-e * 0.05, 0, 0.0)), 0.125, 0.05, CAP, 1.6, e);
      leaf(m, d.clone().multiply(at(0, -h * 0.48, r * 1.0)), 0.2, h * 0.55, 0.2, CAP);
      for (let k = -2; k <= 2; k++) lump(m, tr(q, k * 0.085, h * (0.36 + 0.05 * k * k), r * 1.18), 0, 0, 0.055, 0.06, 0.055, 0, CAP, 5);
      for (const k of [-0.16, 0, 0.16]) lump(m, tr(q, k, h * 0.76, r * 1.26), 0, 0, 0.05, 0.065, 0.05, 0, CAP, 5);
    }
  });
  m.far(() => m.loft(p.x, p.z, [[r * 1.1, y0 + 0.05], [0.52, y1 - 0.09]], 4, CAP, Math.PI / 4));
  m.course(rect(p.x, p.z, half * 2, half * 2), [[-0.05, -0.02], [0, 0], [0.02, 0.04], [0.02, 0.09], [-half, 0.09]], y1 - 0.09, CAP);
}
function column(m: Mason, f: M4, seed: number): void {
  const p = V(0, 0, 0).applyMatrix4(f), plan = (w: number): P2[] => rect(p.x, p.z, w, w);
  m.prism(plan(0.86), 0, 1.0, PEDESTAL, false);
  m.course(plan(0.86), [[0.09, 0], [0.09, 0.14], [0.07, 0.17], [0.03, 0.24], [0, 0.26]], 0, RAIL); m.course(plan(0.86), [[0, 0], [0.03, 0.02], [0.08, 0.06], [0.09, 0.14], [-0.4, 0.14]], 0.98, RAIL);
  m.fine(() => { const g = tr(f, 0, 0.3, 0.43); m.trim(g, slab(0.6, 0, 0.62), [[0, 0], [0, 0.02], [0.03, 0.03], [0.05, 0]], PEDESTAL, true); figure(m, tr(g, 0, 0.03), -0.1, 0, 0.52, seed + 40, PEDESTAL); lump(m, g, 0.17, 0.2, 0.08, 0.16, 0.05, 0.3, PEDESTAL); });
  const y = 1.12, r = 0.33; m.box(p.x, p.z, 0.94, 0.94, y - 0.005, y + 0.06, RAIL); turned(m, p.x, p.z, y + 0.06, ATTIC_BASE, RAIL, 16, r);
  // dřík se mírně zužuje v horních dvou třetinách
  turned(m, p.x, p.z, 0, [[r, 1.46], [r, 2.2], [r * 0.965, 3.0], [r * 0.88, 3.86]], SHAFT, 22);
  capital(m, f, r * 0.88, 3.86, SPRING);
}
/** dvojitá kuželka: dvě břicha spojená prstencem */
const DOUBLE: P2[] = [[0.085, 0], [0.085, 0.03], [0.05, 0.1], [0.082, 0.3], [0.064, 0.42], [0.086, 0.45], [0.062, 0.5], [0.088, 0.63], [0.056, 0.85], [0.05, 0.92], [0.085, 1]];
/** balustráda pole mezi sloupy s pilířkem uprostřed */
function parapet(m: Mason, f: M4, pitch: number, seed: number): void {
  const a = 0.43, b = pitch / 2 - 0.13, y0 = 0.24, y1 = 0.92, w = (b - a) / 6;
  block(m, f, a, pitch - a, 0, 0.17, -0.2, 0.22, RAIL); block(m, f, a, pitch - a, 0.17, y0, -0.17, 0.18, RAIL);
  const back = f.clone().multiply(at(pitch, 0, 0, Math.PI));
  block(m, back, a, pitch - a, 0, y0, -0.1, 0.18, RAIL);
  for (const g of [f, back]) { block(m, g, a, pitch - a, y1, 0.98, 0, 0.14, RAIL); block(m, g, a, pitch - a, 0.98, 1.09, 0, 0.21, RAIL); }
  block(m, f, a, pitch - a, 1.05, 1.0901, -0.2, 0.2, RAIL);
  for (const g of [f, back]) block(m, g, pitch / 2 - 0.13, pitch / 2 + 0.13, y0, y1, 0, 0.14, PEDESTAL);
  m.fine(() => {
    figure(m, tr(f, pitch / 2, y0, 0.14), 0, 0.05, 0.54, seed + 80, BELLY);
    const h = y1 - y0;
    for (let k = 0; k < 6; k++) for (const x of [a + (k + 0.5) * w, pitch - a - (k + 0.5) * w]) { const p = V(x, 0, 0).applyMatrix4(f); m.loft(p.x, p.z, DOUBLE.map(([r, t]): P2 => [r, y0 + t * h]), 7, BELLY, 0, true); }
  });
  m.far(() => { for (const g of [f, back]) m.panel(g, [[a, y0], [pitch - a, y0], [pitch - a, y1], [a, y1]], 0.02, { ...BELLY, ao: 0.6 }); });
}
/** jedno pole arkády: líc, rub a oblouk; `lo`/`hi` protáhnou krajní cvikl k nároží */
function arch(m: Mason, f: M4, p: number, lo: number, hi: number): void {
  const n = 20, o: P2[] = Array.from({ length: n + 1 }, (_, i) => { const a = Math.PI * i / n; return [Math.cos(a) * R, SPRING + Math.sin(a) * R] as P2; });
  const face = (l: number, r: number): P2[] => [[-p / 2 - l, SPRING], ...[...o].reverse(), [p / 2 + r, SPRING], [p / 2 + r, ARCH_TOP], [-p / 2 - l, ARCH_TOP]];
  m.panel(f, face(lo, hi), T, ARCH); m.panel(f.clone().multiply(at(0, 0, 0, Math.PI)), face(-hi, -lo), T, VAULT);
  for (let i = 0; i < n; i++) { const [a, b] = [o[i], o[i + 1]]; m.quad(V(a[0], a[1], T).applyMatrix4(f), V(b[0], b[1], T).applyMatrix4(f), V(b[0], b[1], -T).applyMatrix4(f), V(a[0], a[1], -T).applyMatrix4(f), ARCH); }
  m.trim(tr(f, 0, 0, T), o, [[0, 0], [0, 0.04], [0.07, 0.04], [0.08, 0.06], [0.15, 0.06], [0.17, 0.09], [0.2, 0.08], [0.2, 0]], ARCH);
  // patky oblouku na abaku
  for (const e of [-1, 1]) block(m, f, e < 0 ? -p / 2 : R, e < 0 ? -R : p / 2, SPRING, SPRING + 0.14, -T - 0.02, T + 0.05, ARCH);
}
/** křížová klenba nad obdélníkem: výš je vždy vyšší z obou valených kleneb */
function groin(m: Mason, x0: number, x1: number, z0: number, z1: number): void {
  const n = 12, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, a = (x1 - x0) / 2, b = (z1 - z0) / 2, rise = 1.82, u = (i: number) => -Math.cos(Math.PI * i / n);
  const P = (i: number, j: number) => { const p = u(i), q = u(j); return V(cx + p * a, SPRING + rise * Math.sqrt(Math.max(0, 1 - Math.min(p * p, q * q))), cz + q * b); };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const alongX = Math.abs(u(i) + u(i + 1)) <= Math.abs(u(j) + u(j + 1)), N = (k: number, l: number) => (alongX ? V(-u(k) * rise, -Math.sqrt(1 - u(k) ** 2) * a - 1e-3, 0) : V(0, -Math.sqrt(1 - u(l) ** 2) * b - 1e-3, -u(l) * rise)).normalize();
    // úhlopříčka buňky leží v hraně klenby
    const c: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], t = (i < n / 2) === (j < n / 2) ? [[0, 1, 2], [0, 2, 3]] : [[1, 2, 3], [1, 3, 0]];
    for (const q of t) {
      const mid = q.reduce((s, k) => { s[0] += u(c[k][0]); s[1] += u(c[k][1]); return s; }, [0, 0]), ax = i === j || i + j === n - 1 ? Math.abs(mid[0]) < Math.abs(mid[1]) : alongX;
      const nn = (k: number, l: number) => (ax ? V(-u(k) * rise, -Math.sqrt(Math.max(0, 1 - u(k) ** 2)) * a - 1e-3, 0) : V(0, -Math.sqrt(Math.max(0, 1 - u(l) ** 2)) * b - 1e-3, -u(l) * rise)).normalize();
      m.tri(P(...c[q[0]]), P(...c[q[1]]), P(...c[q[2]]), VAULT, i === j || i + j === n - 1 ? [nn(...c[q[0]]), nn(...c[q[1]]), nn(...c[q[2]])] : [N(...c[q[0]]), N(...c[q[1]]), N(...c[q[2]])]);
    }
  }
}
function vaults(m: Mason): void {
  const p = 2 * AXIS.x / BAYS.long, xs = Array.from({ length: BAYS.long - 1 }, (_, i) => -AXIS.x + (i + 1) * p), ex = CORE.x, ez = CORE.z, ox = AXIS.x - T + 0.02, oz = AXIS.z - T + 0.02;
  for (const s of [-1, 1]) {
    const z: P2 = s > 0 ? [ez, oz] : [-oz, -ez], x: P2 = s > 0 ? [ex, ox] : [-ox, -ex];
    for (let i = 0; i + 1 < xs.length; i++) groin(m, xs[i], xs[i + 1], ...z);
    for (const [a, b] of [[-ez, -2.1], [-2.1, 2.1], [2.1, ez]]) groin(m, ...x, a, b);
    groin(m, -ox, xs[0], ...z); groin(m, xs[xs.length - 1], ox, ...z);
  }
}
/** dlažba ochozu z pískovcových desek */
function paving(m: Mason): void {
  const X = 27.55, Z = 11.08, d = 0.72, tones = ['#b3aa9a', '#a59c8d', '#bdb3a0', '#aaa092', '#b7a78f'];
  m.box(0, 0, 2 * X, 2 * Z, -0.3, -0.02, { ...RAIL, color: '#6f675b' });
  for (let j = 0; j * d < 2 * Z - 0.01; j++) {
    const z0 = -Z + j * d, z1 = Math.min(Z, z0 + d), inside = z1 > -CORE.z + 0.1 && z0 < CORE.z - 0.1;
    for (const [a, b] of inside ? [[-X, -CORE.x + 0.02], [CORE.x - 0.02, X]] : [[-X, X]]) for (let x = a, i = 0; x < b - 0.01; i++) {
      const w = 0.75 + 0.55 * roll(j * 91 + i), e = b - x - w < 0.4 ? b : x + w, g = 0.006, s: Stone = { color: tones[Math.floor(roll(j * 37 + i * 7) * 5)], rough: 0.86, soot: 0.04 + 0.1 * roll(j * 13 + i) };
      m.quad(V(x + g, 0, z1 - g), V(e - g, 0, z1 - g), V(e - g, 0, z0 + g), V(x + g, 0, z0 + g), s); x = e;
    }
  }
}

// ---- kladí a atika --------------------------------------------------------------------------------------------------
/** prolamované pole atiky: růžice, mříž s úponkem, nebo dlouhá rozvilina v nároží */
function pierced(m: Mason, f: M4, x0: number, x1: number, type: 'rose' | 'lattice' | 'scroll'): void {
  const w = x1 - x0, cx = (x0 + x1) / 2, y0 = 7.36, y1 = 7.98, h = y1 - y0, cy = (y0 + y1) / 2, holes: P2[][] = [], z = 0.06;
  const petal = (x: number, y: number, a: number, r0: number, r1: number, k: number, sx = 1): P2[] => ([[r0, 0], [(r0 + r1) / 2, -k], [r1, 0], [(r0 + r1) / 2, k]] as P2[]).map(([r, t]) => [x + (Math.cos(a) * r - Math.sin(a) * t) * sx, y + Math.sin(a) * r + Math.cos(a) * t]);
  if (type === 'rose') for (let i = 0; i < 12; i++) holes.push(petal(cx, cy, i * Math.PI / 6 + 0.26, 0.06, 0.2, 0.026, 1.35));
  if (type === 'lattice') {
    for (const e of [-1, 1]) for (let i = 0; i < 4; i++) holes.push(petal(cx + e * w * 0.35, cy, i * Math.PI / 2 + Math.PI / 4, 0.025, 0.16, 0.032, 0.8));
    for (const e of [-1, 1]) for (let i = 0; i < 6; i++) holes.push(petal(cx + e * 0.16, cy, i * Math.PI / 3, 0.045, 0.145, 0.03, 0.95));
  }
  if (type === 'scroll') for (let k = -1.5; k <= 1.5; k++) for (let i = 0; i < 7; i++) holes.push(petal(cx + k * w * 0.2, cy, i / 7 * Math.PI * 2 + k, 0.05, 0.165, 0.028));
  m.fine(() => {
    m.plate(f, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], holes, -z, z, ATTIC, true);
    const inner: P2[] = [[x0 + 0.09, y0 + 0.07], [x1 - 0.09, y0 + 0.07], [x1 - 0.09, y1 - 0.07], [x0 + 0.09, y1 - 0.07]];
    m.trim(tr(f, 0, 0, z), inner, [[0, 0], [0, 0.03], [0.03, 0.035], [0.05, 0]], ATTIC, true);
    if (type === 'lattice') for (const e of [-1, 1]) block(m, f, cx + e * w * 0.235 - 0.025, cx + e * w * 0.235 + 0.025, y0 + 0.07, y1 - 0.07, z, z + 0.03, ATTIC);
    for (const x of type === 'scroll' ? [-1.5, -0.5, 0.5, 1.5].map((k) => cx + k * w * 0.2) : type === 'rose' ? [cx] : [cx - 0.16, cx + 0.16]) lump(m, tr(f, x, cy, z - 0.02), 0, 0, 0.05, 0.05, 0.05, 0, ATTIC, 5);
  });
  m.far(() => { m.panel(f, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z, { ...ATTIC, ao: 0.75 }); m.panel(f.clone().multiply(at(0, 0, 0, Math.PI)), [[-x1, y0], [-x0, y0], [-x0, y1], [-x1, y1]], z, { ...ATTIC, ao: 0.75 }); });
}
function attic(m: Mason, s: Side): void {
  const p = s.len / s.bays, f = s.f, back = f.clone().multiply(at(0, 0, 0, Math.PI)), post = (x: number, w: number) => { for (const [g, X] of [[f, x], [back, -x]] as const) block(m, g, X - w / 2, X + w / 2, TERRACE, 8.14, 0, 0.16, ATTIC); };
  for (const g of [f, back]) { block(m, g, -s.len / 2, s.len / 2, TERRACE, 7.36, 0, 0.09, ATTIC); block(m, g, -s.len / 2, s.len / 2, 7.98, 8.05, 0, 0.09, ATTIC); block(m, g, -s.len / 2 - 0.14, s.len / 2 + 0.14, 8.05, 8.16, 0, 0.19, RAIL); }
  for (let i = 0; i < s.bays; i++) {
    const x = -s.len / 2 + i * p, a = 0.21, side = (p - 2 * a - 0.4) * 0.27;
    post(x, 0.42);
    if (i === 0 || i === s.bays - 1) { post(x + p / 2, 0.3); pierced(m, f, x + a, x + p / 2 - 0.15, 'scroll'); pierced(m, f, x + p / 2 + 0.15, x + p - a, 'scroll'); continue; }
    pierced(m, f, x + a, x + a + side, 'rose'); post(x + a + side + 0.1, 0.2); pierced(m, f, x + a + side + 0.2, x + p - a - side - 0.2, 'lattice'); post(x + p - a - side - 0.1, 0.2); pierced(m, f, x + p - a - side, x + p - a, 'rose');
  }
}
function entablature(m: Mason): void {
  const plan = rect(0, 0, 2 * (AXIS.x + T), 2 * (AXIS.z + T)), y = ARCH_TOP;
  m.course(plan, [[0, 0], [0.03, 0.005], [0.03, 0.09], [0.05, 0.1], [0.05, 0.19], [0.09, 0.22], [0.02, 0.235], [0.02, 0.66]], y, ARCH);
  m.course(plan, [[0.02, 0], [0.06, 0.02], [0.08, 0.06], [0.08, 0.17], [0.26, 0.19], [0.26, 0.25], [0.3, 0.28], [0.315, 0.34], [-0.5, 0.34]], y + 0.66, CARVED);
  m.box(0, 0, 2 * (AXIS.x - 0.1), 2 * (AXIS.z - 0.1), TERRACE - 0.3, TERRACE, { ...RAIL, color: '#8f897c' });
  for (const s of SIDES) {
    const L = s.len / 2 + T, f = tr(s.f, 0, 0, T);
    m.fine(() => {
      rinceau(m, tr(f, 0, 0, 0.02), -L + 0.05, L - 0.05, y + 0.25, 0.4);
      const n = Math.round(2 * L / 0.27); for (let i = 0; i <= n; i++) { const x = -L + i / n * 2 * L; block(m, f, x - 0.06, x + 0.06, y + 0.75, y + 0.85, 0.08, 0.23, CARVED); }
    });
  }
}

// ---- jádro ----------------------------------------------------------------------------------------------------------
/** nadokenní římsa na dvojici konzol; y je její spodek */
function hood(m: Mason, f: M4, w: number, y: number, consoles: boolean): void {
  m.trim(f, [[w / 2, y], [-w / 2, y]], HOOD, CARVED);
  for (const e of [-1, 1]) m.panel(f.clone().multiply(at(e * w / 2, y, 0, e * Math.PI / 2)), (e > 0 ? HOOD.map(([a, b]): P2 => [-b, a]) : HOOD.map(([a, b]): P2 => [b, a])), 0, CARVED);
  m.fine(() => {
    const n = Math.round(w / 0.17); for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n; block(m, f, x - 0.045, x + 0.045, y + 0.07, y + 0.14, 0.12, 0.27, CARVED); }
    if (consoles) for (const e of [-1, 1]) { const x = e * (w / 2 - 0.13); block(m, f, x - 0.08, x + 0.08, y - 0.34, y, 0, 0.16, CARVED); bud(m, tr(f, x, y - 0.62), 0.16, 0.32, 0.12, CARVED); volute(m, tr(f, x, y - 0.12).multiply(at(-0.09, 0, 0.1, -Math.PI / 2)), 0.09, 0.02, CARVED, 1.2); }
  });
}
function leaves(m: Mason, c: M4, w: number, h: number, z: number, s: Stone): void {
  m.panel(c, slab(w, 0, h), z, s);
  m.fine(() => { for (const e of [-1, 1]) for (const [a, b] of [[0.07, 0.3], [0.36, 0.62], [0.68, 0.94]]) m.trim(tr(c, e * w * 0.25, 0, z), slab(w * 0.33, a * h, b * h), [[0, 0], [0, 0.015], [0.03, 0.025], [0.05, 0]], s, true); });
}
/** přízemní okno nebo dveře; vrací otvor ve stěně */
function groundOpening(m: Mason, f: M4, u: number, door: boolean): P2[] {
  const y = door ? 0.02 : 0.86, w = door ? 1.5 : 1.42, h = 3.02 - y, c = tr(f, u, y), o = slab(w, 0, h);
  m.reveal(c, o, 0, -0.34, CARVED); leaves(m, c, w, h, -0.3, door ? { ...SHUT, color: '#8d8d86' } : SHUT);
  m.trim(c, door ? jambs(o) : o, SURROUND, CARVED, !door);
  if (!door) { block(m, c, -0.035, 0.035, 0, h, -0.3, -0.2, FRAME_WOOD); for (const t of [0.34, 0.66]) block(m, c, -w / 2, w / 2, h * t - 0.03, h * t + 0.03, -0.3, -0.21, FRAME_WOOD); } else m.fine(() => block(m, c, -0.02, 0.02, 0, h, -0.3, -0.26, IRON));
  block(m, tr(f, u, 0), -w / 2 - 0.2, w / 2 + 0.2, 3.32, 3.6, 0, 0.07, CARVED); hood(m, tr(f, u, 0), w + 1.0, 3.62, true);
  return shift(o, u, y);
}
/** mušlová nika: válec s čtvrtkoulí */
function niche(m: Mason, c: M4, w: number, hs: number, s: Stone): void {
  const r = w / 2, n = 10, k = 5, P = (a: number, y: number) => V(-Math.cos(a) * r, y, -Math.sin(a) * r * 0.8).applyMatrix4(c), Q = (a: number, b: number) => V(-Math.cos(a) * Math.cos(b) * r, hs + Math.sin(b) * r, -Math.sin(a) * Math.cos(b) * r * 0.8).applyMatrix4(c);
  for (let i = 0; i < n; i++) {
    const a = Math.PI * i / n, b = Math.PI * (i + 1) / n; m.quad(P(a, 0), P(b, 0), P(b, hs), P(a, hs), s, null, [0.7, 0.7, 0.85, 0.85]);
    for (let j = 0; j < k; j++) { const t0 = Math.PI / 2 * j / k, t1 = Math.PI / 2 * (j + 1) / k; m.quad(Q(a, t0), Q(b, t0), Q(b, t1), Q(a, t1), s, null, [0.85, 0.85, 0.65, 0.65]); }
  }
  m.quad(V(-r, 0, 0).applyMatrix4(c), V(r, 0, 0).applyMatrix4(c), V(r, 0, -r * 0.8).applyMatrix4(c), V(-r, 0, -r * 0.8).applyMatrix4(c), s);
}
function upperOpening(m: Mason, f: M4, u: number, hollow: boolean, shut: boolean): P2[] {
  if (hollow) {
    const w = 1.15, hs = 1.5, c = tr(f, u, 9.45), o = roundArch(w, hs, 10); niche(m, c, w, hs, PLASTER);
    for (const e of [-1, 1]) { const x = e * 0.93; block(m, c, x - 0.15, x + 0.15, -0.6, 2.18, 0, 0.09, PLASTER); block(m, c, x - 0.19, x + 0.19, 2.18, 2.38, 0, 0.14, CARVED); }
    block(m, c, -0.09, 0.09, hs + w / 2 - 0.02, 2.36, 0, 0.09, PLASTER); m.trim(c, jambs(o), [[0, 0], [0, 0.03], [0.05, 0.03], [0.05, 0]], PLASTER);
    block(m, c, -1.08, 1.08, 2.38, 2.56, 0, 0.1, CARVED); block(m, c, -1.08, 1.08, 2.56, 2.78, 0, 0.14, CARVED); hood(m, tr(c, 0, 0), 2.36, 2.8, false);
    return shift(o, u, 9.45);
  }
  const w = 1.34, h = 2.2, y = 9.45, c = tr(f, u, y), o = slab(w, 0, h);
  m.reveal(c, o, 0, -0.28, CARVED); m.panel(c, o, -0.26, GLASS); m.trim(c, o, SURROUND, CARVED, true);
  block(m, c, -0.04, 0.04, 0, h, -0.26, -0.18, FRAME_WOOD); block(m, c, -w / 2, w / 2, h * 0.62, h * 0.62 + 0.07, -0.26, -0.18, FRAME_WOOD);
  for (const e of [-1, 1]) if (shut) block(m, c, e < 0 ? -w / 2 : 0.01, e < 0 ? -0.01 : w / 2, 0, h, -0.05, 0.0, LOUVRE); else block(m, c, e * (w / 2 + 0.36) - 0.33, e * (w / 2 + 0.36) + 0.33, 0, h, 0.14, 0.19, LOUVRE);
  block(m, c, -w / 2 - 0.26, w / 2 + 0.26, h + 0.28, 2.78, 0, 0.07, CARVED); hood(m, c, w + 1.02, 2.8, true);
  return shift(o, u, y);
}
function core(m: Mason): void {
  for (const s of SIDES) {
    const half = s.end ? CORE.z : CORE.x, f = tr(s.f, 0, 0, (s.end ? CORE.x : CORE.z) - (s.end ? AXIS.x : AXIS.z)), p = s.len / s.bays, holes: P2[][] = [], n = s.end ? 3 : 13;
    for (const [k, door] of s.end ? [[0, true] as const] : OPENINGS) holes.push(groundOpening(m, f, k * p, door));
    for (let i = 0; i < n; i++) holes.push(upperOpening(m, f, ((i + 0.5) / n - 0.5) * 2 * half, upperNiche(i), i % 4 === 1 && (s.end || i < 5)));
    m.wall(f, [[-half, -0.1], [half, -0.1], [half, EAVES], [-half, EAVES]], holes, PLASTER);
    // konzoly kleneb na stěně v osách sloupů a táhla
    for (let i = 1; i < s.bays; i++) {
      const x = -s.len / 2 + i * p; if (Math.abs(x) > half - 0.2) continue;
      const c = tr(f, x, 0); block(m, c, -0.34, 0.34, SPRING - 0.12, SPRING + 0.04, 0, 0.36, CAP); block(m, c, -0.26, 0.26, SPRING - 0.3, SPRING - 0.12, 0, 0.26, CAP); m.fine(() => { leaf(m, tr(c, 0, SPRING - 0.62, 0.02), 0.34, 0.36, 0.22, CAP); for (const e of [-1, 1]) volute(m, tr(c, e * 0.27, SPRING - 0.2, 0.24), 0.1, 0.05, CAP, 1.5, e); });
      m.rod(V(x, SPRING + 0.16, 0).applyMatrix4(f), V(x, SPRING + 0.16, -T).applyMatrix4(s.f), 0.022, IRON, 5);
    }
    m.rod(V(-s.len / 2, SPRING + 0.1, 0).applyMatrix4(s.f), V(s.len / 2, SPRING + 0.1, 0).applyMatrix4(s.f), 0.024, IRON, 5);
    // nárožní pilastry a triglyfy
    for (const e of [-1, 1]) { const x = e * (half - 0.3); block(m, f, x - 0.32, x + 0.36, TERRACE, 13.02, 0, 0.1, PLASTER); block(m, f, x - 0.36, x + 0.42, 13.02, 13.2, 0, 0.16, CARVED); block(m, f, x - 0.4, x + 0.48, 13.2, 13.42, 0, 0.21, CARVED); }
    const t = Math.round(2 * half / 0.92); m.fine(() => { for (let i = 0; i < t; i++) { const x = -half + (i + 0.5) * 2 * half / t; for (const e of [-1, 0, 1]) block(m, f, x + e * 0.12 - 0.045, x + e * 0.12 + 0.045, 13.66, 14.24, 0.06, 0.13, CARVED); block(m, f, x - 0.2, x + 0.2, 13.55, 13.6, 0.06, 0.14, CARVED); } });
    // odpadní roury
    for (const x of s.end ? [-1.9] : [-half + 0.9, -7.23, 7.23, half - 0.9]) { m.rod(V(x, TERRACE, 0.2).applyMatrix4(f), V(x, 14.1, 0.2).applyMatrix4(f), 0.06, GUTTER, 7); m.rod(V(x, 14.1, 0.2).applyMatrix4(f), V(x, 14.72, 0.78).applyMatrix4(f), 0.06, GUTTER, 7); }
  }
  const plan = rect(0, 0, 2 * CORE.x, 2 * CORE.z);
  m.course(plan, [[0, 0], [0.1, 0.02], [0.1, 0.1], [0.06, 0.13], [0.06, 0.82], [0.12, 0.86], [0.16, 0.96], [0.42, 1.0], [0.46, 1.1], [0.6, 1.16], [0.72, 1.22], [-0.2, 1.24]], 13.45, CARVED);
}

// ---- střecha --------------------------------------------------------------------------------------------------------
/** vyhlazený profil kýlu: [výška, polovina délky, polovina šířky] */
function profile(): number[][] {
  const q = KEEL.map(([a, b, c]) => new THREE.Vector3(a, b, c)), out: number[][] = [], sub = 4;
  for (let i = 0; i + 1 < q.length; i++) for (let k = 0; k < sub; k++) {
    const t = k / sub, p0 = q[Math.max(0, i - 1)], p1 = q[i], p2 = q[i + 1], p3 = q[Math.min(q.length - 1, i + 2)], g = (a: number, b: number, c: number, d: number) => { const l = (c - a) / 2, r = (d - b) / 2, s = c - b, bound = (v: number) => (s * v <= 0 ? 0 : Math.sign(s) * Math.min(Math.abs(v), 2.6 * Math.abs(s))), x = bound(l), y = bound(r), t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * x + (-2 * t3 + 3 * t2) * c + (t3 - t2) * y; };
    out.push([g(p0.x, p1.x, p2.x, p3.x), g(p0.y, p1.y, p2.y, p3.y), g(p0.z, p1.z, p2.z, p3.z)]);
  }
  out.push([...KEEL[KEEL.length - 1]]);
  return out;
}
function roof(m: Mason): void {
  const rows = profile(), n = rows.length;
  for (let q = 0; q < 4; q++) {
    // b = polovina délky hrany, o = vzdálenost líce od osy
    const f = at(0, 0, 0, q * Math.PI / 2), end = q % 2 === 1, r = rows.map(([y, x, z]) => ({ y, b: end ? z : x, o: end ? x : z })), run = [0];
    for (let i = 1; i < n; i++) run.push(run[i - 1] + Math.hypot(r[i].y - r[i - 1].y, r[i].o - r[i - 1].o));
    const N = r.map((_, i) => { const a = r[Math.max(0, i - 1)], c = r[Math.min(n - 1, i + 1)]; return V(0, a.o - c.o, c.y - a.y).normalize().transformDirection(f); });
    for (let i = 0; i + 1 < n; i++) {
      const a = r[i], c = r[i + 1], P = [V(-a.b, a.y, a.o), V(a.b, a.y, a.o), V(c.b, c.y, c.o), V(-c.b, c.y, c.o)], uv = P.map((p, k): P2 => [p.x, run[k < 2 ? i : i + 1]]); P.forEach((p) => p.applyMatrix4(f));
      m.tri(P[0], P[1], P[2], PATINA, [N[i], N[i], N[i + 1]], [uv[0], uv[1], uv[2]]); m.tri(P[0], P[2], P[3], PATINA, [N[i], N[i + 1], N[i + 1]], [uv[0], uv[2], uv[3]]);
    }
    m.fine(() => {
      const w = 0.018, h = 0.045, top = r[0].b;
      for (let j = -Math.floor(top / 0.6); j <= top / 0.6; j++) {
        const x = j * 0.6;
        for (let i = 0; i + 1 < n && r[i + 1].b > Math.abs(x); i++) {
          const L = (k: number, d: number, e: number) => V(x + d, r[k].y, r[k].o).applyMatrix4(f).addScaledVector(N[k], e), a0 = L(i, -w, 0), a1 = L(i + 1, -w, 0), t0 = L(i, 0, h), t1 = L(i + 1, 0, h), b0 = L(i, w, 0), b1 = L(i + 1, w, 0);
          m.quad(a0, t0, t1, a1, RIB); m.quad(t0, b0, b1, t1, RIB);
        }
        // příčné drážky plechů střídavě
        for (let k = j & 1 ? 0.75 : 1.5; k < run[n - 1]; k += 1.5) { const i = run.findIndex((v) => v > k) - 1; if (i < 0 || r[i + 1].b < Math.abs(x) + 0.6 || x + 0.6 > r[i + 1].b) continue; const t = (k - run[i]) / (run[i + 1] - run[i]), y = r[i].y + (r[i + 1].y - r[i].y) * t, o = r[i].o + (r[i + 1].o - r[i].o) * t, u = V(0, r[i + 1].y - r[i].y, r[i + 1].o - r[i].o).normalize().multiplyScalar(0.025), A = V(x, y, o), B = V(x + 0.6, y, o), e = 0.012; m.quad(...([A, B, B.clone().add(u), A.clone().add(u)].map((p) => p.applyMatrix4(f).addScaledVector(N[i], e)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), RIB); }
      }
    });
  }
  const last = KEEL[KEEL.length - 1]; m.box(0, 0, 2 * last[1], 2 * last[2], last[0] - 0.05, last[0] + 0.03, PATINA);
  m.course(rect(0, 0, 2 * KEEL[0][1], 2 * KEEL[0][2]), [[-0.05, -0.16], [0.05, -0.16], [0.12, -0.1], [0.13, 0], [0.09, 0.02], [0, -0.02]], EAVES + 0.02, GUTTER);
  for (const e of [-1, 1]) {
    m.loft(e * 18.45, 0, [[0.3, 20.95], [0.16, 21.2], [0.1, 21.55], [0.09, 21.75]], 12, PATINA, 0, true); m.ball(e * 18.45, 21.95, 0, 0.24, PATINA, 14); m.rod(V(e * 18.45, 22.1, 0), V(e * 18.45, 22.55, 0), 0.025, IRON, 5, 0.008);
  }
  // vikýře na straně k Jelenímu příkopu a Chotkovým sadům
  for (const x of [-14.4, 0, 14.4]) {
    const g = at(x, 16.0, -5.2, Math.PI), o = roundArch(0.72, 0.72, 8); m.wall(tr(g, 0, 0, 0.72), roundArch(1.0, 0.76, 8), [o], PATINA); m.reveal(tr(g, 0, 0, 0.72), roundArch(1.0, 0.76, 8).reverse(), 0, -1.6, PATINA); m.panel(g, o, 0.6, GLASS); m.trim(tr(g, 0, 0, 0.72), jambs(o), [[0, 0], [0, 0.06], [0.12, 0.06], [0.14, 0]], { ...LOUVRE, kind: 0 }); block(m, g, -0.02, 0.02, 0, 1.05, 0.6, 0.68, FRAME_WOOD);
    const c = roundArch(1.0, 0.76, 8); for (let i = 1; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length], P = (q: P2, z: number) => V(q[0], q[1], z).applyMatrix4(g); m.quad(P(a, 0.72), P(a, -1.2), P(b, -1.2), P(b, 0.72), PATINA); }
  }
}

export function belvedere(m: Mason): void {
  // omítnutá podezdívka se zešikmenou patou a kamenným lemem
  m.course(rect(0, 0, 55.05, 22.1), [[0.45, -m.under], [0.05, -0.32], [0.05, -0.2]], 0, PLINTH);
  m.course(rect(0, 0, 55.05, 22.1), [[0.05, -0.2], [0.16, -0.18], [0.17, -0.06], [0.1, -0.004], [-0.1, 0]], 0, RAIL);
  paving(m); core(m); vaults(m); entablature(m); roof(m);
  SIDES.forEach((s, q) => {
    const p = s.len / s.bays;
    attic(m, s);
    for (let i = 0; i < s.bays; i++) {
      const x = -s.len / 2 + i * p, f = tr(s.f, x, 0), seed = q * 20 + i;
      column(m, f, seed); arch(m, tr(s.f, x + p / 2, 0), p, i ? 0 : T, i === s.bays - 1 ? T : 0);
      // prostředním polem zahradní strany se vchází
      if (!(s.garden && Math.abs(x + p / 2) < ENTRY)) parapet(m, f, p, seed);
      if (i) m.fine(() => scene(m, tr(f, 0, 5.57, T), 1.04, 0.54, seed));
    }
    for (const e of [-1, 1]) m.fine(() => cartouche(m, tr(s.f, e * s.len / 2, 5.32, T)));
  });
}
