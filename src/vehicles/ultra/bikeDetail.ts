// Podrobná kola pro Ultra zblízka: kulaté pláště, vyplétaná kola, řetěz s krytem, kotoučové brzdy, páky a lanka.
// Nahrazuje geometrii stejných dílů, jaké má jednoduchý model (`userData.part` v models.ts), draw cally nepřibývají.
import * as THREE from 'three';
import { ColorGeo } from '../colorGeo';
import { BIKE_TYRE, proxyGeometry, type BikePart, type VehicleModel } from '../models';
import type { HandGrip } from '../../player/crewPose';

type P3 = readonly [number, number, number];
export type BikeKind = 'ebike' | 'cargoBike' | 'escooter';
/** plášť je štíhlejší než u jednoduchého modelu, vnější poloměr mají stejný */
const TUBE = 0.025, SPOKES = 32, ROUND = 64;
const DARK = '#202225', RUBBER = '#141414', METAL = '#b8bcc0', STEEL = '#8a8e92', BLACK = '#111', CHAIN_X = -0.047;

class FineGeo extends ColorGeo {
  /** trubka mezi dvěma body */
  rod(a: P3, b: P3, r: number, color: string, seg = 10, rEnd = r): this {
    const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from), len = dir.length();
    const g = new THREE.CylinderGeometry(rEnd, r, len, seg, 1);
    g.deleteAttribute('uv');
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return this.add(g, color, new THREE.Matrix4().compose(from.addScaledVector(dir, len / 2), q, new THREE.Vector3(1, 1, 1)));
  }
  /** ohnuté lanko nebo trubka */
  cable(points: readonly P3[], r: number, color: string, steps = 18, seg = 5): this {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), steps, r, seg);
    g.deleteAttribute('uv');
    return this.add(g, color);
  }
  ball(at: P3, size: P3, color: string): this {
    const g = new THREE.SphereGeometry(1, 16, 10);
    g.deleteAttribute('uv');
    return this.add(g, color, new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion(), new THREE.Vector3(...size)));
  }
  /** prstenec kolem osy x; `wide` roztáhne průřez do šířky, úhel 0 míří dopředu a roste nahoru */
  hoop(x: number, y: number, z: number, r: number, tube: number, color: string, { wide = 1, seg = 6, around = ROUND, from = 0, arc = Math.PI * 2 } = {}): this {
    const g = new THREE.TorusGeometry(r, tube, seg, around, arc);
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().makeRotationZ(from).premultiply(new THREE.Matrix4().makeScale(1, 1, wide)));
    g.rotateY(-Math.PI / 2).translate(x, y, z);
    return this.add(g, color);
  }
}

/** vyplétané kolo s kotoučem brzdy vlevo; u hnacího kola pastorek vpravo */
function wheel(r: number, sprocket: boolean): THREE.BufferGeometry {
  const g = new FineGeo(), rim = r + BIKE_TYRE - 2 * TUBE - 0.004;
  g.hoop(0, 0, 0, r + BIKE_TYRE - TUBE, TUBE, RUBBER, { seg: 10 });
  g.hoop(0, 0, 0, rim, 0.008, STEEL, { wide: 1.9 });
  for (let k = 0; k < SPOKES; k++) {
    const side = k % 2 ? 1 : -1, a = k / SPOKES * Math.PI * 2, b = a + (k % 4 < 2 ? 1 : -1) * 1.1;
    g.rod([side * 0.032, Math.sin(b) * 0.026, Math.cos(b) * 0.026], [side * 0.004, Math.sin(a) * (rim - 0.006), Math.cos(a) * (rim - 0.006)], 0.0014, METAL, 4);
  }
  g.cyl(0.018, 0.09, 14, 0, 0, 0, DARK, 'x').cyl(0.03, 0.005, 18, 0.032, 0, 0, STEEL, 'x').cyl(0.03, 0.005, 18, -0.032, 0, 0, STEEL, 'x').cyl(0.006, 0.13, 8, 0, 0, 0, METAL, 'x');
  g.hoop(0.044, 0, 0, 0.069, 0.011, METAL, { wide: 0.1, seg: 4, around: 36 });
  for (let k = 0; k < 5; k++) { const a = k * Math.PI * 0.4; g.rod([0.044, Math.sin(a) * 0.015, Math.cos(a) * 0.015], [0.044, Math.sin(a + 0.4) * 0.062, Math.cos(a + 0.4) * 0.062], 0.003, STEEL, 4); }
  if (sprocket) g.cyl(SPROCKET, 0.004, 20, CHAIN_X, 0, 0, STEEL, 'x');
  return g.build();
}

