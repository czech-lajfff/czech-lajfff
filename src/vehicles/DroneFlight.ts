import * as THREE from 'three';
import { DroneMesh } from './droneMesh';
import { createDroneState, DRONE_LIMITS, stepDrone, type DroneInput, type DroneState, type DroneVector } from './droneModel';
import { droneBatteryAction, stepDroneBattery } from './droneBattery';
import { initialDroneFlight, stepDroneFlight, type DroneFlightState } from './droneFlightLogic';
import { canDroneTakeoff, droneLanding, moveDroneSphere, DRONE_RADIUS, type DroneSpaceQueries, type TakeoffFailure } from './droneSpace';
import { acroYaw, createAcro, stepAcro, type AcroState, type AcroSticks } from '../drone/acro';
import type { FpvSettings } from '../drone/garage';

const idle = (wind: DroneVector): DroneInput => ({ forward: 0, right: 0, vertical: 0, yaw: 0, wind });
export interface DroneGuide { target: DroneVector; speed: number; yaw: number }
export interface DroneFpvInput { sticks: AcroSticks; settings: FpvSettings }

/** Standalone flight session. The caller owns world streaming, input and the scene attachment. */
export class DroneFlight {
  readonly mesh = new DroneMesh();
  readonly home: DroneVector;
  state: DroneState;
  mode: DroneFlightState = initialDroneFlight();
  charge: number;
  takeoffFailure: TakeoffFailure | null = null;
  landingLost = false;
  /** výška (m n. m. scény), do které dron při návratu nejdřív vystoupá */
  returnAltitude = -Infinity;
  /** nejvyšší výška nad zemí */
  ceiling = Infinity;
  /** násobek spotřeby (mráz, FPV) */
  drain = 1;
  /** rychlost, kterou v posledním kroku zastavila překážka (m/s) */
  impact = 0;
  /** motory po tvrdém nárazu stojí a dron padá */
  crashed = false;
  acro: AcroState | null = null;
  cameraPitch = 0;
  private climbLeft = 0;
  private probeLeft = 0;
  private obstructed = false;
  private stuck = 0;

  constructor(position: DroneVector, private readonly world: DroneSpaceQueries, charge = 1) {
    this.home = { ...position };
    this.state = createDroneState(position);
    this.charge = Math.max(0, Math.min(1, Number.isFinite(charge) ? charge : 0));
    this.syncMesh(0);
  }

  get airborne(): boolean { return this.mode.phase !== 'stowed' && this.mode.phase !== 'landed'; }
  /** Zatížení motorů 0 až 1 (visení asi 0,4) pro zvuk vrtulí. */
  get thrust(): number {
    if (!this.airborne || this.crashed) return 0;
    if (this.acro) return Math.min(1, this.acro.thrust / 3.5 + 0.1);
    const v = this.state.velocity;
    return Math.max(0.2, Math.min(1, 0.4 + Math.hypot(v.x, v.z) / DRONE_LIMITS.horizontal * 0.2 + v.y / DRONE_LIMITS.up * 0.2));
  }

  takeoff(outdoorsOnFoot: boolean): boolean {
    this.takeoffFailure = canDroneTakeoff(this.state.position, outdoorsOnFoot, this.world);
    if (this.takeoffFailure !== null || this.charge <= 0.05 || (this.mode.phase !== 'stowed' && this.mode.phase !== 'landed')) return false;
    this.mode = { phase: 'takeoff', offerReturn: false, reason: null };
    return true;
  }

  crash(): void { if (this.airborne) { this.leaveFpv(); this.crashed = true; } }

  /** Přepnutí do FPV zachová polohu i rychlost. */
  enterFpv(): void { this.acro ??= createAcro(this.state.position, this.state.velocity, this.state.yaw); }
  leaveFpv(): void {
    if (!this.acro) return;
    this.state = { ...this.state, yaw: acroYaw(this.acro), pitch: 0, roll: 0, hold: { ...this.state.position } };
    this.acro = null;
  }

