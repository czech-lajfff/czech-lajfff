import { litIndicator } from '../vehicles/carLights';
import { contactShade } from '../vehicles/contactShade';
import * as THREE from 'three';
import { EMERGENCY_SPECS, type CarSpec, type EmergencyKind } from '../vehicles/carSpecs';
import { CarBatch, CAR_GLASS_DIST, CAR_LOD0_DIST, nearestLimit, prepareCarShape } from '../vehicles/carBatch';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colored } from '../physics/propModels';
import type { SignalStop } from './signals';
import { signalPole } from './signs';
import type { Spot } from '../transit/tramClearance';
import { PED_LAMPS, PED_LENS_R } from './signModels';
import { clearTrafficBeacons, trafficBeacons } from '../vehicles/beacons';
import { carLampBroken, type CarDamageState } from '../vehicles/carDamage';
import { ultraCars, ULTRA_REACH } from '../vehicles/carUltra';
import { seatOnWheels, wheelPose, type WheelPose } from '../vehicles/wheelGround';
import type { CarLamps, UltraCars, UltraCarSource } from '../vehicles/ultra/UltraCars';

/** do této vzdálenosti je vidět, že kola stojí na vozovce (m); podrobná auta Ultra se posadí všechna */
const SEAT_REACH = 60;

/** co vykreslení potřebuje vědět o autě provozu (AiCar v Traffic.ts to splňuje) */
export interface CarInstance {
  readonly id: number;
  readonly spec: CarSpec;
  readonly x: number; readonly y: number; readonly z: number; readonly h: number;
  readonly color: THREE.Color;
  /** brzdová světla (> 0 = svítí) a blinkr (−1 vpravo, 1 vlevo, 0 nic) */
  readonly roll: number; readonly steer: number;
  readonly brake: number;
  readonly blink: number;
  readonly v?: number;
  readonly damage?: CarDamageState;
  /** o kolik se auto kreslí výš než `y`, aby stálo na nakresleném povrchu */
  lift?: number;
  /** posazení, se kterým se auto právě kreslí */
  tilt?: WheelPose | null;
  /** naklonění karoserie po střetu (rad), pořadí `YXZ` */
  readonly crash?: { readonly pitch: number; readonly roll: number } | null;
  /** vozidlo IZS (vlastní mesh a majáky), null = běžné auto */
  readonly izs: EmergencyKind | null;
  /** svítí majáky; bez údaje podle `izs` */
  readonly beacons?: boolean;
}

/** světla aut: od této míry noci svítí světlomety a zadní světla */
export const NIGHT_LIGHTS = 0.3;
/** 2 přední, 2 zadní a až 4 výstražné blinkry (IZS má ještě BEACON_LIGHTS). */
const LIGHTS_PER_CAR = 8;
const HEAD_COLOR = new THREE.Color('#fff1d0').multiplyScalar(1.6);
const TAIL_COLOR = new THREE.Color('#ff1a12').multiplyScalar(0.9);
const BRAKE_COLOR = new THREE.Color('#ff2414').multiplyScalar(2.2);
const BLINK_COLOR = new THREE.Color('#ffa010').multiplyScalar(2.2);
const BEACON_COLOR = new THREE.Color('#2a5cff').multiplyScalar(3);
/** světla navíc pro vozidlo IZS: dva majáky na střeše (každý ze dvou krabiček) a dva v masce */
const BEACON_LIGHTS = 6;
/** hloubka krabičky světla: hlubší ukazovala bok vzdálené krabičky skrz kabinu jako červenou čárku */
const LAMP_DEPTH = 0.004;
const HALF_TURN = new THREE.Quaternion(0, 1, 0, 0);
/**
 * Krabička světla bez stěny obrácené do vozu (+z): karoserie zevnitř stěny nemá, takže by ta stěna byla vidět
 * oknem a v noci svítila. Přední světla se otáčejí o půl otáčky.
 */