const RING = 0.082, SPROCKET = 0.04;

/** Řetěz kolem převodníku `a` a pastorku `b` (y, z): větve po vnějších tečnách, články střídavě užší a širší; kryt nad horní větví. */
function chain(g: FineGeo, a: readonly [number, number], b: readonly [number, number]): void {
  const dy = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dy, dz), along = [dy / len, dz / len], lean = (RING - SPROCKET) / len, up = Math.sqrt(1 - lean * lean);
  // normály horní a dolní tečny; `along` míří dozadu, kolmice nahoru je (−dz, dy)/len
  const tangent = (s: number) => [along[0] * lean + s * up * -along[1], along[1] * lean + s * up * along[0]] as const;
  const top = tangent(1), low = tangent(-1), pts: [number, number][] = [];
  const angle = (n: readonly [number, number]) => Math.atan2(n[0], n[1]);
  const run = (from: readonly [number, number], to: readonly [number, number]) => { const n = Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / PITCH); for (let i = 0; i < n; i++) pts.push([from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n]); };
  const bend = (c: readonly [number, number], r: number, a0: number, a1: number) => { const turn = ((a1 - a0) % TAU + TAU) % TAU, n = Math.max(2, Math.round(turn * r / PITCH)); for (let i = 0; i < n; i++) { const t = a0 + turn * i / n; pts.push([c[0] + Math.sin(t) * r, c[1] + Math.cos(t) * r]); } };
  const on = (c: readonly [number, number], r: number, n: readonly [number, number]) => [c[0] + n[0] * r, c[1] + n[1] * r] as const;
  run(on(a, RING, top), on(b, SPROCKET, top)); bend(b, SPROCKET, angle(top), angle(low));
  run(on(b, SPROCKET, low), on(a, RING, low)); bend(a, RING, angle(low), angle(top));
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    g.box(i % 2 ? 0.0075 : 0.005, 0.0085, l * 1.08, CHAIN_X, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, i % 2 ? '#7b7f83' : '#55585c', Math.atan2(p[0] - q[0], q[1] - p[1])); });
  const c0 = on(a, RING + 0.017, top), c1 = on(b, SPROCKET + 0.017, top), at = (t: number, o: number) => [CHAIN_X - o, c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t] as const;
  g.bar(at(0, 0), at(0.86, 0), 0.007, BLACK).bar(at(0, 0.011), at(0.86, 0.011), 0.016, BLACK);
  const front = angle(top);
  g.hoop(CHAIN_X - 0.004, a[0], a[1], RING + 0.017, 0.005, BLACK, { wide: 2.4, around: 24, from: front - 1.9, arc: 1.9 });
}
const PITCH = 0.0127, TAU = Math.PI * 2;

