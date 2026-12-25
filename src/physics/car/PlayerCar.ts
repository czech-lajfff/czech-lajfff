// Hráčovo auto ve světě Rapieru: těleso, kola a dotyk se zemí, stav mezi pevnými kroky a předávání s `Vehicles.ts`.
// Do předmětů naráží samo; stěny, stromy, auta a tunely řeší dál `Vehicles.groundCollision` a výsledek vrátí přes `settle`.
import { PLAYER_CAR_GROUPS, type PhysicsWorld, type RBody, type RCollider } from '../PhysicsWorld';
import type { CarSpec } from '../../vehicles/carSpecs';
import type { RoadSurface } from '../../vehicles/roadPhysics';
import { HullContact, createCarBody } from './carBody';
import type { DriverInput } from './carControl';
import { carFromSpec } from './carFromSpec';
import { GRIP, type CarModel, type Grip } from './carModel';
import { CarWheels, type GroundProbe } from './CarWheels';

/** Poloha v pojmech hry: bod na vozovce pod středem karoserie, natočení kolem svislé osy a rychlost vpřed. */
export interface CarPose { x: number; y: number; z: number; heading: number; speed: number }
interface State { x: number; y: number; z: number; q: { x: number; y: number; z: number; w: number } }

const angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const mix = (a: number, b: number, t: number): number => a + (b - a) * Math.max(0, Math.min(1, t));
/** po kolika sekundách v klidu na boku nebo na střeše se auto postaví na kola */
const RIGHT_AFTER = 2.5;

const UNPAVED = { dry: { peak: 0.65, slide: 0.55 }, wet: { peak: 0.45, slide: 0.38 } };
const PAVED: Readonly<Record<RoadSurface, { dry: Grip; wet: Grip }>> = {
  asphalt: { dry: GRIP.asphaltDry, wet: GRIP.asphaltWet }, concrete: { dry: GRIP.asphaltDry, wet: GRIP.asphaltWet },
  sett: { dry: GRIP.settDry, wet: GRIP.settWet }, paving: { dry: GRIP.settDry, wet: GRIP.settWet }, unpaved: UNPAVED,
};
/** Přilnavost podle povrchu, mokra a sněhu (0–1); `scale` je led z božského režimu. */
export function roadGrip(surface: RoadSurface, wet: number, snow: number, scale = 1): Grip {
  const g = PAVED[surface] ?? PAVED.asphalt;
  const at = (k: keyof Grip): number => mix(mix(g.dry[k], g.wet[k], wet), Math.min(GRIP.snow[k], g.wet[k]), snow) * scale;
  return { peak: at('peak'), slide: at('slide') };
}

/** Pedál u nejvyšší povolené rychlosti: přes mez plyn plynule ubere, brzdu nemění. */
export function limitPedal(pedal: number, speed: number, max: number, reverse: number): number {
  if (pedal > 0 && speed > 0) return pedal * Math.max(0, Math.min(1, (max - speed) / 1.5));
  if (pedal < 0 && speed < 0) return pedal * Math.max(0, Math.min(1, (reverse + speed) / 1.5));
  return pedal;
}

export class PlayerCar {
  readonly model: CarModel;
  readonly body: RBody;
  readonly wheels: CarWheels;
  readonly hull: HullContact;
  readonly input: DriverInput = { pedal: 0, handbrake: false, steer: 0, device: 'keys' };
  /** klopení, náklon a natočení pro kresbu mezi kroky, v pořadí `YXZ` jako ve `Vehicles.place` */
  pitch = 0; roll = 0;
  private prev: State;
  private cur: State;
  /** poslední vyřešená poloha a to, co dostala hra; rozdíl znamená zásah zvenčí (mise, přesun, zastavení) */
  private at: CarPose;
  private published: CarPose;
  private overturned = 0;
  /** převrácené auto se po chvíli postaví na kola */
  selfRighting = true;
  private readonly before = (dt: number): void => this.beforeStep(dt);
  private readonly after = (): void => { this.prev = this.cur; this.cur = this.read(); };

