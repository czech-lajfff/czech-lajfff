import { OAR, OARLOCK } from './oars';
import { playerLamps } from './carLampMesh';
import { applyLampLight } from '../world/lampLight';
import * as THREE from 'three';
import { ColorGeo, tubeGeometry, vcMesh } from './colorGeo';
import { CAR_SPECS, type CarSpec } from './carSpecs';
import { applyCarGlass, carBodyGeometry, carGlassMaterial, splitCarGlass, wheelGeo, wheelSpots } from './carGeometry';
import { applyCarDamageUniforms, cloneCarMaterial } from './carDamageShader';
import type { CarDamageState } from './carDamage';
import { KAYAK_BLADE, KAYAK_GRIP, RAFT_BLADE, RAFT_TOP } from './paddleStroke';
import { SUP_SHAFT } from './supPaddle';

export interface VehicleModel {
  root: THREE.Group; wheels: THREE.Object3D[]; prop?: THREE.Object3D; paddle?: THREE.Object3D; paddles?: THREE.Object3D[]; oars?: THREE.Object3D[]; lights?: THREE.Mesh[];
  updateLamps?: ReturnType<typeof playerLamps>['update'];
  setDamage?: () => void;
  disposeDamage?: () => void;
  /** zatahovací podvozek (letadlo) */ gear?: THREE.Object3D[];
  /** poloměr kol pro jejich otáčení (výchozí 0,34 m); kolo s jiným poloměrem ho má v `userData.radius` */ wheelRadius?: number;
  /** půl rozvoru jednostopého vozidla: místa, kde kola stojí na zemi */ halfBase?: number;
  /** místa jezdce na kole v osách modelu (y, z): střed klik a jejich délka, řídítka, půl rozteče gripů a jak daleko jsou za osou řízení */
  rider?: { crank: [number, number]; crankR: number; bars: [number, number]; half: number; behind: number };
  /** natočí kliky (úhel levého pedálu, viz `ridePose`) a řízení (kladné doleva) */ ride?: (crank: number, steer: number) => void;
}

function shadow(g: THREE.Object3D) { g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; }); }

// ---------- osobní auta, dodávky, taxi a IZS (C4b) ----------
export { BODY_SPECS, CAR_SPECS, EMERGENCY_SPECS, EMERGENCY_KINDS, CAR_BODIES, PASSENGER_BODIES, passengerBody, PAINT_KEY, TAXI_COLOR } from './carSpecs';
export type { CarKind, CarBody, CarSpec, CarShape, EmergencyKind } from './carSpecs';

/** materiál karoserie s barvami vrcholů (hráčovo auto, zástupci); stejné parametry jako dávka aut provozu */
const carVcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
applyCarGlass(carVcMat);
applyLampLight(carVcMat, 'object');
const carWheelGeos = new Map<string, THREE.BufferGeometry>();

/**
 * Plný model auta (hráčovo vozidlo za jízdy): karoserie LOD0 jako jeden mesh s barvami vrcholů, kola podle `CarSpec`
 * zvlášť (otáčení kolem osy x, přední natočení kolem y: pořadí os YXZ) a světlomety jako jeden mesh. Svozový vůz
 * používá šest kol; při směně se jeho statická karoserie kreslí společnou dávkou.
 */
export function carModel(color: string, spec: CarSpec = CAR_SPECS.car, damage?: CarDamageState): VehicleModel {
  const root = new THREE.Group();
  const raw = carBodyGeometry(spec, 0, color, false), parts = splitCarGlass(raw);
  raw.dispose();
  const damageBody = damage ? cloneCarMaterial(carVcMat) : null;
  const damageGlass = damage ? cloneCarMaterial(carGlassMaterial(carVcMat)) : null;
  const syncBody = damageBody && damage ? applyCarDamageUniforms(damageBody, damage) : null;
  const syncGlass = damageGlass && damage ? applyCarDamageUniforms(damageGlass, damage) : null;
  const body = new THREE.Mesh(parts.body, damageBody ?? carVcMat);
  body.name = 'car-body';
  root.add(body);
  const glass = new THREE.Mesh(parts.glass, damageGlass ?? carGlassMaterial(carVcMat));
  glass.name = 'car-glass';
  root.add(glass);
  const wheels: THREE.Object3D[] = [];
  for (const [x, z] of wheelSpots(spec)) {
    const side = Math.sign(x);
    const key = `${spec.wheelRadius}|${spec.wheelWidth}|${side}|${spec.wheelSegments ?? 12}`;
    let wg = carWheelGeos.get(key);
    if (!wg) { wg = wheelGeo(spec.wheelRadius, spec.wheelWidth, side, 0, spec.wheelSegments).build(); carWheelGeos.set(key, wg); }
    const w = new THREE.Mesh(wg, carVcMat);
    w.position.set(x, spec.wheelRadius, z);
    w.rotation.order = 'YXZ';
    root.add(w);
    wheels.push(w);
  }
  const { mesh: lamp, update: updateLamps } = playerLamps(spec);
  root.add(lamp);
  shadow(root);
  glass.castShadow = false;
  lamp.castShadow = false;
  const setDamage = () => {
    syncBody?.();
    syncGlass?.();
  };
  return {
    root, wheels, lights: [lamp], updateLamps, wheelRadius: spec.wheelRadius, setDamage,
    disposeDamage: () => { damageBody?.dispose(); damageGlass?.dispose(); },
  };
}

// ---------- kola, koloběžky, lodě, letadlo ----------
// Každý model má jeden sloučený mesh těla s barvami vrcholů (ColorGeo) a samostatné jen pohyblivé díly
// (kola, vrtule, podvozek). Zaparkovaná vozidla kreslí sloučeného zástupce (bakeProxy, 1 draw call).
const FRAME_DARK = '#202225', TYRE = '#161616', METAL = '#b8bcc0', GLASS_C = '#1d2a36';
const rowboatMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
applyLampLight(rowboatMaterial, 'object');