function cranks(r: number): THREE.BufferGeometry {
  const g = new FineGeo();
  g.hoop(CHAIN_X, 0, 0, RING - 0.008, 0.007, STEEL, { wide: 0.35, seg: 4, around: 44 });
  for (let k = 0; k < 5; k++) { const a = k * TAU / 5; g.rod([CHAIN_X, 0, 0], [CHAIN_X, Math.sin(a) * (RING - 0.01), Math.cos(a) * (RING - 0.01)], 0.006, STEEL, 6); }
  g.cyl(0.02, 0.135, 16, 0, 0, 0, DARK, 'x');
  for (const s of [1, -1]) {
    g.rod([s * 0.06, 0, 0], [s * 0.06, 0, s * r], 0.013, METAL, 8, 0.009).cyl(0.017, 0.016, 12, s * 0.06, 0, 0, METAL, 'x');
    g.cyl(0.011, 0.018, 10, s * 0.06, 0, s * r, METAL, 'x').cyl(0.005, 0.1, 8, s * 0.11, 0, s * r, STEEL, 'x');
  }
  return g.build();
}
function pedal(): THREE.BufferGeometry {
  const g = new FineGeo();
  for (const z of [-0.036, 0.036]) g.box(0.088, 0.02, 0.012, 0.002, -0.012, z, BLACK);
  for (const x of [-0.036, 0.004, 0.042]) g.box(0.01, 0.018, 0.07, x, -0.012, 0, '#26282b');
  for (const z of [-0.043, 0.043]) g.box(0.05, 0.011, 0.002, 0.002, -0.012, z, '#d9822b'); // odrazky
  return g.build();
}

/** Řídítka v ose `y`, `z`: 62 cm, gripy, páky brzd, zvonek a displej; lanka vedou k bodu `to`. */
function handlebar(g: FineGeo, y: number, z: number, to: P3): void {
  g.rod([-0.31, y, z], [0.31, y, z], 0.0115, DARK, 12);
  for (const s of [-1, 1]) {
    g.rod([s * 0.19, y, z], [s * 0.318, y, z], 0.0175, BLACK, 14).cyl(0.02, 0.006, 14, s * 0.318, y, z, BLACK, 'x').cyl(0.02, 0.006, 14, s * 0.19, y, z, BLACK, 'x');
    g.cyl(0.018, 0.02, 12, s * 0.168, y, z, DARK, 'x').rod([s * 0.168, y - 0.002, z + 0.012], [s * 0.186, y - 0.014, z + 0.053], 0.006, DARK, 8);
    g.rod([s * 0.186, y - 0.014, z + 0.053], [s * 0.3, y - 0.014, z + 0.053], 0.005, METAL, 8, 0.004); // rovnoběžně s rukojetí
    g.cable([[s * 0.165, y - 0.008, z + 0.024], [s * 0.1, y + 0.012, z + 0.075], [s * 0.03, y - 0.05, z + 0.06], to], 0.0028, BLACK);
  }
  g.box(0.055, 0.012, 0.036, 0, y + 0.022, z, '#0c0d0e').ball([0.11, y + 0.016, z + 0.004], [0.017, 0.014, 0.017], METAL);
}

function saddle(g: FineGeo, y: number, z: number): void {
  g.ball([0, y - 0.006, z - 0.055], [0.078, 0.027, 0.08], '#141516').ball([0, y - 0.004, z + 0.02], [0.044, 0.024, 0.09], '#141516').ball([0, y - 0.004, z + 0.09], [0.022, 0.02, 0.045], '#141516');
  for (const x of [-0.022, 0.022]) g.rod([x, y - 0.03, z - 0.07], [x, y - 0.03, z + 0.07], 0.0035, METAL, 6);
}
const fender = (g: FineGeo, y: number, z: number, r: number, from: number, arc: number): void => {
  const R = r + BIKE_TYRE + 0.016;
  g.hoop(0, y, z, R, 0.0035, DARK, { wide: 9, around: 32, from, arc });
  for (const x of [-0.03, 0.03]) g.rod([x * 1.9, y, z], [x, y + Math.sin(from + arc - 0.12) * R, z + Math.cos(from + arc - 0.12) * R], 0.0025, STEEL, 5);
};
const caliper = (g: FineGeo, x: number, y: number, z: number): void => { g.box(0.03, 0.045, 0.032, x, y, z, '#2c2f33').cyl(0.01, 0.036, 10, x, y, z, STEEL, 'x'); };

