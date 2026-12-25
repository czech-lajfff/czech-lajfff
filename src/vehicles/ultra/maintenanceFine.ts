// Podrobné vozy údržby silnic pro Ultra zblízka: kabina se skutečnými okny, dveřmi a vnitřkem, rám, nástavba sypače,
// kropicí a zametací nástavba a zakřivená radlice. Obrys, kola, světla a závěs radlice jsou jako v maintenanceModel.ts.
// Obecný tvar bez značky výrobce.
import * as THREE from 'three';
import { MAINTENANCE_KINDS, type MaintenanceKind } from '../../activities/maintenanceLogic';
import { appendBatchWheels } from '../carGeometry';
import { paintGeometry, type CarBatch } from '../carBatch';
import { MAINTENANCE_COLOR, MAINTENANCE_WHEEL_RADIUS } from '../maintenanceModel';
import { ROUND_WHEEL } from '../roundWheel';
import { FineGeo, rect, roundPath, type P2, type P3 } from './fineGeo';

const CAB = MAINTENANCE_COLOR, DARK = '#20262a', RUBBER = '#141618', STEEL = '#aeb4b9', GREY = '#596573', WHITE = '#f4f1e6', RED = '#b3231b', AMBER = '#ffb01f';
/** kabina: bok, přední a zadní stěna, střecha */
const SIDE = 0.93, BACK = 0.645, ROOF = 1.965, WHEEL_Z = 1.55;
/** o kolik je sedadlo řidiče blíž k přídi než v dodávce, ze které vůz přebírá rozměry kabiny (m) */
export const WORK_SEAT_SHIFT = 0.52;
/** čelo kabiny: dole svislé, okno skloněné */
const front = (y: number) => (y < 1.3 ? 2.285 : 2.285 - (y - 1.3) * 0.3);
const door: P2[] = [[0.93, 0.6], [1.16, 0.8], [2.02, 0.8], [2.06, 1.3], [1.93, 1.88], [0.93, 1.88]];
const sideWindow: P2[] = [[1.0, 1.36], [1.985, 1.3], [1.885, 1.81], [1.0, 1.81]];
const screen: P2[] = [[-0.8, 1.36], [0.8, 1.36], [0.755, 1.83], [-0.755, 1.83]];
const grow = (pts: readonly P2[], d: number): P2[] => { const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length; return pts.map(([a, b]) => [a + Math.sign(a - cx) * d, b + Math.sign(b - cy) * d]); };
/** obrys v rovině čela (x, y) posune na skloněné čelní okno */
const lean = (g: THREE.BufferGeometry, out = 0) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + front(p.getY(i)) + out); g.computeVertexNormals(); return g; };
const ring = (pts: readonly P2[], w: number, r: number) => { const s = roundPath(new THREE.Shape(), grow(pts, w), r + w); s.holes.push(roundPath(new THREE.Path(), pts, r)); return s; };