/** kolo jízdního kola: plášť (torus), ráfek, 6 drátů a náboj; osa x, střed v počátku */
/** tloušťka pláště: osa kola leží r + BIKE_TYRE nad vozovkou */
export const BIKE_TYRE = 0.035;
/** díly kola, které Ultra zblízka vymění za podrobné (`ultra/bikeDetail.ts`) */
export type BikePart = 'body' | 'bars' | 'fork' | 'crank' | 'pedal' | 'front' | 'rear';
const part = (m: THREE.Mesh, name: BikePart): THREE.Mesh => { m.userData.part = name; return m; };
function bikeWheelGeo(r: number): THREE.BufferGeometry {
  const g = new ColorGeo();
  const tyre = new THREE.TorusGeometry(r, BIKE_TYRE, 5, 16);
  tyre.deleteAttribute('uv');
  tyre.rotateY(Math.PI / 2);
  g.add(tyre, TYRE);
  for (let k = 0; k < 3; k++) g.box(0.012, 2 * r - 0.05, 0.012, 0, 0, 0, METAL, (k * Math.PI) / 3);
  g.cyl(0.04, 0.12, 6, 0, 0, 0, '#3a3a3a', 'x');
  return g.build();
}

/** Kliky s převodníkem a pedály: ramena se točí, pedály zůstávají vodorovně pod botami. */
function bikeCranks(root: THREE.Group, [y, z]: readonly [number, number], r: number): (turn: number) => void {
  const arms = new THREE.Group(), g = new ColorGeo();
  arms.position.set(0, y, z);
  g.cyl(0.085, 0.016, 12, 0.03, 0, 0, '#3a3d40', 'x').cyl(0.018, 0.12, 6, 0, 0, 0, METAL, 'x');
  for (const s of [1, -1]) g.bar([s * 0.055, 0, 0], [s * 0.055, 0, s * r], 0.024, METAL);
  arms.add(part(vcMesh(g.build()), 'crank'));
  // chodidlo stojí na ose pedálu, stupačka je těsně pod ním
  const plate = new ColorGeo().box(0.1, 0.024, 0.085, 0, -0.012, 0, '#111').build();
  const pedals = [1, -1].map((s) => { const p = part(vcMesh(plate), 'pedal'); p.name = 'pedal'; p.position.set(s * 0.112, 0, s * r); arms.add(p); return p; });
  root.add(arms);
  return (turn) => { arms.rotation.x = -turn; for (const p of pedals) p.rotation.x = turn; };
}
/** Řízení: díl s počátkem na ose řízení, která vede bodem `at` směrem `axis`. */
function bikeSteering(root: THREE.Group, at: readonly [number, number, number], axis: THREE.Vector3): { part: THREE.Group; turn: (a: number) => void } {
  const part = new THREE.Group();
  part.position.set(...at);
  axis.normalize(); root.add(part);
  return { part, turn: (a) => { part.quaternion.setFromAxisAngle(axis, a); } };
}

export function bikeModel(color: string): VehicleModel {
  const root = new THREE.Group(), R = 0.34, AXLE = R + BIKE_TYRE;
  const g = new ColorGeo();
  const V = (x: number, y: number, z: number) => [x, y, z] as const;
  const tube = (a: readonly [number, number, number], b: readonly [number, number, number], t = 0.045, c = color) => g.bar(a, b, t, c);
  // rám (stejné body jako dřív: sedlo 0,92 m, řídítka 1,05 m, osy kol ±0,55 m)
  tube(V(0, AXLE, -0.55), V(0, 0.85, -0.1));
  tube(V(0, AXLE, -0.55), V(0, 0.5, 0.1));
  tube(V(0, 0.5, 0.1), V(0, 0.85, -0.1));
  tube(V(0, 0.5, 0.1), V(0, 0.95, 0.45), 0.06);
  tube(V(0, 0.85, -0.1), V(0, 0.95, 0.45));
  tube(V(0, 0.85, -0.1), V(0, 0.9, -0.12), 0.03, FRAME_DARK); // sedlovka
  g.box(0.16, 0.06, 0.26, 0, 0.92, -0.12, '#111'); // sedlo
  g.box(0.12, 0.12, 0.4, 0, 0.68, 0.18, FRAME_DARK, -0.4); // baterie na spodní trubce
  // zadní blatník (dva úseky) a nosič
  tube(V(0, 0.68, -0.85), V(0, 0.77, -0.55), 0.05, FRAME_DARK);
  tube(V(0, 0.77, -0.55), V(0, 0.68, -0.25), 0.05, FRAME_DARK);
  g.box(0.16, 0.03, 0.4, 0, 0.8, -0.48, FRAME_DARK); // nosič
  g.box(0.06, 0.04, 0.03, 0, 0.8, -0.69, '#c4161c'); // odrazka
  root.add(part(vcMesh(g.build()), 'body'));
  // řízení: vidlice, představec, řídítka s gripy, přední blatník, košík a světlo se otáčejí s předním kolem
  const FRONT = 0.55, BARS: [number, number] = [1.05, 0.45];
  const steer = bikeSteering(root, [0, AXLE, FRONT], new THREE.Vector3(0, BARS[0] - AXLE, BARS[1] - FRONT));
  const f = new ColorGeo(), S = (x: number, y: number, z: number) => [x, y - AXLE, z - FRONT] as const;
  for (const x of [-0.055, 0.055]) f.bar(S(x, AXLE, FRONT), S(x, 0.79, 0.488), 0.026, FRAME_DARK);
  f.bar(S(-0.068, 0.79, 0.488), S(0.068, 0.79, 0.488), 0.04, FRAME_DARK);
  f.bar(S(0, 0.79, 0.488), S(0, ...BARS), 0.04, FRAME_DARK);
  f.bar(S(-0.31, ...BARS), S(0.31, ...BARS), 0.03, FRAME_DARK);
  for (const x of [-0.26, 0.26]) f.box(0.12, 0.042, 0.042, ...S(x, ...BARS), '#111');
  f.bar(S(0, 0.68, 0.25), S(0, 0.77, 0.55), 0.05, FRAME_DARK).bar(S(0, 0.77, 0.55), S(0, 0.68, 0.85), 0.05, FRAME_DARK);
  f.box(0.35, 0.22, 0.28, ...S(0, 1.0, 0.68), color); // košík
  f.box(0.3, 0.02, 0.24, ...S(0, 1.115, 0.68), '#2b2b2b');
  f.box(0.08, 0.06, 0.05, ...S(0, 0.98, 0.83), '#fff6d0'); // světlo
  steer.part.add(part(vcMesh(f.build()), 'bars')); steer.part.name = 'bars'; steer.part.userData.grip = S(0.26, ...BARS);
  const CRANK: [number, number] = [0.5, 0.1], turn = bikeCranks(root, CRANK, 0.13);
  const wg = bikeWheelGeo(R);
  const wheels: THREE.Object3D[] = [];
  for (const parent of [steer.part, root]) {
    const w = part(vcMesh(wg), parent === root ? 'rear' : 'front');
    if (parent === root) w.position.set(0, AXLE, -FRONT);
    parent.add(w);
    wheels.push(w);
  }
  shadow(root);
  return { root, wheels, wheelRadius: AXLE, halfBase: FRONT, rider: { crank: CRANK, crankR: 0.13, bars: BARS, half: 0.26, behind: 0 },
    ride: (crank, a) => { turn(crank); steer.turn(a); } };
}

