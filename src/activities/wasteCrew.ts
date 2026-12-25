import * as THREE from 'three';
import type { Point } from '../missions/MissionRunner';
import type { DressWeather } from '../people/generator';
import { generatePerson } from '../people/generator';
import { Avatar } from '../player/Avatar';

/** Svižná chůze se závozní nádobou a bez ní (m/s). */
const WALK = 1.45, PUSH = 1.15;
/** Bez postupu tak dlouho projde i přes překážku, aby směna neuvázla (s). */
const STUCK = 2.5;

/** Nádobu k vozu i zpět tlačí hráč jen bez posádky. */
export const pushesBin = (crew: boolean, phase: string): boolean => !crew && (phase === 'roll' || phase === 'return');

/** Krok k cíli; `resolve` drží postavu mimo auta a zdi. */
export interface Walker { x: number; z: number; heading: number; stuck: number }
export function walkTo(w: Walker, goal: Point, speed: number, dt: number, resolve: (x: number, z: number) => Point): boolean {
  const dx = goal.x - w.x, dz = goal.z - w.z, d = Math.hypot(dx, dz), go = Math.min(d, speed * dt);
  if (d < 0.08) return true;
  w.heading = Math.atan2(dx, dz);
  const want = { x: w.x + dx / d * go, z: w.z + dz / d * go };
  const free = w.stuck > STUCK ? want : resolve(want.x, want.z);
  const gained = d - Math.hypot(goal.x - free.x, goal.z - free.z);
  if (w.stuck <= STUCK) w.stuck = gained < go * 0.25 ? w.stuck + dt : Math.max(0, w.stuck - dt);
  w.x = free.x; w.z = free.z;
  return Math.hypot(goal.x - w.x, goal.z - w.z) < 0.08;
}

export interface TruckBox extends Point { heading: number; length: number; width: number }

/** Místo v souřadnicích vozu: x vlevo, z dopředu od středu. */
export const beside = (t: TruckBox, x: number, z: number): Point => ({
  x: t.x + Math.cos(t.heading) * x + Math.sin(t.heading) * z, z: t.z - Math.sin(t.heading) * x + Math.cos(t.heading) * z,
});

/** Nejbližší bod cesty k cíli, která neprochází vozem: cíl sám, nebo roh vozu. */
export function aroundTruck(from: Point, goal: Point, t: TruckBox): Point {
  const local = (p: Point) => {
    const dx = p.x - t.x, dz = p.z - t.z, s = Math.sin(t.heading), c = Math.cos(t.heading);
    return [dx * c - dz * s, dx * s + dz * c] as const;
  };
  const hw = t.width / 2 + 0.2, hl = t.length / 2 + 0.2;
  const clear = (a: readonly [number, number], b: readonly [number, number]) => {
    let lo = 0, hi = 1;
    for (const [k, h] of [[0, hw], [1, hl]] as const) {
      const d = b[k] - a[k];
      if (Math.abs(d) < 1e-9) { if (Math.abs(a[k]) >= h) return true; continue; }
      const u = (-h - a[k]) / d, v = (h - a[k]) / d;
      lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v));
    }
    return lo >= hi;
  };
  const a = local(from), b = local(goal);
  if (clear(a, b)) return goal;
  let best = goal, cost = Infinity;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const c = [sx * (hw + 0.2), sz * (hl + 0.2)] as const, near = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (near < 0.1 || !clear(a, c)) continue;
    const sum = near + Math.hypot(c[0] - b[0], c[1] - b[1]) + (clear(c, b) ? 0 : 2);
    if (sum < cost) { cost = sum; best = beside(t, c[0], c[1]); }
  }
  return best;
}

/** Závozník ve výstražném oranžovém oděvu s reflexními pruhy, bez názvu firmy. */
function worker(seed: number, weather: DressWeather): Avatar {
  const a = Avatar.fromLook(generatePerson(seed, weather, 'adult'));
  a.setDuty('ems');
  a.setShirt(new THREE.Color(0xe8661a));
  a.root.name = 'waste-crew';
  a.root.visible = false;
  return a;
}

/** Krok kolem vozu; `speed` je skutečná rychlost pro animaci. */
function stepAround(w: Walker, goal: Point, speed: number, dt: number, truck: TruckBox, resolve: (x: number, z: number) => Point) {
  const x = w.x, z = w.z, next = aroundTruck(w, goal, truck), done = walkTo(w, next, speed, dt, resolve) && next === goal;
  if (done) w.stuck = 0;
  return { done, speed: dt > 0 ? Math.min(speed, Math.hypot(w.x - x, w.z - z) / dt) : 0 };
}

/** Ruce na ovládací skříňce vyklápěče. */
const BUTTONS = { leftHand: [0.13, 1.16, 0.4], rightHand: [-0.06, 1.3, 0.42] } as const;

/** Postaví člověka na místo; u ovládání se otočí ke skříňce a při zdvihu má ruce na tlačítkách. */
function atPanel(a: Avatar, w: Walker, y: number, speed: number, face: Point | null, working: boolean, dt: number): void {
  const stands = speed < 0.05, uses = stands && !!face && working;
  if (stands && face) w.heading = Math.atan2(face.x - w.x, face.z - w.z);
  a.root.position.set(w.x, y, w.z);
  a.root.rotation.set(0, w.heading, 0);
  a.setWork(uses ? BUTTONS : null);
  a.animate(dt, speed, uses ? 'push' : 'ground');
}

