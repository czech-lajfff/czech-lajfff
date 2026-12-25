import * as THREE from 'three';
import type { AudioFx } from '../audio/AudioFx';
import type { SoundPoint } from '../audio/soundCaptions';
import { lampFan, type LightSource } from '../world/lampLight';
import { DEFAULT_KNOCKDOWN, extinguish, spreadRadius, trajectory, type Vec } from './hose';
import { plume, water } from './particles';

/** Plameny ze spár auta svítí na ulici méně než volně hořící plocha. */
const CAR_LIGHT = 1.7;

/** Jedno zásahové místo. Bez zásahu jsou obě dávky skryté (warmup je přesto najde). */
export class Fires {
  private readonly fire = plume();
  private readonly spray = water();
  private path: (ReturnType<typeof trajectory> & { hit: boolean; wall: boolean; inside: boolean; normal: Vec }) | null = null;
  private emissionSeconds = Infinity;
  // Čas emise animuje kapky; fyzický zásah dorazí po době letu příslušného úseku proudu.
  private clock = 0;
  private inflight: { spot: Vec; begin: number; end: number; hit: boolean; wall: boolean; inside: boolean; normal: Vec }[] = [];
  private wetSeconds = 0;
  private wetSpot = true;
  private anchor: { parent: THREE.Object3D; local: THREE.Vector3 } | null = null;
  private anchorWorld = new THREE.Vector3();
  private readonly carAhead = new THREE.Vector3();
  private lightPower = 4;
  /** sekundy přesného zásahu, za které plný oheň zhasne; nastavuje ten, kdo oheň založil */
  knockdown = DEFAULT_KNOCKDOWN;
  intensity = 0;
  light: LightSource | null = null;
  /** Osvětlení místa zásahu ze služebního vozu. */
  work: LightSource | null = null;

  constructor(
    scene: THREE.Scene,
    private ground: (x: number, z: number) => number,
    private ray: (x: number, z: number, ex: number, ez: number, y: number) => number,
    private invalidate: () => void,
    private audio?: AudioFx,
  ) {
    scene.add(this.fire.mesh, this.spray.mesh);
  }

  start(x: number, z: number, intensity = 1): void {
    if (![x, z, intensity].every(Number.isFinite)) return;
    this.anchor = null;
    this.startAt({ x, y: this.ground(x, z), z }, intensity);
  }

  /** Start a fire source at a chosen height; window centres use world coordinates. */
  startAt(origin: Vec, intensity = 1, windows: readonly Vec[] = [], normal?: { x: number; z: number }): void {
    if (![origin.x, origin.y, origin.z, intensity].every(Number.isFinite)) return;
    this.anchor = null;
    if (intensity <= 0) {
      this.stop();
      return;
    }
    this.place(origin.x, origin.y, origin.z, intensity, windows, normal);
  }

  /** Připojí zdroj ke karoserii (např. pod kapotu); při pohybu rodiče se plamen a světlo přesunou také. */
  startAttached(parent: THREE.Object3D, local: Vec, intensity = 1): void {
    if (![local.x, local.y, local.z, intensity].every(Number.isFinite)) return;
    if (intensity <= 0) { this.stop(); return; }
    this.anchor = { parent, local: new THREE.Vector3(local.x, local.y, local.z) };
    const world = this.anchorWorld.copy(this.anchor.local);
    parent.localToWorld(world);
    this.place(world.x, world.y, world.z, intensity);
  }

  private place(x: number, y: number, z: number, intensity: number, windows: readonly Vec[] = [], normal?: { x: number; z: number }): void {
    this.intensity = Math.min(1, intensity);
    this.fire.mesh.position.set(x, y, z);
    this.fire.u.time.value = 0;
    this.fire.u.radius.value = spreadRadius(this.intensity, 0);
    this.fire.u.power.value = this.intensity;
    const activeWindows = windows.filter(p => [p.x, p.y, p.z].every(Number.isFinite)).slice(0, 4);
    this.fire.u.fireWindowCount.value = activeWindows.length;
    this.fire.u.fireWindows.value.forEach((p, i) => {
      const window = activeWindows[i];
      if (window) p.set(window.x - x, window.y - y, window.z - z);
      else p.set(0, 0, 0);
    });
    if (normal) this.fire.u.fireNormal.value.set(normal.x, normal.z);
    this.fire.u.vessel.value.set(0, 1);
    this.fire.u.car.value.set(0, 1, 0, 0);
    this.fire.u.steam.value = 0;
    this.fire.mesh.visible = true;
    // Okna v patře svítí hlavně na vlastní průčelí (setFacadeFire), na ulici dopadne jen slabý odlesk.
    // Oheň na zemi svítí zdola: blízko silně, od čtyř metrů už znatelně slábne.
    const lightHeight = activeWindows.length ? 3 : Math.max(2, y - this.ground(x, z) + 2);
    this.lightPower = activeWindows.length ? 0.28 : 2.5;
    this.light = {
      x,
      z,
      h: lightHeight,
      power: this.lightPower * this.intensity,
      color: [1, 0.22, 0.025],
      fan: lampFan(x, z, lightHeight, (ex, ez) => this.ray(x, z, ex, ez, y + 2)),
    };
    this.invalidate();
  }

