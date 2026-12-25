import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyLampLight } from '../world/lampLight';
import { Avatar, type Duty } from '../player/Avatar';
import { generatePerson, type DressWeather } from '../people/generator';
import { PART, STATE } from '../people/rig';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { Point } from './MissionRunner';
import type { Entrance } from './emsSceneLogic';
import { disposeEntrance, makeEntrance } from './emsEntrance';
import { strapGeometry } from './stretcherStraps';

export interface EmsEncounter {
  readonly patient: Point & { readonly heading: number };
  readonly posture: 'lie' | 'sit';
  readonly seed: number;
}

/** Horní plocha lehátka a výška sedu na něm. */
const BED_Y = 0.65;
const SIT_Y = 0.61;
/** Střed nosítek před hráčem tak, aby madlo vyšlo do rukou pózy `push`. */
const PUSH_AHEAD = 1.45;
/** Madla nosítek pro ruce: výška, vzdálenost od středu a rozteč dlaní od osy (m). */
const HANDLE = { y: 0.95, z: 1.0, x: 0.21 } as const;
/** Kolo nosítek: poloměr a poloha osy od středu. */
const WHEEL = { r: 0.1, x: 0.27, z: 0.68 } as const;
/** Vzorky obvodu kola, kterými se opírá o zem: o hranu obrubníku se kolo opře dřív, než na ni najede středem. */
const ROLL = [-0.95, -0.6, 0, 0.6, 0.95].map(k => ({ along: k * WHEEL.r, rise: (Math.sqrt(1 - k * k) - 1) * WHEEL.r }));
/** Kolega klečí 0,6 m od osy ležícího; u sedícího na lehátku pracuje výš. */
const KNEEL_SIDE = 0.62;
/** Za jak dlouho po přeložení je pacient připoutaný (s); do té doby se teprve pokládá. */
const FASTEN = 0.8;
/** Svižná chůze kolegy pro nosítka (m/s). */
const FETCH_SPEED = 1.7;

const at = (center: Point, heading: number, x: number, z: number) => ({
  x: center.x + Math.cos(heading) * x + Math.sin(heading) * z,
  z: center.z - Math.sin(heading) * x + Math.cos(heading) * z,
});

