// Kabina svozového vozu pro Ultra zblízka: okna, dveře, zrcátka, stupačky, sedadla a přístrojová deska. Nástavba, světla a kola
// zůstávají z běžné karoserie (carGeometry.ts), výsyp a nádobu kreslí wasteJob.ts. Obecný tvar bez značky výrobce.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintGeometry, type CarBatch } from '../carBatch';
import { carBodyGeometry, splitCarGlass, WASTE_LIVERY } from '../carGeometry';
import { BODY_SPECS } from '../carSpecs';
import { ROUND_WHEEL } from '../roundWheel';
import { FineGeo, rect, roundPath, type P2, type P3 } from './fineGeo';

const SPEC = BODY_SPECS.wasteTruck, CAB = WASTE_LIVERY.body, DARK = '#20262a', RUBBER = '#141618', STEEL = '#aeb4b9', SEAT = '#2f3a42', GLASS_TINT = '#24333a', AMBER = '#ffb01f', MIRROR = '#9fb0bb';
const SIDE = 1.16, BACK = 1.5, ROOF = 3.02, FLOOR = 1.14, HALF = SPEC.length / 2;
/** čelo kabiny: dole svislé, okno skloněné */
const front = (y: number) => HALF - 0.1 - Math.max(0, y - 1.9) * 0.3;
const door: P2[] = [[1.72, 1.12], [2.42, 1.12], [2.72, 0.72], [3.5, 0.72], [3.55, 1.9], [3.36, 2.85], [1.72, 2.85]];
const sideWindow: P2[] = [[1.82, 1.98], [3.46, 1.92], [3.29, 2.76], [1.82, 2.76]];
const screen: P2[] = [[-1.02, 1.96], [1.02, 1.96], [0.96, 2.77], [-0.96, 2.77]];
const back = rect(-0.62, 0.62, 2.05, 2.6);
const centre = (pts: readonly P2[], k: 0 | 1) => pts.reduce((s, p) => s + p[k], 0) / pts.length;
const grow = (pts: readonly P2[], d: number): P2[] => { const cx = centre(pts, 0), cy = centre(pts, 1); return pts.map(([a, b]) => [a + Math.sign(a - cx) * d, b + Math.sign(b - cy) * d]); };
const lean = (g: THREE.BufferGeometry, out = 0) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + front(p.getY(i)) + out); g.computeVertexNormals(); return g; };
const ring = (pts: readonly P2[], w: number, r: number) => { const s = roundPath(new THREE.Shape(), grow(pts, w), r + w); s.holes.push(roundPath(new THREE.Path(), pts, r)); return s; };

