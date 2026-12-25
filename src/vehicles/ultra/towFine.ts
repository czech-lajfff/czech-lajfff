// Podrobný odtahový vůz pro Ultra zblízka: kabina s okny, dveřmi a vnitřkem, rám se skříňkami a opěrami, sklopná plošina
// s navijákem. Obrys, kola, světla a osa plošiny jsou jako v towModel.ts. Obecný tvar bez značky výrobce.
import * as THREE from 'three';
import { appendBatchWheels } from '../carGeometry';
import { paintGeometry, type CarBatch } from '../carBatch';
import { PAINT_KEY } from '../carSpecs';
import { ROUND_WHEEL } from '../roundWheel';
import { TOW_AXLES, TOW_WHEEL_RADIUS, TOW_WHEEL_Y } from '../towModel';
import { FineGeo, rect, roundPath, type P2, type P3 } from './fineGeo';
import { WORK_SEAT_SHIFT } from './maintenanceFine';

const CAB = PAINT_KEY, DARK = '#20262a', RUBBER = '#141618', STEEL = '#aeb4b9', GREY = '#5d666e', WHITE = '#f4f1e6', RED = '#b3231b', AMBER = '#ffb01f', SEAT = '#2f3a42', TINT = '#24333a', MIRROR = '#9fb0bb', DECK = '#4e555c';
const SIDE = 1.075, BACK = 0.07, ROOF = 2.36, FLOOR = 0.72, LOW = 0.58, [FRONT, REAR] = TOW_AXLES;
/** čelo kabiny: dole svislé, okno skloněné */
const front = (y: number) => 2.345 - Math.max(0, y - 1.3) * 0.36;
const door: P2[] = [[0.6, 0.66], [0.86, 0.66], [1.04, 0.97], [2.02, 0.97], [2.1, 1.3], [1.86, 2.23], [0.6, 2.23]];
const sideWindow: P2[] = [[0.7, 1.4], [2.03, 1.34], [1.79, 2.13], [0.7, 2.13]];
const screen: P2[] = [[-0.94, 1.4], [0.94, 1.4], [0.89, 2.15], [-0.89, 2.15]];
const back = rect(-0.6, 0.6, 1.5, 2.05);
const centre = (pts: readonly P2[], k: 0 | 1) => pts.reduce((s, p) => s + p[k], 0) / pts.length;
const grow = (pts: readonly P2[], d: number): P2[] => { const cx = centre(pts, 0), cy = centre(pts, 1); return pts.map(([a, b]) => [a + Math.sign(a - cx) * d, b + Math.sign(b - cy) * d]); };
const lean = (g: THREE.BufferGeometry, out = 0) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + front(p.getY(i)) + out); g.computeVertexNormals(); return g; };
const ring = (pts: readonly P2[], w: number, r: number) => { const s = roundPath(new THREE.Shape(), grow(pts, w), r + w); s.holes.push(roundPath(new THREE.Path(), pts, r)); return s; };