  /** Oheň v nádobě: plameny jdou z otvoru ve výšce `mouth` nad zdrojem, `full` je síla plného ohně. */
  setVessel(mouth: number, full: number): void {
    this.fire.u.vessel.value.set(mouth, full);
  }

  /** Oheň v autě, ke kterému je zdroj připojený u motoru: plameny jdou ze spár kapoty, mřížky a předních oken. */
  setCar(halfWidth: number, cowl: number): void {
    if (!this.anchor || !this.light) return;
    this.fire.u.car.value.set(0, 1, halfWidth, cowl);
    this.turnCar();
    this.lightPower = CAR_LIGHT;
    this.light.power = this.lightPower * this.intensity;
    this.invalidate();
  }

  private turnCar(): void {
    const u = this.fire.u.car.value;
    if (!this.anchor || u.z <= 0) return;
    const d = this.carAhead.set(0, 0, 1).transformDirection(this.anchor.parent.matrixWorld), l = Math.hypot(d.x, d.z);
    if (l > 1e-6) { u.x = d.x / l; u.y = d.z / l; }
  }

  setWork(at: { x: number; z: number } | null): void {
    if (at ? this.work && Math.hypot(this.work.x - at.x, this.work.z - at.z) < 0.5 : !this.work) return;
    const h = 3.4;
    this.work = at && { x: at.x, z: at.z, h, power: 1.1, color: [0.93, 0.97, 1],
      fan: lampFan(at.x, at.z, h, (ex, ez) => this.ray(at.x, at.z, ex, ez, this.ground(at.x, at.z) + 3.2)) };
    this.invalidate();
  }

  stop(): void {
    this.intensity = 0;
    this.anchor = null;
    this.audio?.stopFireCrackle();
    this.fire.mesh.visible = false;
    this.fire.u.fireWindowCount.value = 0;
    if (this.light) {
      this.light = null;
      this.invalidate();
    }
  }

  /** Světové souřadnice ústí a zamýšleného cíle. Zamíření lze měnit i za toku. */
  aim(from: Vec, target: Vec, seconds?: number): void;
  aim(from: Vec, target: Vec, options?: { hit?: boolean; wallNormal?: Vec; inside?: boolean }, seconds?: number): void;
  aim(
    from: Vec,
    target: Vec,
    optionsOrSeconds: number | { hit?: boolean; wallNormal?: Vec; inside?: boolean } = {},
    seconds = Infinity,
  ): void {
    if (![from.x, from.y, from.z, target.x, target.y, target.z].every(Number.isFinite)) return;
    const flowing = !!this.path;
    const options = typeof optionsOrSeconds === 'number' ? {} : optionsOrSeconds;
    const duration = typeof optionsOrSeconds === 'number' ? optionsOrSeconds : seconds;
    // `inside`: proud končí v ohni nad zemí, voda se tam mění v páru a nezanechá mokrou skvrnu ve vzduchu.
    const inside = !!options.inside, wall = inside || !!options.wallNormal;
    this.path = {
      ...trajectory(from, target, this.ground, wall),
      hit: options.hit ?? true,
      wall,
      inside,
      normal: options.wallNormal ?? { x: 0, y: 1, z: 0 },
    };
    this.emissionSeconds = Number.isFinite(duration) ? Math.max(0, duration) : Infinity;
    const u = this.spray.u;
    u.origin.value.copy(from);
    u.velocity.value.copy(this.path.velocity);
    u.flight.value = this.path.flight;
    if (!flowing) u.time.value = 0;
    u.stream.value = 1;
    u.enclosed.value = inside ? 1 : 0;
    this.spray.mesh.geometry.instanceCount = 81;
  }
  release(): void {
    this.path = null;
    this.emissionSeconds = 0;
    this.spray.u.stream.value = 0;
    this.spray.mesh.visible = this.wetSeconds > 0;
  }