/** dvojité vzpěry zadní stavby: vedle kola, ne skrz něj */
function rearStays(g: FineGeo, axle: P3, crank: P3, seat: P3, color: string): void {
  for (const s of [-1, 1]) {
    g.rod([s * 0.06, axle[1], axle[2]], [s * 0.034, crank[1], crank[2]], 0.009, color, 10, 0.011);
    g.rod([s * 0.06, axle[1], axle[2]], [s * 0.016, seat[1], seat[2]], 0.008, color, 10);
    g.box(0.008, 0.045, 0.04, s * 0.06, axle[1], axle[2], DARK);
  }
  caliper(g, 0.052, axle[1] + 0.052, axle[2] + 0.052);
}

type Fine = Partial<Record<BikePart | 'parked', THREE.BufferGeometry>>;
/** rám se stojánkem: za jízdy sklopeným podél rámu (`body`), u odloženého kola opřeným o zem (`parked`) */
function withStand(g: FineGeo, legs: readonly { at: P3; up: P3; down: P3 }[], r: number): Pick<Fine, 'body' | 'parked'> {
  const pose = (key: 'up' | 'down') => {
    const f = new FineGeo();
    f.merge(g, new THREE.Matrix4());
    for (const l of legs) f.rod(l.at, l[key], r, DARK, 8).ball(l[key], [r + 0.004, r + 0.001, r + 0.004], BLACK);
    return f.build();
  };
  return { body: pose('up'), parked: pose('down') };
}

function ebike(color: string, axle: number, r: number): Fine {
  const g = new FineGeo(), B: P3 = [0, 0.5, 0.1], T: P3 = [0, 0.85, -0.1], H: P3 = [0, 0.95, 0.45], h: P3 = [0, 0.84, 0.478];
  rearStays(g, [0, axle, -0.55], B, [0, 0.8, -0.072], color);
  g.rod(B, T, 0.018, color, 14).rod(T, [0, 0.925, 0.456], 0.018, color, 14).rod(B, h, 0.027, color, 16).rod([0, 0.81, 0.484], [0, 0.965, 0.457], 0.024, color, 16);
  for (const p of [T, B]) g.ball(p, [0.022, 0.022, 0.022], color);
  g.rod([0, 0.86, -0.104], [0, 0.915, -0.122], 0.014, DARK, 12); saddle(g, 0.93, -0.12);
  g.rod([0, 0.57, 0.165], [0, 0.79, 0.4], 0.043, DARK, 16).cyl(0.062, 0.078, 24, 0, B[1], B[2], '#2b2d30', 'x'); // baterie a motor
  fender(g, axle, -0.55, r, 0.35, 2.75);
  for (const x of [-0.07, 0.07]) g.rod([x, 0.815, -0.26], [x, 0.815, -0.72], 0.006, DARK, 8).rod([x * 0.85, axle, -0.55], [x, 0.815, -0.6], 0.005, DARK, 8);
  for (const z of [-0.28, -0.42, -0.56, -0.72]) g.rod([-0.07, 0.815, z], [0.07, 0.815, z], 0.005, DARK, 8);
  g.box(0.075, 0.035, 0.014, 0, 0.8, -0.735, '#c4161c');
  chain(g, [B[1], B[2]], [axle, -0.55]);
  g.cable([[0.02, 0.86, 0.47], [0.034, 0.7, 0.3], [0.03, 0.47, 0.06], [0.05, axle + 0.07, -0.5]], 0.0028, BLACK, 28);

  const f = new FineGeo(), S = (x: number, y: number, z: number): P3 => [x, y - axle, z - 0.55];
  for (const s of [-1, 1]) f.rod(S(s * 0.056, axle, 0.55), S(s * 0.05, 0.79, 0.488), 0.012, DARK, 12, 0.016);
  f.rod(S(-0.056, 0.79, 0.488), S(0.056, 0.79, 0.488), 0.018, DARK, 12).rod(S(0, 0.79, 0.488), S(0, 1.05, 0.45), 0.016, DARK, 14);
  handlebar(f, 1.05 - axle, 0.45 - 0.55, S(0.02, 0.84, 0.5));
  caliper(f, 0.052, 0.058, -0.045); f.cable([S(0.02, 0.84, 0.5), S(0.062, 0.62, 0.52), [0.055, 0.075, -0.045]], 0.0028, BLACK);
  fender(f, 0, 0, r, 0.95, 2);
  // drátěný košík s barevným štítkem a světlem vpředu
  const [x0, z0, z1, y0, y1] = [0.17, 0.545, 0.815, 0.9, 1.11];
  for (const [y, w] of [[y0, 0.004], [(y0 + y1) / 2, 0.0025], [y1, 0.006]]) { for (const x of [-x0, x0]) f.rod(S(x, y, z0), S(x, y, z1), w, BLACK, 6); for (const z of [z0, z1]) f.rod(S(-x0, y, z), S(x0, y, z), w, BLACK, 6); }
  for (let i = 0; i <= 8; i++) { const x = -x0 + i * x0 / 4; for (const z of [z0, z1]) f.rod(S(x, y0, z), S(x, y1, z), 0.0022, BLACK, 4); f.rod(S(x, y0, z0), S(x, y0, z1), 0.0022, BLACK, 4); }
  for (let i = 1; i < 6; i++) { const z = z0 + i * (z1 - z0) / 6; for (const x of [-x0, x0]) f.rod(S(x, y0, z), S(x, y1, z), 0.0022, BLACK, 4); }
  for (const x of [-0.05, 0.05]) f.rod(S(x * 0.3, 0.9, 0.475), S(x, y0, z0), 0.007, DARK, 8);
  f.box(0.2, 0.1, 0.006, ...S(0, 1.035, z1 + 0.006), color);
  f.cyl(0.032, 0.04, 18, ...S(0, 0.93, z1 + 0.02), DARK, 'z').cyl(0.028, 0.008, 18, ...S(0, 0.93, z1 + 0.043), '#fff6d0', 'z').rod(S(0, 0.93, z1), S(0, y0, z1 - 0.02), 0.006, DARK, 6);
  const stand = withStand(g, [{ at: [0.056, 0.43, -0.12], up: [0.085, 0.33, -0.5], down: [0.17, 0.009, -0.2] }], 0.008);
  return { ...stand, bars: f.build(), crank: cranks(0.13), pedal: pedal(), front: wheel(r, false), rear: wheel(r, true) };
}