/** Neutrální dvoukolové nákladní elektrokolo typu long-john: nízký box před řídítky, delší rám a dvě kola. */
export function cargoBikeModel(color: string): VehicleModel {
  const root = new THREE.Group(), R = 0.35, AXLE = R + BIKE_TYRE;
  // přední kolo 20″: celé se vejde pod dno bedny a má pod ní místo na zatáčení
  const FR = 0.205, FRONT_AXLE = FR + BIKE_TYRE;
  const CRANK: [number, number] = [0.49, -0.12], BARS: [number, number] = [1.06, 0.16];
  const g = new ColorGeo();
  const V = (x: number, y: number, z: number) => [x, y, z] as const;
  const tube = (a: readonly [number, number, number], b: readonly [number, number, number], t = 0.045, c = color) => g.bar(a, b, t, c);
  const rear = -1.02, front = 1.02;
  // Zadní část rámu a dlouhé spodní nosníky pod nákladovým boxem.
  tube(V(0, AXLE, rear), V(0, ...CRANK));
  tube(V(0, ...CRANK), V(0, 0.86, -0.34));
  tube(V(0, 0.8, -0.32), V(0, 0.84, 0.34));
  tube(V(0, ...CRANK), V(0, 0.44, 0.38), 0.055, FRAME_DARK);
  for (const x of [-0.12, 0.12]) tube(V(x, 0.46, 0.4), V(x, 0.46, 1.36), 0.05, FRAME_DARK);
  tube(V(-0.14, 0.45, 0.39), V(0.14, 0.45, 0.39), 0.05, FRAME_DARK);
  tube(V(0, 0.42, 0.39), V(0, 0.9, 0.33), 0.055); // hlavová trubka před bednou
  // Sedlo, baterie, motor a kliky – záměrně bez loga i barev konkrétní služby.
  tube(V(0, 0.78, -0.34), V(0, 0.94, -0.36), 0.035, FRAME_DARK);
  g.box(0.18, 0.055, 0.28, 0, 0.96, -0.36, '#17191b');
  g.box(0.12, 0.11, 0.42, 0, 0.62, -0.03, FRAME_DARK, -0.18);
  g.cyl(0.085, 0.09, 10, 0, ...CRANK, '#575c5f', 'x');
  // Otevřený, nízký nákladový box; jednoduché příčné latě jej člení jako vratnou přepravku.
  g.box(0.82, 0.08, 0.92, 0, 0.54, 0.94, '#36443b');
  g.box(0.07, 0.45, 0.92, -0.39, 0.79, 0.94, '#52695b');
  g.box(0.07, 0.45, 0.92, 0.39, 0.79, 0.94, '#52695b');
  g.box(0.82, 0.45, 0.07, 0, 0.79, 0.51, '#52695b');
  g.box(0.82, 0.45, 0.07, 0, 0.79, 1.37, '#52695b');
  for (const x of [-0.39, 0.39]) for (const y of [0.68, 0.9]) g.box(0.075, 0.035, 0.92, x, y, 0.94, '#74836f');
  g.box(0.13, 0.1, 0.03, 0, 0.88, 1.415, FRAME_DARK).box(0.1, 0.07, 0.04, 0, 0.88, 1.44, '#fff3cd'); // přední světlo na čele bedny
  g.box(0.07, 0.045, 0.04, 0, 0.72, -1.04, '#b5222b');
  root.add(part(vcMesh(g.build()), 'body'));
  // představec se vrací k jezdci, aby seděl vzpřímeně s rukama na gripech; přední kolo řídí táhlo pod bednou
  const f = new ColorGeo(), bars = bikeSteering(root, [0, 0.9, 0.33], new THREE.Vector3(0, 0.48, -0.06));
  const S = (x: number, y: number, z: number) => [x, y - 0.9, z - 0.33] as const;
  f.bar(S(0, 0.88, 0.332), S(0, 1.05, 0.31), 0.045, FRAME_DARK).bar(S(0, 1.045, 0.31), S(0, ...BARS), 0.036, FRAME_DARK);
  f.bar(S(-0.31, ...BARS), S(0.31, ...BARS), 0.03, FRAME_DARK);
  for (const x of [-0.26, 0.26]) f.box(0.12, 0.042, 0.042, ...S(x, ...BARS), '#111');
  bars.part.add(part(vcMesh(f.build()), 'bars')); bars.part.name = 'bars'; bars.part.userData.grip = S(0.26, ...BARS);
  const fork = bikeSteering(root, [0, FRONT_AXLE, front], new THREE.Vector3(0, 1, 0)), k = new ColorGeo();
  for (const x of [-0.055, 0.055]) k.bar([x, 0, 0], [x, 0.265, 0], 0.026, FRAME_DARK);
  k.bar([-0.068, 0.262, 0], [0.068, 0.262, 0], 0.036, FRAME_DARK);
  fork.part.add(part(vcMesh(k.build()), 'fork'));
  const turn = bikeCranks(root, CRANK, 0.13);

  const wheels: THREE.Object3D[] = [];
  for (const [r, parent] of [[R, root], [FR, fork.part]] as const) {
    const w = part(vcMesh(bikeWheelGeo(r)), parent === root ? 'rear' : 'front');
    if (parent === root) w.position.set(0, AXLE, rear);
    w.userData.radius = r + BIKE_TYRE;
    parent.add(w);
    wheels.push(w);
  }
  shadow(root);
  return { root, wheels, wheelRadius: AXLE, halfBase: front, rider: { crank: CRANK, crankR: 0.13, bars: BARS, half: 0.26, behind: 0.33 - BARS[1] },
    ride: (crank, a) => { turn(crank); bars.turn(a); fork.turn(a); } };
}