  update(dt: number, wind: THREE.Vector2, speed: number, night: number, listener?: SoundPoint): void {
    if (this.intensity > 0) {
      this.syncAnchor();
      this.fire.u.night.value = night;
      this.fire.u.time.value += dt;
      this.fire.u.radius.value = spreadRadius(this.intensity, this.fire.u.time.value);
      this.fire.u.wind.value.copy(wind).multiplyScalar(speed);
      // Interiér má vlastní souřadnice, oheň venku v něm není slyšet.
      if (listener) this.audio?.fireCrackle(this.fire.mesh.position, this.intensity, listener);
      else this.audio?.stopFireCrackle();
    }
    if (!this.path && !this.inflight.length && this.wetSeconds <= 0) return;
    const start = this.clock;
    this.clock += dt;
    const flowingSeconds = this.path ? Math.min(dt, this.emissionSeconds) : 0;
    if (this.path?.impact && flowingSeconds > 0) {
      const begin = start + this.path.flight, end = start + flowingSeconds + this.path.flight;
      const last = this.inflight[this.inflight.length - 1];
      if (
        last && last.spot === this.path.impact && last.end === begin && last.hit === this.path.hit && last.wall === this.path.wall && last.inside === this.path.inside
      ) last.end = end;
      else this.inflight.push({
        spot: this.path.impact,
        begin,
        end,
        hit: this.path.hit,
        wall: this.path.wall,
        inside: this.path.inside,
        normal: this.path.normal,
      });
    }
    if (Number.isFinite(this.emissionSeconds)) this.emissionSeconds = Math.max(0, this.emissionSeconds - dt);
    if (!this.path) this.spray.mesh.geometry.instanceCount = 1;
    this.wetSeconds = Math.max(0, this.wetSeconds - dt);
    const u = this.spray.u;
    u.time.value += dt;
    let keep = 0, steaming = false;
    for (const packet of this.inflight) {
      if (packet.end > this.clock) this.inflight[keep++] = packet;
      const arriving = Math.min(this.clock, packet.end) - Math.max(start, packet.begin);
      if (arriving <= 0) continue;
      const p = packet.spot;
      this.wetSeconds = packet.inside ? 1 : 18;
      this.wetSpot = !packet.inside;
      u.spot.value.copy(p);
      u.spotNormal.value.set(packet.normal.x, packet.normal.y, packet.normal.z);
      if (packet.inside && packet.hit) {
        steaming = true;
        this.fire.u.steamAt.value.copy(p).sub(this.fire.mesh.position);
      }
      if (this.light && packet.hit) {
        this.intensity = extinguish(
          this.intensity,
          packet.wall ? 0 : Math.hypot(p.x - this.light.x, p.z - this.light.z),
          arriving * DEFAULT_KNOCKDOWN / this.knockdown,
          this.fire.u.time.value
        );
        this.fire.u.power.value = this.intensity;
        if (this.intensity <= 0) this.stop();
        else if (this.light.power - this.lightPower * this.intensity > 0.16 * this.lightPower) {
          this.light.power = this.lightPower * this.intensity;
          this.invalidate();
        }
      }
    }
    this.inflight.length = keep;
    const steam = this.fire.u.steam;
    steam.value = steaming ? Math.min(1, steam.value + dt * 4) : Math.max(0, steam.value - dt * 1.2);
    u.wet.value = this.wetSpot ? Math.min(1, this.wetSeconds / 4) : 0;
    this.spray.mesh.visible = !!this.path || this.wetSeconds > 0;
  }

  fromQuery(search: string): void {
    const parts = new URLSearchParams(search).get('fire')?.split(',');
    if (parts?.length === 2 && parts.every((p) => p.trim() !== '')) this.start(Number(parts[0]), Number(parts[1]));
  }

  private syncAnchor(): void {
    if (!this.anchor) return;
    const p = this.anchorWorld.copy(this.anchor.local);
    this.anchor.parent.localToWorld(p);
    this.turnCar();
    if (this.fire.mesh.position.distanceToSquared(p) < 1e-6) return;
    this.fire.mesh.position.copy(p);
    if (!this.light) return;
    const { x, y, z } = p;
    this.light.x = x;
    this.light.z = z;
    this.light.fan = lampFan(x, z, this.light.h, (ex, ez) => this.ray(x, z, ex, ez, y + 2));
    this.invalidate();
  }
}