  constructor(private readonly physics: PhysicsWorld, spec: CarSpec, readonly payloadKg: number, probe: GroundProbe, pose: CarPose) {
    this.model = carFromSpec(spec, payloadKg);
    this.body = createCarBody(physics.R!, physics.world!, this.model, 0, 0, 0);
    this.body.collider(0).setCollisionGroups(PLAYER_CAR_GROUPS);
    // kola a karoserie počítají v souřadnicích enginu, zem se ptá na světové
    const { origin } = physics, ground: GroundProbe = (x, y, z, ux, uy, uz, max, out) => probe(x + origin.x, y, z + origin.z, ux, uy, uz, max, out);
    this.wheels = new CarWheels(this.model, this.body, ground);
    this.hull = new HullContact(this.model, this.body, ground);
    this.at = { ...pose }; this.published = { ...pose };
    this.prev = this.cur = this.read();
    this.teleport(pose);
    physics.beforeStep.add(this.before);
    physics.afterStep.add(this.after);
  }

  get collider(): RCollider { return this.body.collider(0); }
  /** svět, ve kterém těleso vzniklo, pořád platí */
  get alive(): boolean { return !this.disposed && this.body.isValid(); }
  private disposed = false;
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.physics.beforeStep.delete(this.before);
    this.physics.afterStep.delete(this.after);
    if (this.body.isValid()) this.physics.world?.removeRigidBody(this.body);
  }

  /** postaví auto na kola do dané polohy a rychlosti */
  teleport(pose: CarPose): void {
    const { body, model: m } = this, s = Math.sin(pose.heading), c = Math.cos(pose.heading);
    body.setTranslation(this.physics.toPhysics({ x: pose.x + s * m.cgZ, y: pose.y + m.cg, z: pose.z + c * m.cgZ }), true);
    body.setRotation({ x: 0, y: Math.sin(pose.heading / 2), z: 0, w: Math.cos(pose.heading / 2) }, true);
    body.setLinvel({ x: s * pose.speed, y: 0, z: c * pose.speed }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.wheels.reset(pose.speed);
    this.wheels.forward = pose.speed;
    this.prev = this.cur = this.read();
    this.at = { ...pose };
  }

  /**
   * Začátek snímku: převezme zásahy hry (`pose` = co má vozidlo teď) a vrátí skutečnou polohu po posledních krocích.
   * `from` je poslední vyřešená poloha, odkud se hledá náraz.
   */
  begin(pose: CarPose): { from: CarPose; to: CarPose } {
    const p = this.published;
    if (Math.abs(pose.x - p.x) + Math.abs(pose.y - p.y) + Math.abs(pose.z - p.z) > 0.01 || Math.abs(angle(pose.heading - p.heading)) > 0.005) this.teleport(pose);
    else if (Math.abs(pose.speed - p.speed) > 1e-6) this.push(pose.speed - p.speed);
    return { from: { ...this.at }, to: this.toPose(this.cur) };
  }

  /** přidá rychlost ve směru vozu */
  private push(delta: number): void {
    const h = this.toPose(this.cur).heading, v = this.body.linvel();
    this.body.setLinvel({ x: v.x + Math.sin(h) * delta, y: v.y, z: v.z + Math.cos(h) * delta }, true);
    this.wheels.forward += delta;
    for (const w of this.wheels.wheels) w.spin += delta / this.model.wheelR;
  }

  /**
   * Konec snímku: `pose` je poloha a rychlost po řešení nárazu, `n` normála od překážky k vozu. Rozdíl proti `to` přenese
   * na těleso a vrátí polohu mezi pevnými kroky pro kresbu a zbytek hry.
   */
  settle(to: CarPose, pose: CarPose, n?: { x: number; z: number }): CarPose {
    const { body } = this, dx = pose.x - to.x, dz = pose.z - to.z, turn = angle(pose.heading - to.heading);
    const moved = Math.abs(dx) + Math.abs(dz) > 1e-6;
    if (moved || Math.abs(turn) > 1e-6 || Math.abs(pose.speed - to.speed) > 1e-6 || n) {
      const v = body.linvel();
      let vx = v.x + Math.sin(pose.heading) * pose.speed - Math.sin(to.heading) * to.speed;
      let vz = v.z + Math.cos(pose.heading) * pose.speed - Math.cos(to.heading) * to.speed;
      const l = Math.hypot(dx, dz), nx = n?.x ?? (l > 1e-6 ? dx / l : 0), nz = n?.z ?? (l > 1e-6 ? dz / l : 0), into = vx * nx + vz * nz;
      if (into < 0) { vx -= into * nx; vz -= into * nz; }
      body.setLinvel({ x: vx, y: v.y, z: vz }, true);
      const c = Math.cos(turn / 2), s = Math.sin(turn / 2);
      const place = (o: State): State => ({ x: o.x + dx, y: o.y, z: o.z + dz,
        q: { x: c * o.q.x + s * o.q.z, y: c * o.q.y + s * o.q.w, z: c * o.q.z - s * o.q.x, w: c * o.q.w - s * o.q.y } });
      this.prev = place(this.prev); this.cur = place(this.cur);
      body.setTranslation(this.physics.toPhysics(this.cur), true); body.setRotation(this.cur.q, true);
      if (Math.abs(turn) > 1e-6) { const a = body.angvel(); body.setAngvel({ x: a.x, y: a.y * 0.5, z: a.z }, true); }
      // kola se srovnají s novou rychlostí, jinak by auto po nárazu poskočilo
      for (const w of this.wheels.wheels) w.spin += (pose.speed - to.speed) / this.model.wheelR;
      this.wheels.forward = pose.speed;
    }
    this.at = { ...this.toPose(this.cur), speed: pose.speed };
    const a = this.prev, b = this.cur, t = this.physics.alpha;
    // malý úhel mezi kroky: stačí normovaný lineární přechod
    const sign = a.q.x * b.q.x + a.q.y * b.q.y + a.q.z * b.q.z + a.q.w * b.q.w < 0 ? -1 : 1;
    const q = { x: mix(a.q.x, b.q.x * sign, t), y: mix(a.q.y, b.q.y * sign, t), z: mix(a.q.z, b.q.z * sign, t), w: mix(a.q.w, b.q.w * sign, t) };
    const k = 1 / Math.hypot(q.x, q.y, q.z, q.w); q.x *= k; q.y *= k; q.z *= k; q.w *= k;
    this.pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (q.w * q.x - q.y * q.z))));
    this.roll = Math.atan2(2 * (q.x * q.y + q.w * q.z), 1 - 2 * (q.x * q.x + q.z * q.z));
    this.published = { ...this.toPose({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t), q }), speed: pose.speed };
    return { ...this.published };
  }

  private read(): State {
    const t = this.physics.toWorld(this.body.translation()), q = this.body.rotation();
    return { x: t.x, y: t.y, z: t.z, q: { x: q.x, y: q.y, z: q.z, w: q.w } };
  }
  private toPose({ x, y, z, q }: State): CarPose {
    const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y), { cg, cgZ } = this.model;
    return { x: x - fx * cgZ, y: y - cg - fy * cgZ, z: z - fz * cgZ, heading: Math.atan2(fx, fz), speed: this.wheels.forward };
  }

  private beforeStep(dt: number): void {
    const { body } = this, q = body.rotation(), v = body.linvel(), up = 1 - 2 * (q.x * q.x + q.z * q.z);
    this.overturned = this.selfRighting && up < 0.5 && Math.hypot(v.x, v.y, v.z) < 1 ? this.overturned + dt : 0;
    if (this.overturned > RIGHT_AFTER) {
      this.overturned = 0;
      const p = this.toPose(this.cur);
      this.teleport({ ...p, y: this.at.y + 0.3, speed: 0 });
    }
    this.wheels.step(this.input, dt);
    this.hull.step(dt);
  }
}