export function scooterModel(color: string): VehicleModel {
  const root = new THREE.Group();
  const g = new ColorGeo();
  g.box(0.18, 0.06, 0.8, 0, 0.16, 0, FRAME_DARK); // stupátko
  g.box(0.16, 0.012, 0.6, 0, 0.196, -0.02, '#3a3a3a'); // protiskluz
  g.bar([0, 0.16, 0.38], [0, 0.11, 0.42], 0.05, FRAME_DARK);
  g.bar([0, 0.13, 0.42], [0, 1.13, 0.5], 0.045, color); // sloupek řízení
  g.bar([-0.24, 1.13, 0.5], [0.24, 1.13, 0.5], 0.03, FRAME_DARK); // řídítka
  for (const x of [-0.21, 0.21]) g.box(0.09, 0.04, 0.04, x, 1.13, 0.5, '#111');
  g.box(0.1, 0.03, 0.07, 0, 1.15, 0.5, '#0f1c26'); // displej
  g.box(0.07, 0.05, 0.03, 0, 0.98, 0.5, '#fff6d0'); // světlo
  g.box(0.08, 0.02, 0.22, 0, 0.24, 0.42, color); // přední blatník
  g.bar([0, 0.17, -0.4], [0, 0.24, -0.5], 0.08, color); // zadní blatník s brzdou
  g.box(0.05, 0.03, 0.02, 0, 0.21, -0.51, '#c4161c');
  g.bar([0.08, 0.13, -0.05], [0.16, 0.0, -0.15], 0.02, METAL); // stojánek
  root.add(part(vcMesh(g.build()), 'body'));
  const wg = new ColorGeo().cyl(0.11, 0.06, 12, 0, 0, 0, TYRE, 'x').cyl(0.05, 0.065, 6, 0, 0, 0, '#5a5a5a', 'x').build();
  const wheels: THREE.Object3D[] = [];
  for (const z of [0.42, -0.4]) { const w = part(vcMesh(wg), z > 0 ? 'front' : 'rear'); w.position.set(0, 0.11, z); root.add(w); wheels.push(w); }
  shadow(root);
  return { root, wheels, wheelRadius: 0.11, halfBase: 0.41 };
}