function cargo(color: string, axle: number, r: number, frontR: number): Fine {
  const g = new FineGeo(), B: P3 = [0, 0.49, -0.12], REAR = -1.02;
  rearStays(g, [0, axle, REAR], B, [0, 0.79, -0.318], color);
  g.rod(B, [0, 0.86, -0.34], 0.019, color, 14).rod([0, 0.8, -0.32], [0, 0.84, 0.34], 0.019, color, 14).rod(B, [0, 0.44, 0.38], 0.026, DARK, 16).rod([0, 0.42, 0.39], [0, 0.9, 0.33], 0.025, color, 16);
  for (const x of [-0.12, 0.12]) g.rod([x, 0.46, 0.4], [x, 0.46, 1.36], 0.022, DARK, 14);
  g.rod([-0.14, 0.45, 0.39], [0.14, 0.45, 0.39], 0.024, DARK, 14);
  g.rod([0, 0.86, -0.34], [0, 0.945, -0.36], 0.014, DARK, 12); saddle(g, 0.965, -0.36);
  g.rod([0, 0.585, -0.165], [0, 0.77, -0.275], 0.04, DARK, 16).cyl(0.064, 0.078, 24, ...B, '#2b2d30', 'x');
  fender(g, axle, REAR, r, 0.3, 2.8);
  chain(g, [B[1], B[2]], [axle, REAR]);
  g.cable([[0.02, 0.86, 0.3], [0.03, 0.8, 0.05], [0.03, 0.6, -0.22], [0.05, axle + 0.07, REAR + 0.05]], 0.0028, BLACK, 28);
  // vratná přepravka: dno, prkénka stěn s mezerami, rohové sloupky a trubkový lem
  g.box(0.82, 0.05, 0.92, 0, 0.555, 0.94, '#36443b');
  for (let i = 0; i < 4; i++) { const y = 0.635 + i * 0.105, c = i % 2 ? '#5b7363' : '#52695b'; for (const x of [-0.4, 0.4]) g.box(0.022, 0.086, 0.9, x, y, 0.94, c); for (const z of [0.49, 1.39]) g.box(0.8, 0.086, 0.022, 0, y, z, c); }
  const c4 = [[-0.4, 0.49], [0.4, 0.49], [0.4, 1.39], [-0.4, 1.39]] as const;
  c4.forEach(([x, z], i) => { const [x1, z1] = c4[(i + 1) % 4]; g.rod([x, 0.54, z], [x, 1.01, z], 0.017, '#3f4f45', 10).rod([x, 1.005, z], [x1, 1.005, z1], 0.016, '#74836f', 10).ball([x, 1.005, z], [0.017, 0.017, 0.017], '#74836f'); });
  g.cyl(0.036, 0.035, 20, 0, 0.88, 1.42, DARK, 'z').cyl(0.031, 0.008, 20, 0, 0.88, 1.441, '#fff3cd', 'z').box(0.075, 0.035, 0.014, 0, 0.72, -1.04 - r * 0.38, '#b5222b');

  const f = new FineGeo(), S = (x: number, y: number, z: number): P3 => [x, y - 0.9, z - 0.33];
  f.rod(S(0, 0.88, 0.332), S(0, 1.05, 0.31), 0.018, DARK, 14).ball(S(0, 1.05, 0.31), [0.021, 0.021, 0.021], DARK).rod(S(0, 1.05, 0.31), S(0, 1.06, 0.16), 0.015, DARK, 14);
  handlebar(f, 0.16, 0.16 - 0.33, S(0.02, 0.9, 0.32));
  const k = new FineGeo();
  for (const s of [-1, 1]) k.rod([s * 0.056, 0, 0], [s * 0.05, 0.262, 0], 0.011, DARK, 12, 0.014);
  k.rod([-0.056, 0.262, 0], [0.056, 0.262, 0], 0.016, DARK, 12); caliper(k, 0.052, 0.058, -0.045);
  // dvounohý stojan pod ložným nosníkem, za jízdy leží podél něj
  const stand = withStand(g, [-1, 1].map((s) => ({ at: [s * 0.15, 0.44, 0.44] as P3, up: [s * 0.15, 0.415, 0.87] as P3, down: [s * 0.21, 0.01, 0.38] as P3 })), 0.009);
  return { ...stand, bars: f.build(), fork: k.build(), crank: cranks(0.13), pedal: pedal(), front: wheel(frontR, false), rear: wheel(r, true) };
}