function cabin(g: FineGeo): void {
  for (const side of [-1, 1]) {
    // bok s výřezem kola a oknem, dveře vyznačené spárou
    const s = new THREE.Shape(), arch = MAINTENANCE_WHEEL_RADIUS + 0.09;
    s.moveTo(BACK, 0.52); s.lineTo(WHEEL_Z - arch, 0.52);
    for (let k = 0; k <= 20; k++) { const a = Math.PI - Math.PI * k / 20, y = MAINTENANCE_WHEEL_RADIUS + Math.sin(a) * arch; if (y >= 0.52) s.lineTo(WHEEL_Z + Math.cos(a) * arch, y); }
    s.lineTo(WHEEL_Z + arch, 0.52); s.lineTo(2.27, 0.52); s.lineTo(front(1.3), 1.3); s.lineTo(front(ROOF) , ROOF - 0.04); s.lineTo(BACK, ROOF - 0.04); s.closePath();
    s.holes.push(roundPath(new THREE.Path(), sideWindow, 0.05));
    g.wall(s, SIDE, side, 0.05, CAB);
    g.wall(ring(grow(sideWindow, -0.022), 0.03, 0.04), SIDE + 0.004, side, 0.03, RUBBER);
    const seam = roundPath(new THREE.Path(), door, 0.06).getSpacedPoints(60);
    for (let i = 1; i < seam.length; i++) g.rod([side * (SIDE + 0.001), seam[i - 1].y, seam[i - 1].x], [side * (SIDE + 0.001), seam[i].y, seam[i].x], 0.0045, RUBBER, 4);
    g.slab(0.05, 0.035, 0.17, 0.012, side * (SIDE + 0.022), 1.2, 1.09, RUBBER).box(0.012, 0.055, 0.2, side * (SIDE + 0.002), 1.2, 1.09, DARK);
    // lem blatníku, stupačka, zrcátka na ramenech, odrazka a boční blinkr
    const lip: P3[] = [];
    for (let k = 0; k <= 22; k++) { const a = Math.PI * (0.13 + 0.74 * k / 22); lip.push([side * (SIDE + 0.012), MAINTENANCE_WHEEL_RADIUS + Math.sin(a) * (arch + 0.012), WHEEL_Z + Math.cos(a) * (arch + 0.012)]); }
    for (let k = 1; k < lip.length; k++) g.rod(lip[k - 1], lip[k], 0.02, RUBBER, 6);
    g.slab(0.2, 0.05, 0.36, 0.02, side * 0.86, 0.45, 0.9, DARK).box(0.17, 0.008, 0.3, side * 0.86, 0.477, 0.9, STEEL);
    g.rod([side * SIDE, 1.86, 2.04], [side * 1.09, 1.82, 2.1], 0.013, RUBBER).rod([side * SIDE, 1.33, 2.12], [side * 1.09, 1.4, 2.1], 0.013, RUBBER).rod([side * 1.09, 1.4, 2.1], [side * 1.09, 1.82, 2.1], 0.013, RUBBER);
    g.slab(0.19, 0.31, 0.07, 0.035, side * 1.09, 1.64, 2.09, RUBBER).box(0.155, 0.26, 0.004, side * 1.09, 1.65, 2.053, '#9fb0bb').slab(0.17, 0.12, 0.06, 0.03, side * 1.09, 1.41, 2.09, RUBBER).box(0.14, 0.09, 0.004, side * 1.09, 1.41, 2.058, '#9fb0bb');
    g.slab(0.02, 0.05, 0.1, 0.01, side * (SIDE + 0.008), 1.06, 2.14, AMBER);
    // světlomet: rám, dvě čočky a blinkr
    g.slab(0.36, 0.19, 0.05, 0.04, side * 0.72, 0.88, 2.287, RUBBER);
    for (const [x, r] of [[0.66, 0.062], [0.795, 0.05]] as const) g.put(new THREE.TorusGeometry(r, 0.008, 8, 28).translate(side * x, 0.88, 2.313), STEEL).put(new THREE.SphereGeometry(r - 0.004, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.25).translate(side * x, 0.88, 2.311), '#ffefbe');
    g.slab(0.045, 0.13, 0.03, 0.012, side * 0.885, 0.88, 2.3, AMBER);
    g.slab(0.2, 0.09, 0.03, 0.02, side * 0.66, 0.565, 2.415, '#ffefbe');
  }
  // čelo s oknem, maska, nárazník a stěrače
  const f = roundPath(new THREE.Shape(), [[-0.915, 0.66], [0.915, 0.66], [0.915, 1.3], [0.885, ROOF - 0.03], [-0.885, ROOF - 0.03], [-0.915, 1.3]], 0.05);
  f.holes.push(roundPath(new THREE.Path(), screen, 0.07));
  const plate = new THREE.ExtrudeGeometry(f, { depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 6 });
  g.put(lean(plate, -0.03), CAB);
  g.put(lean(new THREE.ExtrudeGeometry(ring(grow(screen, -0.03), 0.04, 0.06), { depth: 0.014, bevelEnabled: false, curveSegments: 6 }), 0.004), RUBBER);
  g.slab(0.86, 0.2, 0.03, 0.03, 0, 0.9, 2.298, DARK);
  for (let i = 0; i < 5; i++) g.slab(0.8, 0.016, 0.03, 0.006, 0, 0.83 + i * 0.036, 2.312, '#3a4348');
  g.box(1.5, 0.006, 0.012, 0, 1.21, 2.288, RUBBER);
  g.slab(1.88, 0.23, 0.17, 0.05, 0, 0.58, 2.33, DARK).slab(0.52, 0.12, 0.012, 0.01, 0, 0.6, 2.421, WHITE);
  for (const x of [-0.42, 0.28]) { const a: P3 = [x, 1.315, 2.305], b: P3 = [x + 0.38, 1.4, front(1.4) + 0.022]; g.rod(a, b, 0.008, RUBBER, 6).rod([x + 0.02, 1.38, front(1.38) + 0.018], [x + 0.62, 1.44, front(1.44) + 0.018], 0.007, RUBBER, 6); }
  // zadní stěna s okénkem, střecha a podlaha
  const w = roundPath(new THREE.Shape(), rect(-0.89, 0.89, 0.52, ROOF - 0.03), 0.05); w.holes.push(roundPath(new THREE.Path(), rect(-0.5, 0.5, 1.4, 1.76), 0.05));
  g.end(w, BACK + 0.02, 0.05, CAB);
  g.slab(1.84, 1.42, 0.07, 0.09, 0, ROOF - 0.025, 1.385, CAB, Math.PI / 2).box(1.7, 0.05, 1.3, 0, 0.44, 1.42, DARK);
  g.slab(1.3, 0.05, 0.16, 0.02, 0, ROOF + 0.005, 2.05, RUBBER);
  // vnitřek: přístrojová deska, volant na místě rukou řidiče, sedadla s opěrkami
  g.slab(1.7, 0.3, 0.3, 0.06, 0, 1.13, 2.07, '#2b3034').slab(0.42, 0.13, 0.1, 0.03, 0.326, 1.28, 1.99, RUBBER, -0.4);
  const hub: P3 = [0.326, 1.15, 1.11 + WORK_SEAT_SHIFT];
  g.put(new THREE.TorusGeometry(0.187, 0.015, 8, 36).rotateX(-0.42).translate(...hub), RUBBER).rod(hub, [0.326, 1.03, 1.94], 0.028, RUBBER, 10);
  for (const a of [0, 2.1, 4.2]) { const c = Math.cos(a - Math.PI / 2) * 0.18, h = Math.sin(a - Math.PI / 2) * 0.18; g.rod(hub, [hub[0] + c, hub[1] + h * Math.cos(0.42), hub[2] - h * Math.sin(0.42)], 0.011, RUBBER, 6); }
  const seatZ = 0.63 + WORK_SEAT_SHIFT;
  for (const x of [-0.42, 0.326]) g.slab(0.48, 0.46, 0.13, 0.07, x, 0.8, seatZ + 0.06, '#2f3a42', Math.PI / 2 - 0.06).slab(0.46, 0.6, 0.11, 0.09, x, 1.13, seatZ - 0.24, '#2f3a42', -0.12).slab(0.26, 0.17, 0.08, 0.05, x, 1.53, seatZ - 0.29, '#2f3a42', -0.12).box(0.4, 0.26, 0.4, x, 0.6, seatZ, DARK);
  // výstražný maják: podstavec, žebrovaný kryt a rampa
  for (const x of [-0.56, 0.56]) {
    g.cyl(0.085, 0.035, 24, x, ROOF + 0.045, 1.2, RUBBER, 'y').cyl(0.066, 0.12, 28, x, ROOF + 0.12, 1.2, AMBER, 'y', 0.06).put(new THREE.SphereGeometry(0.06, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1).translate(x, ROOF + 0.18, 1.2), AMBER);
    for (const y of [0.085, 0.115, 0.145]) g.put(new THREE.TorusGeometry(0.066, 0.004, 5, 28).rotateX(Math.PI / 2).translate(x, ROOF + y, 1.2), '#e59412');
    g.box(0.07, 0.06, 0.05, x, ROOF + 0.02, 1.2, DARK);
  }
  g.rod([-0.62, ROOF + 0.025, 1.2], [0.62, ROOF + 0.025, 1.2], 0.018, DARK, 8);
}

