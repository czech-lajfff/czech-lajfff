// Zvuk dronu: vrtule s roztočením a doběhem, výška tónu podle rychlosti, pípání ovladače při docházející baterii.
import type { DroneFlightState } from '../vehicles/droneFlightLogic';
import { droneBatteryAction } from '../vehicles/droneBattery';
import type { DroneVector } from '../vehicles/droneModel';
import type { TKey } from '../i18n';
import type { WorldSounds } from './WorldSounds';

const SPIN_UP = 1.1, SPIN_DOWN = 0.9;

/** Otáčky 0–1: roztočení asi sekundu, doběh o něco kratší. */
export function stepSpin(spin: number, on: boolean, dt: number): number {
  return Math.max(0, Math.min(1, spin + (on ? dt / SPIN_UP : -dt / SPIN_DOWN)));
}

/** Rychlost přehrávání: ve visu 1, při letu a stoupání vrtule přidají, při klesání uberou. */
export function rotorRate(spin: number, v: DroneVector): number {
  const load = Math.min(1, Math.hypot(v.x, v.z) / 16) * 0.12 + Math.max(-1, Math.min(1, v.y / 5)) * 0.08;
  return (0.45 + 0.55 * spin) * (1 + load);
}

export interface DroneAudio {
  world: WorldSounds;
  droneBeep(): void;
  captions: { enabled: boolean; emit(kind: 'drone', key: TKey, now: number): void };
}
export interface DroneSource { mode: DroneFlightState; charge: number; home: DroneVector; state: { position: DroneVector; velocity: DroneVector } }

/** Docházející baterie ve vzduchu. Návrat na povel s nabitou baterií ani vybitý dron na zemi nevarují. */
export function lowBattery(f: DroneSource): boolean {
  if (f.mode.phase === 'stowed' || f.mode.phase === 'landed') return false;
  const { position } = f.state;
  return droneBatteryAction(f.charge, Math.hypot(f.home.x - position.x, f.home.z - position.z), 0) !== 'fly';
}

export class DroneSound {
  spin = 0;
  private at: DroneVector = { x: 0, y: 0, z: 0 };
  private velocity: DroneVector = { x: 0, y: 0, z: 0 };
  private beepIn = 0;
  private warned = false;
  constructor(private audio: DroneAudio) {}

  /** `flight` null = dron je sbalený; doběh se dohraje na posledním místě. */
  update(dt: number, flight: DroneSource | null): void {
    if (!flight && this.spin === 0) return;
    const phase = flight?.mode.phase;
    if (flight) { this.at = flight.state.position; this.velocity = flight.state.velocity; }
    this.spin = stepSpin(this.spin, !!phase && phase !== 'stowed' && phase !== 'landed', dt);
    if (this.spin > 0) this.audio.world.loop('drone', 'drone', this.at.x, this.at.y, this.at.z, this.spin ** 1.5, rotorRate(this.spin, this.velocity));
    this.warn(dt, !!flight && lowBattery(flight));
  }

  private warn(dt: number, on: boolean): void {
    if (!on) { this.beepIn = 0; this.warned = false; return; }
    if (!this.warned) {
      this.warned = true;
      if (this.audio.captions.enabled) this.audio.captions.emit('drone', 'caption.droneBattery', performance.now());
    }
    this.beepIn -= dt;
    if (this.beepIn > 0) return;
    this.beepIn = 2.5;
    this.audio.droneBeep();
  }
}