/** koloběžka: plné pneumatiky na litých discích, stupátko se zaoblenými konci, vidlice, skládací kloub a páky */
function scooter(color: string, r: number): Fine {
  const g = new FineGeo(), F = 0.42, R = -0.4, top: P3 = [0, 1.13, 0.5], low: P3 = [0, 0.27, 0.431];
  // stupátko: skříň baterie, zaoblené konce, protiskluz s drážkami a boční lišty
  g.box(0.17, 0.056, 0.42, 0, 0.158, 0.01, DARK).cyl(0.085, 0.056, 28, 0, 0.158, 0.215, DARK, 'y').cyl(0.085, 0.056, 28, 0, 0.158, -0.195, DARK, 'y');
  g.box(0.142, 0.006, 0.42, 0, 0.189, 0.01, '#2b2d2f');
  for (let i = 0; i < 10; i++) g.box(0.13, 0.004, 0.012, 0, 0.194, -0.17 + i * 0.04, '#17181a');
  for (const s of [-1, 1]) g.rod([s * 0.087, 0.176, -0.19], [s * 0.087, 0.176, 0.2], 0.005, color, 8);
  // krk se skládacím kloubem, sloupek a vidlice
  g.rod([0, 0.165, 0.24], [0, 0.29, 0.405], 0.026, DARK, 14, 0.022).cyl(0.02, 0.066, 16, 0, 0.29, 0.415, STEEL, 'x').rod([0.036, 0.29, 0.415], [0.04, 0.37, 0.4], 0.006, METAL, 8);
  g.rod(low, [0, 1.1, 0.4976], 0.021, color, 20).rod([0, 0.255, 0.43], [0, 0.32, 0.435], 0.028, DARK, 18).rod([0, 1.07, 0.495], [0, 1.145, 0.501], 0.026, DARK, 16);
  g.rod([-0.05, 0.25, 0.43], [0.05, 0.25, 0.43], 0.015, DARK, 12);
  for (const s of [-1, 1]) g.rod([s * 0.047, 0.252, 0.43], [s * 0.047, r, F], 0.011, DARK, 12, 0.014).cyl(0.017, 0.012, 14, s * 0.05, r, F, STEEL, 'x');
  g.cyl(0.006, 0.11, 8, 0, r, F, METAL, 'x');
  for (const s of [-1, 1]) g.rod([s * 0.055, 0.15, -0.235], [s * 0.047, r, R], 0.011, DARK, 10).cyl(0.017, 0.012, 14, s * 0.05, r, R, STEEL, 'x');
  g.cyl(0.006, 0.11, 8, 0, r, R, METAL, 'x');
  // blatníky v barvě, zadní světlo a odrazky
  g.hoop(0, r, F, r + 0.018, 0.004, color, { wide: 7, around: 22, from: 0.5, arc: 1.45 }).hoop(0, r, R, r + 0.018, 0.004, color, { wide: 7, around: 26, from: 0.75, arc: 2 });
  g.box(0.046, 0.024, 0.016, 0, 0.187, -0.512, '#c4161c');
  for (const s of [-1, 1]) g.box(0.004, 0.022, 0.05, s * 0.086, 0.152, -0.15, '#d9822b');
  // řídítka: gripy, páka brzdy, plyn, zvonek, displej, světlo a lanko
  g.rod([-0.24, top[1], top[2]], [0.24, top[1], top[2]], 0.012, DARK, 14);
  for (const s of [-1, 1]) g.rod([s * 0.13, top[1], top[2]], [s * 0.245, top[1], top[2]], 0.0175, BLACK, 16).cyl(0.02, 0.006, 16, s * 0.247, top[1], top[2], BLACK, 'x').cyl(0.018, 0.018, 14, s * 0.115, top[1], top[2], DARK, 'x');
  g.rod([0.115, top[1] - 0.002, top[2] + 0.012], [0.131, top[1] - 0.006, top[2] + 0.043], 0.006, DARK, 8).rod([0.131, top[1] - 0.006, top[2] + 0.043], [0.23, top[1] - 0.006, top[2] + 0.043], 0.005, METAL, 8, 0.004);
  g.rod([-0.115, top[1] - 0.01, top[2] - 0.012], [-0.125, top[1] - 0.034, top[2] - 0.022], 0.007, color, 8).ball([-0.085, top[1] + 0.016, top[2]], [0.015, 0.013, 0.015], METAL);
  g.box(0.085, 0.014, 0.055, 0, 1.153, 0.498, DARK).box(0.068, 0.003, 0.038, 0, 1.161, 0.498, '#0f1c26');
  g.cyl(0.027, 0.036, 20, 0, 0.98, 0.516, DARK, 'z').cyl(0.023, 0.006, 20, 0, 0.98, 0.536, '#fff6d0', 'z');
  g.cable([[0.112, 1.122, 0.522], [0.06, 1.1, 0.56], [0.028, 1.0, 0.525], [0.027, 0.6, 0.475], [0.03, 0.34, 0.45], [0.05, 0.2, 0.445]], 0.0028, BLACK, 30);

  const w = new FineGeo(), T = 0.024;
  w.hoop(0, 0, 0, r - T, T, RUBBER, { seg: 12, around: 56 }).hoop(0, 0, 0, r - 2 * T, 0.006, STEEL, { wide: 3, seg: 6, around: 40 });
  for (let k = 0; k < 6; k++) { const a = k * TAU / 6; w.rod([0, Math.sin(a) * 0.02, Math.cos(a) * 0.02], [0, Math.sin(a) * (r - 2 * T), Math.cos(a) * (r - 2 * T)], 0.0085, '#5a5d60', 8, 0.007); }
  w.cyl(0.026, 0.05, 20, 0, 0, 0, '#3a3d40', 'x').cyl(0.012, 0.062, 12, 0, 0, 0, STEEL, 'x');
  const wheels = w.build();
  return { ...withStand(g, [{ at: [0.08, 0.13, -0.05], up: [0.082, 0.119, -0.21], down: [0.16, 0.009, -0.15] }], 0.008), front: wheels, rear: wheels };
}