function chassis(g: FineGeo): void {
  for (const x of [-0.36, 0.36]) g.box(0.09, 0.17, 4.5, x, 0.56, -0.05, DARK);
  for (const z of [-2.2, -1.2, -0.3, 0.5]) g.box(0.72, 0.1, 0.08, 0, 0.56, z, DARK);
  for (const z of [-WHEEL_Z, WHEEL_Z]) { g.rod([-0.74, MAINTENANCE_WHEEL_RADIUS, z], [0.74, MAINTENANCE_WHEEL_RADIUS, z], 0.05, '#2f3438', 12); for (const x of [-0.48, 0.48]) for (let k = 0; k < 3; k++) g.box(0.07, 0.014, 0.95 - k * 0.2, x, 0.43 + k * 0.018, z, '#3a4045'); }
  g.put(new THREE.SphereGeometry(0.14, 18, 12).translate(0, MAINTENANCE_WHEEL_RADIUS, -WHEEL_Z), '#2f3438').rod([0, 0.38, -1.4], [0, 0.5, 0.6], 0.035, STEEL, 10);
  // nádrž, skříňka na nářadí a zadní blatníky se zástěrkami
  g.put(new THREE.CapsuleGeometry(0.19, 0.5, 6, 20).rotateX(Math.PI / 2).translate(0.66, 0.52, -0.25), '#8c9399').slab(0.34, 0.34, 0.75, 0.03, -0.68, 0.53, -0.3, DARK).slab(0.012, 0.03, 0.14, 0.01, -0.857, 0.6, -0.3, STEEL);
  for (const z of [-0.45, -0.05]) g.put(new THREE.TorusGeometry(0.194, 0.008, 5, 26).translate(0.66, 0.52, z), RUBBER);
  for (const s of [-1, 1]) {
    const R = MAINTENANCE_WHEEL_RADIUS + 0.07;
    for (let k = 0; k < 14; k++) { const a = Math.PI * (0.06 + 0.88 * k / 14), b = Math.PI * (0.06 + 0.88 * (k + 1) / 14); g.box(0.29, 0.014, R * (b - a) * 1.06, s * 0.82, MAINTENANCE_WHEEL_RADIUS + Math.sin((a + b) / 2) * R, -WHEEL_Z + Math.cos((a + b) / 2) * R, RUBBER, Math.PI / 2 - (a + b) / 2); }
    g.box(0.28, 0.3, 0.014, s * 0.82, 0.3, -2.0, RUBBER);
    // zadní sdružená svítilna a odrazky
    g.slab(0.36, 0.15, 0.04, 0.025, s * 0.74, 0.65, -2.44, RUBBER);
    for (const [x, c] of [[0.63, WHITE], [0.735, RED], [0.84, AMBER]] as const) g.slab(0.09, 0.11, 0.02, 0.02, s * x, 0.65, -2.466, c);
    g.box(0.05, 0.05, 0.008, s * 0.5, 0.65, -2.432, RED);
  }
  g.slab(1.9, 0.15, 0.12, 0.04, 0, 0.62, -2.36, DARK).slab(0.52, 0.12, 0.012, 0.01, 0, 0.62, -2.424, WHITE);
}