  update(dt: number, input: DroneInput, command: 'none' | 'return' | 'land' | 'resume' = 'none', guide: DroneGuide | null = null, fpv: DroneFpvInput | null = null): void {
    const duration = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 1)) : 0;
    const phase = this.mode.phase;
    this.impact = 0;
    if (phase === 'stowed' || phase === 'landed' || duration === 0) { this.syncMesh(0); return; }
    if (this.crashed) { this.fall(duration); return; }
    this.charge = stepDroneBattery(this.charge, { velocity: this.state.velocity, wind: input.wind }, duration * this.drain);
    if (this.charge <= 0) { this.crash(); return; }
    const dx = this.home.x - this.state.position.x, dz = this.home.z - this.state.position.z;
    const distance = Math.hypot(dx, dz);
    const headwind = distance > 0 ? Math.max(0, -(input.wind.x * dx + input.wind.z * dz) / distance) : 0;
    const battery = droneBatteryAction(this.charge, distance, headwind);
    const surface = this.world.surface(this.state.position.x, this.state.position.z);
    this.mode = stepDroneFlight(this.mode, { position: this.state.position, home: this.home,
      groundY: surface.water ? -Infinity : surface.y + DRONE_RADIUS + 0.05, wind: input.wind, battery, command });
    if (this.mode.phase === 'landed') { this.leaveFpv(); this.syncMesh(duration); return; }

    if (fpv && this.mode.phase === 'flying') { this.enterFpv(); this.flyFpv(duration, input.wind, fpv, surface.y); return; }
    this.leaveFpv();

    let controls = input;
    if (this.mode.phase === 'takeoff') controls = { ...idle(input.wind), vertical: 1 };
    else if (this.mode.phase === 'returning') controls = this.steer({ x: this.home.x, y: Math.max(this.home.y, this.returnAltitude), z: this.home.z }, input.wind, duration, true);
    else if (this.mode.phase === 'landing') {
      const target = droneLanding(this.state.position, this.world);
      if (target.kind === 'lost') {
        // Pod dronem je voda a břeh nikde: neklesá a k pevnině ho musí dovést hráč, i když přistání vynutila baterie.
        this.landingLost = true;
        controls = { ...input, vertical: Math.max(0, input.vertical) };
      }
      else if (target.kind === 'shore') {
        const sx = target.position.x - this.state.position.x, sz = target.position.z - this.state.position.z;
        const distanceToShore = Math.hypot(sx, sz);
        const margin = distanceToShore > 0 ? 0.5 / distanceToShore : 0;
        controls = this.toward({ ...target.position, x: target.position.x + sx * margin, z: target.position.z + sz * margin }, input.wind);
      } else controls = { ...(distance < 5 ? this.toward(this.home, input.wind) : idle(input.wind)), vertical: -1 };
    } else if (guide) {
      controls = { ...this.steer(guide.target, input.wind, duration, false), yaw: guide.yaw, scale: Math.max(0.1, guide.speed / DRONE_LIMITS.horizontal) };
    }
    const altitude = this.state.position.y - surface.y;
    if (altitude > this.ceiling && (this.mode.phase === 'flying' || this.landingLost)) controls = { ...controls, vertical: Math.min(controls.vertical, altitude > this.ceiling + 1 ? -0.4 : 0) };
    const next = stepDrone(this.state, controls, duration);
    this.move(next, duration);
    this.state = next;
    this.syncMesh(duration);
  }

  /** Posune kouli po dráze kroku, náraz zapíše do `impact` a rychlost vynuluje. */
  private move(next: DroneState, duration: number): void {
    const before = this.state.position;
    const moved = moveDroneSphere(before, { x: next.position.x - before.x, y: next.position.y - before.y, z: next.position.z - before.z }, this.world);
    const blocked = Math.hypot(moved.x - next.position.x, moved.y - next.position.y, moved.z - next.position.z);
    if (blocked > 1e-5) {
      this.impact = blocked / duration;
      next.velocity = { x: 0, y: 0, z: 0 };
      next.hold = { ...moved };
    }
    next.position = moved;
  }

  private flyFpv(duration: number, wind: DroneVector, fpv: DroneFpvInput, ground: number): void {
    const sticks = this.state.position.y - ground > this.ceiling ? { ...fpv.sticks, throttle: Math.min(fpv.sticks.throttle, -0.3) } : fpv.sticks;
    const acro = stepAcro(this.acro!, sticks, wind, fpv.settings, duration);
    const angles = new THREE.Euler().setFromQuaternion(acro.attitude, 'YXZ');
    const next: DroneState = { position: { ...acro.position }, velocity: { ...acro.velocity }, hold: { ...acro.position }, yaw: angles.y, pitch: angles.x, roll: angles.z };
    this.move(next, duration);
    acro.position = { ...next.position };
    acro.velocity = { ...next.velocity };
    this.acro = acro;
    this.state = next;
    this.syncMesh(duration);
  }

  private fall(duration: number): void {
    const s = this.state, velocity = { x: s.velocity.x * Math.exp(-0.4 * duration), y: Math.max(-22, s.velocity.y - 9.81 * duration), z: s.velocity.z * Math.exp(-0.4 * duration) };
    const next: DroneState = { ...s, velocity, position: { x: s.position.x + velocity.x * duration, y: s.position.y + velocity.y * duration, z: s.position.z + velocity.z * duration },
      yaw: s.yaw + 3 * duration, pitch: s.pitch + 4 * duration, roll: s.roll + 5 * duration };
    this.move(next, duration);
    this.state = next;
    const surface = this.world.surface(next.position.x, next.position.z);
    // Na římse nebo v koruně zábradlí zůstane ležet, až se chvíli neposune.
    this.stuck = this.impact > 0 && Math.abs(next.position.y - s.position.y) < 0.01 ? this.stuck + duration : 0;
    if (next.position.y <= surface.y + DRONE_RADIUS + 0.2 || this.stuck > 0.4) {
      if (surface.water && next.position.y <= surface.y + 1) this.landingLost = true;
      this.mode = { phase: 'landed', offerReturn: false, reason: this.charge <= 0 ? 'battery' : null };
      this.state = { ...next, pitch: 0, roll: 0.5, velocity: { x: 0, y: 0, z: 0 } };
    }
    this.syncMesh(duration);
  }

  /** Let k cíli s vyhýbáním: před překážkou dron zastaví a stoupá, dokud nemá volno. */
  private steer(target: DroneVector, wind: DroneVector, duration: number, climbFirst: boolean): DroneInput {
    const p = this.state.position, dx = target.x - p.x, dz = target.z - p.z, distance = Math.hypot(dx, dz);
    this.probeLeft -= duration;
    if (this.probeLeft <= 0) {
      this.probeLeft = 0.12;
      const reach = Math.min(distance, Math.max(4, Math.hypot(this.state.velocity.x, this.state.velocity.z) * 1.4));
      this.obstructed = distance > 1 && this.world.sweep(p, { x: p.x + dx / distance * reach, y: p.y, z: p.z + dz / distance * reach }, DRONE_RADIUS * 2) !== null;
      if (this.obstructed) this.climbLeft = 1.2;
    }
    this.climbLeft = Math.max(0, this.climbLeft - duration);
    if (this.obstructed) return { ...idle(wind), vertical: 1 };
    if (climbFirst && distance > 6 && p.y < target.y - 1) return { ...idle(wind), vertical: 1 };
    const controls = this.toward(target, wind);
    controls.vertical = this.climbLeft > 0 ? 1 : distance > 6 && climbFirst ? 0 : Math.max(-1, Math.min(1, (target.y - p.y) * 0.6));
    return controls;
  }

  private toward(target: DroneVector, wind: DroneVector): DroneInput {
    const dx = target.x - this.state.position.x, dz = target.z - this.state.position.z;
    const distance = Math.hypot(dx, dz), scale = distance > 0 ? Math.min(1, distance / 12) / distance : 0;
    const sin = Math.sin(this.state.yaw), cos = Math.cos(this.state.yaw);
    return { ...idle(wind), forward: (dx * sin + dz * cos) * scale, right: (-dx * cos + dz * sin) * scale };
  }

  private syncMesh(dt: number): void {
    this.mesh.root.position.set(this.state.position.x, this.state.position.y, this.state.position.z);
    this.mesh.update(dt, { yaw: this.state.yaw, pitch: this.state.pitch, roll: this.state.roll, cameraPitch: -this.cameraPitch,
      rotorSpeed: this.airborne && !this.crashed ? 55 : 0 });
  }

  dispose(): void { this.mesh.dispose(); }
}
