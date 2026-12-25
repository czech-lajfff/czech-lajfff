// Interiér vozu Ultra v jedné geometrii s karoserií: stejný je vidět skrz skla i z místa řidiče. Palubní deska jako
// tažený profil, displeje kreslí shader (carMaterials.ts), volant se otáčí s rejdem. Obecné tvary bez značek.
import * as THREE from 'three';
import type { CarSpec } from '../carSpecs';
import { MAT, type MatId, type Parts } from './parts';
import { RIM_RADIUS, TRUCK_TILT, WHEEL_TILT, rimScale } from './steeringRim';

export { TRUCK_TILT, wheelTilt } from './steeringRim';
type V3 = readonly [number, number, number];

/** profil (z, y) tažený napříč vozem; na koncích se zaoblí dopředu. `uv` = metry napříč a po délce profilu od švu v bodě `seam`. */
export function sweep(P: Parts, profile: readonly (readonly [number, number])[], half: number, mat: MatId, opts: { from?: number; to?: number; bow?: number; steps?: number; seam?: number } = {}): void {
  const curve = new THREE.SplineCurve(profile.map(([z, y]) => new THREE.Vector2(z, y))), n = profile.length * 4, cols = opts.steps ?? 20;
  const a = opts.from ?? -half, b = opts.to ?? half, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const zs = profile.map((p) => p[0]), far = Math.max(...zs), near = Math.min(...zs);
  const line = curve.getPoints(n), arc = [0];
  for (let k = 1; k <= n; k++) arc.push(arc[k - 1] + line[k].distanceTo(line[k - 1]));
  const from = opts.seam === undefined ? -1 : arc[Math.round(opts.seam * n)];
  for (let i = 0; i <= cols; i++) {
    const t = (a + (b - a) * i / cols) / half, bow = (opts.bow ?? 0) * t ** 4;
    // ke sklu se deska zužuje a v rozích ustupuje, jinak by vyčnívala z blatníku
    for (let k = 0; k <= n; k++) { const p = line[k], deep = far > near ? (p.x - near) / (far - near) : 0, x = t * half * (1 - 0.16 * deep * deep); pos.push(x, p.y, p.x + bow * (1 - deep) - 0.16 * t ** 4 * deep * deep); uv.push(x, arc[k] - from); }
  }
  for (let i = 0; i < cols; i++) for (let k = 0; k < n; k++) { const q = i * (n + 1) + k; idx.push(q, q + n + 1, q + 1, q + 1, q + n + 1, q + n + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  P.add(g, mat);
}

/** obdélník displeje se souřadnicemi 0–1, natočený k řidiči */
export function panel(P: Parts, w: number, h: number, at: readonly [number, number, number], tilt: number, mat: MatId): void {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateY(Math.PI); g.rotateX(tilt); g.translate(...at);
  P.add(g, mat);
}

/** věnec, ramena s tlačítky a střed volantu do samostatné sítě `P.steer` */
export function steeringWheel(P: Parts, hub: V3, tilt: number, k = 1): void {
  const at = new THREE.Matrix4().makeRotationX(tilt).setPosition(...hub).scale(new THREE.Vector3(k, k, 1));
  const ring = new THREE.TorusGeometry(RIM_RADIUS, 0.0155, 12, 56); ring.scale(1, 0.965, 1); P.steer.add(ring.applyMatrix4(at), MAT.WHEEL_WRAP);
  const steer = (size: V3, p: V3, mat: MatId, r: number) => { P.steer.boxAt(size, new THREE.Matrix4().copy(at).multiply(new THREE.Matrix4().makeTranslation(...p)), mat, r); };
  steer([0.13, 0.1, 0.05], [0, -0.008, 0.012], MAT.LEATHER, 0.022);
  for (const s of [-1, 1]) {
    steer([0.115, 0.036, 0.018], [s * 0.115, 0.004, 0.012], MAT.TRIM_DARK, 0.008);
    steer([0.05, 0.03, 0.006], [s * 0.093, 0.004, 0.0], MAT.GLOSS, 0.003);
    for (const j of [-1, 1]) steer([0.016, 0.016, 0.003], [s * 0.093 + j * 0.013, 0.004, -0.004], MAT.BACKLIT, 0.001);
  }
  steer([0.034, 0.13, 0.016], [0, -0.115, 0.012], MAT.ACCENT, 0.007);
  steer([0.05, 0.05, 0.004], [0, 0.0, -0.0135], MAT.TRIM_DARK, 0.0018);
}

/** sedadlo s bočním vedením a opěrkou; širší než 0,7 m je lavice se dvěma opěrkami */
export function carSeat(P: Parts, x: number, y: number, z: number, w: number): void {
  P.box([w * 0.72, 0.13, 0.5], [x, y, z + 0.03], MAT.SEAT, { r: 0.055, seg: 4 });
  P.box([w * 0.72, 0.6, 0.12], [x, y + 0.34, z - 0.27], MAT.SEAT, { r: 0.055, seg: 4, rot: [-0.2, 0, 0] });
  for (const s of [-1, 1]) {
    P.box([w * 0.17, 0.15, 0.48], [x + s * w * 0.41, y + 0.018, z + 0.03], MAT.TRIM_SOFT, { r: 0.05, seg: 3 });
    P.box([w * 0.17, 0.5, 0.15], [x + s * w * 0.4, y + 0.32, z - 0.245], MAT.TRIM_SOFT, { r: 0.05, seg: 3, rot: [-0.2, 0, 0] });
  }
  for (const k of w > 0.7 ? [-0.36, 0.36] : [0]) {
    P.box([0.26, 0.17, 0.09], [x + k, y + 0.77, z - 0.36], MAT.SEAT, { r: 0.042, seg: 4, rot: [-0.14, 0, 0] });
    for (const s of [-1, 1]) P.box([0.01, 0.12, 0.01], [x + k + s * 0.05, y + 0.66, z - 0.345], MAT.CHROME, { seg: 0, rot: [-0.18, 0, 0] });
  }
}

/** ovládání majáku a radiostanice služebního vozu; `at` = střed panelu na svislé ploše desky, řidič sedí na +x */
function serviceSet(P: Parts, [x, y, z]: V3, blue = true): void {
  P.box([0.2, 0.085, 0.034], [x, y, z], MAT.PLASTIC, { r: 0.009, seg: 2 });
  const keys = [blue ? MAT.LAK_BLUE : MAT.LAK_GREY, MAT.SIGNAL_RED, MAT.LAK_WHITE, MAT.SIGNAL_LIME] as const;
  for (const [i, mat] of keys.entries()) for (const k of [0, 1]) P.box([0.032, 0.02, 0.01], [x + 0.066 - i * 0.044, y + 0.017 - k * 0.034, z - 0.019], k ? MAT.BACKLIT : mat, { r: 0.004, seg: 1 });
  // mikrofon na háčku a kroucená šňůra ke stanici
  const mx = x - 0.165;
  P.box([0.055, 0.08, 0.032], [mx, y + 0.012, z - 0.012], MAT.PLASTIC, { r: 0.013, seg: 3 });
  P.box([0.036, 0.03, 0.004], [mx, y + 0.028, z - 0.029], MAT.GRILLE, { r: 0.0015, seg: 1 });
  P.box([0.01, 0.034, 0.018], [mx + 0.029, y + 0.008, z - 0.012], MAT.GLOSS, { r: 0.004, seg: 1 });
  const cord: V3[] = [], turns = 13, n = turns * 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = t * turns * Math.PI * 2, q = 0.0075 * Math.min(1, 8 * t, 8 * (1 - t));
    cord.push([mx + 0.14 * t + Math.cos(a) * q * 0.4, y - 0.028 - 0.1 * Math.sin(Math.PI * t) - 0.01 * t + Math.cos(a) * q, z - 0.012 + Math.sin(a) * q]);
  }
  P.tube(cord, 0.0022, MAT.PLASTIC, { sides: 5, steps: n * 2 });
}

export interface Cabin { hw: number; belt: number; roof: number; sill: number; floor: number; rear: number; roofRear: number; van: boolean; cab: (y: number) => number }

/** palubní deska, volant, konzole, dveřní výplně, sedadla, strop; `P.steer` nese volant, který se otáčí */
export function carInterior(P: Parts, spec: CarSpec, B: Cabin): void {
  P.inner = P.steer.inner = true;
  const c = spec.cockpit, { hw, belt, floor, van } = B, [, dashY, dz] = c.dashboard, top = dashY + 0.09, dx = c.driverX, wide = hw - 0.09;
  const [wx, wy, wz] = c.wheel, front = c.windshield.lower[0];
  // vysoká nástavba (sanitka) má strop kabiny u horní hrany čelního skla, ne až pod střechou
  const ceil = Math.min(B.roof, c.windshield.upper[1] + 0.06);

  // ---------- palubní deska ----------
  sweep(P, [[front + 0.03, top - 0.06], [front - 0.03, top - 0.005], [dz + 0.02, top + 0.012], [dz - 0.12, top + 0.004], [dz - 0.19, top - 0.03], [dz - 0.195, top - 0.085], [dz - 0.17, top - 0.105]], wide, MAT.DASH, { bow: 0.05, seam: 0.44 });
  sweep(P, [[dz - 0.17, top - 0.105], [dz - 0.168, top - 0.13], [dz - 0.17, top - 0.155]], wide, MAT.ACCENT, { bow: 0.05 });
  sweep(P, [[dz - 0.17, top - 0.155], [dz - 0.19, top - 0.19], [dz - 0.16, top - 0.32], [dz - 0.02, top - 0.42], [front - 0.02, top - 0.45]], wide, MAT.TRIM_DARK, { bow: 0.05 });
  P.box([wide * 2, belt - floor, 0.05], [0, (belt + floor) / 2 - 0.05, front - 0.02], MAT.TRIM_DARK, { r: 0.01, seg: 1 });
  // výdechy s lamelami
  for (const x of [-wide + 0.12, -0.17, 0.17, wide - 0.12]) {
    const z = dz - 0.182 + 0.05 * (x / wide) ** 4 - (Math.abs(x) > 0.2 ? 0.014 : 0);
    P.box([0.17, 0.052, 0.02], [x, top - 0.13, z], MAT.GLOSS, { r: 0.009, seg: 2 });
    P.box([0.15, 0.036, 0.012], [x, top - 0.13, z - 0.008], MAT.GAP, { r: 0.004, seg: 1 });
    for (const y of [-0.011, 0, 0.011]) P.box([0.148, 0.0035, 0.016], [x, top - 0.13 + y, z - 0.01], MAT.TRIM_SOFT, { seg: 0 });
    P.box([0.008, 0.034, 0.01], [x, top - 0.13, z - 0.018], MAT.CHROME, { r: 0.003, seg: 1 });
  }
  // přístroje před řidičem se stříškou
  const gy = top + (van ? 0.032 : 0.05), gz = dz - 0.13;
  P.box([0.34, 0.13, 0.05], [dx, gy - 0.005, gz + 0.032], MAT.TRIM_DARK, { r: 0.022, seg: 3, rot: [0.2, 0, 0] });
  P.box([0.36, 0.016, 0.13], [dx, gy + 0.062, gz + 0.0], MAT.TRIM_SOFT, { r: 0.0075, seg: 2, rot: [-0.08, 0, 0] });
  panel(P, 0.3, 0.1, [dx, gy - 0.004, gz + 0.002], 0.2, MAT.GAUGE);
  // střední displej a tlačítka pod ním
  P.box([0.29, 0.175, 0.018], [0, top + 0.045, dz - 0.15], MAT.GLOSS, { r: 0.008, seg: 2, rot: [0.12, 0, 0] });
  panel(P, 0.272, 0.158, [0, top + 0.044, dz - 0.1605], 0.12, MAT.SCREEN);
  P.box([0.3, 0.04, 0.02], [0, top - 0.205, dz - 0.188], MAT.GLOSS, { r: 0.008, seg: 2 });
  for (const x of [-0.115, 0.115]) {
    const knob = new THREE.CylinderGeometry(0.018, 0.02, 0.024, 20); knob.rotateX(Math.PI / 2); knob.translate(x, top - 0.205, dz - 0.205);
    P.add(knob, MAT.CHROME);
  }
  for (let i = -2; i <= 2; i++) P.box([0.028, 0.016, 0.008], [i * 0.034, top - 0.205, dz - 0.199], MAT.BACKLIT, { r: 0.003, seg: 1 });
  // schránka u spolujezdce
  P.box([0.42, 0.003, 0.006], [-dx - 0.02, top - 0.215, dz - 0.188], MAT.GAP, { seg: 0 });
  P.box([0.07, 0.014, 0.012], [-dx - 0.02, top - 0.235, dz - 0.19], MAT.GLOSS, { r: 0.004, seg: 1 });

  // ---------- volant ----------
  steeringWheel(P, c.wheel, WHEEL_TILT, rimScale(spec.body)); // menší věnec nezakryje přístroje
  // sloupek a páčky
  P.box([0.11, 0.1, 0.22], [wx, wy - 0.03, wz + 0.13], MAT.TRIM_DARK, { r: 0.035, seg: 2, rot: [0.3, 0, 0] });
  for (const s of [-1, 1]) P.tube([[wx + s * 0.05, wy - 0.005, wz + 0.06], [wx + s * 0.12, wy + 0.01, wz + 0.055], [wx + s * 0.175, wy + 0.022, wz + 0.045]], 0.0085, MAT.TRIM_DARK, { sides: 8 });

  // ---------- konzole a řadicí páka ----------
  const cz1 = dz - 0.12, cz0 = c.seatZ - 0.32, ch = belt - 0.5;
  if (!van) {
    P.box([0.2, 0.26, cz1 - cz0], [0, ch - 0.03, (cz1 + cz0) / 2], MAT.TRIM_DARK, { r: 0.03, seg: 2 });
    P.box([0.17, 0.012, 0.36], [0, ch + 0.1, cz1 - 0.24], MAT.GLOSS, { r: 0.005, seg: 1 });
    P.box([0.18, 0.07, 0.28], [0, ch + 0.13, cz0 + 0.14], MAT.LEATHER, { r: 0.028, seg: 3 });
    for (const z of [0.36, 0.45]) { const cup = new THREE.TorusGeometry(0.037, 0.004, 6, 24); cup.rotateX(Math.PI / 2); cup.translate(0.035, ch + 0.107, cz1 - z); P.add(cup, MAT.GLOSS); }
    P.tube([[0, ch + 0.1, cz1 - 0.22], [0, ch + 0.15, cz1 - 0.225], [0, ch + 0.185, cz1 - 0.235]], 0.012, MAT.TRIM_DARK, { sides: 8 });
    P.box([0.045, 0.055, 0.06], [0, ch + 0.205, cz1 - 0.24], MAT.LEATHER, { r: 0.021, seg: 3 });
  } else {
    P.box([0.2, 0.2, 0.18], [0, top - 0.33, dz - 0.18], MAT.TRIM_DARK, { r: 0.04, seg: 2 });
    P.tube([[0.03, top - 0.27, dz - 0.26], [0.03, top - 0.19, dz - 0.3]], 0.012, MAT.TRIM_DARK, { sides: 8 });
    P.box([0.045, 0.055, 0.05], [0.03, top - 0.17, dz - 0.31], MAT.TRIM_SOFT, { r: 0.021, seg: 3 });
  }
  if (spec.beacon) serviceSet(P, [-0.13, top - 0.264, dz - (van ? 0.2 : 0.19)]);
  // pedály
  for (const [x, w] of [[dx - 0.13, 0.05], [dx, 0.07], [dx + 0.12, 0.06]] as const) P.box([w, 0.08, 0.012], [x, floor + 0.17, front - 0.14], MAT.PLASTIC, { r: 0.005, seg: 1, rot: [0.5, 0, 0] });

  // ---------- podlaha, dveřní výplně, strop ----------
  P.box([hw * 2 - 0.19, 0.05, front - B.rear - 0.05], [0, floor, (front + B.rear) / 2], MAT.TRIM_DARK, { r: 0.01, seg: 1 });
  const rows = van || spec.body === 'coupe' ? [c.seatZ + 0.22] : [c.seatZ + 0.22, c.seatZ - 0.64];
  for (const [i, z] of rows.entries()) {
    const len = i ? 0.62 : Math.min(1.0, front - c.seatZ + 0.32), zc = i ? z : front - 0.08 - len / 2, h = belt - floor - 0.1, x = hw - 0.088;
    // výplň předních dveří sahá až k podlaze a k přepážce, jinak mezerou prosvítá ulice
    const low = i ? 0.07 : 0.01, ahead = i ? 0 : 0.05;
    P.box([0.035, h + 0.07 - low, len + ahead], [x, floor + (h + 0.07 + low) / 2, zc + ahead / 2], MAT.TRIM_DARK, { r: 0.016, seg: 2, both: true });
    P.box([0.045, 0.08, len - 0.06], [x - 0.018, belt - 0.085, zc], MAT.LEATHER, { r: 0.021, seg: 3, both: true });
    P.box([0.075, 0.05, len * 0.55], [x - 0.035, belt - 0.27, zc - len * 0.1], MAT.LEATHER, { r: 0.022, seg: 3, both: true });
    P.box([0.012, 0.012, len - 0.3], [x - 0.024, belt - 0.15, zc - 0.1], MAT.ACCENT, { r: 0.005, seg: 1, both: true });
    P.box([0.014, 0.022, 0.1], [x - 0.036, belt - 0.13, zc + len * 0.22], MAT.CHROME, { r: 0.006, seg: 2, both: true });
    for (let k = 0; k < 3; k++) P.box([0.02, 0.006, 0.026], [x - 0.04, belt - 0.243, zc + len * 0.03 + k * 0.035], MAT.BACKLIT, { r: 0.0025, seg: 1, both: true });
    if (!i) { const sp = new THREE.CircleGeometry(0.075, 24); sp.rotateY(-Math.PI / 2); sp.translate(x - 0.0185, floor + 0.26, zc + len * 0.28); P.add(sp, MAT.GRILLE, { uv: (_x, y, zz) => [zz * 3, y * 3] }, true); }
  }
  const back = van ? B.rear : B.roofRear + 0.1, uz = c.windshield.upper[0];
  P.box([B.cab(ceil) * 2 - 0.3, 0.02, uz - 0.16 - back], [0, ceil - 0.055, (uz - 0.16 + back) / 2], MAT.LINER, { r: 0.009, seg: 1 });
  for (const s of [-1, 1]) P.box([0.36, 0.014, 0.15], [s * dx, ceil - 0.085, uz - 0.2], MAT.LINER, { r: 0.006, seg: 2, rot: [-0.06, 0, 0] });
  // vnitřní zrcátko
  const my = ceil - 0.125, mz = uz + (c.windshield.lower[0] - uz) * 0.12 - 0.09;
  P.box([0.235, 0.066, 0.024], [0, my, mz], MAT.TRIM_DARK, { r: 0.011, seg: 3 });
  panel(P, 0.215, 0.05, [0, my, mz - 0.0125], 0, MAT.MIRROR);

  // ---------- sedadla ----------
  const sy = spec.seatY - (van ? 0.1 : 0.19), sx = dx * 1.05;
  const seat = (x: number, z: number, w: number) => carSeat(P, x, sy, z, w);
  seat(sx, c.seatZ - 0.02, 0.5); seat(-sx, c.seatZ - 0.02, 0.5);
  if (van) P.box([hw * 2 - 0.2, B.roof - floor - 0.12, 0.04], [0, (B.roof + floor) / 2, B.rear], MAT.TRIM_DARK, { r: 0.01, seg: 1 });
  else seat(0, Math.max(c.seatZ - 0.86, B.roofRear + 0.36), hw * 2 - 0.42);
  P.inner = P.steer.inner = false;
}

/** Kabina hasičského vozu v souřadnicích kabiny (střed v počátku, čelo v `h`): řidič sedí vysoko těsně za kolmým sklem. */
export function truckInterior(P: Parts, spec: CarSpec, B: { h: number; zc: number; hw: number; ceil: number; /** kam patří výplně dveří */ door?: Parts; /** spodní hrana výplně otevřených dveří: nad obloukem kola, jinak trčí do výřezu blatníku */ doorLow?: number }): void {
  const D = B.door ?? P;
  P.inner = P.steer.inner = D.inner = true;
  const c = spec.cockpit, { h, hw, ceil } = B, dx = c.driverX, wide = hw - 0.13, hub: V3 = [dx, c.wheel[1], c.wheel[2] - B.zc], seatZ = c.seatZ - B.zc;
  const top = spec.shape.belt - 0.015, z1 = h - 0.1, z0 = h - 0.33, floor = spec.shape.sill + 0.37;

  // ---------- nízká široká deska a snížený předek ----------
  sweep(P, [[z1, top - 0.02], [z1 - 0.05, top + 0.005], [z0 + 0.06, top + 0.002], [z0 + 0.01, top - 0.02], [z0, top - 0.06], [z0 + 0.012, top - 0.085]], wide, MAT.DASH, { bow: 0.04, seam: 0.42 });
  sweep(P, [[z0 + 0.012, top - 0.085], [z0 + 0.014, top - 0.105], [z0 + 0.012, top - 0.125]], wide, MAT.ACCENT, { bow: 0.04 });
  sweep(P, [[z0 + 0.012, top - 0.125], [z0 + 0.002, top - 0.16], [z0 + 0.03, top - 0.34], [z1 - 0.05, top - 0.44], [z1, top - 0.6]], wide, MAT.TRIM_DARK, { bow: 0.04 });
  for (const x of [-wide + 0.13, -0.32, wide - 0.13]) {
    P.box([0.17, 0.06, 0.02], [x, top - 0.165, z0 + 0.012], MAT.GLOSS, { r: 0.009, seg: 2 });
    for (const y of [-0.016, 0, 0.016]) P.box([0.148, 0.004, 0.016], [x, top - 0.165 + y, z0], MAT.TRIM_SOFT, { seg: 0 });
  }
  // přístroje pod stříškou vidět nad středem položeného volantu, vedle střední displej
  P.box([0.37, 0.15, 0.05], [dx, top + 0.135, z0 + 0.172], MAT.TRIM_DARK, { r: 0.022, seg: 3, rot: [0.5, 0, 0] });
  P.box([0.39, 0.016, 0.12], [dx, top + 0.205, z0 + 0.17], MAT.TRIM_SOFT, { r: 0.0075, seg: 2, rot: [-0.05, 0, 0] });
  panel(P, 0.33, 0.11, [dx, top + 0.137, z0 + 0.1435], 0.5, MAT.GAUGE);
  P.box([0.27, 0.165, 0.018], [-0.04, top + 0.075, z0 + 0.1], MAT.GLOSS, { r: 0.008, seg: 2, rot: [0.25, 0, 0] });
  panel(P, 0.252, 0.147, [-0.04, top + 0.0725, z0 + 0.0885], 0.25, MAT.SCREEN);
  // spínače čerpadla a nástavby: dvě řady kolébek
  P.box([0.4, 0.1, 0.02], [0.0, top - 0.175, z0 + 0.004], MAT.GLOSS, { r: 0.008, seg: 2 });
  for (let i = 0; i < 7; i++) for (const k of [0, 1]) P.box([0.032, 0.03, 0.012], [-0.156 + i * 0.052, top - 0.154 - k * 0.042, z0 - 0.008], !k && i % 3 === 0 ? MAT.SIGNAL_RED : MAT.BACKLIT, { r: 0.004, seg: 1, rot: [k ? 0.12 : -0.12, 0, 0] });
  serviceSet(P, [-0.03, top - 0.29, z0 + 0.012], !!spec.beacon); // pracovní vůz modrý maják nemá
  // madlo spolujezdce a schránka
  P.tube([[-dx - 0.16, top - 0.06, z0], [-dx - 0.14, top - 0.05, z0 - 0.045], [-dx + 0.14, top - 0.05, z0 - 0.045], [-dx + 0.16, top - 0.06, z0]], 0.012, MAT.STEEL, { sides: 8, steps: 24 });
  P.box([0.4, 0.003, 0.006], [-dx - 0.12, top - 0.24, z0 + 0.012], MAT.GAP, { seg: 0 });

  // ---------- volant, sloupek, páčky, pedály ----------
  steeringWheel(P, hub, TRUCK_TILT, rimScale(spec.body));
  P.tube([[hub[0], hub[1] - 0.03, hub[2] + 0.025], [hub[0], hub[1] - 0.2, hub[2] + 0.13], [hub[0], floor + 0.1, hub[2] + 0.2]], 0.04, MAT.TRIM_DARK, { sides: 12, steps: 10 });
  for (const s of [-1, 1]) P.tube([[hub[0] + s * 0.03, hub[1] - 0.06, hub[2] + 0.05], [hub[0] + s * 0.12, hub[1] - 0.045, hub[2] + 0.06], [hub[0] + s * 0.2, hub[1] - 0.03, hub[2] + 0.06]], 0.0085, MAT.TRIM_DARK, { sides: 8 });
  for (const [x, w] of [[dx - 0.14, 0.09], [dx + 0.13, 0.07]] as const) P.box([w, 0.15, 0.014], [x, floor + 0.12, h - 0.26], MAT.PLASTIC, { r: 0.005, seg: 1, rot: [0.65, 0, 0] });

  // ---------- podlaha, kryt motoru, sedadla, zadní stěna ----------
  P.box([hw * 2 - 0.2, 0.05, h * 2 - 0.2], [0, floor - 0.02, 0], MAT.TRIM_DARK, { seg: 0 });
  P.box([0.26, 0.34, h * 1.55], [0, floor + 0.15, -0.14], MAT.TRIM_DARK, { r: 0.05, seg: 3 });
  P.box([0.2, 0.012, 0.5], [0, floor + 0.324, -0.1], MAT.TRIM_SOFT, { r: 0.005, seg: 1 });
  P.tube([[0.03, floor + 0.32, 0.26], [0.03, floor + 0.42, 0.27]], 0.012, MAT.TRIM_DARK, { sides: 8 });
  P.box([0.05, 0.06, 0.05], [0.03, floor + 0.44, 0.27], MAT.TRIM_SOFT, { r: 0.022, seg: 3 });
  for (const s of [-1, 1]) {
    const x = s * (dx + 0.06);
    carSeat(P, x, spec.seatY - 0.02, seatZ - 0.02, 0.5);
    P.box([0.34, spec.seatY - 0.08 - floor, 0.36], [x, (spec.seatY - 0.08 + floor) / 2, seatZ - 0.02], MAT.PLASTIC, { r: 0.03, seg: 2 });
  }
  P.box([hw * 2 - 0.25, ceil - floor, 0.04], [0, (ceil + floor) / 2, -h + 0.1], MAT.TRIM_DARK, { seg: 0 });

  // ---------- dveřní výplně, strop, clony, vnitřní zrcátko ----------
  const belt = spec.shape.belt, x = hw - 0.115, len = h * 2 - 0.5, zd = -0.02;
  const low = B.doorLow ?? floor + 0.02;
  D.box([0.035, belt - 0.02 - low, len], [x, (belt - 0.02 + low) / 2, zd], MAT.TRIM_DARK, { r: 0.016, seg: 2, both: true });
  D.box([0.05, 0.08, len], [x - 0.014, belt - 0.04, zd], MAT.TRIM_SOFT, { r: 0.022, seg: 3, both: true });
  D.box([0.075, 0.05, len * 0.5], [x - 0.04, belt - 0.24, zd - 0.05], MAT.SEAT, { r: 0.022, seg: 3, both: true });
  D.box([0.014, 0.024, 0.12], [x - 0.036, belt - 0.12, zd + len * 0.26], MAT.CHROME, { r: 0.006, seg: 2, both: true });
  for (let k = 0; k < 3; k++) D.box([0.02, 0.006, 0.026], [x - 0.045, belt - 0.213, zd + 0.08 + k * 0.035], MAT.BACKLIT, { r: 0.0025, seg: 1, both: true });
  P.box([hw * 2 - 0.44, 0.02, h * 2 - 0.4], [0, ceil - 0.075, -0.04], MAT.LINER, { r: 0.009, seg: 1 });
  P.box([hw * 2 - 0.5, 0.1, 0.2], [0, ceil - 0.13, h - 0.36], MAT.TRIM_SOFT, { r: 0.03, seg: 3 });
  for (const s of [-1, 1]) P.box([0.6, 0.014, 0.15], [s * 0.42, ceil - 0.205, h - 0.4], MAT.LINER, { r: 0.006, seg: 2, rot: [-0.1, 0, 0] });
  P.inner = P.steer.inner = D.inner = false;
}