function shell(g: FineGeo): void {
  const R = SPEC.wheelRadius, axle = SPEC.axleZ, arch = R + 0.1, low = 0.66;
  for (const side of [-1, 1]) {
    const s = new THREE.Shape(), a0 = Math.asin((low - R) / arch);
    s.moveTo(BACK, 0.98); s.lineTo(axle - Math.cos(Math.asin((0.98 - R) / arch)) * arch, 0.98);
    const from = Math.PI - Math.asin((0.98 - R) / arch);
    for (let k = 0; k <= 22; k++) { const a = from + (a0 - from) * k / 22; s.lineTo(axle + Math.cos(a) * arch, R + Math.sin(a) * arch); }
    s.lineTo(front(low) - 0.02, low); s.lineTo(front(1.9) - 0.02, 1.9); s.lineTo(front(ROOF) - 0.02, ROOF - 0.05); s.lineTo(BACK, ROOF - 0.05); s.closePath();
    s.holes.push(roundPath(new THREE.Path(), sideWindow, 0.07));
    g.wall(s, SIDE, side, 0.055, CAB);
    g.wall(ring(grow(sideWindow, -0.025), 0.035, 0.05), SIDE + 0.004, side, 0.035, RUBBER);
    // spára dveří, klika, sloupek trojúhelníkového okénka
    const seam = roundPath(new THREE.Path(), door, 0.07).getSpacedPoints(80), x = side * (SIDE + 0.001);
    for (let i = 1; i < seam.length; i++) g.rod([x, seam[i - 1].y, seam[i - 1].x], [x, seam[i].y, seam[i].x], 0.0055, RUBBER, 4);
    g.slab(0.05, 0.04, 0.2, 0.012, side * (SIDE + 0.024), 1.76, 1.92, RUBBER).box(0.012, 0.07, 0.24, side * (SIDE + 0.002), 1.76, 1.92, DARK);
    g.slab(0.03, 0.85, 0.035, 0.008, side * (SIDE - 0.004), 2.35, 3.04, RUBBER);
    // lem blatníku, dvě stupačky v prahu a madla u dveří
    const lip: P3[] = [];
    for (let k = 0; k <= 24; k++) { const a = Math.PI * (0.12 + 0.72 * k / 24); lip.push([side * (SIDE + 0.012), R + Math.sin(a) * (arch + 0.014), axle + Math.cos(a) * (arch + 0.014)]); }
    for (let k = 1; k < lip.length; k++) g.rod(lip[k - 1], lip[k], 0.024, RUBBER, 6);
    for (const [y, w] of [[0.5, 0.3], [0.86, 0.2]] as const) g.slab(w, 0.05, 0.6, 0.02, side * (SIDE - w / 2 + 0.02), y, 3.12, DARK).box(w - 0.03, 0.008, 0.54, side * (SIDE - w / 2 + 0.02), y + 0.028, 3.12, STEEL);
    g.box(0.03, 0.36, 0.05, side * (SIDE - 0.05), 0.66, 2.84, DARK).box(0.03, 0.36, 0.05, side * (SIDE - 0.05), 0.66, 3.4, DARK);
    g.rod([side * (SIDE + 0.05), 1.3, 1.62], [side * (SIDE + 0.05), 2.5, 1.62], 0.015, STEEL, 10);
    for (const y of [1.3, 2.5]) g.rod([side * (SIDE - 0.01), y, 1.62], [side * (SIDE + 0.05), y, 1.62], 0.013, STEEL, 8);
    // zrcátka na ramenech: hlavní, širokoúhlé a najížděcí
    const mx = side * (SIDE + 0.2), mz = 3.78;
    g.rod([side * SIDE, 2.84, 3.5], [mx, 2.76, mz], 0.017, RUBBER).rod([side * SIDE, 1.86, 3.7], [mx, 1.9, mz], 0.017, RUBBER).rod([mx, 1.9, mz], [mx, 2.76, mz], 0.017, RUBBER);
    g.slab(0.24, 0.46, 0.09, 0.05, mx, 2.44, mz, RUBBER).box(0.195, 0.4, 0.004, mx, 2.45, mz - 0.047, MIRROR);
    g.slab(0.22, 0.2, 0.08, 0.045, mx, 2.06, mz, RUBBER).box(0.18, 0.155, 0.004, mx, 2.06, mz - 0.042, MIRROR);
    g.slab(0.02, 0.07, 0.15, 0.01, side * (SIDE + 0.01), 1.46, 3.8, AMBER);
    // světlomet kolem svítící plochy z běžné karoserie: rám, blinkr a mlhovka
    g.slab(0.42, 0.3, 0.11, 0.05, side * 0.95, 1.28, HALF - 0.055, RUBBER).slab(0.05, 0.22, 0.03, 0.015, side * 1.125, 1.28, HALF - 0.005, AMBER);
    g.slab(0.22, 0.1, 0.03, 0.03, side * 0.86, 0.6, HALF + 0.045, '#ffefbe');
    // sluneční clona a patka výstražné rampy
    g.box(0.06, 0.05, 0.2, side * 0.42, ROOF + 0.025, HALF - 1.55, DARK);
    g.box(0.34, 0.24, 0.012, side * 0.5, 2.66, front(2.66) - 0.09, '#3a4147');
  }
  // čelo s oknem, maska, nárazník, stěrače a stupátko pro mytí skla
  const f = roundPath(new THREE.Shape(), [[-SIDE + 0.015, low], [SIDE - 0.015, low], [SIDE - 0.015, 1.9], [SIDE - 0.05, ROOF - 0.04], [-SIDE + 0.05, ROOF - 0.04], [-SIDE + 0.015, 1.9]], 0.06);
  f.holes.push(roundPath(new THREE.Path(), screen, 0.09));
  g.put(lean(new THREE.ExtrudeGeometry(f, { depth: 0.03, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 6 }), -0.03), CAB);
  g.put(lean(new THREE.ExtrudeGeometry(ring(grow(screen, -0.035), 0.045, 0.07), { depth: 0.016, bevelEnabled: false, curveSegments: 6 }), 0.004), RUBBER);
  g.slab(1.36, 0.5, 0.035, 0.05, 0, 1.42, HALF - 0.085, DARK);
  for (let i = 0; i < 7; i++) g.slab(1.28, 0.026, 0.035, 0.01, 0, 1.23 + i * 0.064, HALF - 0.066, '#3a4348');
  g.box(2.1, 0.008, 0.012, 0, 1.79, HALF - 0.096, RUBBER);
  g.slab(2.34, 0.32, 0.2, 0.07, 0, 0.6, HALF - 0.05, DARK).slab(0.52, 0.12, 0.012, 0.01, 0, 0.62, HALF + 0.054, '#f1eee0').slab(1.3, 0.035, 0.16, 0.015, 0, 0.775, HALF - 0.02, STEEL);
  for (const x of [-0.55, 0.1, 0.72]) g.rod([x, 1.9, front(1.9) + 0.012], [x - 0.3, 2.04, front(2.04) + 0.024], 0.01, RUBBER, 6).rod([x - 0.02, 2.02, front(2.02) + 0.02], [x - 0.66, 2.07, front(2.07) + 0.02], 0.009, RUBBER, 6);
  // zadní stěna s okénkem, střecha se spojlerem a podlaha s tunelem
  const w = roundPath(new THREE.Shape(), rect(-SIDE + 0.03, SIDE - 0.03, 0.98, ROOF - 0.04), 0.06); w.holes.push(roundPath(new THREE.Path(), back, 0.06));
  g.end(w, BACK + 0.03, 0.05, CAB);
  const deep = front(ROOF) - BACK;
  g.slab(2 * SIDE - 0.1, deep, 0.08, 0.12, 0, ROOF - 0.03, BACK + deep / 2, CAB, Math.PI / 2);
  g.slab(1.7, 0.06, 0.24, 0.03, 0, ROOF - 0.01, front(ROOF) + 0.06, RUBBER);
  g.box(2.2, 0.06, front(FLOOR) - BACK - 0.08, 0, FLOOR - 0.03, (BACK + front(FLOOR)) / 2, '#2b3034').box(0.5, 0.3, 1.5, 0, FLOOR + 0.12, 2.35, '#2b3034');
}