const built = new Map<string, Fine>();

/** Vymění díly kola za podrobné (`on`) nebo zpět za jednoduché; geometrie se staví jednou pro barvu a sdílí se. */
export function setBikeDetail(model: VehicleModel, kind: BikeKind, color: string, on: boolean): void {
  const key = `${kind}|${color}`;
  let fine = built.get(key);
  if (on && !fine) {
    const radius = (i: number) => (model.wheels[i].userData.radius ?? model.wheelRadius) - BIKE_TYRE;
    const rear = model.wheels.findIndex((w) => w.userData.part === 'rear'), r = model.wheelRadius!;
    built.set(key, fine = kind === 'escooter' ? scooter(color, r) : kind === 'ebike' ? ebike(color, r, radius(rear)) : cargo(color, r, radius(rear), radius(1 - rear)));
  }
  if (on) for (const g of Object.values(fine!)) g.userData.shared = true;
  model.root.traverse((o) => {
    const part = o.userData.part as BikePart | undefined;
    if (!part || !(o instanceof THREE.Mesh)) return;
    o.userData.plain ??= o.geometry;
    o.geometry = on ? fine![part] ?? o.userData.plain : o.userData.plain;
  });
}

/** Sloučený zástupce odloženého kola: podrobné díly a vyklopený stojánek. Volej až po `setBikeDetail(…, true)`. */
export function parkedBikeGeometry(model: VehicleModel, kind: BikeKind, color: string, cacheKey: string): THREE.BufferGeometry {
  const fine = built.get(`${kind}|${color}`)!, frame = model.root.children.find((o) => o.userData.part === 'body') as THREE.Mesh;
  frame.geometry = fine.parked!;
  const geometry = proxyGeometry(model, cacheKey, true);
  frame.geometry = fine.body!;
  return geometry;
}