/** motorový člun ~9 m (trup s přídí, kajuta, čelní sklo, zábradlí na přídi, lavice, přívěsný motor) nebo šlapadlo */
export function boatModel(color: string, paddle = false): VehicleModel {
  const root = new THREE.Group();
  const g = new ColorGeo();
  if (paddle) {
    // šlapadlo: dva plováky se špičkami, sedačky, šlapací skříň, zábradlí
    for (const x of [-0.6, 0.6]) {
      g.add(tubeGeometry([{ z: -1.45, y: 0.2, w: 0.12, h: 0.12 }, { z: -1.15, y: 0.15, w: 0.55, h: 0.5 }, { z: 1.0, y: 0.15, w: 0.6, h: 0.55 }, { z: 1.5, y: 0.22, w: 0.12, h: 0.12 }], 8), color, new THREE.Matrix4().makeTranslation(x, 0, 0));
    }
    g.box(1.4, 0.16, 0.91, 0, 0.44, -0.245, '#f4f4f0'); // paluba
    for (const x of [-0.35, 0.35]) {
      g.box(0.55, 0.1, 0.5, x, 0.56, -0.15, color); // sedák
      g.box(0.55, 0.55, 0.08, x, 0.82, -0.42, color, -0.2); // opěradlo
    }
    g.box(1.4, 0.06, 0.94, 0, 0.35, 0.67, '#f4f4f0'); // snížená podlaha pod pedály
    g.box(0.23, 0.4, 0.58, 0, 0.57, 0.56, '#f4f4f0'); // šlapací skříň
    g.bar([0, 0.75, 0.45], [0, 0.87, 0.255], 0.04, FRAME_DARK); // páka kormidla k ruce řidiče
    g.cyl(0.018, 0.2, 8, 0, 0.96, 0.255, FRAME_DARK);
    for (const x of [-0.66, 0.66]) g.bar([x, 0.37, 1.11], [x, 0.55, 1.11], 0.04, METAL);
    g.bar([-0.7, 0.55, 1.11], [0.7, 0.55, 1.11], 0.04, METAL);
    root.add(vcMesh(g.build()));
    shadow(root);
    return { root, wheels: [] };
  }
  const shape = new THREE.Shape();
  shape.moveTo(-1.4, -4); shape.lineTo(1.4, -4); shape.lineTo(1.4, 2.5); shape.quadraticCurveTo(1.2, 4.2, 0, 5); shape.quadraticCurveTo(-1.2, 4.2, -1.4, 2.5); shape.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.1, bevelEnabled: false, curveSegments: 6 });
  hullGeo.deleteAttribute('uv');
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.8, 0);
  g.add(hullGeo, color);
  g.box(2.84, 0.1, 6.5, 0, 0.8, -0.75, '#f2f2ee'); // lem paluby
  g.box(2.6, 0.08, 7, 0, 0.82, -0.3, '#8a6a48'); // paluba
  g.box(2.2, 1.0, 3.0, 0, 1.36, -1.4, '#f2f2ee'); // kajuta
  g.box(2.24, 0.42, 2.7, 0, 1.56, -1.4, GLASS_C); // okna kajuty
  g.box(2.4, 0.08, 3.6, 0, 1.9, -1.5, '#f2f2ee'); // střecha kajuty
  g.box(2.0, 0.55, 0.05, 0, 1.5, 0.3, GLASS_C, -0.45); // čelní sklo
  g.box(1.2, 0.1, 0.45, 0, 1.28, 0.55, '#f2f2ee'); // palubní deska
  for (const s of [-1, 1]) {
    g.bar([s * 1.3, 1.22, 0.6], [s * 0.35, 1.22, 4.45], 0.04, METAL); // zábradlí na přídi
    for (const [x, z] of [[1.3, 0.6], [0.95, 2.6], [0.35, 4.45]] as const) g.bar([s * x, 0.84, z], [s * x, 1.22, z], 0.035, METAL);
  }
  g.box(2.2, 0.35, 0.6, 0, 1.03, -3.35, '#e8dcc0'); // zadní lavice
  g.box(2.2, 0.5, 0.1, 0, 1.3, -3.7, '#e8dcc0', 0.15);
  g.box(0.42, 0.62, 0.48, 0, 1.05, -4.22, FRAME_DARK); // přívěsný motor
  g.box(0.14, 0.75, 0.2, 0, 0.45, -4.3, '#3a3a3a');
  g.cyl(0.02, 1.0, 4, 0, 2.4, -2.6, METAL); // anténa / vlajková žerď
  g.box(0.12, 0.08, 0.08, 0, 2.94, -2.6, '#fff6d0');
  root.add(vcMesh(g.build()));
  shadow(root);
  return { root, wheels: [] };
}

/** zúžený list pádla se středem `at` metrů od počátku žerdi: tenký profil místo hranatého hranolu */
function bladeGeometry(side: -1 | 1, at: number): THREE.BufferGeometry {
  const p = (x: number, y: number): [number, number] => [(at + x) * side, y], s = new THREE.Shape();
  s.moveTo(...p(-0.22, -0.02));
  s.quadraticCurveTo(...p(-0.13, -0.09), ...p(0.02, -0.1));
  s.quadraticCurveTo(...p(0.17, -0.105), ...p(0.2, -0.03));
  s.quadraticCurveTo(...p(0.215, 0), ...p(0.2, 0.03));
  s.quadraticCurveTo(...p(0.17, 0.105), ...p(0.02, 0.1));
  s.quadraticCurveTo(...p(-0.13, 0.09), ...p(-0.22, 0.02));
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.01, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.006, bevelThickness: 0.005, curveSegments: 6 });
  geo.translate(0, 0, -0.005);
  return geo;
}