function lampGeometry(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1), index = box.index!.array, inward = box.groups[4];
  box.setIndex([...index].filter((_, i) => i < inward.start || i >= inward.start + inward.count));
  box.clearGroups();
  return box;
}
/** vozidel IZS najednou: náhodný výjezd a vozy misí (MAX_DRIVEN v trafficMission.ts) */
const MAX_IZS = 7;
const beaconsOn = (c: CarInstance): boolean => c.beacons ?? c.izs !== null;
/**
 * nejvýš aut provozu v plném modelu (LOD0, ≤ 600 trojúhelníků) najednou: strop aut provozu 15k trojúhelníků
 * = 16 × 600 + zbytek (do 34 aut na high) v LOD1 (≤ 150)
 */
export const MAX_LOD0 = 16;

/** maják IZS svítí: dvojzáblesk střídavě vlevo a vpravo (1,25 cyklu za s); side −1 vlevo, 1 vpravo */
export function beaconOn(t: number, side: number): boolean {
  const p = (t * 1.25 + (side > 0 ? 0.5 : 0)) % 1;
  return p < 0.16 || (p > 0.24 && p < 0.4);
}

export type SignalLamp = 'green' | 'amber' | 'red' | 'off';
export interface PedSignalPose { x: number; z: number; h: number; ctrl: number; group: 0 | 1; node: number }

/** auta se kreslí jen do této vodorovné vzdálenosti od kamery (m) */
export const CAR_DRAW_DIST = 380;

/**
 * Vykreslení provozu: všechna auta (karoserie, LOD, IZS) v jedné dávce `CarBatch` (1 draw call, barva laku
 * z instance přes masku `aPaint`), světla aut a sloupy semaforů s jejich světly (barva instance). Simulace je
 * v `Traffic.ts`, sem jen zapisuje polohy.
 */