/** poloměr gripu pod dlaní (m), stejný jako v `handlebar` */
const GRIP_R = 0.0175;
/** o kolik je dlaň dál od středu než úchop jednoduché postavy (m): konec gripu z ní nevyčnívá */
export const HAND_OUT = 0.04;
/**
 * Ruce jezdce na gripech kola pro `RideRig.hands`: dlaň shora, prsty přes grip dopředu a dolů. `grip` je střed rovných
 * řídítek (y, z) vůči kořeni postavy, `bar` jako v `RideRig`.
 */
export function barHands(grip: readonly [number, number], bar: { half: number; turn: number; behind: number }): [HandGrip, HandGrip] {
  const c = Math.cos(bar.turn), s = Math.sin(bar.turn), down = 0.5, half = bar.half + HAND_OUT, dy = Math.sin(down), dz = Math.cos(down);
  const hand = (sign: 1 | -1): HandGrip => ({
    at: [sign * half * c - bar.behind * s + dy * GRIP_R * s, grip[0] + dz * GRIP_R, grip[1] - sign * half * s + bar.behind * (1 - c) + dy * GRIP_R * c],
    fingers: [dz * s, -dy, dz * c], palm: [-dy * s, -dz, -dy * c], curl: 0.95,
  });
  return [hand(1), hand(-1)];
}