/** Úzký 3,5m slalomový kajak s nízkým kokpitem a listovým dvoulistým pádlem. */
export function kayakModel(color = '#e45d3f'): VehicleModel {
  const root = new THREE.Group();
  const hull = new ColorGeo();
  hull.add(tubeGeometry([
    // Plochá záď, štíhlé boky a mírně zvednutá příď: celková délka 3,5 m.
    { z: -1.75, y: 0.105, w: 0.09, h: 0.17 }, { z: -1.48, y: 0.11, w: 0.36, h: 0.23 },
    { z: -0.72, y: 0.12, w: 0.62, h: 0.28 }, { z: 0.75, y: 0.12, w: 0.62, h: 0.28 },
    { z: 1.43, y: 0.135, w: 0.42, h: 0.24 }, { z: 1.75, y: 0.16, w: 0.055, h: 0.13 },
  ], 8), color);
  // Zvýšený okraj paluby podpírá límec i po stranách nad zaoblenými boky.
  // Pod okraj se vejde i šos zimního kabátu.
  const collar = new THREE.CylinderGeometry(1, 1.05, 0.13, 24, 1, true);
  collar.scale(0.285, 1, 0.45);
  collar.translate(0, 0.205, -0.15);
  hull.add(collar, color);
  const coaming = new THREE.TorusGeometry(0.26, 0.022, 6, 24);
  coaming.rotateX(Math.PI / 2);
  coaming.scale(1.1, 1, 1.74);
  coaming.translate(0, 0.27, -0.15);
  hull.add(coaming, '#bc5540');
  // Neoprenová šprajda zakrývá boky a stehna vodáka; nohy zůstávají uvnitř trupu.
  const deck = new THREE.SphereGeometry(1, 16, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  deck.scale(0.288, 0.13, 0.455);
  deck.translate(0, 0.262, -0.15);
  hull.add(deck, '#20282b');
  hull.bar([-0.1, 0.055, 0.66], [0.1, 0.055, 0.66], 0.035, '#293338'); // opora chodidel uvnitř
  hull.bar([0, 0.055, -1.42], [0, 0.055, 1.36], 0.035, '#b84b36'); // kýl po délce
  root.add(vcMesh(hull.build()));

  const shaft = new ColorGeo();
  shaft.cyl(0.016, 1.5, 10, 0, 0, 0, '#303538', 'x');
  for (const x of [-KAYAK_GRIP, KAYAK_GRIP]) shaft.cyl(0.02, 0.14, 8, x, 0, 0, '#171b1c', 'x');
  shaft.add(bladeGeometry(-1, KAYAK_BLADE), '#deded4');
  shaft.add(bladeGeometry(1, KAYAK_BLADE), '#deded4');
  const paddle = new THREE.Group();
  paddle.name = 'kayak-paddle';
  const paddleMesh = vcMesh(shaft.build());
  paddleMesh.name = 'kayak-paddle-blades';
  paddle.add(paddleMesh);
  root.add(paddle);
  shadow(root);
  return { root, wheels: [], paddle };
}

/** Nafukovací raft pro samostatnou jízdu v trojském kanálu. */
export function raftModel(color = '#e3b63e'): VehicleModel {
  const root = new THREE.Group();
  const hull = new ColorGeo();
  for (const x of [-0.62, 0.62]) {
    const tube = new THREE.CapsuleGeometry(0.26, 2.15, 5, 10);
    tube.rotateX(Math.PI / 2);
    tube.translate(x, 0.26, 0);
    hull.add(tube, color);
  }
  for (const z of [-1.12, 1.12]) {
    const tube = new THREE.CapsuleGeometry(0.26, 0.95, 5, 10);
    tube.rotateZ(Math.PI / 2);
    tube.translate(0, 0.26, z);
    hull.add(tube, color);
  }
  hull.box(1.05, 0.12, 2.05, 0, 0.12, 0, '#4b4c42');
  hull.box(1.05, 0.16, 0.28, 0, 0.3, -0.72, color); // příčný válec za vodákem
  root.add(vcMesh(hull.build()));
  const shaft = new ColorGeo();
  // jednolisté pádlo: příčka pro horní ruku, žerď a list; počátek je u spodní ruky
  shaft.cyl(0.016, RAFT_TOP + RAFT_BLADE - 0.18, 10, (RAFT_BLADE - 0.18 - RAFT_TOP) / 2, 0, 0, '#303538', 'x');
  shaft.cyl(0.018, 0.12, 8, -RAFT_TOP, 0, 0, '#171b1c', 'y');
  shaft.add(bladeGeometry(1, RAFT_BLADE), '#e8e4d7');
  const paddle = new THREE.Group();
  paddle.name = 'raft-paddle';
  paddle.add(vcMesh(shaft.build()));
  root.add(paddle);
  shadow(root);
  return { root, wheels: [], paddle };
}

/** Generic touring paddleboard with a traction pad and animated single-bladed paddle. */
export function paddleboardModel(color: string): VehicleModel {
  const root = new THREE.Group();
  const g = new ColorGeo();
  const bottom = [[0, -1.66], [-0.28, -1.52], [-0.34, -1.18], [-0.34, 0.95], [0, 1.75], [0.34, 0.95], [0.34, -1.18], [0.28, -1.52]] as const;
  const deck = [[0, -1.72], [-0.35, -1.53], [-0.4, -1.18], [-0.4, 0.95], [0, 1.83], [0.4, 0.95], [0.4, -1.18], [0.35, -1.53]] as const;
  g.loft(bottom, 0.04, deck, 0.17, color);
  g.box(0.5, 0.025, 1.05, 0, 0.19, -0.08, '#ddd5c2'); // wide traction pad
  for (let z = -0.5; z <= 0.45; z += 0.19) g.box(0.42, 0.008, 0.018, 0, 0.207, z, '#b8ae9c'); // shallow grooves
  g.box(0.13, 0.035, 0.12, 0, 0.195, -1.32, '#272c32'); // bow carry handle
  const board = vcMesh(g.build());
  board.name = 'paddleboard-deck';
  root.add(board);

  const paddle = new THREE.Group();
  paddle.name = 'paddleboard-paddle';
  const pg = new ColorGeo();
  pg.bar([0, -0.06, 0], [0, SUP_SHAFT, 0], 0.03, '#51483d');
  pg.box(0.19, 0.29, 0.045, 0, -0.12, 0, '#e87934'); // wide blade
  pg.bar([-0.055, SUP_SHAFT, 0], [0.055, SUP_SHAFT, 0], 0.034, '#30363b'); // hlavice
  paddle.add(vcMesh(pg.build()));
  root.add(paddle);
  shadow(root);
  return { root, wheels: [], paddles: [paddle] };
}

/** Open wooden rowing dinghy: a submerged keel, raised stems, two thwarts, a foot brace and a pair of oars. */
export function rowboatModel(color: string): VehicleModel {
  const root = new THREE.Group();
  const g = new ColorGeo();
  // The keel sits below the waterline (y = 0); midship gunwales are 0.5 m above it and the stems rise higher.
  const keel: readonly (readonly [number, number, number])[] = [
    [0, -0.34, -1.4], [-0.28, -0.34, -1.28], [-0.35, -0.28, -0.78], [-0.35, -0.24, 0.78],
    [0, -0.24, 1.42], [0.35, -0.24, 0.78], [0.35, -0.28, -0.78], [0.28, -0.34, -1.28],
  ];
  const gunwale: readonly (readonly [number, number, number])[] = [
    [0, 0.68, -1.72], [-0.48, 0.46, -1.46], [-0.62, 0.43, -0.86], [-0.62, 0.40, 0.86],
    [0, 0.70, 1.82], [0.62, 0.40, 0.86], [0.62, 0.43, -0.86], [0.48, 0.46, -1.46],
  ];
  // Side shell only: no top cap over the cockpit. The raised bow and stern are the high end vertices of the rim.
  const lower = [...keel], upper = [...gunwale];
  let area = 0;
  for (let i = 0; i < lower.length; i++) area += lower[i][0] * lower[(i + 1) % lower.length][2] - lower[(i + 1) % lower.length][0] * lower[i][2];
  if (area > 0) { lower.reverse(); upper.reverse(); }
  const vertices: number[] = [];
  for (let i = 0; i < lower.length; i++) {
    const j = (i + 1) % lower.length;
    vertices.push(...lower[i], ...lower[j], ...upper[j], ...lower[i], ...upper[j], ...upper[i]);
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  shell.computeVertexNormals();
  g.add(shell, color);
  // Podlaha nad čarou ponoru kopíruje vnitřek trupu v dané výšce, nikde neprochází bokem.
  const inside = (y: number): [number, number][] => keel.map(([kx, ky, kz], i) => {
    const [gx, gy, gz] = gunwale[i], f = (y - ky) / (gy - ky);
    return [(kx + (gx - kx) * f) * 0.97, (kz + (gz - kz) * f) * 0.97];
  });
  g.loft(inside(0.07), 0.07, inside(0.14), 0.14, '#9a7954');
  for (const [z, w] of [[-0.82, 0.84], [-0.35, 0.92], [0.12, 0.92], [0.59, 0.92], [0.98, 0.66]]) g.box(w, 0.012, 0.025, 0, 0.147, z, '#795b40');
  // obruba sedí na horní hraně boků po celém obvodu
  for (let i = 0; i < gunwale.length; i++) {
    const [ax, ay, az] = gunwale[i], [bx, by, bz] = gunwale[(i + 1) % gunwale.length];
    g.bar([ax, ay + 0.015, az], [bx, by + 0.015, bz], 0.05, '#e1cba5');
  }
  for (const side of [-1, 1]) {
    g.cyl(0.04, 0.16, 8, side * OARLOCK[0], 0.49, OARLOCK[2], '#52575a', 'y'); // rowlock at the side
  }
  const hull = vcMesh(g.build(), rowboatMaterial);
  hull.name = 'rowboat-hull';
  root.add(hull);
  // Two individually named thwarts make their count and the seated target auditable in tests.
  for (const [name, z, tint, width] of [['rowboat-bench', 0.14, '#d4bd96', 1.1], ['rowboat-bench-forward', 0.90, '#cdb58e', 0.92]] as const) {
    const bench = vcMesh(new ColorGeo().box(width, 0.08, 0.18, 0, 0.35, z, tint).build());
    bench.name = name;
    root.add(bench);
  }
  // Fixed foot brace near the stern. Its top is just above the inside floor.
  const footBrace = vcMesh(new ColorGeo().box(0.9, 0.035, 0.08, 0, 0.1325, -0.69, '#72563c').build());
  footBrace.name = 'rowboat-foot-brace';
  root.add(footBrace);

  const oars: THREE.Object3D[] = [];
  for (const side of [-1, 1] as const) {
    const oar = new THREE.Group();
    oar.name = side < 0 ? 'rowboat-oar-left' : 'rowboat-oar-right';
    const og = new ColorGeo();
    // rukojeť je zúžený konec téže žerdi, aby ji ruka obemkla
    const at = (x: number): [number, number, number] => [side * x, OAR.rise + (OAR.drop - OAR.rise) * (x + OAR.in) / (OAR.out + OAR.in), 0];
    og.bar(at(-OAR.in + OAR.grip / 2), at(OAR.out + 0.06), 0.04, '#75583f');
    og.bar(at(-OAR.in - OAR.grip / 2), at(-OAR.in + OAR.grip / 2), 0.03, '#594433');
    og.box(0.13, 0.04, 0.32, side * OAR.out, OAR.drop, 0, '#986e49'); // broad blade
    oar.add(vcMesh(og.build()));
    oar.position.set(side * OARLOCK[0], OARLOCK[1], OARLOCK[2]);
    root.add(oar);
    oars.push(oar);
  }
  shadow(root);
  return { root, wheels: [], oars };
}

/**
 * Obecné vyhlídkové letadlo s horním křídlem: trup z prstenců, kryt motoru, prosklená kabina, vzpěry křídla,
 * ocasní plochy, příďový podvozek s aerodynamickými kryty kol. Rozpětí 10 m, délka ~7,7 m.
 * Pohyblivé díly: vrtule (rotace z), kola (rotace x), podvozek (`gear` se skrývá po zatažení).
 */
export function planeModel(): VehicleModel {
  const root = new THREE.Group();
  const WHITE_P = '#f2f2f2', RED_P = '#c0392b', STRUT = '#d9dcde';
  const g = new ColorGeo();
  g.add(tubeGeometry([
    { z: -3.4, y: 1.78, w: 0.28, h: 0.42 }, { z: -1.2, y: 1.52, w: 0.86, h: 1.0 }, { z: 0.2, y: 1.45, w: 1.18, h: 1.42 },
    { z: 1.6, y: 1.45, w: 1.2, h: 1.45 }, { z: 2.6, y: 1.32, w: 1.12, h: 1.12 },
  ], 8), WHITE_P);
  g.add(tubeGeometry([{ z: 2.6, y: 1.32, w: 1.12, h: 1.12 }, { z: 3.3, y: 1.27, w: 0.98, h: 0.92 }, { z: 3.62, y: 1.25, w: 0.6, h: 0.55 }], 8), RED_P); // kryt motoru
  g.span(-0.57, 0.57, 1.55, 2.0, -0.5, 1.3, GLASS_C); // boční okna kabiny
  g.box(0.95, 0.62, 0.05, 0, 1.9, 1.62, GLASS_C, -0.85); // čelní sklo
  g.span(-0.61, 0.61, 1.12, 1.24, -1.4, 2.55, RED_P); // pruh podél trupu
  g.box(10, 0.14, 1.5, 0, 2.22, 0.55, WHITE_P); // křídlo
  for (const s of [-1, 1]) {
    g.box(0.9, 0.15, 1.52, s * 4.6, 2.22, 0.55, RED_P); // konce křídla
    g.box(2.2, 0.1, 0.3, s * 3.0, 2.2, -0.1, '#d0d3d6'); // křidélka
    g.bar([s * 0.55, 1.0, 0.65], [s * 2.6, 2.15, 0.65], 0.07, STRUT); // vzpěra
  }
  g.box(3.4, 0.08, 0.85, 0, 1.78, -3.05, WHITE_P); // vodorovná ocasní plocha
  g.box(3.4, 0.09, 0.28, 0, 1.78, -3.6, RED_P); // výškovka
  g.box(0.1, 1.3, 1.0, 0, 2.42, -3.3, WHITE_P, -0.35); // kýlovka
  g.box(0.11, 1.15, 0.3, 0, 2.38, -3.85, RED_P, -0.35); // směrovka
  g.box(0.06, 0.06, 0.25, 0, 2.32, 0.2, '#ff3b30'); // maják na křídle
  const body = vcMesh(g.build());
  root.add(body);
  // vrtule: kužel a dva listy, otáčí se kolem osy z
  const prop = vcMesh(new ColorGeo().cyl(0.17, 0.32, 8, 0, 0, 0.08, '#d9dcde', 'z', 0).box(2.0, 0.16, 0.05, 0, 0, 0, FRAME_DARK).build());
  prop.position.set(0, 1.25, 3.68);
  root.add(prop);
  // podvozek: kola (rotace) a pevné nohy s kryty kol (skrývají se spolu s koly po zatažení)
  const wg = new ColorGeo().cyl(0.22, 0.15, 10, 0, 0, 0, TYRE, 'x').build();
  const wheels: THREE.Object3D[] = [];
  const gear: THREE.Object3D[] = [];
  const legs = new ColorGeo();
  for (const [x, z] of [[-1.2, 0.1], [1.2, 0.1], [0, 2.75]] as const) {
    const w = vcMesh(wg);
    w.position.set(x, 0.22, z);
    root.add(w);
    wheels.push(w);
    legs.bar([x === 0 ? 0 : Math.sign(x) * 0.45, 1.0, z], [x, 0.3, z], 0.07, STRUT);
    legs.box(0.26, 0.3, 0.72, x, 0.3, z, RED_P); // kryt kola
  }
  const legMesh = vcMesh(legs.build());
  root.add(legMesh);
  gear.push(...wheels, legMesh);
  shadow(root);
  return { root, wheels, prop, gear };
}

// ---------- zástupný model (1 draw call) pro zaparkovaná vozidla ----------
const proxyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
applyCarGlass(proxyMat);
applyLampLight(proxyMat, 'object');
const proxyCache = new Map<string, THREE.BufferGeometry>();

/**
 * Klíč cache zástupců: druh vozidla, tvar karoserie a barva (prázdné části se vynechají jen jako prázdný text),
 * např. `proxyKey('car', 'sedan', '#c0392b')`. Zaparkovaná auta kreslí dávka (`CarBatch`), zástupce potřebují
 * kola, lodě a letadlo; u aut slouží pro snímky a testy.
 */
export function proxyKey(kind: string, body = '', color = ''): string {
  return `${kind}|${body}|${color}`;
}

/**
 * Sloučí všechny meshe modelu do jedné geometrie s barvami vrcholů (barva materiálu, svítící díly emisivní barvou).
 * Zaparkovaná vozidla kreslí jen tento zástupce, plný model (kola, vrtule) se ukáže po nastoupení.
 */
export function proxyGeometry(model: VehicleModel, cacheKey: string, partsOnly = false): THREE.BufferGeometry {
  let geo = proxyCache.get(cacheKey);
  if (!geo) {
    const root = model.root;
    const saved = { p: root.position.clone(), q: root.quaternion.clone(), s: root.scale.clone() };
    root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.set(1, 1, 1);
    root.updateMatrixWorld(true);
    const pos: number[] = [], nor: number[] = [], col: number[] = [];
    const nm = new THREE.Matrix3();
    const c = new THREE.Color();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (partsOnly && !m.userData.part)) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      c.copy(mat.color ?? c.set('#888'));
      // jen opravdu svítící díly: výchozí emissiveIntensity je 1 i s černou emisí (lak by ztmavl na polovinu)
      if (mat.emissive && mat.emissiveIntensity > 0.3 && mat.emissive.getHex() !== 0) c.lerp(mat.emissive, 0.5);
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      nm.getNormalMatrix(m.matrixWorld);
      const pa = g.attributes.position, na = g.attributes.normal;
      // sloučené modely (ColorGeo) nesou barvy vrcholů: barva = barva vrcholu × barva materiálu
      const ca = mat.vertexColors ? g.attributes.color : undefined;
      for (let i = 0; i < pa.count; i++) {
        pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
        if (na) nor.push(na.getX(i), na.getY(i), na.getZ(i)); else nor.push(0, 1, 0);
        if (ca) col.push(c.r * ca.getX(i), c.g * ca.getY(i), c.b * ca.getZ(i));
        else col.push(c.r, c.g, c.b);
      }
      g.dispose();
    });
    root.position.copy(saved.p); root.quaternion.copy(saved.q); root.scale.copy(saved.s);
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    proxyCache.set(cacheKey, geo);
  }
  return geo;
}
export function bakeProxy(model: VehicleModel, cacheKey: string): THREE.Mesh {
  const mesh = new THREE.Mesh(proxyGeometry(model, cacheKey), proxyMat);
  mesh.castShadow = true;
  mesh.name = 'proxy';
  return mesh;
}