/** Procedurální, nekrvavá scéna zásahu. Postavy i zdravotnické vybavení jsou obecné a bez značek. */
export class AmbulanceScene {
  private patient: Avatar | null = null;
  private colleague: Avatar | null = null;
  private staff: Avatar | null = null;
  private witness: number | null = null;
  private stretcher: THREE.Mesh | null = null;
  private posture: 'lie' | 'sit' = 'lie';
  private onStretcher = false;
  private colleagueSpeed = 0;
  private kneeling = true;
  private stowed = false;
  /** Kolega jde pro nosítka do sanitky a veze je k pacientovi; `bed` = cíl, `leg` 0 tam, 1 zpět, 2 odvoz prázdných, 3 chůze k jejich madlu. */
  private fetching: { van: Point; bed: Point; leg: 0 | 1 | 2 | 3 } | null = null;
  private entrance: THREE.Group | null = null;
  /** Kolega drží madlo u nohou pacienta a jde pozadu. */
  private holding = false;
  /** Pásy přes pacienta; `body` = postava, podle které mají tvar (podrobná se může donačíst později). */
  private straps: { mesh: THREE.Mesh; body: number } | null = null;
  private sinceLift = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly people: PeopleRenderer,
    private readonly groundAt: (x: number, z: number) => number,
    private readonly dress: () => DressWeather,
  ) {}

  get active(): boolean { return this.patient !== null; }

  /** Pacient u ulice, kolega u něj a svědek opodál; nosítka přiveze kolega až po vyšetření. */
  show(encounter: EmsEncounter): void {
    this.clear();
    const { x, z, heading } = encounter.patient;
    const seed = encounter.seed * 7919;
    const weather = this.dress();
    this.posture = encounter.posture;
    this.onStretcher = false;

    this.stretcher = makeStretcher();
    this.stretcher.rotation.set(0, heading, 0, 'YXZ');
    // Nosítka zůstávají v sanitce, dokud pro ně kolega nedojde.
    this.stretcher.visible = false;
    this.scene.add(this.stretcher);

    this.patient = this.person(seed, weather, 'ems-patient');
    this.placePatient({ x, z }, heading);
    this.patient.animate(0, 0, this.pose);

    this.colleague = this.person(seed + 1, weather, 'ems-colleague', 'ems');
    this.kneelBeside({ x, z }, heading);

    const witnessLook = generatePerson(seed + 2, weather, 'adult');
    const witnessAt = at({ x, z }, heading, 0.9, 3.4);
    this.witness = this.people.add(witnessLook, witnessAt.x, this.groundAt(witnessAt.x, witnessAt.z), witnessAt.z,
      Math.atan2(x - witnessAt.x, z - witnessAt.z), STATE.WAIT);
  }

  private person(seed: number, weather: DressWeather, name: string, duty: Duty | null = null): Avatar {
    const avatar = Avatar.fromLook(generatePerson(seed, weather, 'adult'));
    avatar.setDuty(duty);
    avatar.root.name = name;
    this.scene.add(avatar.root);
    return avatar;
  }

  private placePatient(p: Point, heading: number): void {
    const root = this.patient!.root, y = this.groundAt(p.x, p.z);
    root.position.set(p.x, y + (this.posture === 'sit' && this.onStretcher ? SIT_Y : 0), p.z);
    root.rotation.set(0, heading, 0, 'YXZ');
    // Na nosítkách se pacient naklání s nimi.
    if (this.onStretcher) { root.position.y += this.stretcher!.position.y - y; root.rotation.copy(this.stretcher!.rotation); }
    this.patient!.setWork(this.posture === 'lie' ? { surface: this.onStretcher ? BED_Y : 0.02, handsOn: 'belly' } : null);
  }

  /** Sedící čeká na chodníku, dokud ho posádka nepřeloží. */
  private get pose(): 'lie' | 'sit' | 'sitSupport' {
    return this.posture === 'lie' ? 'lie' : this.onStretcher ? 'sit' : 'sitSupport';
  }

  /** Po vyšetření jde kolega k zádi sanitky pro nosítka. */
  fetchBed(van: Point): void {
    if (!this.stretcher || !this.patient || this.fetching || this.stretcher.visible) return;
    const { x, z } = this.patient.root.position;
    this.fetching = { van: { x: van.x, z: van.z }, bed: at({ x, z }, this.patient.root.rotation.y, -1.05, 0), leg: 0 };
    this.kneeling = false;
    this.colleague!.setWork(null);
  }

  /** Pacient zůstává doma: kolega odveze prázdná nosítka zpět k sanitce a nastoupí. */
  returnBed(van: Point): void {
    if (!this.stretcher || !this.colleague || this.onStretcher) return;
    const goal = { x: van.x, z: van.z };
    this.fetching = { van: goal, bed: goal, leg: this.bedReady ? 3 : 2 };
  }

  /** Nosítka stojí u pacienta a dá se překládat. */
  get bedReady(): boolean { return !!this.stretcher?.visible && !this.fetching; }

  /** Chůze kolegy pro nosítka a zpět; vrací rychlost. */
  private fetch(dt: number): number {
    const f = this.fetching!, root = this.colleague!.root, heading = this.patient!.root.rotation.y;
    // Zpět tlačí nosítka před sebou, proto se zastaví o délku úchopu dřív.
    const h = f.leg === 2 ? Math.atan2(f.van.x - root.position.x, f.van.z - root.position.z) : f.leg ? Math.atan2(f.bed.x - f.van.x, f.bed.z - f.van.z) : 0;
    const b = this.stretcher!.position, away = Math.atan2(f.van.x - b.x, f.van.z - b.z);
    const goal = f.leg === 3 ? at(b, away, 0, -PUSH_AHEAD) : f.leg ? at(f.bed, h, 0, -PUSH_AHEAD) : f.van;
    const dx = goal.x - root.position.x, dz = goal.z - root.position.z, d = Math.hypot(dx, dz), go = Math.min(d, FETCH_SPEED * dt);
    if (d > 1e-3) {
      const x = root.position.x + dx / d * go, z = root.position.z + dz / d * go;
      root.position.set(x, this.groundAt(x, z), z);
      root.rotation.y = f.leg === 1 || f.leg === 2 ? h : Math.atan2(dx, dz);
    }
    if (f.leg === 1 || f.leg === 2) {
      this.standBed(at(root.position, h, 0, PUSH_AHEAD), h);
      this.colleague!.setWork(this.handsOn(root, -1));
    }
    if (d - go < 0.05) {
      if (!f.leg) { f.leg = 1; this.stretcher!.visible = true; }
      else if (f.leg === 3) f.leg = 2;
      else if (f.leg === 2) { this.fetching = null; this.stretcher!.visible = root.visible = false; }
      else {
        this.standBed(f.bed, heading);
        this.fetching = null;
        this.colleague!.setWork(null);
        // Čeká u hlavy nosítek čelem k pacientovi.
        const p = this.patient!.root.position, wait = at(f.bed, heading, -0.75, 0);
        root.position.set(wait.x, this.groundAt(wait.x, wait.z), wait.z);
        root.rotation.y = Math.atan2(p.x - wait.x, p.z - wait.z);
      }
    }
    return dt > 0 ? go / dt : 0;
  }

  private kneelBeside(p: Point, heading: number): void {
    const spot = at(p, heading, KNEEL_SIDE, 0), root = this.colleague!.root;
    root.position.set(spot.x, this.groundAt(spot.x, spot.z), spot.z);
    root.rotation.y = Math.atan2(p.x - spot.x, p.z - spot.z);
    this.kneeling = true;
    this.colleague!.setWork(this.posture === 'sit' ? { leftHand: [0.12, 0.5, 0.42], rightHand: [-0.14, 0.42, 0.42] } : null);
    this.colleague!.animate(0, 0, 'kneel');
  }

  /** Přeložení na nosítka s kolegou; od té chvíle se pacient pohybuje s nimi. */
  lift(): void {
    if (!this.stretcher || !this.patient) return;
    this.fetching = null;
    this.stretcher.visible = true;
    this.onStretcher = true;
    this.posture = 'lie';
    this.sinceLift = 0;
    this.placePatient(this.stretcher.position, this.stretcher.rotation.y);
    this.kneeling = false;
    this.colleague!.setWork(null);
    if (this.witness !== null) { this.people.remove(this.witness); this.witness = null; }
  }

  /** Poloha nosítek, nebo null, když jsou ve voze. */
  get bed(): Point | null { return this.stretcher?.visible && !this.stowed && !this.fetching ? this.stretcher.position : null; }

  /** Nosítka před hráčem; kolega dojde k madlu u nohou, chytí ho a jde s nimi pozadu. */
  push(player: Point, heading: number, dt: number): void {
    if (!this.stretcher || !this.colleague || !this.onStretcher || this.stowed) return;
    const p = at(player, heading, 0, PUSH_AHEAD), last = this.stretcher.position;
    const bedSpeed = dt > 0 ? Math.min(3, Math.hypot(p.x - last.x, p.z - last.z) / dt) : 0;
    this.placeBed(p, heading);
    const root = this.colleague.root, foot = at(p, heading, 0, PUSH_AHEAD);
    const dx = foot.x - root.position.x, dz = foot.z - root.position.z, d = Math.hypot(dx, dz);
    const go = this.holding || d > 4 ? d : Math.min(d, (bedSpeed + FETCH_SPEED) * dt);
    if (d > 1e-4) root.position.set(root.position.x + dx / d * go, 0, root.position.z + dz / d * go);
    root.position.y = this.groundAt(root.position.x, root.position.z);
    this.holding = d - go < 0.02;
    this.colleagueSpeed = this.holding ? bedSpeed : dt > 0 ? go / dt : 0;
    root.rotation.y = this.holding ? heading + Math.PI : Math.atan2(dx, dz);
    this.colleague.setWork(this.holding ? { ...this.handsOn(root, 1), reverse: true } : null);
  }

  /** Dlaně na madle nosítek pro postavu stojící u hlavy (−1), nebo u nohou (1). */
  handsOn(body: THREE.Object3D, end: 1 | -1): { leftHand: [number, number, number]; rightHand: [number, number, number] } {
    const bed = this.stretcher!, c = Math.cos(body.rotation.y), s = Math.sin(body.rotation.y);
    const hand = (side: number): [number, number, number] => {
      const p = new THREE.Vector3(side * HANDLE.x, HANDLE.y, end * HANDLE.z).applyEuler(bed.rotation).add(bed.position).sub(body.position);
      return [c * p.x - s * p.z, p.y, s * p.x + c * p.z];
    };
    // Vlevo od postavy je +x; u nohou stojí čelem proti nosítkům.
    return { leftHand: hand(-end), rightHand: hand(end) };
  }

  /** Postaví nosítka všemi koly na zem; na obrubníku se rám nakloní. */
  private standBed(p: Point, heading: number): void {
    const wheel = (x: number, z: number) => Math.max(...ROLL.map(r => {
      const w = at(p, heading, x, z + r.along);
      return this.groundAt(w.x, w.z) + r.rise;
    }));
    const { x, z } = WHEEL, fl = wheel(x, z), fr = wheel(-x, z), bl = wheel(x, -z), br = wheel(-x, -z);
    // Na zkroucené zemi (jedno kolo na obrubníku) rovný rám na všechna kola nesedne: rozdíl vyrovnají vidlice.
    const twist = (fl - fr - bl + br) / 4;
    bendForks(this.stretcher!, twist);
    this.stretcher!.position.set(p.x, (fl + fr + bl + br) / 4 + Math.abs(twist), p.z);
    this.stretcher!.rotation.set(Math.atan((bl + br - fl - fr) / (4 * z)), heading, Math.atan((fl + bl - fr - br) / (4 * x)), 'YXZ');
  }

  private placeBed(p: Point, heading: number): void {
    this.standBed(p, heading);
    this.placePatient(p, heading);
  }

  /** Po naložení je pacient i kolega ve voze. */
  stow(): void {
    this.stowed = true;
    for (const o of [this.stretcher, this.patient?.root, this.colleague?.root]) if (o) o.visible = false;
  }

  /** Vyložení za zádí u příjmu; `desk` = kde čeká zdravotník. */
  unload(p: Point, heading: number, desk: Point, seed: number, door: Entrance | null = null): void {
    if (!this.stretcher || !this.patient || !this.colleague) return;
    this.stowed = false;
    for (const o of [this.stretcher, this.patient.root, this.colleague.root]) o.visible = true;
    this.placeBed(p, heading);
    const side = at(p, heading, 0.72, 0.55);
    this.colleague.root.position.set(side.x, this.groundAt(side.x, side.z), side.z);
    this.colleague.root.rotation.y = heading;
    this.holding = false;
    this.colleague.setWork(null);
    if (door) {
      this.entrance = makeEntrance(door, this.groundAt(door.desk.x, door.desk.z));
      this.scene.add(this.entrance);
    }
    this.staff?.dispose();
    this.staff = this.person(seed * 7919 + 3, this.dress(), 'ems-staff', 'nurse');
    this.staff.root.position.set(desk.x, this.groundAt(desk.x, desk.z), desk.z);
    this.staff.root.rotation.y = Math.atan2(p.x - desk.x, p.z - desk.z);
  }

  update(dt: number): void {
    if (this.stowed) return;
    if (this.fetching) this.colleagueSpeed = this.fetch(dt);
    this.patient?.animate(dt, 0, this.pose);
    if (this.onStretcher && (this.sinceLift += dt) > FASTEN) this.fasten();
    this.staff?.animate(dt, 0, 'ground');
    const pushing = this.fetching?.leg === 1 || this.fetching?.leg === 2;
    if (this.colleague) {
      this.colleague.animate(dt, this.colleagueSpeed, this.kneeling ? 'kneel' : this.holding || pushing ? 'push' : 'ground');
      this.colleagueSpeed = 0;
    }
  }

  /** Připoutá pacienta; po změně jeho podoby (načtená postava Ultra) pásy přizpůsobí. */
  private fasten(): void {
    const { patient, stretcher } = this;
    if (!patient || !stretcher) return;
    const body = patient.root.children.length * 2 + (patient.mesh.layers.mask ? 1 : 0);
    if (this.straps?.body === body) return;
    const geometry = strapGeometry(patient, stretcher);
    if (this.straps) { this.straps.mesh.geometry.dispose(); this.straps.mesh.geometry = geometry; this.straps.body = body; return; }
    const mesh = new THREE.Mesh(geometry, stretcher.material);
    mesh.name = 'ems-straps';
    mesh.receiveShadow = true;
    stretcher.add(mesh);
    this.straps = { mesh, body };
  }

  clear(): void {
    this.straps?.mesh.geometry.dispose();
    this.straps = null;
    this.patient?.dispose();
    this.colleague?.dispose();
    this.staff?.dispose();
    this.patient = this.colleague = this.staff = null;
    this.onStretcher = this.stowed = this.holding = false;
    this.fetching = null;
    if (this.entrance) { disposeEntrance(this.entrance); this.entrance = null; }
    this.colleagueSpeed = 0;
    if (this.witness !== null) { this.people.remove(this.witness); this.witness = null; }
    if (this.stretcher) {
      this.scene.remove(this.stretcher);
      this.stretcher.geometry.dispose();
      (this.stretcher.material as THREE.Material).dispose();
      this.stretcher = null;
    }
  }
}