function cabin(g: FineGeo): void {
  const R = TOW_WHEEL_RADIUS, Y = TOW_WHEEL_Y, arch = R + 0.1;
  for (const side of [-1, 1]) {
    const s = new THREE.Shape(), a0 = Math.asin((LOW - Y) / arch);
    s.moveTo(BACK, LOW); s.lineTo(FRONT - Math.cos(a0) * arch, LOW);
    for (let k = 0; k <= 22; k++) { const a = Math.PI - a0 - (Math.PI - 2 * a0) * k / 22; s.lineTo(FRONT + Math.cos(a) * arch, Y + Math.sin(a) * arch); }
    s.lineTo(front(LOW) - 0.02, LOW); s.lineTo(front(1.3) - 0.02, 1.3); s.lineTo(front(ROOF) - 0.02, ROOF - 0.05); s.lineTo(BACK, ROOF - 0.05); s.closePath();
    s.holes.push(roundPath(new THREE.Path(), sideWindow, 0.06));
    g.wall(s, SIDE, side, 0.05, CAB);
    g.wall(ring(grow(sideWindow, -0.024), 0.032, 0.045), SIDE + 0.004, side, 0.032, RUBBER);
    const seam = roundPath(new THREE.Path(), door, 0.06).getSpacedPoints(72), x = side * (SIDE + 0.001);
    for (let i = 1; i < seam.length; i++) g.rod([x, seam[i - 1].y, seam[i - 1].x], [x, seam[i].y, seam[i].x], 0.005, RUBBER, 4);
    g.slab(0.05, 0.036, 0.18, 0.012, side * (SIDE + 0.023), 1.22, 0.78, RUBBER).box(0.012, 0.06, 0.21, side * (SIDE + 0.002), 1.22, 0.78, DARK);
    // lem blatníku, stupačka, madlo za dveřmi
    const lip: P3[] = [];
    for (let k = 0; k <= 24; k++) { const a = Math.PI * (0.12 + 0.76 * k / 24); lip.push([side * (SIDE + 0.012), Y + Math.sin(a) * (arch + 0.013), FRONT + Math.cos(a) * (arch + 0.013)]); }
    for (let k = 1; k < lip.length; k++) g.rod(lip[k - 1], lip[k], 0.022, RUBBER, 6);
    g.slab(0.24, 0.05, 0.6, 0.02, side * (SIDE - 0.1), 0.42, 0.5, DARK).box(0.2, 0.008, 0.54, side * (SIDE - 0.1), 0.448, 0.5, STEEL);
    for (const z of [0.26, 0.74]) g.box(0.03, 0.2, 0.045, side * (SIDE - 0.08), 0.52, z, DARK);
    g.rod([side * (SIDE + 0.045), 1.1, 0.42], [side * (SIDE + 0.045), 1.95, 0.42], 0.014, STEEL, 10);
    for (const y of [1.1, 1.95]) g.rod([side * (SIDE - 0.01), y, 0.42], [side * (SIDE + 0.045), y, 0.42], 0.012, STEEL, 8);
    // zrcátka na ramenech
    const mx = side * (SIDE + 0.16), mz = 2.13;
    g.rod([side * SIDE, 2.17, 1.98], [mx, 2.1, mz], 0.015, RUBBER).rod([side * SIDE, 1.36, 2.2], [mx, 1.42, mz], 0.015, RUBBER).rod([mx, 1.42, mz], [mx, 2.1, mz], 0.015, RUBBER);
    g.slab(0.21, 0.37, 0.08, 0.04, mx, 1.86, mz, RUBBER).box(0.17, 0.315, 0.004, mx, 1.865, mz - 0.042, MIRROR);
    g.slab(0.19, 0.16, 0.07, 0.035, mx, 1.54, mz, RUBBER).box(0.155, 0.12, 0.004, mx, 1.54, mz - 0.037, MIRROR);
    g.slab(0.02, 0.055, 0.12, 0.01, side * (SIDE + 0.009), 1.13, 2.2, AMBER);
    // světlomet: rám, dvě čočky a blinkr; svítící plocha leží těsně před nimi (towLights)
    g.slab(0.44, 0.25, 0.06, 0.05, side * 0.8, 1, 2.35, RUBBER);
    for (const [cx, r] of [[0.72, 0.082], [0.885, 0.062]] as const) g.put(new THREE.TorusGeometry(r, 0.009, 8, 30).translate(side * cx, 1, 2.381), STEEL).put(new THREE.SphereGeometry(r - 0.005, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.16).translate(side * cx, 1, 2.379), '#e9eef0');
    g.slab(0.05, 0.18, 0.03, 0.014, side * 1.0, 1, 2.368, AMBER);
    g.slab(0.21, 0.09, 0.03, 0.025, side * 0.74, 0.74, 2.525, '#ffefbe');
    g.box(0.3, 0.2, 0.012, side * 0.45, 2.05, front(2.05) - 0.08, '#3a4147');
  }
  // čelo s oknem, maska, nárazník a stěrače
  const f = roundPath(new THREE.Shape(), [[-SIDE + 0.015, LOW], [SIDE - 0.015, LOW], [SIDE - 0.015, 1.3], [SIDE - 0.04, ROOF - 0.04], [-SIDE + 0.04, ROOF - 0.04], [-SIDE + 0.015, 1.3]], 0.055);
  f.holes.push(roundPath(new THREE.Path(), screen, 0.08));
  g.put(lean(new THREE.ExtrudeGeometry(f, { depth: 0.03, bevelEnabled: true, bevelSize: 0.013, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 6 }), -0.03), CAB);
  g.put(lean(new THREE.ExtrudeGeometry(ring(grow(screen, -0.032), 0.042, 0.065), { depth: 0.015, bevelEnabled: false, curveSegments: 6 }), 0.004), RUBBER);
  g.slab(1.02, 0.29, 0.035, 0.04, 0, 1.01, 2.357, DARK);
  for (let i = 0; i < 6; i++) g.slab(0.95, 0.02, 0.034, 0.008, 0, 0.905 + i * 0.043, 2.375, '#3a4348');
  g.box(1.9, 0.007, 0.012, 0, 1.24, 2.348, RUBBER);
  g.slab(2.2, 0.27, 0.2, 0.06, 0, 0.74, 2.43, DARK).slab(0.52, 0.12, 0.012, 0.01, 0, 0.75, 2.535, WHITE);
  for (const x of [-0.5, 0.36]) g.rod([x, 1.34, front(1.34) + 0.014], [x + 0.36, 1.45, front(1.45) + 0.022], 0.009, RUBBER, 6).rod([x + 0.04, 1.42, front(1.42) + 0.018], [x + 0.7, 1.49, front(1.49) + 0.018], 0.008, RUBBER, 6);
  // zadní stěna s okénkem, střecha, podlaha a sluneční clona
  const w = roundPath(new THREE.Shape(), rect(-SIDE + 0.03, SIDE - 0.03, LOW, ROOF - 0.03), 0.055); w.holes.push(roundPath(new THREE.Path(), back, 0.055));
  g.end(w, BACK + 0.025, 0.05, CAB);
  const deep = front(ROOF) - BACK;
  g.slab(2 * SIDE - 0.08, deep, 0.08, 0.11, 0, ROOF - 0.03, BACK + deep / 2, CAB, Math.PI / 2).box(2.02, 0.05, 0.84, 0, FLOOR - 0.025, 0.52, DARK).box(1.4, 0.05, 1.3, 0, FLOOR + 0.02, 1.55, DARK);
  for (const x of [-0.93, 0.93]) g.box(0.22, 0.05, 1.05, x, Y + arch + 0.03, FRONT, DARK);
  g.slab(1.6, 0.05, 0.2, 0.025, 0, ROOF - 0.005, front(ROOF) + 0.05, RUBBER);
  // vnitřek; volant je tam, kde ho drží ruce řidiče
  const x = 0.326, hub: P3 = [x, 1.15, 1.11 + WORK_SEAT_SHIFT], seatZ = 0.63 + WORK_SEAT_SHIFT;
  g.slab(1.96, 0.32, 0.34, 0.07, 0, 1.17, 2.08, '#2b3034').slab(0.46, 0.14, 0.1, 0.03, x, 1.33, 1.99, RUBBER, -0.4).slab(0.32, 0.18, 0.04, 0.03, -0.1, 1.2, 1.9, '#11161a');
  g.put(new THREE.TorusGeometry(0.187, 0.015, 8, 38).rotateX(-0.42).translate(...hub), RUBBER).rod(hub, [x, 1.05, 1.95], 0.03, RUBBER, 10);
  for (const a of [0, 2.1, 4.2]) { const c = Math.cos(a - Math.PI / 2) * 0.18, h = Math.sin(a - Math.PI / 2) * 0.18; g.rod(hub, [hub[0] + c, hub[1] + h * Math.cos(0.42), hub[2] - h * Math.sin(0.42)], 0.011, RUBBER, 6); }
  for (const sx of [-0.45, x]) g.slab(0.48, 0.46, 0.13, 0.07, sx, 0.8, seatZ + 0.06, SEAT, Math.PI / 2 - 0.06).slab(0.46, 0.6, 0.11, 0.09, sx, 1.13, seatZ - 0.24, SEAT, -0.12).slab(0.26, 0.17, 0.08, 0.05, sx, 1.53, seatZ - 0.29, SEAT, -0.12);
  // výstražná rampa: patky, dvě svítilny a střední díl
  for (const sx of [-0.5, 0.5]) g.box(0.07, 0.06, 0.14, sx, ROOF + 0.03, 0.73, DARK);
  g.slab(1.3, 0.045, 0.27, 0.02, 0, ROOF + 0.07, 0.73, RUBBER);
  for (const sx of [-0.43, 0.43]) { g.slab(0.4, 0.11, 0.23, 0.04, sx, ROOF + 0.147, 0.73, AMBER); for (let k = -3; k <= 3; k++) g.box(0.006, 0.112, 0.234, sx + k * 0.052, ROOF + 0.147, 0.73, '#e59412'); }
  g.slab(0.42, 0.1, 0.22, 0.02, 0, ROOF + 0.142, 0.73, '#3a4147');
}