/** Kolega u ovládání vyklápěče, když nádoby obsluhuje hráč. */
export class WasteMate {
  /** je venku z kabiny */
  out = false;
  private readonly body: Avatar;
  private readonly at: Walker = { x: 0, z: 0, heading: 0, stuck: 0 };
  constructor(scene: { add(o: Avatar['root']): unknown }, weather: DressWeather, seed: number,
    private readonly ground: (x: number, z: number) => number, private readonly resolve: (x: number, z: number) => Point) {
    this.body = worker(seed * 7919 + 1, weather);
    scene.add(this.body.root);
  }

  /** Vůz odjíždí nebo okolí není načtené. */
  recall(): void { this.out = this.body.root.visible = false; }

  update(dt: number, wanted: boolean, panel: Point, box: Point, door: Point, truck: TruckBox, working: boolean): void {
    if (!this.out) {
      if (!wanted) return;
      Object.assign(this.at, { x: door.x, z: door.z, stuck: 0 });
      this.out = this.body.root.visible = true;
    }
    const step = stepAround(this.at, wanted ? panel : door, WALK, dt, truck, this.resolve);
    if (step.done && !wanted) { this.recall(); return; }
    atPanel(this.body, this.at, this.ground(this.at.x, this.at.z), step.speed, wanted ? box : null, working, dt);
  }

  dispose(): void { this.body.dispose(); }
}

export type CrewTask = 'cab' | 'out' | 'roll' | 'tip' | 'return' | 'in';

/** Dva závozníci u vozu, který řídí hráč: jeden vozí nádobu, druhý čeká u ovládání vyklápěče. */
export class WasteCrew {
  task: CrewTask = 'cab';
  private readonly people: Avatar[];
  private readonly at: Walker[] = [0, 1].map(() => ({ x: 0, z: 0, heading: 0, stuck: 0 }));
  private readonly speed = [0, 0];

  constructor(private readonly scene: { add(o: Avatar['root']): unknown }, weather: DressWeather, seed: number,
    private readonly ground: (x: number, z: number) => number, private readonly resolve: (x: number, z: number) => Point) {
    this.people = [0, 1].map(i => {
      const a = worker(seed * 7919 + i, weather);
      this.scene.add(a.root);
      return a;
    });
  }

  /** Posádka je ve voze a smí se jet. */
  get aboard(): boolean { return this.task === 'cab'; }

  /** Kde je nádoba před závozníkem, který ji veze; `ahead` od jeho těla. */
  bin(ahead: number): Point & { heading: number } {
    const w = this.at[0];
    return { x: w.x + ahead * Math.sin(w.heading), z: w.z + ahead * Math.cos(w.heading), heading: w.heading };
  }

  /** Vystoupí u dveří spolujezdce. */
  begin(door: Point): void {
    this.at.forEach((w, i) => Object.assign(w, { x: door.x, z: door.z - 0.01 * i, stuck: 0 }));
    this.task = 'out';
    for (const a of this.people) a.root.visible = true;
  }

  /** Vůz odjel nebo směna skončila: posádka je zpět v kabině. */
  recall(): void {
    this.task = 'cab';
    for (const a of this.people) { a.root.visible = false; a.setWork(null); }
  }

  /**
   * Krok práce; vrací true, když je dílčí úkol hotový a volající má určit další.
   * `goal` = kam jde závozník s nádobou, `panel` = místo druhého u ovládací skříňky `box`, `door` = dveře kabiny. Kolem vozu chodí obloukem.
   */
  update(dt: number, goal: Point, panel: Point, box: Point, door: Point, truck: TruckBox, grip: Parameters<Avatar['setWork']>[0]): boolean {
    if (this.task === 'cab') return false;
    const carries = this.task === 'roll' || this.task === 'return', home = this.task === 'in';
    const done = this.step(0, home ? door : goal, carries ? PUSH : WALK, dt, truck);
    const helper = this.step(1, home ? door : panel, WALK, dt, truck);
    this.people.forEach((a, i) => {
      const w = this.at[i], stands = this.speed[i] < 0.05;
      if (i && !home) { atPanel(a, w, this.ground(w.x, w.z), this.speed[i], box, this.task === 'tip', dt); return; }
      if (stands && !home) w.heading = Math.atan2(truck.x - w.x, truck.z - w.z);
      a.root.position.set(w.x, this.ground(w.x, w.z), w.z);
      a.root.rotation.set(0, w.heading, 0);
      if (home && stands) a.root.visible = false;
      const push = i === 0 && carries;
      a.setWork(push ? grip : null);
      a.animate(dt, this.speed[i], push ? 'push' : 'ground');
    });
    return home ? done && helper : done;
  }

  private step(i: number, goal: Point, speed: number, dt: number, truck: TruckBox): boolean {
    const step = stepAround(this.at[i], goal, speed, dt, truck, this.resolve);
    this.speed[i] = step.speed;
    return step.done;
  }

  dispose(): void { for (const a of this.people) a.dispose(); }
}