function inside(g: FineGeo): void {
  const { driverX, seatZ, wheel } = SPEC.cockpit, seat = SPEC.seatY + 0.02;
  g.slab(2.12, 0.4, 0.36, 0.09, 0, 1.68, 3.74, '#2b3034').slab(0.52, 0.17, 0.12, 0.04, driverX, 1.88, 3.62, RUBBER, -0.4).slab(0.36, 0.22, 0.05, 0.03, -0.1, 1.74, 3.55, '#11161a');
  // volant je tam, kde ho drží ruce řidiče
  const hub: P3 = [driverX, wheel[1], wheel[2]];
  g.put(new THREE.TorusGeometry(0.19, 0.016, 8, 40).rotateX(-0.42).translate(...hub), RUBBER).rod(hub, [driverX, 1.74, 3.6], 0.032, RUBBER, 10);
  for (const a of [0, 2.1, 4.2]) { const c = Math.cos(a - Math.PI / 2) * 0.185, h = Math.sin(a - Math.PI / 2) * 0.185; g.rod(hub, [hub[0] + c, hub[1] + h * Math.cos(0.42), hub[2] - h * Math.sin(0.42)], 0.012, RUBBER, 6); }
  for (const x of [driverX, -driverX]) {
    g.slab(0.52, 0.5, 0.14, 0.08, x, seat, seatZ + 0.06, SEAT, Math.PI / 2 - 0.06).slab(0.5, 0.66, 0.12, 0.1, x, seat + 0.36, seatZ - 0.26, SEAT, -0.12).slab(0.28, 0.18, 0.09, 0.05, x, seat + 0.79, seatZ - 0.32, SEAT, -0.12);
    g.box(0.42, seat - FLOOR - 0.06, 0.4, x, (seat + FLOOR) / 2 - 0.03, seatZ, DARK);
  }
}

/** karoserie bez staré kabiny; světla, maják, rám a nástavba zůstávají */
function rest(): THREE.BufferGeometry {
  const raw = carBodyGeometry({ ...SPEC, wheelSegments: ROUND_WHEEL }, 0, CAB, true), split = splitCarGlass(raw), body = paintGeometry(split.body, SPEC.paintMask);
  raw.dispose(); split.body.dispose(); split.glass.dispose();
  const p = body.attributes.position, wheel = body.attributes.aWheel, index = body.index!, keep: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const t = [0, 1, 2].map((k) => index.getX(i + k)), z = t.map((v) => p.getZ(v)), y = t.map((v) => p.getY(v));
    const wheels = wheel && t.some((v) => wheel.getX(v) || wheel.getY(v) || wheel.getZ(v));
    const old = !wheels && (Math.max(...z) > 1.5 || Math.max(...z) < 1.44) && Math.min(...z) > 1.3 && (Math.max(...z) < HALF - 0.02 || p.getX(t[0]) ** 2 < 0.21) && Math.min(...y) > 0.58 && Math.max(...y) < 3.04;
    if (!old) keep.push(...t);
  }
  body.setIndex(keep);
  return body;
}

export function wasteFineBody(): THREE.BufferGeometry {
  const g = new FineGeo();
  shell(g); inside(g);
  const raw = g.build(), cab = paintGeometry(raw, false), base = rest();
  for (const geo of [cab, base]) for (const name of Object.keys(base.attributes)) {
    const like = base.attributes[name];
    if (!geo.attributes[name]) geo.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * like.itemSize), like.itemSize));
  }
  const out = mergeGeometries([base, cab])!;
  raw.dispose(); cab.dispose(); base.dispose();
  return out;
}

export function wasteFineGlass(): THREE.BufferGeometry {
  const g = new FineGeo();
  for (const s of [-1, 1]) g.put(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), sideWindow, 0.07), 5).rotateY(-Math.PI / 2).translate(s * (SIDE - 0.025), 0, 0), GLASS_TINT);
  g.put(lean(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), screen, 0.09), 5), -0.014), GLASS_TINT);
  g.put(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), back, 0.06), 5).translate(0, 0, BACK + 0.03), GLASS_TINT);
  const raw = g.build(), out = paintGeometry(raw, false);
  raw.dispose();
  return out;
}

export function registerWaste(batch: Pick<CarBatch, 'roundShapes' | 'roundGlass'>): void {
  if (batch.roundGlass.has('wasteTruck|0')) return;
  batch.roundShapes.set('wasteTruck|0', wasteFineBody);
  batch.roundGlass.set('wasteTruck|0', wasteFineGlass);
}