/** Výška, pod kterou díly nosítek patří ke kolům (spodek vidlic a kola). */
const FORK_Y = 0.21;

/** Prodlouží dvě úhlopříčné vidlice o 2·|twist|, aby i na zkroucené zemi stála všechna čtyři kola. */
export function bendForks(mesh: THREE.Mesh, twist: number): void {
  const data = mesh.userData as { twist?: number; rest?: Float32Array };
  if (Math.abs(twist - (data.twist ?? 0)) < 0.001) return;
  const p = mesh.geometry.attributes.position as THREE.BufferAttribute;
  data.rest ??= (p.array as Float32Array).slice();
  data.twist = twist;
  for (let i = 0; i < p.count; i++) {
    const y = data.rest[i * 3 + 1];
    if (y < FORK_Y) p.setY(i, y + Math.sign(data.rest[i * 3] * data.rest[i * 3 + 2]) * twist - Math.abs(twist));
  }
  p.needsUpdate = true;
}

export function makeStretcher(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const add = (geo: THREE.BufferGeometry, color: number, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(matrix);
    const c = new THREE.Color(color), n = g.attributes.position.count, colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };
  const box = (w: number, h: number, d: number, pos: [number, number, number], color: number) =>
    add(new THREE.BoxGeometry(w, h, d), color, pos);
  const up = new THREE.Vector3(0, 1, 0), turn = new THREE.Euler();
  /** Trubka mezi dvěma body; díly rámu sdílejí koncové body, takže na sebe vždy navazují. */
  const tube = (r: number, a: readonly [number, number, number], b: readonly [number, number, number], color: number, sides = 8) => {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), dir = to.clone().sub(from), length = dir.length();
    turn.setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize()));
    from.lerp(to, 0.5);
    add(new THREE.CylinderGeometry(r, r, length, sides), color, [from.x, from.y, from.z], [turn.x, turn.y, turn.z]);
  };
  const STEEL = 0x8b959b, ORANGE = 0xe18425, RUBBER = 0x1f2224, TOP = 0.535, LOW = 0.235;

  // Lehátko: podložka v kovovém rámu, polštář a sklopné postranice.
  box(0.60, 0.09, 1.84, [0, 0.605, 0], 0xd7d2c5);
  box(0.50, 0.05, 0.26, [0, 0.665, -0.74], 0xbfc5c7);
  for (const side of [-1, 1]) {
    const x = side * 0.29, w = side * WHEEL.x, rail = side * 0.335;
    tube(0.02, [x, TOP, -0.93], [x, TOP, 0.93], STEEL);
    tube(0.016, [rail, 0.74, -0.42], [rail, 0.74, 0.42], ORANGE);
    for (const z of [-0.42, 0.42]) tube(0.013, [x, TOP, z], [rail, 0.74, z], ORANGE, 6);
    // Nůžkový podvozek: zkřížené vzpěry od horního rámu k dolnímu, na něm vidlice s koly.
    tube(0.018, [w, LOW, -WHEEL.z], [w, LOW, WHEEL.z], STEEL);
    for (const end of [-1, 1]) {
      tube(0.018, [x, TOP, end * -0.6], [w, LOW, end * 0.6], STEEL);
      const z = end * WHEEL.z;
      for (const fork of [-0.027, 0.027]) box(0.008, LOW - WHEEL.r + 0.03, 0.034, [w + fork, (LOW + WHEEL.r) / 2, z], STEEL);
      box(0.062, 0.016, 0.05, [w, LOW - 0.012, z], STEEL);
      add(new THREE.CylinderGeometry(WHEEL.r, WHEEL.r, 0.036, 16), RUBBER, [w, WHEEL.r, z], [0, 0, Math.PI / 2]);
      add(new THREE.CylinderGeometry(0.056, 0.056, 0.042, 12), 0xb9c0c4, [w, WHEEL.r, z], [0, 0, Math.PI / 2]);
      // Madlo na obou koncích: oblouk vychází z rámu.
      tube(0.016, [x, TOP, end * 0.92], [side * 0.27, HANDLE.y, end * HANDLE.z], STEEL);
      tube(0.021, [side * 0.12, HANDLE.y, end * HANDLE.z], [side * 0.27, HANDLE.y, end * HANDLE.z], RUBBER);
    }
  }
  for (const end of [-1, 1]) {
    tube(0.02, [-0.29, TOP, end * 0.92], [0.29, TOP, end * 0.92], STEEL);
    tube(0.018, [-WHEEL.x, LOW, end * WHEEL.z], [WHEEL.x, LOW, end * WHEEL.z], STEEL);
    tube(0.015, [-0.27, HANDLE.y, end * HANDLE.z], [0.27, HANDLE.y, end * HANDLE.z], ORANGE);
  }
  // Brašna bez znaku leží na dolním rámu, aby jela s nosítky.
  box(0.52, 0.012, 0.44, [0, LOW + 0.012, 0], STEEL);
  box(0.38, 0.17, 0.36, [0, LOW + 0.103, 0], 0x31526a);
  box(0.39, 0.035, 0.37, [0, LOW + 0.2, 0], 0xd46e32);

  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error('Nelze sestavit geometrii nosítek');
  geometry.computeBoundingSphere();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.12 });
  applyLampLight(material, 'object');
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'ems-stretcher';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