function chassis(g: FineGeo): void {
  for (const x of [-0.4, 0.4]) g.box(0.09, 0.2, 7.2, x, 0.6, -1.3, DARK).box(0.08, 0.09, 4.7, x, 0.745, -2.5, GREY);
  for (const z of [-4.6, -3.8, -2.7, -1.8, -0.8, 0.2, 1.1]) g.box(0.8, 0.12, 0.08, 0, 0.59, z, DARK);
  for (const [z, w] of [[FRONT, 0.78], [REAR, 0.7]] as const) {
    g.rod([-w, TOW_WHEEL_Y, z], [w, TOW_WHEEL_Y, z], 0.055, '#2f3438', 12);
    for (const x of [-0.54, 0.54]) for (let k = 0; k < 4; k++) g.box(0.08, 0.015, 1.1 - k * 0.2, x, 0.47 + k * 0.018, z, '#3a4045');
  }
  g.put(new THREE.SphereGeometry(0.17, 20, 12).translate(0, TOW_WHEEL_Y, REAR), '#2f3438').rod([0, 0.45, REAR + 0.15], [0, 0.6, 0.9], 0.04, STEEL, 12);
  // zvedací válce plošiny
  for (const s of [-1, 1]) g.rod([s * 0.2, 0.52, -0.9], [s * 0.2, 0.68, -2.0], 0.05, DARK, 14).rod([s * 0.2, 0.67, -1.95], [s * 0.2, 0.76, -2.55], 0.03, STEEL, 12);
  for (const s of [-1, 1]) {
    // skříňky na popruhy a nářadí s víkem a zámkem, nádrž je vlevo vpředu
    if (s > 0) {
      g.put(new THREE.CapsuleGeometry(0.2, 0.52, 6, 22).rotateX(Math.PI / 2).translate(0.84, 0.54, -0.42), '#8c9399').cyl(0.045, 0.05, 14, 0.98, 0.7, -0.24, DARK, 'x');
      for (const z of [-0.62, -0.22]) g.put(new THREE.TorusGeometry(0.204, 0.009, 5, 28).translate(0.84, 0.54, z), RUBBER);
    }
    for (const [z, d] of s > 0 ? [[-1.45, 1.0]] as const : [[-0.42, 0.85], [-1.45, 1.0]] as const) {
      g.slab(0.4, 0.42, d, 0.03, s * 0.85, 0.56, z, GREY).slab(0.014, 0.35, d - 0.08, 0.025, s * 1.052, 0.56, z, '#6d767e').slab(0.02, 0.04, 0.12, 0.012, s * 1.064, 0.66, z, RUBBER);
      for (const k of [-0.32, 0.32]) g.cyl(0.012, 0.07, 8, s * 1.06, 0.395, z + d * k, STEEL, 'z');
    }
    // zábrana proti podjetí mezi skříňkou a zadním kolem
    g.box(0.03, 0.09, 0.5, s * 1.04, 0.52, -2.3, STEEL);
    // zadní blatník, zástěrka a hydraulická opěra
    const R = TOW_WHEEL_RADIUS + 0.045;
    for (let k = 0; k < 10; k++) { const a = Math.PI * (0.02 + 0.3 * k / 10), b = Math.PI * (0.02 + 0.3 * (k + 1) / 10); for (const m of [0, 1]) { const q = (a + b) / 2, z = Math.cos(q) * (m ? -1 : 1); g.box(0.4, 0.014, R * (b - a) * 1.08, s * 0.91, TOW_WHEEL_Y + Math.sin(q) * R, REAR + z * R, RUBBER, (m ? -1 : 1) * (Math.PI / 2 - q)); } }
    g.box(0.38, 0.32, 0.014, s * 0.91, 0.36, REAR - 0.52, RUBBER);
    g.box(0.12, 0.4, 0.12, s * 0.66, 0.5, -4.5, DARK).rod([s * 0.66, 0.42, -4.5], [s * 0.66, 0.24, -4.5], 0.035, STEEL, 12).slab(0.2, 0.03, 0.2, 0.02, s * 0.66, 0.22, -4.5, DARK);
    // zadní sdružená svítilna; svítící plocha leží těsně za ní (towLights)
    g.slab(0.4, 0.17, 0.05, 0.025, s * 0.93, 0.59, -4.985, RUBBER);
    for (const [x, c] of [[0.81, WHITE], [0.93, RED], [1.05, AMBER]] as const) g.slab(0.1, 0.125, 0.02, 0.02, s * x, 0.59, -5.013, c);
    g.box(0.05, 0.05, 0.008, s * 0.62, 0.59, -4.99, RED);
  }
  // zadní nárazník s tabulkou a výsuvné rameno na druhé vozidlo
  g.slab(2.32, 0.16, 0.12, 0.04, 0, 0.56, -4.9, DARK).slab(0.52, 0.12, 0.012, 0.01, 0, 0.58, -4.967, WHITE);
  g.box(0.13, 0.12, 0.9, 0, 0.4, -4.6, GREY).slab(1.3, 0.09, 0.09, 0.02, 0, 0.4, -5.06, GREY);
  for (const s of [-1, 1]) g.cyl(0.03, 0.14, 12, s * 0.58, 0.47, -5.06, STEEL, 'y');
}