/** sypač: násypka se žebry, krycí plachta na obloucích, dopravník, rozmetadlo s lopatkami a žebřík */
function spreader(g: FineGeo): void {
  const rows = [[0.82, 0.46, -1.96, 0.18], [1.3, 0.72, -2.2, 0.42], [1.86, 0.92, -2.36, 0.56]] as const, wall = (y: number) => { const k = y < 1.3 ? 0 : 1, a = rows[k], b = rows[k + 1], t = (y - a[0]) / (b[0] - a[0]); return a.map((v, i) => v + (b[i] - v) * t); };
  const rectAt = (y: number) => { const [, w, a, b] = wall(y); return [[-w, a], [w, a], [w, b], [-w, b]] as const; };
  g.loft(rectAt(0.82), 0.82, rectAt(1.3), 1.3, CAB, true).loft(rectAt(1.3), 1.3, rectAt(1.86), 1.86, CAB, true);
  for (const s of [-1, 1]) {
    for (const t of [0.04, 0.27, 0.5, 0.73, 0.96]) { const at = (y: number): P3 => { const [, w, a, b] = wall(y); return [s * (w + 0.012), y, a + (b - a) * t]; }; g.bar(at(0.84), at(1.3), 0.05, '#d9761b').bar(at(1.3), at(1.86), 0.05, '#d9761b'); }
    g.slab(0.07, 0.07, 2.98, 0.02, s * 0.93, 1.87, -0.9, GREY);
    // podpěry nástavby na rámu
    for (const z of [-1.9, -0.9, 0.05]) g.rod([s * 0.4, 0.62, z], [s * 0.68, 1.24, z], 0.028, DARK, 8);
    for (let k = 0; k < 6; k++) g.box(0.006, 0.09, 0.16, s * 0.968, 1.87, 0.4 - k * 0.52, k % 2 ? WHITE : RED);
  }
  for (const z of [0.57, -2.37]) g.slab(1.9, 0.07, 0.07, 0.02, 0, 1.87, z, GREY);
  // plachta: mírně prohnutá mezi oblouky
  const tarp = new THREE.PlaneGeometry(1.8, 2.9, 16, 24).rotateX(-Math.PI / 2).translate(0, 0, -0.9), p = tarp.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 0.9, z = (p.getZ(i) + 2.35) / 2.9 * 5; p.setY(i, 1.9 + 0.15 * (1 - x * x) - 0.018 * Math.sin(Math.PI * (z % 1)) ** 2 * (1 - x * x)); }
  tarp.computeVertexNormals(); g.put(tarp, '#4d5863');
  // svislé čelo plachty na obou koncích
  for (const z of [0.55, -2.35]) { const s = new THREE.Shape(); s.moveTo(-0.9, 1.86); s.lineTo(0.9, 1.86); for (let k = 16; k >= 0; k--) { const x = k / 8 - 1; s.lineTo(x * 0.9, 1.9 + 0.15 * (1 - x * x)); } s.closePath(); g.end(s, z, 0.03, '#46515b'); }
  for (let k = 0; k <= 5; k++) for (const s of [-1, 1]) g.rod([s * 0.9, 1.9, -2.33 + k * 0.572], [s * 0.93, 1.78, -2.33 + k * 0.572], 0.006, WHITE, 5);
  // dopravník, skluz a rozmetadlo
  g.slab(0.4, 0.34, 0.3, 0.03, 0, 0.95, -2.16, DARK).slab(0.34, 0.5, 0.18, 0.03, 0, 0.76, -2.5, GREY, 0.12);
  g.put(new THREE.CylinderGeometry(0.3, 0.3, 0.018, 40).translate(0, 0.42, -2.56), '#a9833f').cyl(0.05, 0.12, 16, 0, 0.47, -2.56, DARK, 'y').cyl(0.09, 0.1, 20, 0, 0.36, -2.56, DARK, 'y');
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g.box(0.23, 0.05, 0.012, Math.sin(a) * 0.17, 0.452, -2.56 + Math.cos(a) * 0.17, '#c69b4c', 0, a - Math.PI / 2 + 0.25); }
  for (const s of [-1, 1]) g.rod([s * 0.3, 0.62, -2.4], [s * 0.36, 0.5, -2.86], 0.014, DARK).rod([s * 0.36, 0.5, -2.86], [0, 0.5, -2.92], 0.014, DARK); // ochranný rám
  // žebřík vzadu
  for (const x of [0.52, 0.8]) g.rod([x, 0.68, -2.36], [x, 1.86, -2.43], 0.014, STEEL);
  for (let k = 0; k < 4; k++) g.rod([0.52, 0.95 + k * 0.25, -2.32 - k * 0.03], [0.8, 0.95 + k * 0.25, -2.32 - k * 0.03], 0.012, STEEL);
}