export class TrafficRender {
  readonly group = new THREE.Group();
  /** auta provozu včetně vozidla IZS */
  readonly cars: CarBatch;
  /** podrobná auta Ultra (carUltra.ts); mimo Ultra null */
  private shells: UltraCars | null = null;
  private source: UltraCarSource | null = null;
  /** výška země pod koly aut Ultra; nastavuje Traffic */
  groundAt: ((x: number, z: number, near: number) => number) | null = null;
  private readonly poses = new WeakMap<CarInstance, WheelPose>();
  private state: CarLamps = { head: 0, tail: 0, brake: 0, reverse: 0, left: 0, right: 0, day: 0 };
  /** vozidel IZS vykreslených v posledním snímku */
  izsCount = 0;
  /** čtverce vzdáleností kandidátů na LOD0 (bez alokací za snímek) */
  private near: Float64Array;
  /** pevný čas fáze majáků místo času provozu (snímky v tests/dev/emergency.mjs), null = blikají */
  beaconPhase: number | null = null;
  private poles: THREE.InstancedMesh;
  private lamps: THREE.InstancedMesh;
  /** světla aut (přední, zadní, brzdová, blinkry): jeden mesh s barvou instancí, materiál sdílí se světly semaforů */
  readonly carLights: THREE.InstancedMesh;
  private signals: readonly SignalStop[] = [];
  /** Fáze již zapsané do instancí; výměna výběru invaliduje i jejich polohy. */
  private lampStates: (SignalLamp | boolean)[] = [];
  private lampPos: { x: number; y: number; z: number }[] = [];
  /** chodecké semafory: pata, natočení a řadič (hlavu kreslí StreetSigns, sem jen rozsvícená čočka) */
  private peds: (PedSignalPose & { y: number })[] = [];
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpLamp = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpV = new THREE.Vector3();
  private tmpS = new THREE.Vector3(1, 1, 1);
  private tmpColor = new THREE.Color();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(maxCars = 48, maxSignals = 96, maxPedSignals = 96) {
    this.group.name = 'traffic';
    this.cars = new CarBatch('traffic-cars', maxCars + MAX_IZS, true);
    this.near = new Float64Array(maxCars + MAX_IZS);
    this.group.add(this.cars.mesh);
    this.group.add(this.cars.glassMesh);
    // semafory: sloup s hlavou (tři čočky se stínítky, kontrastní rám) + rozsvícená čočka (barva instancí)
    this.poles = new THREE.InstancedMesh(signalGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), maxSignals);
    this.poles.count = 0;
    this.poles.frustumCulled = false;
    this.poles.castShadow = false;
    const lamp = new THREE.SphereGeometry(1, 10, 6);
    const nLamps = maxSignals + maxPedSignals;
    this.lamps = new THREE.InstancedMesh(lamp, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), nLamps);
    this.lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(nLamps * 3), 3);
    this.lamps.count = 0;
    this.lamps.frustumCulled = false;
    this.poles.name = 'traffic-signals';
    this.lamps.name = 'traffic-lights';
    // jednotková krabička, rozměr světla je v měřítku instance; stejný materiál = žádný nový program shaderu
    const n = maxCars * LIGHTS_PER_CAR + MAX_IZS * BEACON_LIGHTS;
    this.carLights = new THREE.InstancedMesh(lampGeometry(), this.lamps.material, n);
    this.carLights.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.carLights.count = 0;
    this.carLights.frustumCulled = false;
    this.carLights.castShadow = false;
    this.carLights.name = 'traffic-car-lights';
    this.group.add(this.poles, this.lamps, this.carLights);
  }

  /** Při růstu místního výběru vymění jen instanční buffer, nikoli sdílenou geometrii či materiál. */
  private fit(mesh: THREE.InstancedMesh, count: number): THREE.InstancedMesh {
    if (count <= mesh.instanceMatrix.count) return mesh;
    const capacity = Math.max(count, 2 * mesh.instanceMatrix.count);
    const next = new THREE.InstancedMesh(mesh.geometry, mesh.material, capacity);
    if (mesh.instanceColor) next.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    next.name = mesh.name;
    next.frustumCulled = false;
    this.group.remove(mesh);
    mesh.dispose();
    this.group.add(next);
    return next;
  }

  /** stíny aut provozu (jen vysoká kvalita: draw cally a trojúhelníky stínového průchodu) */
  set shadows(on: boolean) { this.cars.mesh.castShadow = on; }

  /** vozidlo IZS je vidět (kreslí se v dávce aut) */
  get izsVisible(): boolean { return this.izsCount > 0; }

  /**
   * Zapíše auta do CAR_DRAW_DIST od kamery a jejich světla (bez alokací): brzdová světla a blinkry vždy,
   * světlomety a zadní světla od míry noci NIGHT_LIGHTS. t = čas (s) pro blikání. LOD0 jen do CAR_LOD0_DIST
   * (3D, i s výškou kamery camY) a nejvýš MAX_LOD0 nejbližších; `aerial` (hráč v letadle) = vždy LOD1.
   */
  writeCars(cars: readonly CarInstance[], camX: number, camZ: number, night = 0, t = 0, camY = 0, aerial = false, drawDistance = CAR_DRAW_DIST): void {
    const L = this.carLights, B = this.cars;
    clearTrafficBeacons();
    const lit = night >= NIGHT_LIGHTS;
    const r2 = CAR_LOD0_DIST * CAR_LOD0_DIST;
    // práh LOD0: nejbližší MAX_LOD0 aut do CAR_LOD0_DIST
    let nNear = 0;
    if (!aerial) for (const c of cars) {
      const d2 = (c.x - camX) ** 2 + (c.y - camY) ** 2 + (c.z - camZ) ** 2;
      if (d2 < r2 && nNear < this.near.length) this.near[nNear++] = d2;
    }
    const lim = aerial ? -1 : nearestLimit(this.near, nNear, MAX_LOD0, r2);
    let nl = 0, ni = 0, nb = 0, n0 = 0;
    prepareCarShape();
    B.begin();
    const shells = ultraCars();
    B.round = !!shells;
    if (shells !== this.shells) { this.source?.begin(); this.source?.end(); this.shells = shells; this.source = shells?.source() ?? null; }
    const ultra = aerial ? null : this.source;
    this.source?.begin();
    for (const c of cars) {
      if (Math.hypot(c.x - camX, c.z - camZ) > drawDistance) continue;
      if (c.izs && ni >= MAX_IZS) continue;
      const spec = c.izs ? EMERGENCY_SPECS[c.izs] : c.spec;
      const d2 = (c.x - camX) ** 2 + (c.y - camY) ** 2 + (c.z - camZ) ** 2;
      const lod = d2 < r2 && d2 <= lim && n0 < MAX_LOD0 ? 0 : 1;
      if (c.crash) this.tmpQ.setFromEuler(this.tmpE.set(c.crash.pitch, c.h, c.crash.roll, 'YXZ')); else this.tmpQ.setFromAxisAngle(this.up, c.h);
      // po střetu auto dojíždí ve výšce, ve které jelo
      this.tmpM.compose(this.tmpV.set(c.x, c.y + (c.crash ? c.lift ?? 0 : 0), c.z), this.tmpQ, this.tmpS.set(1, 1, 1));
      const shell = !!ultra && d2 < ULTRA_REACH * ULTRA_REACH && shells!.has(spec.body);
      if (!c.crash && !aerial && d2 < (shell ? ULTRA_REACH * ULTRA_REACH : SEAT_REACH * SEAT_REACH)) this.lean(c); else if (!c.crash) { c.tilt = null; c.lift = 0; }
      // posádka sedí i v nabouraném autě tam, kde se karoserie kreslí
      else if (c.tilt) { c.tilt.pitch = c.crash.pitch; c.tilt.roll = c.crash.roll; }
      if (shell && ultra!.add(spec.body, this.tmpM, c.color, d2, 1 + c.id % 990, c.roll, c.steer, c.damage, this.lampsOf(c, lit, t))) {
        contactShade.add(c.x, c.y, c.z, c.h, spec);
        // vozidlo IZS dál osvětluje okolí majákem; rampu i světla kreslí karoserie Ultra
        if (c.izs) { ni++; if (beaconsOn(c)) this.spillBeacon(nb++, c, spec, t); }
        continue;
      }
      if (!B.add(spec.body, lod, this.tmpM, c.color, c.roll, c.steer, c.damage, d2 <= CAR_GLASS_DIST * CAR_GLASS_DIST)) break;
      contactShade.add(c.x, c.y, c.z, c.h, spec);
      if (!lod) n0++;
      if (c.izs) {
        ni++;
        if (beaconsOn(c)) this.spillBeacon(nb++, c, spec, t);
      }
      if (nl + LIGHTS_PER_CAR + (c.izs ? BEACON_LIGHTS : 0) > L.instanceMatrix.count) continue;
      // kotvy z CarSpec (x vlevo z pohledu řidiče, z dopředu); světlo kousek před karoserií, aby nesplývalo s modelem
      const { head, tail } = spec.lights;
      if (lit) for (const [i, a] of head.entries()) if (!carLampBroken(c.damage, i)) nl = this.putLight(nl, c, a[0], a[1], a[2] + 0.04, 0.36, 0.15, HEAD_COLOR, true);
      if (lit || c.brake > 0) for (const [i, a] of tail.entries()) if (!carLampBroken(c.damage, i + 2)) nl = this.putLight(nl, c, a[0], a[1], a[2] - 0.04, 0.37, 0.16, c.brake > 0 ? BRAKE_COLOR : TAIL_COLOR);
      // blinkr 1,5 Hz na kraji předního i zadního světla
      const hazards = !!c.damage?.hazards && Math.abs(c.v ?? 1) < 0.5;
      if (hazards && litIndicator(1, t, c.id)) {
        for (const side of [-1, 1]) {
          const x = side * (spec.width / 2 - 0.1);
          const headIndex = side > 0 ? 1 : 0, tailIndex = side > 0 ? 3 : 2;
          if (!carLampBroken(c.damage, headIndex)) nl = this.putLight(nl, c, x, head[headIndex][1], head[headIndex][2] + 0.05, 0.17, 0.13, BLINK_COLOR, true);
          if (!carLampBroken(c.damage, tailIndex)) nl = this.putLight(nl, c, x, tail[side > 0 ? 1 : 0][1], tail[side > 0 ? 1 : 0][2] - 0.05, 0.17, 0.13, BLINK_COLOR);
        }
      } else if (litIndicator(c.blink, t, c.id)) {
        const x = c.blink * (spec.width / 2 - 0.1);
        const headIndex = c.blink > 0 ? 1 : 0, tailIndex = c.blink > 0 ? 3 : 2;
        if (!carLampBroken(c.damage, headIndex)) nl = this.putLight(nl, c, x, head[headIndex][1], head[headIndex][2] + 0.05, 0.17, 0.13, BLINK_COLOR, true);
        if (!carLampBroken(c.damage, tailIndex)) nl = this.putLight(nl, c, x, tail[c.blink > 0 ? 1 : 0][1], tail[c.blink > 0 ? 1 : 0][2] - 0.05, 0.17, 0.13, BLINK_COLOR);
      }
      // majáky IZS: rampa na střeše (svítí do všech stran) a dva v masce mezi světlomety
      const bc = spec.beacon;
      if (c.izs && bc && beaconsOn(c)) for (const side of [-1, 1]) {
        if (!beaconOn(this.beaconPhase ?? t, side)) continue;
        // rampa na střeše je vidět ze všech stran: dvě krabičky proti sobě dají všech šest stěn
        for (const front of [false, true]) nl = this.putLight(nl, c, side * bc.x, bc.y, bc.z, 0.48, 0.15, BEACON_COLOR, front, 0.34);
        nl = this.putLight(nl, c, side * 0.28, head[0][1] - 0.12, head[0][2] + 0.05, 0.16, 0.1, BEACON_COLOR, true);
      }
    }
    B.end();
    this.source?.end();
    this.izsCount = ni;
    L.count = nl;
    L.visible = nl > 0;
    L.instanceMatrix.needsUpdate = true;
    if (L.instanceColor) L.instanceColor.needsUpdate = true;
    this.tmpS.set(1, 1, 1);
  }

  /** odlesk majáku na okolních plochách (`beacons.ts`) */
  private spillBeacon(index: number, c: CarInstance, spec: CarSpec, t: number): void {
    const beacon = spec.beacon;
    if (!beacon || index >= trafficBeacons.length) return;
    const phase = this.beaconPhase ?? t, cos = Math.cos(c.h), sin = Math.sin(c.h);
    trafficBeacons[index].set(c.x + beacon.x * cos + beacon.z * sin, c.y + (c.lift ?? 0) + beacon.y, c.z - beacon.x * sin + beacon.z * cos, beaconOn(phase, -1) || beaconOn(phase, 1) ? 1 : 0);
  }

  /** posadí `tmpM` a `tmpQ` všemi koly na nakreslenou vozovku; v tunelu a nad propadem zůstane auto na své výšce */
  private lean(c: CarInstance): void {
    const ground = this.groundAt;
    if (!ground) return;
    let pose = this.poses.get(c);
    if (!pose) this.poses.set(c, pose = wheelPose());
    seatOnWheels(pose, c.x, c.y, c.z, c.h, c.spec.axleZ, c.spec.track, (x, z) => {
      const g = ground(x, z, c.y + 1);
      return Math.abs(g - c.y) < 1 ? g : c.y;
    });
    c.lift = pose.dy; c.tilt = pose;
    this.tmpM.compose(this.tmpV.set(c.x, c.y + pose.dy, c.z), this.tmpQ.multiply(pose.q), this.tmpS);
  }

  /** stav světel pro dávku Ultra podle stejných pravidel jako světla v `writeCars` */
  private lampsOf(c: CarInstance, lit: boolean, t: number): CarLamps {
    const l = this.state, hazards = !!c.damage?.hazards && Math.abs(c.v ?? 1) < 0.5;
    const flash = hazards ? litIndicator(1, t, c.id) : litIndicator(c.blink, t, c.id);
    l.head = l.tail = lit ? 1 : 0; l.day = lit ? 0 : 1; l.power = 1; l.speed = Math.abs(c.v ?? 0) * 3.6; l.brake = c.brake > 0 ? 1 : 0;
    l.left = flash > 0 || (hazards && flash) ? 1 : 0; l.right = flash < 0 || (hazards && flash) ? 1 : 0;
    const phase = this.beaconPhase ?? t;
    l.beacon = c.izs && beaconsOn(c) ? (beaconOn(phase, 1) ? 1 : 0) + (beaconOn(phase, -1) ? 2 : 0) : 0;
    return l;
  }

  /** jedno světlo auta: kotva (lx, ly, lz) v prostoru modelu, rozměr sx × sy; tmpQ = natočení auta */
  private putLight(i: number, c: CarInstance, lx: number, ly: number, lz: number, sx: number, sy: number, col: THREE.Color, front = false, sz = LAMP_DEPTH): number {
    this.tmpV.set(lx, ly, lz).applyQuaternion(this.tmpQ);
    this.tmpV.x += c.x; this.tmpV.y += c.y + (c.lift ?? 0); this.tmpV.z += c.z;
    this.tmpM.compose(this.tmpV, front ? this.tmpLamp.copy(this.tmpQ).multiply(HALF_TURN) : this.tmpQ, this.tmpS.set(sx, sy, sz));
    this.carLights.setMatrixAt(i, this.tmpM);
    this.carLights.setColorAt(i, col);
    return i + 1;
  }

  /**
   * Rozmístí sloupy semaforů u stopčar (volá se jen při změně výběru blízkých stopčar).
   * Sloup stojí vpravo za stopčárou, světlo je na přední straně hlavy (proti přijíždějícím autům).
   */
  placeSignals(all: readonly SignalStop[], groundAt: (x: number, z: number) => number,
    pole: (s: SignalStop) => (Spot & { y?: number }) | null = (s) => signalPole(s)): void {
    this.lampStates.length = 0;
    // sloupek, který by stál v průjezdu tramvaje a nemá kam ustoupit, se nekreslí
    const spots = new Map(all.map((s) => [s, pole(s)] as const)), stops = all.filter((s) => spots.get(s));
    this.signals = stops;
    this.poles = this.fit(this.poles, stops.length);
    this.lampPos.length = 0;
    let n = 0;
    for (const s of stops) {
      const fx = Math.sin(s.h), fz = Math.cos(s.h);
      const { x, z, y = groundAt(x, z) } = spots.get(s)!;
      this.tmpQ.setFromAxisAngle(this.up, s.h);
      this.tmpM.compose(this.tmpV.set(x, y, z), this.tmpQ, this.tmpS);
      this.poles.setMatrixAt(n, this.tmpM);
      this.lampPos.push({ x: x - fx * LENS_Z, y: y + HEAD_Y, z: z - fz * LENS_Z });
      n++;
    }
    this.poles.count = n;
    this.poles.instanceMatrix.needsUpdate = true;
  }

  /** chodecké semafory u blízkých semaforových přechodů (pata a natočení z pedSignalPoses) */
  placePedSignals(list: readonly (PedSignalPose & { y?: number })[], groundAt: (x: number, z: number) => number): void {
    this.lampStates.length = 0;
    this.peds = list.map((p) => ({ ...p, y: p.y ?? groundAt(p.x, p.z) }));
  }

  /**
   * Update signal lamps for the current phase; "off" hides a lens when police directions take precedence.
   */
  writeLamps(colorOf: (s: SignalStop) => SignalLamp, pedState: (p: PedSignalPose) => boolean | 'off' = () => false): void {
    this.lamps = this.fit(this.lamps, this.signals.length + this.peds.length);
    const col = this.tmpColor;
    let n = 0, dirty = false;
    for (let i = 0; i < this.signals.length; i++) {
      const c = colorOf(this.signals[i]);
      if (this.lampStates[n] === c) { n++; continue; }
      this.lampStates[n] = c; dirty = true;
      const lp = this.lampPos[i];
      // červená nahoře, žlutá uprostřed, zelená dole; čočka je zploštělá polokoule před hlavou
      this.tmpQ.setFromAxisAngle(this.up, this.signals[i].h);
      const off = c === 'off';
      this.tmpM.compose(this.tmpV.set(lp.x, lp.y + (c === 'red' ? LENS_DY : c === 'amber' ? 0 : -LENS_DY), lp.z), this.tmpQ,
        this.tmpS.set(off ? 0.001 : LENS_R, off ? 0.001 : LENS_R, off ? 0.001 : LENS_R * 0.45));
      this.lamps.setMatrixAt(n, this.tmpM);
      this.lamps.setColorAt(n++, col.set(off ? '#000000' : c === 'green' ? '#30ff60' : c === 'amber' ? '#ffb000' : '#ff2a1a').multiplyScalar(off ? 0 : 2));
    }
    for (const p of this.peds) {
      const state = pedState(p), go = state === true, off = state === 'off';
      if (this.lampStates[n] === state) { n++; continue; }
      this.lampStates[n] = state; dirty = true;
      const [, ly, lz] = go ? PED_LAMPS.green : PED_LAMPS.red;
      const s = Math.sin(p.h), c = Math.cos(p.h);
      this.tmpQ.setFromAxisAngle(this.up, p.h);
      this.tmpM.compose(this.tmpV.set(p.x + lz * s, p.y + ly, p.z + lz * c), this.tmpQ,
        this.tmpS.set(off ? 0.001 : PED_LENS_R * 0.95, off ? 0.001 : PED_LENS_R * 0.95, off ? 0.001 : PED_LENS_R * 0.4));
      this.lamps.setMatrixAt(n, this.tmpM);
      this.lamps.setColorAt(n++, col.set(off ? '#000000' : go ? '#3cff70' : '#ff3020').multiplyScalar(off ? 0 : 1.8));
    }
    this.tmpS.set(1, 1, 1);
    this.lamps.count = n;
    if (!dirty) return;
    if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
    this.lamps.instanceMatrix.needsUpdate = true;
  }

  /** počet chodeckých semaforů v okolí (testy) */
  get pedSignalCount(): number { return this.peds.length; }
}