/** plošina: horní plocha a osa sklápění jsou shodné s jednoduchým modelem, auto na ní stojí ve stejné výšce */
export function towFineDeck(): THREE.BufferGeometry {
  const g = new FineGeo();
  for (const x of [-0.55, 0.55]) g.box(0.1, 0.1, 5.1, x, -0.1, -2.6, GREY);
  for (let i = 0; i < 9; i++) g.box(2.2, 0.06, 0.06, 0, -0.06, -0.3 - i * 0.6, GREY);
  g.box(2.3, 0.022, 5.18, 0, -0.022, -2.6, DECK);
  for (const s of [-1, 1]) {
    // jízdní pás z děrovaného plechu: příčné lišty a otvory
    g.box(0.67, 0.012, 5.12, s * 0.72, -0.005, -2.6, '#858d92');
    for (let i = 0; i < 33; i++) { g.slab(0.6, 0.012, 0.02, 0.004, s * 0.72, 0.003, -0.24 - i * 0.15, '#6a737a'); for (const x of [-0.2, 0, 0.2]) g.put(new THREE.CircleGeometry(0.024, 12).rotateX(-Math.PI / 2).translate(s * 0.72 + x, 0.0025, -0.315 - i * 0.15), '#2b3135'); }
    // bočnice s oky na popruhy a obrysovými svítilnami
    g.slab(0.055, 0.15, 5.16, 0.015, s * 1.14, 0, -2.6, '#626c75').box(0.012, 0.03, 5.1, s * 1.168, 0.02, -2.6, '#dfe3e5');
    for (let i = 0; i < 6; i++) { const z = -0.45 - i * 0.86; g.put(new THREE.TorusGeometry(0.035, 0.008, 6, 18).rotateY(Math.PI / 2).translate(s * 1.105, 0.045, z), STEEL); if (i) g.slab(0.014, 0.035, 0.09, 0.008, s * 1.172, -0.04, z + 0.43, AMBER); }
  }
  // čelní zábrana z trubek, naviják s bubnem, lanem a hákem
  const rail = -0.06;
  g.rod([-1.1, 0.36, rail], [1.1, 0.36, rail], 0.026, '#67727a', 14).rod([-1.1, 0.19, rail], [1.1, 0.19, rail], 0.018, '#67727a', 12);
  for (const x of [-1.1, -0.55, 0.55, 1.1]) g.rod([x, 0, rail], [x, 0.36, rail], 0.024, '#67727a', 12);
  for (const s of [-1, 1]) g.slab(0.03, 0.24, 0.26, 0.03, s * 0.2, 0.12, -0.25, DARK).cyl(0.095, 0.016, 26, s * 0.172, 0.135, -0.25, STEEL, 'x');
  g.cyl(0.055, 0.33, 22, 0, 0.135, -0.25, '#3a4147', 'x').cyl(0.07, 0.16, 20, -0.3, 0.135, -0.25, DARK, 'x').box(0.5, 0.02, 0.32, 0, 0.012, -0.25, DARK);
  for (let i = 0; i < 17; i++) g.put(new THREE.TorusGeometry(0.066, 0.009, 6, 24).rotateY(Math.PI / 2).translate(-0.15 + i * 0.0188, 0.135, -0.25), '#7d868c');
  g.rod([0.04, 0.085, -0.29], [0.02, 0.03, -0.66], 0.008, '#7d868c', 6).put(new THREE.TorusGeometry(0.035, 0.011, 6, 18, 4.6).rotateX(Math.PI / 2).translate(0.02, 0.022, -0.7), RED);
  // zadní hrana s výstražnými pruhy a nájezdy
  for (let i = 0; i < 14; i++) g.box(0.162, 0.075, 0.02, (i - 6.5) * 0.162, -0.055, -5.205, i % 2 ? RED : WHITE);
  for (const s of [-1, 1]) g.slab(0.64, 0.02, 0.2, 0.01, s * 0.72, -0.045, -5.29, GREY, 0.42);
  return g.build();
}