function sweeper(g: FineGeo): void {
  g.slab(1.72, 0.98, 2.66, 0.1, 0, 1.36, -0.82, '#ece5d1').slab(1.56, 0.14, 2.5, 0.05, 0, 1.91, -0.84, '#d2cabe');
  for (const s of [-1, 1]) {
    for (const z of [-1.6, -0.85, -0.1]) { g.slab(0.012, 0.6, 0.66, 0.03, s * 0.862, 1.38, z, '#e2dac5').slab(0.03, 0.03, 0.12, 0.01, s * 0.875, 1.12, z, RUBBER); }
    // talířové kartáče na ramenech
    g.cyl(0.24, 0.06, 28, s * 0.86, 0.27, 0.44, DARK, 'y').cyl(0.06, 0.16, 16, s * 0.86, 0.36, 0.44, DARK, 'y').cyl(0.39, 0.2, 40, s * 0.86, 0.13, 0.44, '#4e3827', 'y', 0.27).rod([s * 0.86, 0.42, 0.44], [s * 0.42, 0.56, 0.1], 0.035, DARK);
  }
  const hose: P3[] = Array.from({ length: 15 }, (_, i): P3 => { const t = i / 14; return [0.74 + 0.08 * Math.sin(Math.PI * t), 1.5 - 1.22 * t, 0.56 + 0.1 * Math.sin(Math.PI * t)]; });
  for (let i = 1; i < hose.length; i++) g.rod(hose[i - 1], hose[i], i % 2 ? 0.072 : 0.066, RUBBER, 14);
  g.slab(1.4, 0.2, 0.5, 0.05, 0, 0.27, -0.57, DARK).slab(1.4, 0.76, 0.03, 0.05, 0, 1.35, -2.165, '#dcd4bf');
}