/** výška středu hlavy semaforu, rozestup čoček, jejich poloměr a líc hlavy před osou sloupu (proti jízdě) */
const HEAD_Y = 3.0, LENS_DY = 0.29, LENS_R = 0.1, LENS_Z = 0.12;

/**
 * Sloup semaforu s hlavou v prostoru sloupu (jízda do +z, líc hlavy do −z): tmavá skříň, tři zhasnuté čočky
 * se stínítky a černý kontrastní rám s bílým okrajem, jaký mají semafory na pražských hlavních ulicích.
 */
function signalGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, c: string) => { g.translate(x, y, z); parts.push(colored(g, c)); };
  add(new THREE.CylinderGeometry(0.065, 0.075, HEAD_Y + 0.55, 6, 1, true), 0, (HEAD_Y + 0.55) / 2, 0.16, '#8a9195'); // pozinkovaný sloup
  add(new THREE.BoxGeometry(0.32, 0.92, 0.2), 0, HEAD_Y, 0, '#1f2122');
  add(new THREE.BoxGeometry(0.56, 1.16, 0.015), 0, HEAD_Y, 0.1, '#eeeeea');
  add(new THREE.BoxGeometry(0.5, 1.1, 0.02), 0, HEAD_Y, 0.09, '#141515');
  for (const dy of [LENS_DY, 0, -LENS_DY]) {
    const lens = new THREE.CircleGeometry(LENS_R, 12);
    lens.rotateY(Math.PI);
    add(lens, 0, HEAD_Y + dy, -0.101, '#0c0d0e');
    add(new THREE.BoxGeometry(0.26, 0.015, 0.15), 0, HEAD_Y + dy + 0.12, -0.17, '#1f2122');
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

export { paintGeometry } from '../vehicles/carBatch';