export function towFineChassis(): THREE.BufferGeometry {
  const g = new FineGeo();
  cabin(g); chassis(g);
  return appendBatchWheels(g, 0, TOW_WHEEL_RADIUS, [-0.91, 0.91].flatMap((x) => [[x, FRONT, 0.27], [x, REAR, 0.36]] as const), TOW_WHEEL_Y, ROUND_WHEEL);
}

/** skla kabiny pro průhlednou dávku */
export function towFineGlass(): THREE.BufferGeometry {
  const g = new FineGeo();
  for (const s of [-1, 1]) g.put(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), sideWindow, 0.06), 5).rotateY(-Math.PI / 2).translate(s * (SIDE - 0.022), 0, 0), TINT);
  g.put(lean(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), screen, 0.08), 5), -0.013), TINT);
  g.put(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), back, 0.055), 5).translate(0, 0, BACK + 0.025), TINT);
  return g.build();
}

export function registerTow(batch: Pick<CarBatch, 'roundShapes' | 'roundGlass'>): void {
  if (batch.roundGlass.has('chassis|0')) return;
  const painted = (make: () => THREE.BufferGeometry, mask: boolean) => () => { const raw = make(), out = paintGeometry(raw, mask); raw.dispose(); return out; };
  batch.roundShapes.set('chassis|0', painted(towFineChassis, true));
  batch.roundGlass.set('chassis|0', painted(towFineGlass, false));
  batch.roundShapes.set('deck|0', painted(towFineDeck, false));
}