function sprinkler(g: FineGeo): void {
  const tank = new THREE.LatheGeometry([[0, -1.46], [0.45, -1.44], [0.72, -1.36], [0.815, -1.2], [0.83, -1.05], [0.83, 1.05], [0.815, 1.2], [0.72, 1.36], [0.45, 1.44], [0, 1.46]].map(([r, y]) => new THREE.Vector2(r, y)), 48).rotateX(Math.PI / 2).translate(0, 1.48, -0.86);
  g.put(tank, '#d1dce0');
  for (const z of [-1.9, -1.3, -0.5, 0.15]) g.put(new THREE.TorusGeometry(0.834, 0.014, 6, 48).translate(0, 1.48, z), GREY);
  g.cyl(0.24, 0.1, 28, 0, 2.33, -0.86, DARK, 'y').slab(0.4, 0.03, 2.4, 0.01, 0, 2.31, -0.86, '#8f989d');
  for (const s of [-1, 1]) for (const z of [-1.8, -0.1]) g.slab(0.12, 0.34, 0.4, 0.02, s * 0.46, 0.78, z, DARK);
  g.rod([-1.03, 0.45, 2.49], [1.03, 0.45, 2.49], 0.04, '#476477', 14);
  for (const x of [-0.9, -0.45, 0, 0.45, 0.9]) g.cyl(0.028, 0.08, 14, x, 0.42, 2.55, '#dfba76', 'z').cyl(0.04, 0.03, 14, x, 0.42, 2.52, DARK, 'z');
  g.slab(0.6, 0.4, 0.3, 0.04, 0, 0.86, -2.3, DARK);
}

/** neprůhledné díly vozu s kulatými koly */
export function maintenanceFineBody(kind: MaintenanceKind): THREE.BufferGeometry {
  const g = new FineGeo();
  cabin(g); chassis(g);
  if (kind === 'sweep') sweeper(g); else if (kind === 'water') sprinkler(g); else spreader(g);
  if (kind === 'plough') {
    // upínací deska radlice s čepy a hydraulickými hadicemi
    g.slab(0.92, 0.34, 0.08, 0.03, 0, 0.5, 2.44, '#3a4348');
    for (const x of [-0.36, 0.36]) g.cyl(0.035, 0.12, 14, x, 0.42, 2.49, STEEL, 'x').cyl(0.03, 0.1, 14, x, 0.6, 2.49, STEEL, 'x');
  }
  return appendBatchWheels(g, 0, MAINTENANCE_WHEEL_RADIUS, [-0.82, 0.82].flatMap((x) => [[x, WHEEL_Z, 0.24], [x, -WHEEL_Z, 0.24]] as const), MAINTENANCE_WHEEL_RADIUS, ROUND_WHEEL);
}

/** skla kabiny pro průhlednou dávku */
export function maintenanceFineGlass(): THREE.BufferGeometry {
  const g = new FineGeo(), tint = '#24333a';
  for (const s of [-1, 1]) g.put(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), sideWindow, 0.05), 5).rotateY(-Math.PI / 2).translate(s * (SIDE - 0.02), 0, 0), tint);
  g.put(lean(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), screen, 0.07), 5), -0.012), tint);
  g.put(new THREE.ShapeGeometry(roundPath(new THREE.Shape(), rect(-0.5, 0.5, 1.4, 1.76), 0.05), 5).translate(0, 0, BACK + 0.02), tint);
  return g.build();
}

/** Radlice: počátek uprostřed spodní hrany, natočení jako u jednoduchého modelu; odhrnovačka je v řezu zakřivená. */
export function bladeFine(): THREE.BufferGeometry {
  const g = new FineGeo(), yaw = -0.24, W = 1.15, co = Math.cos(yaw), si = Math.sin(yaw);
  const at = (x: number, y: number, z: number): P3 => [x * co + z * si, y, -x * si + z * co];
  // řez (z dopředu, y): břit, prohnutá plocha a přepadlý horní okraj
  const curve = (t: number): P2 => { const a = -0.62 + t * 1.75; return [0.27 - 0.42 * Math.cos(a), 0.36 + 0.42 * Math.sin(a)]; };
  const n = 18, prof = new THREE.Shape();
  for (let i = 0; i <= n; i++) { const [z, y] = curve(i / n); if (i) prof.lineTo(z, y); else prof.moveTo(z, y); }
  for (let i = n; i >= 0; i--) { const [z, y] = curve(i / n), a = -0.62 + i / n * 1.75; prof.lineTo(z - 0.022 * Math.cos(a), y + 0.022 * Math.sin(a)); }
  prof.closePath();
  const sheet = new THREE.ExtrudeGeometry(prof, { depth: 2 * W, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(W, 0, 0).rotateY(yaw);
  g.put(sheet, '#db531f');
  // gumový břit v dílech se šrouby, spodní a horní výztuha
  const [z0] = curve(0);
  for (let k = 0; k < 5; k++) { const x = -W + 0.23 + k * 0.46; g.slab(0.45, 0.15, 0.03, 0.01, ...at(x, 0.075, z0 + 0.012), RUBBER, 0, yaw); for (const d of [-0.14, 0.14]) g.put(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 8).rotateX(Math.PI / 2).rotateY(yaw).translate(...at(x + d, 0.115, z0 + 0.034)), STEEL); }
  g.rod(at(-W, 0.2, z0 - 0.09), at(W, 0.2, z0 - 0.09), 0.032, '#9c3c17', 10).rod(at(-W, ...[0.52, -0.2] as const), at(W, 0.52, -0.2), 0.03, '#9c3c17', 10);
  const [zt, yt] = curve(1); g.rod(at(-W, yt, zt), at(W, yt, zt), 0.018, '#c14618', 10);
  // žebra vzadu a okraje
  for (const x of [-1.12, -0.75, -0.38, 0, 0.38, 0.75, 1.12]) for (let i = 1; i <= 8; i++) { const [a, b] = curve((i - 1) / 8), [c, d] = curve(i / 8); g.bar(at(x, b, a - 0.045), at(x, d, c - 0.045), 0.04, '#b9481a'); }
  // ramena do tvaru A k upínací desce vozu, otočný čep a hydraulické válce
  const plate = -0.33;
  for (const s of [-1, 1]) {
    g.bar(at(s * 0.62, 0.24, -0.23), [s * 0.3, 0.42, plate], 0.075, DARK).rod(at(s * 0.7, 0.5, -0.2), [s * 0.36, 0.6, plate], 0.024, STEEL, 10);
    const mid = at(s * 0.58, 0.54, -0.23); g.rod([(mid[0] + s * 0.36) / 2, 0.572, (mid[2] + plate) / 2], [s * 0.36, 0.6, plate], 0.038, DARK, 12);
    // obrysové tyče s praporky a obrysová světla
    const foot = at(s * 1.07, 0.68, 0.03); g.rod(foot, [foot[0], 1.1, foot[2]], 0.011, WHITE, 8);
    for (const k of [0, 1]) g.rod([foot[0], 0.8 + k * 0.16, foot[2]], [foot[0], 0.88 + k * 0.16, foot[2]], 0.0125, '#e0641f', 8);
    g.box(0.008, 0.12, 0.12, foot[0], 1.06, foot[2] - 0.06, '#e0641f', 0, yaw);
  }
  g.box(0.86, 0.09, 0.07, 0, 0.42, plate, DARK).cyl(0.06, 0.16, 18, 0, 0.42, plate + 0.03, STEEL, 'y');
  const geo = appendBatchWheels(g, 0, MAINTENANCE_WHEEL_RADIUS, []);
  geo.computeBoundingBox();
  return geo.translate(0, -geo.boundingBox!.min.y, 0);
}

/** přihlásí podrobné tvary do dávky; postaví se až při prvním vykreslení zblízka v Ultra */
export function registerMaintenance(batch: Pick<CarBatch, 'roundShapes' | 'roundGlass'>): void {
  if (batch.roundShapes.has('blade|0')) return;
  const painted = (make: () => THREE.BufferGeometry) => () => { const raw = make(), out = paintGeometry(raw, false); raw.dispose(); return out; };
  for (const kind of MAINTENANCE_KINDS) {
    batch.roundShapes.set(`${kind}|0`, painted(() => maintenanceFineBody(kind)));
    batch.roundGlass.set(`${kind}|0`, painted(maintenanceFineGlass));
  }
  batch.roundShapes.set('blade|0', painted(bladeFine));
}
